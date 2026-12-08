import { invoke, isTauri } from '@tauri-apps/api/core';
import { Activity, ArrowDownToLine, Box, CircuitBoard, Mountain, PawPrint, Play, Square, Trees } from 'lucide-react';
import { useEffect, useState } from 'react';
import { download } from '../lib/catalog';
import { asset, localFile } from '../lib/assets';

type Profile = 'forest' | 'pasture';
type TrainingStatus = 'idle' | 'running' | 'stopping' | 'completed' | 'failed' | 'cancelled' | 'interrupted';
interface Progress { round: number; total: number; scores: number[]; rollouts: number; seconds: number }
interface Evaluation { runs: { seed: number }[]; handedOff: number; errorCm: number; tiltRms: number }
interface Policy { robot: string; physics: string; payloadKg: number; shiftMeters: number; progress: Progress; baseline: Evaluation; trained: Evaluation }
interface TrainingView {
  key: string;
  status: TrainingStatus;
  log: string;
  directory: string | null;
  progress: Progress | null;
  report: Policy | null;
}

const profiles = { forest: { name: '林地碎石坡', icon: Trees }, pasture: { name: '牧场草丘', icon: Mountain } };
const statusNames: Record<TrainingStatus, string> = {
  idle: '待训练', running: '训练中', stopping: '正在停止', completed: '训练完成', failed: '训练失败', cancelled: '已停止', interrupted: '已中断',
};

export function RobotTraining() {
  const [backend, setBackend] = useState<'b2' | 'supermimic'>('b2');
  const [profile, setProfile] = useState<Profile>('forest');
  const [checkout, setCheckout] = useState('');
  const [motion, setMotion] = useState('');
  const [iterations, setIterations] = useState(1000);
  const [gpu, setGpu] = useState(0);
  const [view, setView] = useState<TrainingView>();
  const [evidence, setEvidence] = useState<{ profile: Profile; report: Policy }>();
  const [waiting, setWaiting] = useState(false);
  const [error, setError] = useState('');
  const key = backend === 'b2' ? profile : 'supermimic';
  const native = isTauri();
  const current = view?.key === key ? view : undefined;
  const status = current?.status ?? 'idle';
  const running = status === 'running' || status === 'stopping';
  const result = current?.report ?? (evidence?.profile === profile ? evidence.report : undefined);
  const progress = current?.progress ?? (!running ? result?.progress : undefined);

  useEffect(() => {
    if (!native) return;
    let disposed = false;
    async function refresh() {
      try {
        const data = await invoke<TrainingView>('labor_status', { key });
        if (!disposed) setView(data);
      } catch (err) { if (!disposed) setError(String(err)); }
    }
    void refresh();
    const timer = window.setInterval(() => void refresh(), 700);
    return () => { disposed = true; window.clearInterval(timer); };
  }, [key, native]);

  useEffect(() => {
    const request = new AbortController();
    fetch(localFile(`reports/labor-${profile}.json`), { signal: request.signal })
      .then(reply => reply.ok ? reply.json() : Promise.reject())
      .then((report: Policy) => setEvidence({ profile, report }))
      .catch(() => undefined);
    return () => request.abort();
  }, [profile]);

  function pick(next: 'b2' | 'supermimic') { setBackend(next); setError(''); }
  async function change(action: 'start' | 'stop') {
    setWaiting(true);
    setError('');
    try {
      if (action === 'stop') await invoke('stop_robot_training', { key });
      else if (backend === 'b2') await invoke('start_b2_labor', { profile });
      else await invoke('start_supermimic', { checkout: checkout.trim(), motion: motion.trim(), iterations, gpu });
      setView(await invoke<TrainingView>('labor_status', { key }));
    } catch (err) { setError(String(err)); }
    finally { setWaiting(false); }
  }

  return <div className="training-main">
    <aside className="training-runners" aria-label="训练方法">
      <h1>机器人训练</h1>
      <button className="training-method" aria-pressed={backend === 'b2'} onClick={() => pick('b2')}>
        <span><PawPrint size={20} /></span><b>B2 四足训练<small>坡地负重交接</small></b>
      </button>
      <button className="training-method" aria-pressed={backend === 'supermimic'} onClick={() => pick('supermimic')}>
        <span><CircuitBoard size={20} /></span><b>SuperMimic<small>G1 全身动作模仿</small></b>
      </button>
      {backend === 'b2' && <img className="training-photo" src={asset('scenarios/b2-work.webp')} alt="B2 四足机器人在山地林场" />}
    </aside>
    <section className="training-work" aria-label={backend === 'b2' ? '四足负重训练' : 'SuperMimic 动作训练'}>
      <header><div><h2>{backend === 'b2' ? '负重交接与稳姿' : 'G1 参考动作跟踪'}</h2>
        <p>{backend === 'b2' ? 'MuJoCo 刚体接触 · 5 kg 负载 · 下蹲、抗扰和复位' : 'SuperMimic GenCoord · 本机 NVIDIA CUDA'}</p></div>
        <span className="train-status" data-status={status}><i />{statusNames[status]}</span>
      </header>
      {backend === 'b2' ? <div className="training-profiles" role="group" aria-label="训练地表">
        {(Object.keys(profiles) as Profile[]).map(id => {
          const { icon: Icon, name } = profiles[id];
          return <button key={id} aria-pressed={profile === id} onClick={() => { setProfile(id); setError(''); }}><Icon size={17} />{name}</button>;
        })}
      </div> : <div className="super-inputs">
        <label>SuperMimic 源码目录<input value={checkout} onChange={event => setCheckout(event.target.value)} disabled={running} spellCheck={false} /></label>
        <label>G1 参考动作文件 <small>.npz</small><input value={motion} onChange={event => setMotion(event.target.value)} disabled={running} spellCheck={false} /></label>
        <label>迭代次数<input type="number" min={100} max={100000} value={iterations} onChange={event => setIterations(event.target.valueAsNumber)} disabled={running} /></label>
        <label>GPU 编号<input type="number" min={0} max={31} value={gpu} onChange={event => setGpu(event.target.valueAsNumber)} disabled={running} /></label>
      </div>}
      <div className="training-actions">
        {running
          ? <button className="base-primary" disabled={waiting || status === 'stopping'} onClick={() => void change('stop')}><Square size={15} />停止训练</button>
          : <button className="base-primary" disabled={!native || waiting || (backend === 'supermimic' &&
            (!checkout.trim() || !motion.trim() || !Number.isInteger(iterations) || iterations < 100 || iterations > 100000 ||
             !Number.isInteger(gpu) || gpu < 0 || gpu > 31))} onClick={() => void change('start')}><Play size={16} />开始训练</button>}
        {!native && <small>使用桌面版运行训练</small>}
        {backend === 'b2' && result && <button className="base-link" onClick={() => download(`B2-${profile}-policy.json`, JSON.stringify(result, null, 2))}>
          <ArrowDownToLine size={16} />导出策略</button>}
      </div>
      {error && <p className="train-error" role="alert">{error}</p>}
      {backend === 'b2' && progress && <div className="train-progress" aria-label="训练进度">
        <span><Activity size={16} />{progress.round} / {progress.total} 轮</span>
        <progress max={progress.total} value={progress.round} /><small>{progress.rollouts} 次物理推演</small>
      </div>}
      {backend === 'b2' && result && <div className="train-evaluation">
        <h3><Box size={16} />{current?.report ? '本次策略评估' : '随软件提供的策略评估'}<small>独立地形种子</small></h3>
        <dl>
          <div><dt>稳姿交接</dt><dd>{result.baseline.handedOff} → <b>{result.trained.handedOff} / {result.trained.runs.length}</b></dd></div>
          <div><dt>机身跟踪误差</dt><dd>{result.baseline.errorCm} → <b>{result.trained.errorCm} cm</b></dd></div>
          <div><dt>姿态偏角 RMS</dt><dd>{result.baseline.tiltRms} → <b>{result.trained.tiltRms}°</b></dd></div>
        </dl>
      </div>}
      {(backend === 'supermimic' || status === 'failed' || (running && !progress)) && <div className="train-console">
        {current?.log ? <pre aria-label="训练日志">{current.log.split('\n').slice(-18).join('\n')}</pre>
          : backend === 'supermimic' ? <p>加载已配置环境的 SuperMimic 源码与 G1 参考动作后运行。</p> : <p>正在加载 MuJoCo 训练环境…</p>}
        {current?.directory && <small title={current.directory}>{current.directory}</small>}
      </div>}
    </section>
  </div>;
}
