import argparse
import hashlib
import json
import re
from pathlib import Path

from ml.data_engine import ROOT, SPLITS, validate, write_json


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('export', type=Path, help='JSON version exported from the dataset manager')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    bundle = json.loads(args.export.read_text(encoding='utf-8-sig'))
    if bundle.get('source') != 'v1' or not re.fullmatch(r'v1(?:\.r[0-9]+)?', bundle.get('version', '')):
        raise ValueError('Unsupported dataset export')
    records = {split: [] for split in SPLITS}
    seen_ids = set()
    for row in bundle['rows']:
        if row['id'] in seen_ids or not row['instruction'].strip():
            raise ValueError('Blank instruction or repeated sample ID')
        seen_ids.add(row['id'])
        records[row['split']].append(row)
    validate(records)
    args.output.mkdir(parents=True, exist_ok=False)
    checksums = {}
    for split, rows in records.items():
        content = ''.join(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n' for row in rows).encode('utf-8')
        (args.output / f'{split}.jsonl').write_bytes(content)
        checksums[split] = hashlib.sha256(content).hexdigest()
    write_json(args.output / 'manifest.json', {'version': bundle['version'], 'source': 'v1',
               'kind': 'revision-of-programmatic-synthetic', 'counts': {name: len(rows) for name, rows in records.items()},
               'sha256': checksums, 'testHeldPairs': sum(row['heldPair'] for row in records['test'])})


if __name__ == '__main__':
    main()
