import { useEffect, useRef } from 'react';
import type { LanguageState, MissionInterpretation } from '../../simulation/types';
import type { InferReply, InferRequest } from './inference.worker';
import { localFile } from './assets';

export function useMissionModel() {
  const worker = useRef<Worker | null>(null);
  const pending = useRef<((error: Error) => void) | null>(null);
  const sequence = useRef(0);

  function cancel() {
    if (!pending.current) return;
    pending.current(new Error('解析已取消'));
    worker.current?.terminate();
    worker.current = null;
  }

  useEffect(() => () => {
    cancel();
    worker.current?.terminate();
    worker.current = null;
  }, []);

  function infer(instruction: string, state: LanguageState): Promise<MissionInterpretation> {
    cancel();
    return new Promise((resolve, reject) => {
      const id = ++sequence.current;
      const process = worker.current ?? new Worker(new URL('./inference.worker.ts', import.meta.url), { type: 'module' });
      worker.current = process;
      const dispose = () => { window.clearTimeout(timer); pending.current = null; };
      const fail = (error: Error) => { dispose(); reject(error); };
      const timer = window.setTimeout(() => { fail(new Error('本地解析超时，可重新发送')); process.terminate(); worker.current = null; }, 30000);
      pending.current = fail;
      process.onerror = () => { fail(new Error('本地模型启动失败')); process.terminate(); worker.current = null; };
      process.onmessage = ({ data }: MessageEvent<InferReply>) => {
        if (data.id !== id) return;
        if ('error' in data) { fail(new Error(data.error)); return; }
        dispose();
        resolve({ instruction, state, proposed: data.mission, elapsedMs: data.elapsedMs, confidence: data.confidence,
          source: { kind: 'model', version: data.version, parameters: data.parameters } });
      };
      const message: InferRequest = { id, instruction, state, modelBase: new URL(localFile('models/'), window.location.href).href };
      process.postMessage(message);
    });
  }
  return { infer, cancel };
}
