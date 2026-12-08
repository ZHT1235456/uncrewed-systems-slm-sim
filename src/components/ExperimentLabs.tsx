import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowRight, ChartNoAxesCombined, Download, FastForward, FlaskConical, Play, RotateCcw, Route } from 'lucide-react';
import { createConfig, getSite, SITES } from '../../simulation/sites';
import type { Controller, Experiment, Planner, RunConfig, TaskId } from '../../simulation/types';
import { download, exportExperiment } from '../lib/catalog';
import type { SimReply, SimRequest } from '../lib/simulation.worker';
import { ObservationTable } from './MissionObservations';
import { ErrorText, Heading, number, percent, Plot, Status } from './ui';

const colors = ['#08756f', '#a35c1e', '#345c9b', '#8a4b79', '#607a28', '#ac534b'];
const controllerName = { feedback: 'PD / 航向反馈', lqr: 'LQR / 线性化反馈' };
const plannerName = { astar: 'A* + 视线平滑', direct: '直连约束基线' };

function sourceLabel(result: Experiment, mode: 'controller' | 'planner' = 'controller') {
  return mode === 'planner' ? plannerName[result.config.planner] : controllerName[result.config.controller];
}

function missionSource(config: RunConfig) {
  return config.interpretation?.source.kind === 'model' ? '小语言模型' : config.interpretation ? '规则基线' : '未记录';
}

function MetricTable({ results, type }: { results: Experiment[]; type: 'controller' | 'planner' }) {
  return <div className="scroller"><table className="data-table"><thead><tr><th>方法</th><th>种子</th><th>状态</th><th>用时 / s</th><th>路径 / m</th>
    <th>RMSE / m</th><th>最大误差 / m</th><th>能耗 / Wh</th><th>约束比例</th><th>规划 / ms</th><th>控制 / ms</th></tr></thead>
    <tbody>{results.map(row => <tr key={row.id}><td>{sourceLabel(row, type)}</td><td>{row.config.seed}</td>
      <td><Status kind={row.state === 'completed' ? 'good' : 'bad'}>{row.state === 'completed' ? '完成' : '终止'}</Status></td>
      <td>{number(row.time, 1)}</td><td>{number(row.metrics.distance, 1)}</td><td>{number(row.metrics.rmse)}</td>
      <td>{number(row.metrics.maxError)}</td><td>{number(row.metrics.energyWh)}</td><td>{percent(row.metrics.constraintRatio)}</td>
      <td>{number(row.metrics.planningMs, 3)}</td><td>{number(row.metrics.controlMs, 4)}</td></tr>)}</tbody></table></div>;
}

export function AlgorithmLab({ base, onRecord }: { base: RunConfig; onRecord: (results: Experiment[]) => void }) {
  const [mode, setMode] = useState<'controller' | 'planner'>('controller');
  const [site, setSite] = useState(base.site);
  const [seed, setSeed] = useState(base.seed);
  const [repetitions, setRepetitions] = useState(3);
  const [gain, setGain] = useState(1);
  const [controller, setController] = useState<Controller>(base.controller);
  const [planner, setPlanner] = useState<Planner>(base.planner);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<Experiment[]>([]);
  const [ranMode, setRanMode] = useState<'controller' | 'planner'>('controller');
  const worker = useRef<Worker>(null);
  useEffect(() => () => worker.current?.terminate(), []);

  function run() {
    setBusy(true);
    setError('');
    const input = site === base.site ? structuredClone(base) : createConfig(site, seed);
    input.controllerGain = gain;
    const configs = Array.from({ length: repetitions }, (_, index) => {
      const common = { ...input, seed: (seed + index) >>> 0, controller, planner };
      return mode === 'controller' ? ([{ ...common, controller: 'feedback' }, { ...common, controller: 'lqr' }] as RunConfig[]) :
        ([{ ...common, planner: 'astar' }, { ...common, planner: 'direct' }] as RunConfig[]);
    }).flat();
    const instance = new Worker(new URL('../lib/simulation.worker.ts', import.meta.url), { type: 'module' });
    worker.current = instance;
    instance.onmessage = ({ data }: MessageEvent<SimReply>) => {
      if (data.type === 'compare') { setResults(data.results); setRanMode(mode); onRecord(data.results); }
      if (data.type === 'error') setError(data.error);
      setBusy(false);
      instance.terminate();
      worker.current = null;
    };
    instance.onerror = () => { setError('对比实验线程启动失败'); setBusy(false); instance.terminate(); };
    const message: SimRequest = { type: 'compare', configs, epoch: 1 };
    instance.postMessage(message);
  }

  const chart = useMemo(() => results.slice(0, 2).flatMap((result, n) => (['uav', 'usv'] as const).flatMap((platform, i) => {
    const records = result.readings.filter(row => row.platform === platform);
    return records.length ? [{ label: `${sourceLabel(result, ranMode)} · ${platform.toUpperCase()}`, color: colors[n * 2 + i], points: records.map(row => ({ x: row.t, y: row.error })) }] : [];
  })), [results, ranMode]);

  return <>
    <Heading title="算法实验室" subtitle="固定种子与场景条件下的规划、控制配对实验" />
    <form className="panel content-panel" onSubmit={event => { event.preventDefault(); run(); }}>
      <header><h2><FlaskConical size={18} />对比配置</h2><span className="mono subtle">Δt 50 ms</span></header>
      <div className="form-grid wide-grid">
        <label>场景<select value={site} onChange={e => setSite(e.target.value as TaskId)}>{SITES.map(scene => <option value={scene.id} key={scene.id}>{scene.name}</option>)}</select></label>
        <label>比较维度<select value={mode} onChange={e => setMode(e.target.value as typeof mode)}><option value="controller">反馈控制 vs LQR</option><option value="planner">A* vs 直连基线</option></select></label>
        <label>起始种子<input type="number" min={0} max={4294967293} value={seed} onChange={e => setSeed(e.target.valueAsNumber)} required /></label>
        <label>种子数<select value={repetitions} onChange={e => setRepetitions(Number(e.target.value))}>{[1, 3, 5].map(n => <option key={n}>{n}</option>)}</select></label>
        <label>控制增益<input type="number" min={0.5} max={1.5} step={0.05} required value={gain} onChange={e => setGain(e.target.valueAsNumber)} /></label>
        {mode === 'controller' ? <label>固定规划器<select value={planner} onChange={e => setPlanner(e.target.value as Planner)}><option value="astar">A* + 视线平滑</option><option value="direct">直连约束基线</option></select></label>
          : <label>固定控制器<select value={controller} onChange={e => setController(e.target.value as Controller)}><option value="feedback">PD / 航向反馈</option><option value="lqr">LQR / 线性化反馈</option></select></label>}
      </div>
      <div className="form-actions"><button className="primary" disabled={busy}><FastForward size={16} />{busy ? '正在计算' : `运行 ${repetitions * 2} 组实验`}</button></div>
    </form>
    <ErrorText>{error}</ErrorText>
    {results.length > 0 && <section className="panel content-panel"><header><h2>对比结果</h2><button className="text-button" onClick={() => download('算法对比.json', JSON.stringify(results, null, 2))}><Download size={15} />导出配对结果</button></header><MetricTable results={results} type={ranMode} /></section>}
    <Plot title="首个种子的跟踪误差" yLabel="误差 / m" series={chart} />
  </>;
}

const detailFields: { label: string; unit: string; field: 'rmse' | 'maxError' | 'finalError' | 'energyWh' | 'distance' | 'controlVariation' | 'planningMs' | 'controlMs' | 'recoverySeconds' | 'minReserve'; digits?: number }[] = [
  { label: '跟踪 RMSE', field: 'rmse', unit: 'm' }, { label: '最大跟踪误差', field: 'maxError', unit: 'm' },
  { label: '终点误差', field: 'finalError', unit: 'm' }, { label: '实际路径', field: 'distance', unit: 'm', digits: 1 },
  { label: '总能耗', field: 'energyWh', unit: 'Wh' }, { label: '最低余量', field: 'minReserve', unit: '%', digits: 1 },
  { label: '控制变化量', field: 'controlVariation', unit: '', digits: 4 }, { label: '平均控制耗时', field: 'controlMs', unit: 'ms', digits: 4 },
  { label: '规划总耗时', field: 'planningMs', unit: 'ms' }, { label: '链路恢复时长', field: 'recoverySeconds', unit: 's', digits: 1 },
];

export function ResultsLab({ results, replay, reproduce }: { results: Experiment[]; replay: (result: Experiment) => void; reproduce: (config: RunConfig) => void }) {
  const [active, setActive] = useState('');
  const [filter, setFilter] = useState('');
  const filtered = results.filter(row => !filter || row.config.site === filter);
  const current = filtered.find(row => row.id === active) ?? filtered[0];
  const interpretation = current?.config.interpretation;
  const [variable, setVariable] = useState<'error' | 'speed' | 'control' | 'battery'>('error');
  const series = useMemo(() => (['uav', 'usv'] as const).flatMap((platform, i) => {
    if (!current) return [];
    const points = current.readings.filter(row => row.platform === platform).map(row => ({ x: row.t, y: row[variable] }));
    return points.length ? [{ label: platform.toUpperCase(), color: colors[i], points }] : [];
  }), [current, variable]);
  return <>
    <Heading title="实验记录" subtitle="查阅任务指令、执行结果与设备轨迹" />
    <section className="panel content-panel"><header><h2><Activity size={17} />实验归档</h2>
      <label className="inline-field">场景<select value={filter} onChange={e => setFilter(e.target.value)}><option value="">全部场景</option>{SITES.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label></header>
      {!filtered.length ? <div className="module-empty"><ChartNoAxesCombined size={28} /><p>运行仿真后，实验与轨迹会自动记录在这里。</p></div> :
        <div className="scroller"><table className="data-table run-table"><thead><tr><th>实验</th><th>任务来源</th><th>种子</th><th>用时 / s</th><th>目标完成</th><th>记录时间</th><th>状态</th></tr></thead>
          <tbody>{filtered.map(row => <tr key={row.id} className={current?.id === row.id ? 'selected-row' : ''}>
            <td><button className="text-button experiment-row" onClick={() => setActive(row.id)}><Route size={14} />{row.config.title}<ArrowRight size={13} /></button></td>
            <td>{missionSource(row.config)}</td><td>{row.config.seed}</td><td>{number(row.time, 1)}</td><td>{row.metrics.completed}/{row.metrics.targets}</td>
            <td>{new Date(row.recordedAt).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })}</td>
            <td><Status kind={row.state === 'completed' ? 'good' : 'bad'}>{row.state === 'completed' ? '完成' : '终止'}</Status></td></tr>)}</tbody></table></div>}
    </section>
    {current && <>
      <section className="panel content-panel"><header><div><h2>{current.config.title}</h2><p>{current.engineVersion ? getSite(current.config.site).method : '既有轨迹记录'} · {sourceLabel(current)} · Seed {current.config.seed}</p></div>
        <div className="heading-actions"><button className="secondary" disabled={!current.readings.length} onClick={() => replay(current)}><Play size={14} />回放</button>
          <button className="secondary" onClick={() => reproduce(current.config)}><RotateCcw size={14} />复现配置</button>
          <button className="text-button" onClick={() => exportExperiment(current, 'csv')}><Download size={14} />CSV</button><button className="text-button" onClick={() => exportExperiment(current, 'json')}>JSON</button></div></header>
        {interpretation && <>
          <blockquote className="run-instruction" aria-label="原始任务指令">{interpretation.instruction}</blockquote>
          <details className="code-disclosure"><summary>任务解析与执行参数</summary>
            <p className="command-help">{missionSource(current.config)} · {interpretation.source.kind === 'model' &&
              <>{interpretation.source.version} · {number(interpretation.source.parameters / 10000, 0)} 万参数 · </>}{number(interpretation.elapsedMs, 1)} ms</p>
            <div className="run-configs"><div><h3>原始解析</h3><pre aria-label="原始解析">{JSON.stringify(interpretation.proposed, null, 2)}</pre></div>
              <div><h3>执行参数</h3><pre aria-label="执行参数">{JSON.stringify(current.config.mission, null, 2)}</pre></div></div>
          </details>
        </>}
        <div className="metric-grid">{detailFields.map(item => <div key={item.field}><span>{item.label}</span><b>{number(current.metrics[item.field], item.digits)} <small>{item.unit}</small></b></div>)}</div>
      </section>
      {current.observations && current.observations.length > 0 && <section className="panel content-panel"><header><h2>场景作业观测</h2>
        <span className="mono subtle">仿真 {current.engineVersion}</span></header><ObservationTable observations={current.observations} /></section>}
      <div className="section-heading"><div><Activity size={17} /><h2>时序分析</h2></div><label className="inline-field">观测量<select value={variable} onChange={e => setVariable(e.target.value as typeof variable)}>
        <option value="error">跟踪误差</option><option value="speed">速度</option><option value="control">控制幅值</option><option value="battery">电量</option></select></label></div>
      <Plot title="设备观测序列" series={series} yLabel={{ error: '误差 / m', speed: '速度 / m/s', control: '控制量', battery: '电量 / %' }[variable]} />
      <section className="panel content-panel"><header><h2>执行日志</h2></header>{current.logs.map((log, i) => <div key={i} className={`event ${log.level}`}><span className="mono">{number(log.t, 2)} s</span><i /><span>{log.text}</span></div>)}</section>
    </>}
  </>;
}
