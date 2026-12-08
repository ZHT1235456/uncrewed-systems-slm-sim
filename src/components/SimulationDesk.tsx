import { useEffect, useMemo, useState } from 'react';
import { Anchor, AudioWaveform, BatteryMedium, ChevronDown, ChevronRight, CircleStop, Clock3, Compass, Crosshair, Gauge, Map, MapPin, Pause, Play, RotateCcw, Settings2, SkipForward, Wind, Waves, Zap } from 'lucide-react';
import { validateConfig } from '../../algorithms/planning/mission';
import { Engine } from '../../simulation/engine';
import { createConfig, getSite, SITES } from '../../simulation/sites';
import type { Environment, Experiment, Mission, MissionInterpretation, Platform, Point, RunConfig, RunState, Snapshot } from '../../simulation/types';
import { asset } from '../lib/assets';
import { useSimulation } from '../lib/useSimulation';
import { Viewport } from '../scene/Viewport';
import { MissionComposer } from './MissionComposer';
import { clockText, ErrorText, Heading, Modal, number, percent, Status } from './ui';

const statusNames: Record<RunState, string> = { ready: '待运行', running: '执行中', paused: '已暂停', completed: '已完成', failed: '已终止' };
const statusColors = { ready: 'quiet', running: 'good', paused: 'amber', completed: 'good', failed: 'bad' } as const;
const phases = { transit: '航行', observe: '观测', hold: '保持', return: '返程', complete: '完成', abort: '终止' };

export function ScenarioBrowser({ onClose, onSelect, current }: { onClose: () => void; onSelect: (config: RunConfig) => void; current: string }) {
  return <Modal title="场景库" onClose={onClose} wide><div className="scene-library">
    {SITES.map(site => <button className={`site-tile${current === site.id ? ' active' : ''}`} key={site.id} onClick={() => { onSelect(createConfig(site.id)); onClose(); }}>
      <img src={asset(`scenarios/${site.id}.webp`)} alt="" /><div><span className="mono">{site.code} · {site.category}</span><strong>{site.name}</strong><small>{site.method}</small></div><ChevronRight size={16} />
    </button>)}
  </div></Modal>;
}

function SceneEditor({ config, onSave, onMark, marking, added, clearMark, disabled }: { config: RunConfig; onSave: (config: RunConfig) => void;
  onMark: () => void; marking: boolean; added: Point | null; clearMark: () => void; disabled: boolean }) {
  const [draft, setDraft] = useState(config);
  const [coordinates, setCoordinates] = useState(config.customTargets?.map(p => `${p.x},${-p.z}`).join('\n') ?? '');
  const [error, setError] = useState('');
  useEffect(() => {
    setDraft(config);
    setCoordinates(config.customTargets?.map(p => `${p.x},${-p.z}`).join('\n') ?? '');
  }, [config]);
  useEffect(() => {
    if (!added) return;
    setCoordinates(old => `${old.trim()}${old.trim() ? '\n' : ''}${added.x},${-added.z}`);
    clearMark();
  }, [added, clearMark]);
  const changeEnv = <K extends keyof Environment>(key: K, value: Environment[K]) => setDraft(old => ({ ...old, environment: { ...old.environment, [key]: value } }));
  const fields: { key: 'wind' | 'wave' | 'current' | 'direction' | 'light' | 'noise'; label: string; min: number; max: number; step: number }[] = [
    { key: 'wind', label: '风速 (m/s)', min: 0, max: 18, step: 0.1 }, { key: 'wave', label: '波高 (m)', min: 0, max: 1.5, step: 0.01 },
    { key: 'current', label: '表流 (m/s)', min: 0, max: 1.5, step: 0.01 }, { key: 'direction', label: '流向 (°)', min: 0, max: 359, step: 1 },
    { key: 'light', label: '光照', min: 0.2, max: 1, step: 0.01 }, { key: 'noise', label: '测量噪声 (m)', min: 0, max: 3, step: 0.01 },
  ];
  return <form className="scene-editor" onSubmit={event => {
    event.preventDefault();
    try {
      const points = coordinates.trim() ? coordinates.trim().split(/\r?\n/).map(line => {
        const pair = line.split(/[,，]/).map(piece => piece.trim());
        if (pair.length !== 2 || pair.some(v => !v || !Number.isFinite(Number(v)))) throw new Error('每行输入一组东、北坐标，例如 20,10');
        return { x: Number(pair[0]), z: -Number(pair[1]) };
      }) : undefined;
      const next = { ...draft, title: draft.title.trim(), customTargets: points, mission: { ...draft.mission, count: points?.length ?? draft.mission.count } };
      validateConfig(next);
      onSave(next);
      setError('');
    } catch (err) { setError(String(err instanceof Error ? err.message : err)); }
  }}>
    <label>场景名称<input value={draft.title} maxLength={72} required onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
    <div className="form-grid"><label>随机种子<input type="number" min="0" max="4294967295" value={draft.seed} required onChange={event => setDraft({ ...draft, seed: event.target.valueAsNumber })} /></label>
      <label>目标数<input type="number" min="1" max="6" value={draft.mission.count} required onChange={event => setDraft({ ...draft, mission: { ...draft.mission, count: event.target.valueAsNumber } })} /></label>
      {fields.map(field => <label key={field.key}>{field.label}<input type="number" min={field.min} max={field.max} step={field.step} required value={draft.environment[field.key]}
        onChange={event => changeEnv(field.key, event.target.valueAsNumber)} /></label>)}
      <label>天气<select value={draft.environment.weather} onChange={event => changeEnv('weather', event.target.value as Environment['weather'])}><option value="clear">晴</option><option value="fog">雾</option><option value="rain">雨</option></select></label>
      <label>通信<select value={draft.environment.communication} onChange={event => changeEnv('communication', event.target.value as Environment['communication'])}><option value="ok">正常</option><option value="intermittent">短时失联</option><option value="lost">持续失联</option></select></label>
    </div>
    <label>自定义航点 E,N / m<textarea value={coordinates} onChange={event => setCoordinates(event.target.value)} rows={3} placeholder="每行一组，例如 20,10" /></label>
    <div className="form-actions"><button type="button" className={marking ? 'primary' : 'secondary'} aria-pressed={marking} onClick={onMark}><MapPin size={14} />{marking ? '结束选点' : '在地图选点'}</button>
      <button className="primary" type="submit" disabled={disabled}>应用并重置</button></div>
    <ErrorText>{error}</ErrorText>
  </form>;
}

function replayFrame(result: Experiment, t: number, baseline: Snapshot): Snapshot {
  const metrics = { ...result.metrics };
  const vehicles = baseline.vehicles.map(init => {
    const records = result.readings.filter(item => item.platform === init.platform && item.t <= t + 0.001);
    const last = records.at(-1);
    const previous = records.at(-2);
    if (!last) return init;
    const yaw = previous && Math.hypot(last.x - previous.x, last.z - previous.z) > 0.001 ? Math.atan2(last.x - previous.x, last.z - previous.z) : init.yaw;
    return { ...init, x: last.x, z: last.z, y: last.height, yaw, linked: last.linked,
      speed: last.speed, battery: last.battery, control: last.control, error: last.error, energyWh: last.energyWh, trail: records.map(row => ({ x: row.x, z: row.z })) };
  });
  const logs = result.logs.filter(log => log.t <= t);
  metrics.completed = logs.filter(log => log.text.includes('完成目标')).length;
  return { ...baseline, vehicles, logs, metrics, time: t, step: Math.round(t * 20), status: t >= result.time ? result.state : 'paused' };
}

export function SimulationDesk({ config, mode, onConfig, onFinish, result, exitReplay, openResults }: { config: RunConfig;
  mode: 'language' | 'manual'; onConfig: (config: RunConfig) => void; onFinish: (result: Experiment) => void;
  result: Experiment | null; exitReplay: () => void; openResults: () => void }) {
  const guided = mode === 'language' && !result;
  const [prepared, setPrepared] = useState<RunConfig | null>(null);
  const [discarded, setDiscarded] = useState<RunConfig | null>(null);
  const [starting, setStarting] = useState(false);
  const [showInstruments, setShowInstruments] = useState(false);
  const preview = guided ? prepared : null;
  const working = preview ?? config;
  const session = useSimulation(working, experiment => { if (!preview) onFinish(experiment); });
  const [view, setView] = useState<'device' | 'environment' | 'edit'>('device');
  const [kind, setKind] = useState<Platform>('uav');
  const [library, setLibrary] = useState(false);
  const [mark, setMark] = useState(false);
  const [added, setAdded] = useState<Point | null>(null);
  const [replayTime, setReplayTime] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const baseline = useMemo(() => result ? new Engine(result.config).snapshot() : null, [result]);
  useEffect(() => { if (!guided) setPrepared(null); }, [guided]);
  useEffect(() => { setReplayTime(0); setReplayPlaying(false); }, [result]);
  useEffect(() => {
    if (!result || !replayPlaying) return;
    const timer = window.setInterval(() => setReplayTime(time => Math.min(result.time, time + 0.06 * session.speed)), 60);
    return () => window.clearInterval(timer);
  }, [result, replayPlaying, session.speed]);
  useEffect(() => { if (result && replayTime >= result.time) setReplayPlaying(false); }, [result, replayTime]);
  const active = result?.config ?? working;
  const scene = getSite(active.site);
  const data = result && baseline ? replayFrame(result, replayTime, baseline) : session.snapshot;
  const running = result ? replayPlaying : data?.status === 'running';
  const vehicle = data?.vehicles.find(v => v.platform === kind) ?? data?.vehicles[0];
  const status = data?.status ?? (session.error ? 'failed' : 'ready');
  useEffect(() => { if (status !== 'ready') setStarting(false); }, [status]);
  const resolvedKind = vehicle?.platform ?? kind;
  const env = active.environment;
  const progress = data?.metrics.targets ? data.metrics.completed / data.metrics.targets : 0;
  const done = status === 'completed' || status === 'failed';
  const configDuringRun = !result && running;
  const savedPlan = config !== discarded && config.interpretation ? config : null;
  const hasLanguageTask = Boolean(preview || savedPlan);
  const readyForApproval = hasLanguageTask && data?.status === 'ready';
  const activeRun = status === 'paused' || status === 'running';
  const settledRun = !preview && (activeRun || (hasLanguageTask && done));
  const showProgress = !guided || hasLanguageTask || activeRun;
  const environmentRows = [
    { title: '风速', value: env.wind, unit: 'm/s', icon: Wind },
    { title: '显著波高', value: env.wave, unit: 'm', icon: Waves },
    { title: '表层流速', value: env.current, unit: 'm/s', icon: AudioWaveform },
  ];

  function previewMission(interpretation: MissionInterpretation, mission: Mission) {
    const effectiveMission = mission.task === 'energy' ? { ...mission, returnHome: true } : mission;
    const next = { ...createConfig(mission.task, config.seed), mission: effectiveMission, interpretation };
    validateConfig(next);
    setPrepared(next);
  }

  function approveMission() {
    if (!readyForApproval) return;
    setStarting(true);
    if (preview) {
      onConfig(preview);
      setPrepared(null);
    }
    session.act('play');
  }

  const visual = <section className="panel visual-panel">
        <header className="panel-toolbar"><div className="view-title">{guided ? <Map size={16} /> : <i className="beam" />}
          <strong>{guided ? '三维仿真' : scene.name}</strong><span className={`site-code ${guided ? 'scene-name' : 'mono'}`}>{guided ? scene.name : scene.code}</span></div>
          <Status kind={result ? 'amber' : statusColors[status]}>{result ? '记录回放' : guided && status === 'ready' ? hasLanguageTask ? '待确认' : '场景预览' : statusNames[status]}</Status></header>
        <Viewport site={scene} snapshot={data} config={active} selected={resolvedKind} onSelect={setKind} showPlan={showProgress}
          addWaypoint={!guided && view === 'edit' && mark && !result ? setAdded : undefined} />
        <div className="transport">
          {(!guided || (settledRun && !done)) && <button className={`${guided ? 'secondary' : 'primary'} transport-play`} disabled={!data || (!result && done)} onClick={() => {
            if (result) { if (replayTime >= result.time) setReplayTime(0); setReplayPlaying(!replayPlaying); }
            else session.act(running ? 'pause' : 'play');
          }}>
            {running ? <Pause size={15} /> : <Play size={15} fill="currentColor" />}{running ? '暂停' : result ? '播放记录' : status === 'paused' ? '继续实验' : '开始实验'}
          </button>}
          {(!guided || (settledRun && !done)) && <button className="plain square" aria-label="重置实验" title="重置实验" onClick={() => { if (result) { setReplayPlaying(false); setReplayTime(0); } else session.reset(); }}><RotateCcw size={17} /></button>}
          {!result && (!guided || (settledRun && !done)) && <button className="plain square" aria-label="运行至结束" title="运行至结束" disabled={!data || done} onClick={() => session.act('finish')}><SkipForward size={17} /></button>}
          {!showProgress ? <span className="field-idle"><Clock3 size={14} />等待任务指令</span> : <div className="clock mono"><Clock3 size={14} /><b>{clockText(data?.time ?? 0)}</b></div>}
          {result ? <input className="scrub" type="range" min={0} max={result.time || 1} step={0.05} value={replayTime} aria-label="回放时间"
            onChange={event => setReplayTime(event.target.valueAsNumber)} /> : showProgress && <div className="transport-progress" title="设备已完成的目标次数 / 计划完成次数"><div><i style={{ width: `${progress * 100}%` }} /></div><span className="mono">{data?.metrics.completed ?? 0}/{data?.metrics.targets ?? 0}</span></div>}
          {showProgress && <label className="rate"><select aria-label="播放倍率" value={session.speed} onChange={event => session.changeSpeed(Number(event.target.value))}>{[1, 4, 8, 16].map(n => <option key={n} value={n}>{n}×</option>)}</select></label>}
        </div>
        {!guided && <div className="map-legend"><span><i className="uav-dot" />无人机</span><span><i className="usv-dot" />无人艇</span><span><i className="line-dashed" />参考航线</span><span><i className="line-solid" />实际轨迹</span><span className="step-caption mono">Δt 50 ms</span></div>}
      </section>;
  const inspector = <aside className="panel inspector">
        <header><div><h2>现场仪表</h2><span className="mono">{scene.code} / SEED {active.seed}</span></div><Compass size={19} /></header>
        <div className="tab-bar" aria-label="仪表分组">
          {([['device', '设备'], ['environment', '环境'], ['edit', '场景']] as const).filter(([id]) => !guided || id !== 'edit').map(([id, label]) => <button aria-pressed={view === id} key={id} type="button" className={id === view ? 'active' : ''}
            onClick={() => setView(id)} disabled={result !== null && id === 'edit'}>{label}</button>)}
        </div>
        <div className="inspector-body">
          {view === 'edit' && !result && !guided ? <SceneEditor config={config} onSave={next => { onConfig(next); setMark(false); setView('device'); }} onMark={() => setMark(v => !v)}
            marking={mark} added={added} clearMark={() => setAdded(null)} disabled={configDuringRun} /> : <>
            {view === 'device' && <>
              <h3>当前编队 <span>{data?.vehicles.length ?? 0}</span></h3>
              <div className="fleet">
                {data?.vehicles.map(v => <button key={v.platform} type="button" aria-pressed={resolvedKind === v.platform} className={`fleet-row ${v.platform}${resolvedKind === v.platform ? ' active' : ''}`}
                  onClick={() => setKind(v.platform)}>{v.platform === 'uav' ? <Crosshair size={19} /> : <Anchor size={18} />}<div><b>{v.platform.toUpperCase()}-01</b><small>{v.platform === 'uav' ? '空中测绘无人机' : '水面科学观测艇'}</small></div>
                  <span className={`fleet-led${v.linked ? '' : ' lost'}`} title={v.linked ? '链路可用' : '链路中断'} /></button>)}
                {!data?.vehicles.length && <p className="muted">等待可用设备</p>}
              </div>
              <h3>设备遥测 {vehicle && <span>{status === 'ready' ? '就绪' : phases[vehicle.phase]}</span>}</h3>
              <div className="telemetry">
                <div><span><Gauge size={13} />速度</span><strong>{number(vehicle?.speed, 1)}<small> m/s</small></strong></div>
                <div><span><Crosshair size={13} />{resolvedKind === 'uav' ? '高度' : '升沉'}</span><strong>{number(vehicle?.y, 1)}<small> m</small></strong></div>
                <div><span><Compass size={13} />航向</span><strong>{vehicle ? number((vehicle.yaw * 180 / Math.PI + 360) % 360, 0) : '—'}<small> °</small></strong></div>
                <div><span><BatteryMedium size={13} />剩余电量</span><strong>{number(vehicle?.battery, 0)}<small> %</small></strong></div>
              </div>
            </>}
            <h3>环境条件</h3>
            <div className="env-lines">{environmentRows.map(({ icon: Icon, title, value, unit }) => <div key={title}><span><Icon size={15} />{title}</span><b className="mono">{number(value, 2)} <small>{unit}</small></b></div>)}</div>
            {view === 'device' && <>
              <h3>规划与控制</h3>
              <div className="env-lines"><div><span>初始参考航程</span><b className="mono">{number(data?.metrics.plannedDistance, 1)} <small>m</small></b></div>
                <div><span>跟踪 RMSE</span><b className="mono">{number(data?.time ? data.metrics.rmse : null)} <small>m</small></b></div>
                <div><span>约束满足率</span><b className="mono">{percent(data?.time ? data.metrics.constraintRatio : null)}</b></div></div>
            </>}
            {view === 'environment' && <div className="env-lines more">
              <div><span>天气</span><b>{{ clear: '晴', fog: '雾', rain: '雨' }[env.weather]}</b></div><div><span>流向</span><b className="mono">{env.direction} °</b></div>
              <div><span>通信条件</span><b>{{ ok: '正常', intermittent: '短时失联', lost: '持续失联' }[env.communication]}</b></div><div><span>测量噪声</span><b className="mono">{env.noise} m</b></div>
              <div><span>任务机制</span><b>{scene.method}</b></div>
            </div>}
          </>}
          {result && view === 'edit' && <p className="muted">切换到设备或环境查看回放。</p>}
        </div>
      </aside>;
  const activity = <section className="panel activity"><header><div><Zap size={16} /><h2>任务事件</h2></div><button className="text-button" onClick={openResults}>查看实验记录<ChevronRight size={15} /></button></header>
      {data?.logs.length ? data.logs.slice(-3).reverse().map((log, i) => <div className={`event ${log.level}`} key={`${log.t}-${i}`}><span className="mono">{clockText(log.t)}</span><i /><span>{log.text}</span></div>) : <div className="event"><CircleStop size={14} />正在计算初始参考路径</div>}
    </section>;

  if (guided) {
    const last = showProgress ? data?.logs.at(-1) : null;
    return <section className="mission-home">
      <header className="mission-hero"><h1>用一句话下达仿真任务</h1>
        <p>写下无人机或无人艇要做什么。小语言模型解析指令，确认后在三维水域执行。</p></header>
      <div className="mission-layout">
        <MissionComposer saved={savedPlan} preview={preview} status={status} ready={readyForApproval} locked={starting || activeRun}
          onPreview={previewMission} onClear={() => { setPrepared(null); setDiscarded(config); }} onRun={approveMission} onReset={session.reset} />
        <div className="mission-field">
          {visual}
          <div className="field-readout">
            <div className="field-event"><Zap size={15} /><span>{last?.text ?? '解析任务后，航线和执行进度会显示在这里。'}</span></div>
            <div className="field-links"><button className="text-button" aria-expanded={showInstruments} onClick={() => { setView('device'); setShowInstruments(!showInstruments); }}>
              设备与环境<ChevronDown size={14} /></button>
              {done && settledRun && data && <button className="text-button" onClick={openResults}>查看本次记录<ChevronRight size={14} /></button>}</div>
          </div>
          <ErrorText>{session.error}</ErrorText>
          {showInstruments && inspector}
        </div>
      </div>
    </section>;
  }

  return <>
    <Heading title={result ? '实验回放' : '手动仿真'} subtitle={`${scene.location}　/　${active.title}`} actions={<>
      {result ? <button className="secondary" onClick={exitReplay}><RotateCcw size={16} />返回当前实验</button> : <>
        <button className="secondary" onClick={() => setLibrary(true)} disabled={configDuringRun}><MapPin size={16} />场景库<ChevronDown size={14} /></button>
        <button className="secondary" onClick={() => setView(view === 'edit' ? 'device' : 'edit')}><Settings2 size={16} />场景编辑</button>
      </>}
    </>} />
    <div className="simulation-grid">{visual}{inspector}</div>
    <ErrorText>{session.error}</ErrorText>
    {activity}
    {library && <ScenarioBrowser onClose={() => setLibrary(false)} onSelect={onConfig} current={config.site} />}
  </>;
}
