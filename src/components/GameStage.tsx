import { useEffect, useMemo, useRef, useState } from 'react';
import { Anchor, ArrowUp, Check, ChevronDown, History, MessageCircle, Navigation2 as Drone, PackageCheck, Pause, Play, RotateCcw, SkipForward, Sparkles, X } from 'lucide-react';
import { PLATFORM_NAMES, taskName, taskPlatforms, validateConfig, validateMission } from '../../algorithms/planning/mission';
import { Engine } from '../../simulation/engine';
import { configuredFleet, explicitCargoCount, explicitFleet, explicitTargetCount, fleetOf, taskUsesCargo } from '../../simulation/fleet';
import { replayFrame } from '../../simulation/replay';
import { createGameConfig, getSite } from '../../simulation/sites';
import type { Experiment, LanguageState, MissionInterpretation, Platform, RunConfig, RunState, TaskId } from '../../simulation/types';
import { appName, asset } from '../lib/assets';
import type { Catalog, Project } from '../lib/catalog';
import { useMissionModel } from '../lib/useMissionModel';
import { useSimulation } from '../lib/useSimulation';
import { Viewport } from '../scene/Viewport';
import { GameArchive, SceneSelect } from './GameLibrary';
import { WindowControls } from './WindowControls';
import { clockText } from './ui';

const examples: Record<TaskId, string> = {
  airmail: '派4架无人机向白崖群岛空运6件邮包，完成后返航，常规优先级。',
  freight: '派3艘无人艇在西渠港港内运货，6箱，完成后返航，常规优先级。',
  survey: '安排3架无人机和2艘无人艇协同测绘，4个目标，完成后返航，常规优先级。',
  sample: '派3艘无人艇到河口采集水样，4处，完成后返航，常规优先级。',
  inspect: '安排空水协同巡检设施，4个目标，完成后返航，常规优先级。',
  ecology: '用4架无人机做湿地生态观测，4个目标，完成后返航，低优先级。',
  debris: '安排2架无人机和3艘无人艇协同追踪漂浮物，4个目标，完成后返航，常规优先级。',
  flow: '安排2艘无人艇做潮流断面观测，4个目标，完成后返航，常规优先级。',
  energy: '安排2艘无人艇做续航验证，4个目标，完成后返航，常规优先级。',
  recovery: '安排空水协同做链路恢复演练，4个目标，完成后返航，常规优先级。',
};

const labels: Record<RunState, string> = { ready: '就绪', running: '执行中', paused: '已暂停', completed: '任务完成', failed: '任务终止' };
const phases = { transit: '航行', observe: '观测', search: '搜索', intercept: '接近', load: '装载', deliver: '交付',
  wait: '待命', hold: '保持', return: '返航', complete: '完成', abort: '终止' } as const;

interface Props {
  project: Project;
  catalog: Catalog;
  configure: (config: RunConfig) => void;
  record: (result: Experiment) => void;
  switchProject: (id: string) => void;
  importCatalog: (value: Catalog) => void;
  storageError: string;
}

export function GameStage({ project, catalog, configure, record, switchProject, importCatalog, storageError }: Props) {
  const [draft, setDraft] = useState<RunConfig | null>(null);
  const [replay, setReplay] = useState<Experiment | null>(null);
  const [replayTime, setReplayTime] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [radioOpen, setRadioOpen] = useState(true);
  const [suggestions, showSuggestions] = useState(false);
  const [popup, setPopup] = useState<'scenes' | 'archive' | null>(null);
  const [selected, setSelected] = useState<string>();
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);
  const [launchQueued, setLaunchQueued] = useState(false);
  const command = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const model = useMissionModel();
  const config = draft ?? project.config;
  const display = replay?.config ?? config;
  const site = getSite(display.site);
  const session = useSimulation(config, result => { if (!draft) record(result); });
  const baseline = useMemo(() => replay ? new Engine(replay.config).snapshot() : null, [replay]);
  const snapshot = replay && baseline ? replayFrame(replay, replayTime, baseline) : session.snapshot;
  const status = snapshot?.status ?? (session.error ? 'failed' : 'ready');
  const unit = snapshot?.vehicles.find(v => v.id === selected) ?? snapshot?.vehicles[0];
  const fleet = fleetOf(display);
  const playing = replay ? replayPlaying : status === 'running';
  const completed = snapshot?.metrics.completed ?? 0;
  const targets = snapshot?.metrics.targets ?? config.mission.count;
  const showTransport = Boolean(replay || submitted || status !== 'ready');

  useEffect(() => {
    if (!replay || !replayPlaying) return;
    const timer = window.setInterval(() => setReplayTime(t => Math.min(replay.time, t + .06 * session.speed)), 60);
    return () => window.clearInterval(timer);
  }, [replay, replayPlaying, session.speed]);
  useEffect(() => { if (replay && replayTime >= replay.time) setReplayPlaying(false); }, [replay, replayTime]);
  useEffect(() => {
    if (launchQueued && session.snapshot?.status === 'ready') {
      setLaunchQueued(false);
      session.act('play');
    }
  }, [launchQueued, session.snapshot]);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (popup) setPopup(null);
        else if (suggestions) showSuggestions(false);
        else if (replay) { setReplay(null); setReplayPlaying(false); }
        else setRadioOpen(open => !open);
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [popup, suggestions, replay]);

  function clearInteraction() {
    generation.current++;
    model.cancel();
    setBusy(false);
    setReplay(null);
    setReplayPlaying(false);
    setDraft(null);
    setMessage('');
    setLaunchQueued(false);
    setSubmitted(false);
    setSelected(undefined);
    setInput('');
    showSuggestions(false);
  }

  function chooseScene(id: TaskId) {
    clearInteraction();
    setPopup(null);
    configure(createGameConfig(id, project.config.seed));
  }

  function play() {
    if (replay) {
      if (replayTime >= replay.time) setReplayTime(0);
      setReplayPlaying(value => !value);
      return;
    }
    if (status === 'running') { session.act('pause'); return; }
    if (!session.snapshot || status === 'failed' && draft) return;
    if (draft && status === 'ready') { configure(draft); setDraft(null); }
    setSubmitted(true);
    setMessage('');
    if (status === 'completed' || status === 'failed') { session.reset(); setLaunchQueued(true); }
    else session.act('play');
  }

  function reset() {
    if (replay) { setReplayPlaying(false); setReplayTime(0); return; }
    setMessage('');
    session.reset();
  }

  async function send(phrase: string) {
    const instruction = phrase.trim();
    if (!instruction || busy) return;
    showSuggestions(false);
    if (/^(开始|执行|继续|开始任务)[。!！]?$/u.test(instruction)) { play(); setInput(''); return; }
    if (/^(暂停|先暂停)[。!！]?$/u.test(instruction)) { if (replay) setReplayPlaying(false); else session.act('pause'); setInput(''); return; }
    if (/^(重置|重新开始)[。!！]?$/u.test(instruction)) { reset(); setInput(''); return; }
    if (/^(快进到结束|运行至结束)[。!！]?$/u.test(instruction) && status !== 'ready' && !replay) { session.act('finish'); setInput(''); return; }
    if (playing) { setMessage('先暂停当前任务，再发送新指令'); return; }

    const id = ++generation.current;
    setReplay(null);
    setReplayPlaying(false);
    setBusy(true);
    setMessage('');
    setDraft(null);
    setInput('');
    const state: LanguageState = { battery: unit?.battery ?? 94, link: unit?.linked === false ? 'lost' : 'ok', sensor: 'ok', wind: config.environment.wind > 10 ? 'windy' : 'calm' };
    try {
      const receipt = await model.infer(instruction, state);
      if (id !== generation.current) return;
      stage(receipt);
    } catch (err) {
      if (id === generation.current) { setMessage(err instanceof Error ? err.message : String(err)); setInput(instruction); }
    } finally { if (id === generation.current) setBusy(false); }
  }

  function stage(receipt: MissionInterpretation) {
    const { instruction, proposed } = receipt;
    const phrase = instruction.normalize('NFKC').toLowerCase();
    const stated = explicitFleet(instruction);
    const cargoCount = explicitCargoCount(instruction);
    const asksForDelivery = /运货|运到|送到|送过去|运过去|空运|水运|转运|送货|投递|deliver|freight|carry/u.test(phrase);
    const asksForUav = stated.uav !== undefined || /无人机|\bdrones?\b|\buavs?\b/u.test(phrase);
    const asksForUsv = stated.usv !== undefined || /无人艇|无人船|\bboats?\b|\busvs?\b/u.test(phrase);
    const requestedPlatform = asksForUav && asksForUsv || phrase.includes('空水协同') ? 'both' :
      asksForUav ? 'uav' : asksForUsv ? 'usv' : null;
    let task = proposed.task;
    if (asksForDelivery) {
      if (requestedPlatform === 'usv') task = 'freight';
      else if (requestedPlatform === 'uav') task = 'airmail';
      else if (/西渠|港内运|船运|运到.{0,8}泊位|water freight/u.test(phrase)) task = 'freight';
      else if (/白崖|空运|离岛|air delivery/u.test(phrase)) task = 'airmail';
      else if (taskUsesCargo(display.site)) task = display.site;
    }
    const scenario = createGameConfig(task, project.config.seed);
    const platform = requestedPlatform ?? (task === proposed.task ? proposed.platform : scenario.mission.platform);
    if (!taskPlatforms(task).includes(platform)) throw new Error('该场景需要' + PLATFORM_NAMES[scenario.mission.platform]);
    const targetCount = explicitTargetCount(instruction);
    const allCargo = taskUsesCargo(task) && /所有|全部|全都|都送|都运|各个泊位|\ball\b/u.test(phrase);
    const count = (taskUsesCargo(task) ? cargoCount ?? targetCount : targetCount) ??
      (allCargo ? scenario.mission.count : proposed.count);
    const stay = /不(?:用|必|要)?返航|原地结束|就地结束|hold on site/u.test(phrase);
    const returnHome = task === 'energy' || !stay && (/返航|返程|送完(?:就)?回来|return to base/u.test(phrase) || proposed.returnHome);
    const mission = validateMission({ ...proposed, task, platform, count, returnHome });
    const next = { ...scenario, fleet: configuredFleet(mission, instruction), mission, interpretation: receipt };
    validateConfig(next);
    setDraft(next);
  }

  const information = message || session.error || (draft && status === 'failed' ? snapshot?.logs.at(-1)?.text : '') || storageError;
  const canStart = Boolean(draft && status === 'ready' && session.snapshot);
  const interpretation = draft?.interpretation;
  const stageTitle = replay ? '回放' : labels[status];
  const progress = targets ? Math.min(100, completed / targets * 100) : 0;
  const togglePopup = (kind: 'scenes' | 'archive') => { setPopup(old => old === kind ? null : kind); showSuggestions(false); };

  return <main className="game-stage" aria-label={appName}>
    <Viewport key={site.id} fullscreen site={site} config={display} snapshot={snapshot} selected={(unit?.platform ?? 'uav') as Platform}
      selectedDevice={unit?.id} onSelect={() => {}} onSelectDevice={setSelected} showPlan={Boolean(draft || replay || showTransport)} />
    <header className="game-bar" data-tauri-drag-region>
      <div className="game-location">
        <img className="game-mark" src={asset('branding/mark.png')} alt={appName} />
        <button className="game-scene-button overlay-card" aria-expanded={popup === 'scenes'} aria-label="选择场景" onClick={() => togglePopup('scenes')}>
          <span><small>{site.location}</small><b>{site.name}</b></span><ChevronDown size={16} />
        </button>
      </div>
      <div className="game-task overlay-card" aria-label="任务进度">
        <div className="game-task-indicator">{status === 'completed' ? <Check size={17} /> : <PackageCheck size={17} />}</div>
        <div className="game-task-copy"><span>{stageTitle}</span><strong>{site.metric}</strong></div>
        <b className="mono game-progress-count">{completed}<span> / {targets}</span></b>
        <div className="game-task-meter"><i style={{ width: `${progress}%` }} /></div>
      </div>
      <div className="game-window overlay-card"><button className="game-icon" aria-label="任务记录" title="任务记录" onClick={() => togglePopup('archive')}><History size={18} /></button><WindowControls /></div>
    </header>

    {popup === 'scenes' && <><button className="game-dismiss" aria-label="关闭场景选择" onClick={() => setPopup(null)} /><SceneSelect current={site.id} choose={chooseScene} /></>}
    {popup === 'archive' && <GameArchive catalog={catalog} project={project} close={() => setPopup(null)} replay={result => {
      if (status === 'running') session.act('pause');
      setReplay(result); setReplayTime(0); setReplayPlaying(false); setSelected(undefined);
    }} switchProject={switchProject} importCatalog={importCatalog} />}

    <aside className="game-fleet overlay-card" aria-label="编队">
      <div className="game-fleet-count">
        {fleet.uav > 0 && <span><Drone size={17} /> <b>{fleet.uav}</b><small>架</small></span>}
        {fleet.usv > 0 && <span><Anchor size={16} /> <b>{fleet.usv}</b><small>艘</small></span>}
      </div>
      {unit && <><select aria-label="选择设备" value={unit.id} onChange={event => setSelected(event.target.value)}>
        {snapshot?.vehicles.map(device => <option value={device.id} key={device.id}>{device.id}</option>)}
      </select><span className="game-unit-phase">{phases[unit.phase]}</span></>}
    </aside>

    {showTransport && <div className="game-transport overlay-card" aria-label={replay ? '回放控制' : '运行控制'}>
      {replay && <button className="game-icon" onClick={() => { setReplay(null); setReplayPlaying(false); }} aria-label="退出回放"><X size={15} /></button>}
      <button className="game-icon" onClick={play} aria-label={playing ? '暂停' : replay ? '播放回放' : '继续执行'}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
      <button className="game-icon" onClick={reset} aria-label="重置时间"><RotateCcw size={15} /></button>
      {!replay && <button className="game-icon" disabled={status !== 'running' && status !== 'paused'} onClick={() => session.act('finish')} aria-label="运行至结束"><SkipForward size={16} /></button>}
      <span className="mono game-clock">{clockText(snapshot?.time ?? 0)}</span>
      {replay ? <input className="game-replay-slider" type="range" min={0} max={replay.time || 1} step={.05} value={replayTime}
        aria-label="回放时间" onChange={event => setReplayTime(event.target.valueAsNumber)} /> :
        <select aria-label="运行倍率" value={session.speed} onChange={event => session.changeSpeed(Number(event.target.value))}>
          {[1, 4, 8, 16].map(speed => <option key={speed} value={speed}>{speed}×</option>)}</select>}
    </div>}

    <div className="game-radio">
      {!radioOpen ? <button className="radio-restore overlay-card game-icon" onClick={() => { setRadioOpen(true); window.setTimeout(() => command.current?.focus(), 0); }} aria-label="打开对话">
        <MessageCircle size={19} /></button> : <>
        {suggestions && <div className="radio-suggestions overlay-card" aria-label="指令示例">
          {[site.id, ...(site.id === 'airmail' ? ['freight', 'debris'] : ['airmail', 'survey']) as TaskId[]].map(id => <button key={id} onClick={() => {
            setInput(examples[id]); showSuggestions(false); command.current?.focus();
          }}><span>{getSite(id).method}</span><small>{examples[id]}</small></button>)}
        </div>}
        {Boolean(information || busy || interpretation || status === 'completed' && submitted) && <div className="radio-response overlay-card" aria-live="polite">
          {information ? <p>{information}</p> : busy ? <p>解析中…</p> : interpretation && draft ? <>
            <p className="radio-user" title={interpretation.instruction}>{interpretation.instruction}</p>
            <div className="radio-action"><b>{taskName(draft.mission.task)}</b><span>{(draft.fleet?.uav ?? 0) > 0 && `${draft.fleet!.uav}架无人机`}
              {(draft.fleet?.uav ?? 0) > 0 && (draft.fleet?.usv ?? 0) > 0 ? '、' : ''}{(draft.fleet?.usv ?? 0) > 0 && `${draft.fleet!.usv}艘无人艇`}
              {' · '}{draft.mission.count}{taskUsesCargo(draft.mission.task) ? '件货物' : '个目标'}</span>
              <small className="radio-return">{draft.mission.returnHome ? '完成后返航' : '就地结束'}</small>
              <button className="game-action" onClick={play} disabled={!canStart}><Play size={14} />开始任务</button></div>
          </> : <p><Check size={16} />{site.metric} {completed}/{targets}</p>}
        </div>}
        <form className="radio-input overlay-card" onSubmit={event => { event.preventDefault(); void send(input); }}>
          <button className="game-icon" type="button" aria-label="指令示例" aria-expanded={suggestions} onClick={() => showSuggestions(open => !open)}><Sparkles size={19} /></button>
          <input ref={command} aria-label="任务指令" placeholder="给编队发指令…" maxLength={300} value={input} onChange={event => setInput(event.target.value)} autoComplete="off" />
          <button className="game-action radio-send" type="submit" aria-label="发送指令" title="发送指令" disabled={busy || !input.trim()}><ArrowUp size={19} /></button>
          <button className="game-icon radio-collapse" type="button" aria-label="收起对话" title="收起对话" onClick={() => { setRadioOpen(false); showSuggestions(false); }}><ChevronDown size={20} /></button>
        </form>
      </>}
    </div>
  </main>;
}
