import { useEffect, useRef, useState } from 'react';
import type { Experiment, RunConfig, Snapshot } from '../../simulation/types';
import type { SimReply, SimRequest } from './simulation.worker';
import { isLandTask } from '../../simulation/land';

export function useSimulation(config: RunConfig, finish: (result: Experiment) => void) {
  const worker = useRef<Worker>(null);
  const epoch = useRef(0);
  const sink = useRef(finish);
  sink.current = finish;
  const configured = useRef(config);
  const [received, setReceived] = useState<{ config: RunConfig; snapshot: Snapshot } | null>(null);
  const [failure, setFailure] = useState<{ config: RunConfig; message: string } | null>(null);
  const [speed, setSpeed] = useState(1);

  useEffect(() => {
    const instance = new Worker(new URL('./simulation.worker.ts', import.meta.url), { type: 'module' });
    worker.current = instance;
    instance.onmessage = ({ data }: MessageEvent<SimReply>) => {
      if (data.epoch !== epoch.current) return;
      if (data.type === 'snapshot') {
        setReceived({ config: configured.current, snapshot: data.snapshot });
        if (data.result) sink.current(data.result);
      }
      if (data.type === 'error') setFailure({ config: configured.current, message: data.error });
    };
    instance.onerror = () => setFailure({ config: configured.current, message: '无法启动仿真计算线程' });
    return () => { instance.terminate(); worker.current = null; };
  }, []);

  function send(message: SimRequest) { worker.current?.postMessage(message); }
  function reset() {
    setFailure(null);
    const domainChanged = isLandTask(configured.current.site) !== isLandTask(config.site);
    const nextSpeed = domainChanged ? 1 : speed;
    configured.current = config;
    setReceived(null);
    send({ type: 'reset', config, epoch: ++epoch.current });
    setSpeed(nextSpeed);
    send({ type: 'speed', speed: nextSpeed, epoch: epoch.current });
  }
  useEffect(() => { reset(); }, [config]);

  return { snapshot: received?.config === config ? received.snapshot : null, error: failure?.config === config ? failure.message : '', speed, reset,
    act: (type: 'play' | 'pause' | 'finish') => send({ type, epoch: epoch.current }),
    changeSpeed: (index: number) => { setSpeed(index); send({ type: 'speed', speed: index, epoch: epoch.current }); } };
}
