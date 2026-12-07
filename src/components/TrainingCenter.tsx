import { useEffect, useState } from 'react';
import { Box, Cpu, Pause, Play, RefreshCw, Terminal } from 'lucide-react';
import { localFile } from '../lib/assets';
import { ErrorText, Heading, number, percent, Plot, Status } from './ui';

type Metric = { step: number; loss: number; lr: number; examplesPerSec: number; tokensPerSec: number; cudaPeakMiB: number | null; valLoss?: number; valExact?: number };
type Model = { device?: string; deviceName?: string; precision?: string; parameters?: number; weightBytes?: number; targetSteps?: number; dataset?: string; run?: string };
type Score = { n: number; exact: number; valid: number; heldExact: number; medianMs: number; fields: Record<string, number> };
export type ServerProbe = { host: string; capturedAt: string; cpu: string; memoryGiB: number; gpu: { name: string; count: number; memoryMiB?: number }; monitoring: string; note: string };
type TrainingResponse = { active: string | null; selected: string | null; status: string; runs: { id: string; state: string; model: Model }[]; log: string;
  metrics: Metric[]; model: Model; logicalCpus: number; gpu: { name: string; total: number; used: number; utilization: number }[] };
const endpoint = 'http://127.0.0.1:8765';
const statusLabels: Record<string, string> = { completed: '完成', running: '训练中', pausing: '正在保存检查点', paused: '已暂停', interrupted: '中断', idle: '空闲' };

export function TrainingCenter() {
  const [stored, setStored] = useState<{ model: Model; metrics: Metric[] }>({ model: {}, metrics: [] });
  const [score, setScore] = useState<{ baselines: Record<string, Score>; step: number } | null>(null);
  const [probe, setProbe] = useState<ServerProbe | null>(null);
  const [live, setLive] = useState<TrainingResponse | null>(null);
  const [version, setVersion] = useState<{ bytes: number; evaluation: Score } | null>(null);
  const [selection, setSelection] = useState('');
  const [run, setRun] = useState('mission-encoder-exp');
  const [steps, setSteps] = useState(360);
  const [batch, setBatch] = useState(16);
  const [threads, setThreads] = useState(4);
  const [seed, setSeed] = useState(42);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [ping, setPing] = useState(0);

  useEffect(() => {
    const stop = new AbortController();
    const read = async (name: string) => {
      const res = await fetch(localFile(name), { signal: stop.signal });
      if (!res.ok) throw new Error('报告未生成');
      return res.json();
    };
    read('reports/training.json').then(setStored).catch(() => undefined);
    read('reports/model-evaluation.json').then(setScore).catch(() => undefined);
    read('reports/server.json').then(setProbe).catch(() => undefined);
    read('models/manifest.json').then(setVersion).catch(() => undefined);
    return () => stop.abort();
  }, []);

  useEffect(() => {
    let stopped = false;
    let refresh: number;
    const stop = new AbortController();
    async function poll() {
      try {
        const response = await fetch(`${endpoint}${selection ? `/runs/${encodeURIComponent(selection)}` : '/status'}`, {
          signal: AbortSignal.any([stop.signal, AbortSignal.timeout(3200)]), cache: 'no-store',
        });
        if (!response.ok) throw new Error('服务未响应');
        const value = await response.json();
        if (!stopped) setLive(value);
      } catch { if (!stopped) setLive(null); }
      if (!stopped) refresh = window.setTimeout(poll, 3200);
    }
    void poll();
    return () => { stopped = true; stop.abort(); window.clearTimeout(refresh); };
  }, [selection, ping]);

  async function action(actionName: 'start' | 'pause' | 'resume') {
    setPending(true);
    setError('');
    const id = actionName === 'pause' ? live?.active : run.trim();
    try {
      const reply = await fetch(`${endpoint}/action`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: actionName, run: id, steps, batch, threads, seed }), signal: AbortSignal.timeout(5000) });
      const data = await reply.json();
      if (!reply.ok) throw new Error(data.error || '训练请求失败');
      setSelection(id ?? '');
      setPing(value => value + 1);
    } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
    finally { setPending(false); }
  }

  const model = live?.model.parameters ? live.model : stored.model;
  const rows = live?.model.parameters ? live.metrics : stored.metrics;
  const last = rows.at(-1);
  const status = live?.status ?? (stored.metrics.length ? 'completed' : 'idle');
  const chosen = live?.selected || '';
  const checks: { id: string; label: string }[] = [{ id: 'encoder', label: '微型 Transformer' }, { id: 'lexical', label: '词袋线性模型' }, { id: 'rules', label: '确定性规则' }];

  return <>
    <Heading title="模型训练中心" subtitle="训练配置、实际运行曲线与模型评估" actions={<button className="secondary" onClick={() => setPing(value => value + 1)}><RefreshCw size={15} />刷新连接</button>} />
    <div className="training-grid">
      <section className="panel content-panel"><header><h2><Cpu size={18} />实验资源</h2><Status kind={live ? 'good' : 'quiet'}>{live ? '本地训练服务在线' : '本地训练服务未连接'}</Status></header>
        {!live && <p className="notice">运行 <code>python -m ml.service</code> 后，可以启动、暂停与恢复训练。</p>}
        <div className="env-lines"><div><span>当前运行设备</span><b>{model.deviceName ?? '—'}</b></div><div><span>本地逻辑 CPU</span><b>{live?.logicalCpus ?? '—'}</b></div>
          <div><span>本地 GPU</span><b>{live ? live.gpu.length ? `${live.gpu.length} 张` : '无可读取监控数据' : '—'}</b></div></div>
        {live?.gpu.map((gpu, i) => <div className="notice" key={i}>{gpu.name} · 显存 {gpu.used} / {gpu.total} MiB · {gpu.utilization}%</div>)}
        {probe && <div className="remote-probe"><h3>实验室服务器快照 <span className="mono">{probe.host}</span></h3>
          <p>{probe.cpu} · {probe.memoryGiB} GiB</p><p>{probe.gpu.count} × {probe.gpu.name} {probe.gpu.memoryMiB ? ` · ${probe.gpu.memoryMiB} MiB / 卡` : ''}</p>
          <p>{probe.note}</p><small>采集时间 {new Date(probe.capturedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}</small>
        </div>}
      </section>
      <form className="panel content-panel" onSubmit={event => { event.preventDefault(); void action('start'); }}>
        <header><h2><Terminal size={18} />训练配置</h2><Status kind={status === 'running' ? 'good' : 'quiet'}>{statusLabels[status] ?? status}</Status></header>
        <label>运行名称<input value={run} pattern="[A-Za-z0-9][A-Za-z0-9_-]{0,47}" onChange={e => setRun(e.target.value)} required /></label>
        <div className="form-grid"><label>目标步数<input type="number" min={1} max={10000} required value={steps} onChange={e => setSteps(e.target.valueAsNumber)} /></label>
          <label>批大小<input type="number" min={4} max={64} required value={batch} onChange={e => setBatch(e.target.valueAsNumber)} /></label>
          <label>CPU 线程<input type="number" min={1} max={live?.logicalCpus ?? 8} required value={threads} onChange={e => setThreads(e.target.valueAsNumber)} /></label>
          <label>随机种子<input type="number" min={0} max={4294967295} required value={seed} onChange={e => setSeed(e.target.valueAsNumber)} /></label></div>
        <div className="form-actions"><button className="secondary" type="button" disabled={!live?.active || pending} onClick={() => void action('pause')}><Pause size={15} />暂停</button>
          <button className="secondary" type="button" disabled={!live || Boolean(live.active) || pending} onClick={() => void action('resume')}><Play size={14} />续训</button>
          <button className="primary" disabled={!live || Boolean(live.active) || pending}><Play size={14} />启动训练</button></div>
        <ErrorText>{error}</ErrorText>
      </form>
    </div>
    <section className="panel content-panel"><header><h2><Box size={17} />{live?.model.parameters ? '实时训练记录' : '归档训练记录'}</h2>
      {live?.runs.length ? <label className="inline-field">运行<select value={chosen} onChange={e => { setSelection(e.target.value); setRun(e.target.value); }}>
        {live.runs.map(row => <option key={row.id} value={row.id}>{row.id}</option>)}{chosen && !live.runs.some(row => row.id === chosen) && <option value={chosen}>{chosen}</option>}
      </select></label> : <span className="mono subtle">{model.run ?? '·'}</span>}</header>
      <div className="metric-grid"><div><span>训练步</span><b>{last?.step ?? '—'} <small>/ {model.targetSteps ?? '—'}</small></b></div>
        <div><span>训练 Loss</span><b>{number(last?.loss, 4)}</b></div><div><span>吞吐量</span><b>{number(last?.tokensPerSec, 0)} <small>tok/s</small></b></div>
        <div><span>参数规模</span><b>{number(model.parameters ? model.parameters / 1e6 : null, 3)} <small>M</small></b></div>
        <div><span>训练显存峰值</span><b>{number(last?.cudaPeakMiB, 0)} <small>MiB</small></b></div>
        <div><span>INT8 模型</span><b>{number(version ? version.bytes / 2 ** 20 : null, 2)} <small>MiB</small></b></div></div>
    </section>
    <Plot title="训练与验证损失" xLabel="优化步" yLabel="交叉熵" series={[
      { label: '训练', color: '#08756f', points: rows.map(row => ({ x: row.step, y: row.loss })) },
      { label: '验证', color: '#a35c1e', points: rows.filter(row => row.valLoss !== undefined).map(row => ({ x: row.step, y: row.valLoss! })) },
    ]} />
    {score && <section className="panel content-panel"><header><h2>模型与基线</h2><span className="mono subtle">测试集 · {score.baselines.encoder.n} 条</span></header>
      <div className="scroller"><table className="data-table"><thead><tr><th>方法</th><th>整条任务准确率</th><th>任务识别</th><th>目标数</th><th>结构有效率</th><th>未见组合</th><th>中位推理 / ms</th></tr></thead><tbody>
        {checks.map(({ id, label }) => { const s = score.baselines[id]; return <tr key={id}><td>{label}</td><td>{percent(s.exact)}</td><td>{percent(s.fields.task)}</td><td>{percent(s.fields.count)}</td>
          <td>{percent(s.valid)}</td><td>{percent(s.heldExact)}</td><td>{number(s.medianMs, 3)}</td></tr>; })}
        {version && <tr><td>INT8 导出模型</td><td>{percent(version.evaluation.exact)}</td><td>{percent(version.evaluation.fields.task)}</td><td>{percent(version.evaluation.fields.count)}</td>
          <td>{percent(version.evaluation.valid)}</td><td>{percent(version.evaluation.heldExact)}</td><td>—</td></tr>}
      </tbody></table></div>
    </section>}
    {live?.log && <section className="panel content-panel"><header><h2>训练日志</h2><span>{chosen}</span></header><pre className="training-log">{live.log}</pre></section>}
  </>;
}
