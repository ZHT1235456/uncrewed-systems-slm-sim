import argparse
import json
from pathlib import Path

import torch

from ml.data_engine import ROOT, encode, rule
from ml.evaluate import decode
from ml.model import TideEncoder


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('instruction')
    parser.add_argument('--battery', type=int, default=94)
    parser.add_argument('--link', choices=['ok', 'lost'], default='ok')
    parser.add_argument('--sensor', choices=['ok', 'degraded'], default='ok')
    parser.add_argument('--wind', choices=['calm', 'windy'], default='calm')
    parser.add_argument('--checkpoint', type=Path, default=ROOT / 'ml/runs/mission-encoder-v1/last.pt')
    parser.add_argument('--rules', action='store_true')
    args = parser.parse_args()
    if not 0 <= args.battery <= 100 or not args.instruction.strip():
        parser.error('Specify a nonempty instruction and a battery level between 0 and 100')
    state = dict(battery=args.battery, link=args.link, sensor=args.sensor, wind=args.wind)
    if args.rules:
        result = rule(args.instruction, state)
    else:
        torch.set_num_threads(4)
        saved = torch.load(args.checkpoint, map_location='cpu', weights_only=True)
        model = TideEncoder(**saved['config']).eval()
        model.load_state_dict(saved['model'])
        ids = encode({'instruction': args.instruction, 'state': state}, saved['vocab'], saved['config']['length'])
        with torch.inference_mode():
            outputs = model(torch.tensor([ids], dtype=torch.int32))
            result = decode([head[0] for head in outputs])
    print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
