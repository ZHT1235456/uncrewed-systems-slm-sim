import argparse
import hashlib
import json
import math
import random
import time
from pathlib import Path

import torch
from torch.nn import functional as F

from ml.data_engine import CLASSES, FIELDS, ROOT, build_vocab, encode, read_rows, write_json
from ml.model import DEFAULT_CONFIG, TideEncoder


def collate(rows, vocab, length):
    inputs = torch.tensor([encode(row, vocab, length) for row in rows], dtype=torch.int32)
    targets = torch.tensor([[choices.index(row['label'][field]) for field, choices in zip(FIELDS, CLASSES)]
                            for row in rows], dtype=torch.long)
    return inputs, targets


def objective(predictions, targets):
    return sum(F.cross_entropy(logits, targets[:, i]) for i, logits in enumerate(predictions)) / len(FIELDS)


def batch_logits(model, inputs):
    length = int((inputs != 0).sum(1).max().item())
    return model(inputs[:, :length])


@torch.inference_mode()
def validation(model, inputs, targets, device):
    model.eval()
    loss = 0.0
    matches = torch.zeros(len(FIELDS), dtype=torch.long)
    exact = 0
    for x, y in zip(inputs.split(32), targets.split(32)):
        logits = batch_logits(model, x.to(device))
        loss += objective(logits, y.to(device)).item() * len(y)
        good = torch.stack([column.argmax(1).cpu() == y[:, i] for i, column in enumerate(logits)], dim=1)
        exact += int(good.all(1).sum())
        matches += good.sum(0)
    model.train()
    return {'valLoss': loss / len(inputs), 'valExact': exact / len(inputs),
            'valFields': {field: int(matches[i]) / len(inputs) for i, field in enumerate(FIELDS)}}


def checkpoint(path, payload):
    tmp = path.with_suffix('.pt.tmp')
    torch.save(payload, tmp)
    tmp.replace(path)


def train(args):
    torch.set_num_threads(args.threads)
    torch.manual_seed(args.seed)
    rng = random.Random(args.seed)
    device = torch.device('cuda' if args.device == 'auto' and torch.cuda.is_available() else
                          'cpu' if args.device == 'auto' else args.device)
    if device.type == 'cuda':
        torch.cuda.manual_seed_all(args.seed)
        torch.set_float32_matmul_precision('high')
    dataset = json.loads((args.data / 'manifest.json').read_text(encoding='utf-8'))
    if any(hashlib.sha256((args.data / f'{key}.jsonl').read_bytes()).hexdigest() != sha
           for key, sha in dataset['sha256'].items()):
        raise ValueError('Dataset checksum mismatch')
    rows = read_rows(args.data, 'train')
    validation_rows = read_rows(args.data, 'validation')
    args.run.mkdir(parents=True, exist_ok=True)
    path = args.run / 'last.pt'
    if path.exists() and not args.resume:
        raise FileExistsError(f'{path} already exists; pass --resume or choose a new run')
    prior = torch.load(path, map_location='cpu', weights_only=True) if args.resume else None
    initial = torch.load(args.init, map_location='cpu', weights_only=True) if args.init else None
    if args.mode == 'finetune' and not (initial or prior):
        raise ValueError('Fine-tuning requires an initial checkpoint')
    if prior and (prior['dataset'] != dataset or prior['mode'] != args.mode or prior['batch'] != args.batch):
        raise ValueError('Resume requires the original data, mode and batch size')
    source = prior or initial
    cfg = source['config'] if source else dict(DEFAULT_CONFIG)
    vocab = dict(source['vocab']) if source else build_vocab(rows, cfg['vocab_size'])
    if initial and not prior:
        for token in build_vocab(rows, cfg['vocab_size']):
            if token not in vocab and len(vocab) < cfg['vocab_size']:
                vocab[token] = len(vocab)
    model = TideEncoder(**cfg).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.03)
    start = 0
    if prior:
        model.load_state_dict(prior['model'])
    elif initial:
        weights = model.state_dict()
        for name, saved in initial['model'].items():
            if saved.shape == weights[name].shape:
                weights[name] = saved
            elif name.startswith(('readouts.0.', 'readouts.1.')) and saved.shape[0] < weights[name].shape[0] and saved.shape[1:] == weights[name].shape[1:]:
                weights[name][:saved.shape[0]].copy_(saved)
            else:
                raise ValueError(f'Incompatible checkpoint tensor {name}')
        model.load_state_dict(weights)
    if prior:
        optimizer.load_state_dict(prior['optimizer'])
        rng.setstate(prior['random_state'])
        torch.set_rng_state(prior['torch_state'])
        if device.type == 'cuda' and prior['cuda_state'] is not None:
            torch.cuda.set_rng_state_all(prior['cuda_state'])
        start = prior['step']
    if args.steps <= start:
        raise ValueError('Final step must be greater than the checkpoint step')
    teacher = None
    if args.mode == 'distill':
        if args.teacher is None:
            raise ValueError('Distillation requires --teacher with a compatible checkpoint')
        reference = torch.load(args.teacher, map_location='cpu', weights_only=True)
        teacher = TideEncoder(**reference['config']).to(device).eval()
        teacher.load_state_dict(reference['model'])
        teacher_inputs, _ = collate(rows, reference['vocab'], reference['config']['length'])
    inputs, targets = collate(rows, vocab, cfg['length'])
    val_inputs, val_targets = collate(validation_rows, vocab, cfg['length'])
    parameter_count = sum(p.numel() for p in model.parameters())
    metadata = {'device': str(device), 'deviceName': torch.cuda.get_device_name(device) if device.type == 'cuda' else 'CPU',
                'precision': 'float32', 'parameters': parameter_count, 'weightBytes': sum(p.numel() * p.element_size() for p in model.parameters()),
                'targetSteps': args.steps, 'batch': args.batch, 'threads': args.threads, 'seed': args.seed,
                'dataset': dataset['version'], 'mode': args.mode, 'run': args.run.name, 'torch': torch.__version__}
    write_json(args.run / 'run.json', metadata)
    print(json.dumps(metadata), flush=True)

    metrics = args.run / 'metrics.jsonl'
    loss_sum = 0.0
    examples = 0
    tokens_seen = 0
    window_start = time.perf_counter()
    status = 'completed'
    for step in range(start + 1, args.steps + 1):
        indices = rng.sample(range(len(inputs)), args.batch)
        x, y = inputs[indices].to(device), targets[indices].to(device)
        progress = step / args.steps
        factor = min(step / 12, 1) * (0.25 + 0.75 * (1 + math.cos(math.pi * progress)) / 2)
        lr = args.lr * factor
        optimizer.param_groups[0]['lr'] = lr
        optimizer.zero_grad(set_to_none=True)
        logits = batch_logits(model, x)
        loss = objective(logits, y)
        if teacher is not None:
            temperature = 2.0
            with torch.no_grad():
                soft = batch_logits(teacher, teacher_inputs[indices].to(device))
            kl = sum(F.kl_div((student / temperature).log_softmax(1), (target / temperature).softmax(1), reduction='batchmean')
                     for student, target in zip(logits, soft)) / len(FIELDS)
            loss = 0.7 * loss + 0.3 * temperature ** 2 * kl
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
        optimizer.step()
        loss_sum += loss.item() * len(y)
        examples += len(y)
        tokens_seen += int((x != 0).sum())
        pause = (args.run / 'pause.flag').exists()
        save = pause or step % args.save_every == 0 or step == args.steps
        if step % 10 == 0 or save:
            elapsed = time.perf_counter() - window_start
            record = {'step': step, 'loss': loss_sum / examples, 'lr': lr, 'examplesPerSec': examples / elapsed,
                      'tokensPerSec': tokens_seen / elapsed,
                      'cudaPeakMiB': torch.cuda.max_memory_allocated(device) / 2**20 if device.type == 'cuda' else None,
                      'unixTime': time.time()}
            if save:
                record.update(validation(model, val_inputs, val_targets, device))
                checkpoint(path, dict(step=step, model=model.state_dict(), optimizer=optimizer.state_dict(),
                                      config=cfg, vocab=vocab, dataset=dataset, mode=args.mode, batch=args.batch,
                                      random_state=rng.getstate(), torch_state=torch.get_rng_state(),
                                      cuda_state=torch.cuda.get_rng_state_all() if device.type == 'cuda' else None))
            with metrics.open('a', encoding='utf-8') as handle:
                handle.write(json.dumps(record, allow_nan=False) + '\n')
            print(json.dumps(record), flush=True)
            loss_sum = 0.0
            examples = tokens_seen = 0
            window_start = time.perf_counter()
        if pause and step < args.steps:
            status = 'paused'
            break
    (args.run / 'pause.flag').unlink(missing_ok=True)
    write_json(args.run / 'state.json', {'status': status, 'step': step})


def parse_args():
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', type=Path, default=ROOT / 'ml/data/v3')
    parser.add_argument('--run', type=Path, default=ROOT / 'ml/runs/mission-encoder-v3')
    parser.add_argument('--steps', type=int, default=240)
    parser.add_argument('--batch', type=int, default=16)
    parser.add_argument('--threads', type=int, default=4)
    parser.add_argument('--seed', type=int, default=42)
    parser.add_argument('--lr', type=float, default=0.0005)
    parser.add_argument('--save-every', type=int, default=60)
    parser.add_argument('--device', choices=('auto', 'cpu', 'cuda'), default='auto')
    parser.add_argument('--mode', choices=('scratch', 'finetune', 'distill'), default='scratch')
    parser.add_argument('--resume', action='store_true')
    parser.add_argument('--init', type=Path)
    parser.add_argument('--teacher', type=Path)
    return parser.parse_args()


if __name__ == '__main__':
    train(parse_args())
