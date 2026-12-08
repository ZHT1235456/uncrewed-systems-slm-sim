import argparse
import json
import statistics
import time
from pathlib import Path

import torch

from ml.data_engine import CLASSES, FIELDS, ROOT, SCHEMA, read_rows, rule, valid_label, write_json
from ml.model import LexicalBaseline, TideEncoder
from ml.train import batch_logits, collate, objective


def decode(logits, constrain=True):
    winners = [int(column.argmax()) for column in logits]
    if constrain:
        task = SCHEMA['tasks'][winners[0]]
        allowed = [i for i, name in enumerate(CLASSES[1]) if name in task['platforms']]
        winners[1] = max(allowed, key=lambda i: float(logits[1][i]))
    return {field: choices[index] for field, choices, index in zip(FIELDS, CLASSES, winners)}


def summarize(rows, labels):
    truth = [row['label'] for row in rows]
    fractions = {name: sum(item is not None and item[name] == target[name] for item, target in zip(labels, truth)) / len(rows)
                 for name in FIELDS}
    held = [(item, target) for row, item, target in zip(rows, labels, truth) if row['heldPair']]
    return {'n': len(rows), 'exact': sum(a == b for a, b in zip(labels, truth)) / len(rows), 'fields': fractions,
            'valid': sum(valid_label(label) for label in labels) / len(rows), 'heldN': len(held),
            'heldExact': sum(a == b for a, b in held) / len(held) if held else None}


def latency(values):
    ordered = sorted(values)
    return {'medianMs': statistics.median(ordered), 'p95Ms': ordered[min(len(ordered) - 1, int(len(ordered) * 0.95))]}


@torch.inference_mode()
def evaluate_model(model, inputs, rows):
    model.eval()
    labels = []
    raw_valid = 0
    for block in inputs.split(32):
        output = batch_logits(model, block)
        for line in zip(*output):
            labels.append(decode(line))
            raw_valid += int(valid_label(decode(line, constrain=False)))
    times = []
    for i, row in enumerate(inputs[:65]):
        start = time.perf_counter()
        decode([logits[0] for logits in batch_logits(model, row[None, :])])
        if i:
            times.append(1000 * (time.perf_counter() - start))
    return {**summarize(rows, labels), 'rawValid': raw_valid / len(rows), **latency(times)}, labels


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--run', type=Path, default=ROOT / 'ml/runs/mission-encoder-v4')
    parser.add_argument('--data', type=Path, default=ROOT / 'ml/data/v4')
    parser.add_argument('--output', type=Path, default=ROOT / 'experiments/model-evaluation.json')
    args = parser.parse_args()
    torch.set_num_threads(4)
    torch.manual_seed(42)
    checkpoint = torch.load(args.run / 'last.pt', map_location='cpu', weights_only=True)
    cfg, vocab = checkpoint['config'], checkpoint['vocab']
    rows = read_rows(args.data, 'test')
    train_rows = read_rows(args.data, 'train')
    model = TideEncoder(**cfg)
    model.load_state_dict(checkpoint['model'])
    test_inputs, _ = collate(rows, vocab, cfg['length'])
    neural, labels = evaluate_model(model, test_inputs, rows)
    train_x, train_y = collate(train_rows, vocab, cfg['length'])
    lexical = LexicalBaseline(cfg['vocab_size'])
    optimizer = torch.optim.AdamW(lexical.parameters(), lr=0.04, weight_decay=0.03)
    for _ in range(12):
        order = torch.randperm(len(train_x))
        for batch in order.split(128):
            optimizer.zero_grad(set_to_none=True)
            loss = objective(lexical(train_x[batch]), train_y[batch])
            loss.backward()
            optimizer.step()
    bag, bag_labels = evaluate_model(lexical, test_inputs, rows)
    rule_labels, timings = [], []
    for row in rows:
        start = time.perf_counter()
        rule_labels.append(rule(row['instruction'], row['state']))
        timings.append(1000 * (time.perf_counter() - start))
    metadata = json.loads((args.run / 'run.json').read_text(encoding='utf-8'))
    report = {'schemaVersion': 1, 'step': checkpoint['step'], 'model': metadata,
              'split': 'test', 'inferenceDevice': 'CPU · 4 threads · PyTorch float32',
              'baselines': {'encoder': neural, 'lexical': bag, 'rules': {**summarize(rows, rule_labels), **latency(timings)}}}
    write_json(args.output, report)
    write_json(args.run / 'predictions.json', [dict(id=row['id'], reference=row['label'], held=row['heldPair'],
                                                  encoder=a, lexical=b, rules=c)
                                             for row, a, b, c in zip(rows, labels, bag_labels, rule_labels)])
    print(json.dumps(report, ensure_ascii=False), flush=True)


if __name__ == '__main__':
    main()
