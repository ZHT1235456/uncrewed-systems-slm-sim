import argparse
import hashlib
import json
import tempfile
from pathlib import Path

import onnxruntime as ort
import torch
from onnxruntime.quantization import QuantType, quantize_dynamic

from ml.data_engine import CLASSES, FIELDS, ROOT, read_rows, write_json
from ml.evaluate import decode, summarize
from ml.model import TideEncoder
from ml.train import collate


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--run', type=Path, default=ROOT / 'ml/runs/mission-encoder-v5')
    parser.add_argument('--data', type=Path, default=ROOT / 'ml/data/v5')
    parser.add_argument('--output', type=Path, default=ROOT / 'public/models')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    torch.set_num_threads(4)
    ckpt = torch.load(args.run / 'last.pt', map_location='cpu', weights_only=True)
    model = TideEncoder(**ckpt['config']).eval()
    model.load_state_dict(ckpt['model'])
    length = ckpt['config']['length']
    rows = read_rows(args.data, 'test')
    encoded, _ = collate(rows, ckpt['vocab'], length)
    inputs = encoded.numpy()
    with tempfile.TemporaryDirectory() as raw:
        float_model = Path(raw) / 'model-fp32.onnx'
        torch.onnx.export(model, (encoded[:1],), float_model, input_names=['input_ids'], output_names=list(FIELDS),
                          opset_version=17, dynamo=False,
                          dynamic_axes={name: {0: 'batch'} for name in ('input_ids', *FIELDS)})
        target = args.output / 'mission-encoder.int8.onnx'
        quantize_dynamic(float_model, target, weight_type=QuantType.QInt8, per_channel=True,
                         op_types_to_quantize=['MatMul', 'Gemm', 'Gather'])
        options = ort.SessionOptions()
        options.intra_op_num_threads = 4
        session = ort.InferenceSession(str(target), sess_options=options, providers=['CPUExecutionProvider'])
        predicted = []
        for block in range(0, len(inputs), 16):
            outputs = session.run(list(FIELDS), {'input_ids': inputs[block:block + 16]})
            predicted.extend(decode([torch.from_numpy(item) for item in line]) for line in zip(*outputs))
    report = summarize(rows, predicted)
    manifest = {'version': 'mission-encoder-' + ckpt['dataset']['version'], 'dataset': ckpt['dataset']['version'], 'step': ckpt['step'],
                'model': target.name, 'bytes': target.stat().st_size, 'sha256': hashlib.sha256(target.read_bytes()).hexdigest(),
                'precision': 'INT8 dynamic / FP32 activations at interfaces', 'length': length,
                'vocab': ckpt['vocab'], 'fields': list(FIELDS), 'classes': CLASSES,
                'parameters': sum(p.numel() for p in model.parameters()), 'evaluation': report}
    write_json(args.output / 'manifest.json', manifest)
    print(json.dumps({'model': str(target), 'bytes': manifest['bytes'], 'evaluation': report}, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
