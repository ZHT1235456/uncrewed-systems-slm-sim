"""Loopback-only controller for independently reproducible training runs."""

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from urllib.parse import urlparse

from ml.data_engine import ROOT

ORIGINS = {'http://127.0.0.1:1420', 'http://localhost:1420', 'http://tauri.localhost',
           'https://tauri.localhost', 'tauri://localhost'}
NAME = re.compile(r'[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}\Z')
RUNS = ROOT / 'ml/runs'


def load(path, default):
    try:
        return json.loads(path.read_text(encoding='utf-8'))
    except (OSError, ValueError):
        return default


def metrics(path):
    try:
        result = {}
        for line in path.read_text(encoding='utf-8').splitlines():
            try:
                row = json.loads(line)
                result[row['step']] = row
            except (ValueError, KeyError):
                continue
        return list(result.values())[-1200:]
    except OSError:
        return []


class Trainer:
    def __init__(self, data, device):
        self.data = data
        self.device = device
        self.child = None
        self.active = None

    def status(self, chosen=None):
        if self.child and self.child.poll() is not None:
            self.child = None
        runs = []
        for directory in RUNS.glob('*'):
            if directory.is_dir():
                meta = load(directory / 'run.json', {})
                if meta:
                    runs.append({'id': directory.name, 'model': meta, 'state': load(directory / 'state.json', {}).get('status', 'interrupted')})
        runs.sort(key=lambda run: run['id'])
        chosen = chosen or self.active or (runs[-1]['id'] if runs else None)
        path = RUNS / chosen if chosen else None
        active = bool(self.child and self.active == chosen)
        state = load(path / 'state.json', {}) if path else {}
        if active:
            state['status'] = 'pausing' if (path / 'pause.flag').exists() else 'running'
        tail = ''
        if path and (path / 'service.log').is_file():
            with (path / 'service.log').open('rb') as handle:
                handle.seek(max(0, (path / 'service.log').stat().st_size - 2300))
                tail = handle.read().decode('utf-8', errors='replace')
        gpu = []
        if executable := shutil.which('nvidia-smi'):
            try:
                query = subprocess.run([executable, '--query-gpu=name,memory.total,memory.used,utilization.gpu', '--format=csv,noheader,nounits'],
                                       capture_output=True, text=True, timeout=2, check=True)
                for line in query.stdout.splitlines():
                    name, total, used, percent = [value.strip() for value in line.split(',')]
                    gpu.append(dict(name=name, total=int(total), used=int(used), utilization=int(percent)))
            except (ValueError, OSError, subprocess.SubprocessError):
                pass
        return {'connected': True, 'logicalCpus': os.cpu_count(), 'gpu': gpu, 'active': self.active if self.child else None,
                'selected': chosen, 'status': state.get('status', 'idle'), 'runs': runs, 'log': tail,
                'model': load(path / 'run.json', {}) if path else {}, 'metrics': metrics(path / 'metrics.jsonl') if path else []}

    def execute(self, data):
        name = data.get('run', '')
        if not isinstance(name, str) or not NAME.fullmatch(name):
            raise ValueError('运行名称使用 1–48 个英文字母、数字、横线或下划线')
        path = RUNS / name
        if data['action'] == 'pause':
            if not self.child or self.child.poll() is not None or self.active != name:
                raise ValueError('没有可暂停的运行')
            (path / 'pause.flag').touch()
            return
        if self.child and self.child.poll() is None:
            raise ValueError('当前已有训练在运行')
        resume = data['action'] == 'resume'
        saved = (path / 'last.pt').is_file()
        if saved != resume:
            raise ValueError('续训需要已有检查点，新训练需要未使用的运行名称')
        steps = data.get('steps', 160)
        seed = data.get('seed', 42)
        batch = data.get('batch', 16)
        threads = data.get('threads', 4)
        if type(steps) is not int or not 1 <= steps <= 10000 or type(seed) is not int or not 0 <= seed < 2**32 or \
           type(threads) is not int or not 1 <= threads <= (os.cpu_count() or 1) or type(batch) is not int or not 4 <= batch <= 64:
            raise ValueError('训练步数、种子、批大小或线程数超出范围')
        if resume:
            previous = load(path / 'run.json', {})
            completed = max((row['step'] for row in metrics(path / 'metrics.jsonl') if 'valLoss' in row), default=0)
            if steps <= completed:
                raise ValueError(f'目标步数须大于已有检查点 {completed}')
            batch = previous.get('batch', batch)
        path.mkdir(parents=True, exist_ok=True)
        (path / 'state.json').unlink(missing_ok=True)
        (path / 'pause.flag').unlink(missing_ok=True)
        command = [sys.executable, '-X', 'utf8', '-m', 'ml.train', '--run', str(path), '--data', str(self.data),
                   '--steps', str(steps), '--batch', str(batch), '--seed', str(seed), '--threads', str(threads), '--device', self.device]
        if resume:
            command.append('--resume')
        with (path / 'service.log').open('ab') as output:
            self.child = subprocess.Popen(command, cwd=ROOT, stdout=output, stderr=subprocess.STDOUT,
                                          creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
        self.active = name


class Request(BaseHTTPRequestHandler):
    def origin(self):
        return self.headers.get('Origin')

    def send_json(self, code, value=None):
        payload = json.dumps(value, ensure_ascii=False).encode('utf-8') if value is not None else b''
        self.send_response(code)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(payload)))
        if self.origin() in ORIGINS:
            self.send_header('Access-Control-Allow-Origin', self.origin())
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Vary', 'Origin')
        self.end_headers()
        if payload:
            self.wfile.write(payload)

    def do_OPTIONS(self):
        self.send_json(204 if self.origin() in ORIGINS else 403)

    def do_GET(self):
        if self.origin() is not None and self.origin() not in ORIGINS:
            self.send_json(403, {'error': 'Origin refused'})
            return
        path = urlparse(self.path).path
        name = path.removeprefix('/runs/') if path.startswith('/runs/') else None
        if path == '/status' or (name and NAME.fullmatch(name)):
            self.send_json(200, self.server.trainer.status(name))
        else:
            self.send_json(404, {'error': 'Endpoint unavailable'})

    def do_POST(self):
        if self.origin() not in ORIGINS or self.headers.get_content_type() != 'application/json':
            self.send_json(403, {'error': 'Origin or content type refused'})
            return
        try:
            length = int(self.headers.get('Content-Length', 0))
            if self.path != '/action' or not 1 <= length <= 4096:
                raise ValueError('无效请求')
            data = json.loads(self.rfile.read(length))
            if not isinstance(data, dict) or data.get('action') not in ('start', 'pause', 'resume'):
                raise ValueError('训练操作无效')
            self.server.trainer.execute(data)
            self.send_json(200, {'ok': True})
        except (OSError, ValueError) as error:
            self.send_json(400, {'error': str(error)})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', type=Path, default=ROOT / 'ml/data/v4')
    parser.add_argument('--device', choices=['cpu', 'auto', 'cuda'], default='cpu')
    args = parser.parse_args()
    if not (args.data / 'manifest.json').is_file():
        raise SystemExit('请先运行 python -m ml.data_engine')
    server = HTTPServer(('127.0.0.1', 8765), Request)
    server.trainer = Trainer(args.data.resolve(), args.device)
    print('Training service listening on http://127.0.0.1:8765', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        if server.trainer.child and server.trainer.child.poll() is None:
            (RUNS / server.trainer.active / 'pause.flag').touch()
            server.trainer.child.wait()
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
