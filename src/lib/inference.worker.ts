import * as ort from 'onnxruntime-web/wasm';
import moduleUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs?url';
import binaryUrl from '../../node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.wasm?url';
import { taskPlatforms, validateMission } from '../../algorithms/planning/mission';
import type { LanguageState } from '../../algorithms/planning/mission';
import type { Mission, TaskId } from '../../simulation/types';

interface Manifest {
  version: string; model: string; length: number; vocab: Record<string, number>;
  fields: (keyof Mission)[]; classes: (string | number | boolean)[][];
  parameters: number; bytes: number;
}
export type InferRequest = { id: number; instruction: string; state: LanguageState; modelBase: string };
export type InferReply = { id: number; mission: Mission; confidence: Record<string, number>; elapsedMs: number; version: string; parameters: number } |
  { id: number; error: string };

ort.env.wasm.numThreads = 1;
ort.env.wasm.proxy = false;
ort.env.wasm.wasmPaths = { mjs: moduleUrl, wasm: binaryUrl };
let initialized: Promise<{ manifest: Manifest; session: ort.InferenceSession }> | null = null;

async function load(base: string) {
  const reply = await fetch(new URL('manifest.json', base));
  if (!reply.ok) throw new Error('模型清单不可用');
  const manifest: Manifest = await reply.json();
  const session = await ort.InferenceSession.create(new URL(manifest.model, base).href, { executionProviders: ['wasm'] });
  return { manifest, session };
}

function encode(input: string, state: LanguageState, manifest: Manifest) {
  const bucket = state.battery < 20 ? 'low' : state.battery < 50 ? 'mid' : 'high';
  const text = `${input.trim()} 状态 电量 ${bucket} 通信 ${state.link} 传感器 ${state.sensor} 风况 ${state.wind}`;
  const list = text.normalize('NFKC').toLowerCase().match(/[a-z]+|\d+|[\u3400-\u9fff]|[^\s]/gu) ?? [];
  const tokens = list.length >= manifest.length ? [...list.slice(0, manifest.length - 25), ...list.slice(-24)] : list;
  const ids = new Int32Array(manifest.length);
  ids[0] = 2;
  tokens.forEach((token, i) => { ids[i + 1] = Object.hasOwn(manifest.vocab, token) ? manifest.vocab[token] : 1; });
  return new ort.Tensor('int32', ids, [1, manifest.length]);
}

self.onmessage = async ({ data }: MessageEvent<InferRequest>) => {
  try {
    initialized ??= load(data.modelBase).catch(err => { initialized = null; throw err; });
    const { manifest, session } = await initialized;
    const start = performance.now();
    const output = await session.run({ input_ids: encode(data.instruction, data.state, manifest) });
    const candidate: Record<string, unknown> = {};
    const confidence: Record<string, number> = {};
    manifest.fields.forEach((field, i) => {
      const raw = Array.from(output[field].data as Float32Array);
      const allowed = manifest.classes[i].map((_, index) => index).filter(index => field !== 'platform' ||
        taskPlatforms(candidate.task as TaskId).includes(String(manifest.classes[i][index])));
      const max = Math.max(...allowed.map(index => raw[index]));
      const best = allowed.find(index => raw[index] === max)!;
      candidate[field] = manifest.classes[i][best];
      confidence[field] = 1 / allowed.reduce((sum, index) => sum + Math.exp(raw[index] - max), 0);
    });
    const reply: InferReply = { id: data.id, mission: validateMission(candidate), confidence, elapsedMs: performance.now() - start,
      version: manifest.version, parameters: manifest.parameters };
    self.postMessage(reply);
  } catch (err) {
    const reply: InferReply = { id: data.id, error: err instanceof Error ? err.message : String(err) };
    self.postMessage(reply);
  }
};
