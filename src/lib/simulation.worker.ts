import { createEngine, runExperiment } from '../../simulation/engine';
import { STEP } from '../../simulation/sites';
import type { Experiment, RunConfig, Snapshot } from '../../simulation/types';

export type SimRequest = { type: 'reset'; config: RunConfig; epoch: number } |
  { type: 'play' | 'pause' | 'finish'; epoch: number } | { type: 'speed'; speed: number; epoch: number } |
  { type: 'compare'; configs: RunConfig[]; epoch: number };
export type SimReply = { type: 'snapshot'; snapshot: Snapshot; epoch: number; result?: Experiment } |
  { type: 'compare'; results: Experiment[]; epoch: number } | { type: 'error'; error: string; epoch: number };

let engine: ReturnType<typeof createEngine> | null = null;
let epoch = 0;
let speed = 1;
let previous = performance.now();
let elapsed = 0;
let lastPublish = 0;
let resultSent = false;

function publish() {
  if (!engine) return;
  const result = resultSent ? undefined : engine.result() ?? undefined;
  resultSent ||= Boolean(result);
  const reply: SimReply = { type: 'snapshot', snapshot: engine.snapshot(), epoch, result };
  self.postMessage(reply);
}

self.onmessage = ({ data }: MessageEvent<SimRequest>) => {
  try {
    if (data.type === 'compare') {
      const result: SimReply = { type: 'compare', results: data.configs.map(runExperiment), epoch: data.epoch };
      self.postMessage(result);
      return;
    }
    if (data.type === 'reset') {
      epoch = data.epoch;
      engine = null;
      engine = createEngine(data.config);
      elapsed = 0;
      resultSent = false;
      publish();
      return;
    }
    if (!engine || epoch !== data.epoch) return;
    if (data.type === 'speed') speed = data.speed;
    if (data.type === 'play') { previous = performance.now(); engine.start(); }
    if (data.type === 'pause') engine.pause();
    if (data.type === 'finish') {
      engine.start();
      while (engine.status === 'running') engine.tick();
    }
    publish();
  } catch (err) {
    const reply: SimReply = { type: 'error', error: err instanceof Error ? err.message : String(err), epoch: data.epoch };
    self.postMessage(reply);
  }
};

setInterval(() => {
  const now = performance.now();
  const delta = Math.min(0.14, (now - previous) / 1000);
  previous = now;
  if (engine?.status !== 'running') return;
  elapsed += delta * speed;
  while (elapsed >= STEP && engine.status === 'running') {
    engine.tick();
    elapsed -= STEP;
  }
  if (engine.status !== 'running' || now - lastPublish >= 100) {
    publish();
    lastPublish = now;
  }
}, 30);
