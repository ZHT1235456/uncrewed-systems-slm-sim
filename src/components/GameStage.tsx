import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, ChevronDown, History, House, MessageCircle, PackageCheck, Pause, Play, RotateCcw, Route, SkipForward, Sparkles, X } from 'lucide-react';
import { PLATFORM_NAMES, taskName, taskPlatforms, validateConfig, validateMission } from '../../algorithms/planning/mission';
import { createEngine } from '../../simulation/engine';
import { ecoTasks, isEcoTask } from '../../simulation/ecology';
import { configuredFleet, explicitCargoCount, explicitFleet, explicitTargetCount, fleetOf, groupFor, mentionedPlatforms, platformIds, taskUsesCargo } from '../../simulation/fleet';
import { isLandTask } from '../../simulation/land';
import { replayFrame } from '../../simulation/replay';
import { createGameConfig, getSite, namedSite } from '../../simulation/sites';
import type { EcoPolicy, Experiment, LandPlanSummary, LanguageState, MissionInterpretation, RunConfig, RunState, TaskId } from '../../simulation/types';
import { appName } from '../lib/assets';
import type { Catalog, Project } from '../lib/catalog';
import { useMissionModel } from '../lib/useMissionModel';
import { useSimulation } from '../lib/useSimulation';
import { Viewport } from '../scene/Viewport';
import { GameArchive, SceneSelect } from './GameLibrary';
import { describeFleet, FleetCount } from './GameFleet';
import { GlassSelect } from './GlassSelect';
import { EcologyReadout, ecoPolicyNames } from './EcologyReadout';
import { WindowControls } from './WindowControls';
import { clockText } from './ui';

const examples: Record<TaskId, string> = {
  farm: '用3辆无人农机补播4块田，再派3架无人机喷药，做完返场',
  mountain: '派2架无人机吊运工具，3只机器狗核查4处林道，做完返场',
  windfarm: '派2架无人机、2辆无人车和2只机器狗检修4台风机',
  pasture: '派2架无人机运饲料、2辆无人车送料，3只机器狗给4处坡顶饮水槽补给',
  orchard: '派2架无人机给果园补给，2辆无人车保留花带，只处理虫害较重的3排果树',
  grazing: '让2辆无人车补播白三叶，3只机器狗检查4处轮休草地，2架无人机送饲料',
  woodland: '用两架无人机送树苗，三只机器狗完成四处林地补植，保护表土',
  ricefish: '派2辆无人车先开4处鱼沟闸，2架无人机给稻鱼田补给',
  mulberry: '让两辆无人车运桑叶和塘泥，两架无人机转运蚕沙，完成4口鱼塘',
  airmail: '派4架无人机投递6件岛间邮包，送完返航',
  freight: '派3艘无人艇在港内转运6箱货',
  survey: '用3架无人机和2艘无人艇测绘海湾，4个目标',
  sample: '派3艘无人艇采4处河口水样',
  inspect: '空水协同巡检港池的4处设施',
  ecology: '派4架无人机观测潮滩的4个点',
  debris: '派2架无人机和3艘无人艇追踪漂浮物',
  flow: '用2艘无人艇做4次横断测流',
  energy: '派2艘无人艇验证续航，4个目标',
  recovery: '做空水协同通信演练，4个目标',
};

const labels: Record<RunState, string> = { ready: '就绪', running: '执行中', paused: '已暂停', completed: '任务完成', failed: '任务终止' };
const phases = { transit: '途中', observe: '观测', work: '作业', search: '搜索', intercept: '接近', load: '装载', deliver: '交付',
  wait: '待命', hold: '保持', return: '返航', complete: '完成', abort: '终止' } as const;
type GamePopup = 'scenes' | 'archive' | 'plan';

function PlanReadout({ plan, site, policy, select }: { plan: LandPlanSummary; site: TaskId; policy: EcoPolicy; select?: (policy: EcoPolicy) => void }) {
  const terrain = isEcoTask(site) ? '同条件方案推演' : site === 'farm' ? '分幅覆盖路线' :
    site === 'mountain' || site === 'pasture' ? '坡度约束与任务分配' : '设备分配与补给路线';
  const whole = (seconds: number) => clockText(Math.ceil(seconds)).split('.')[0];
  return <aside className="plan-panel overlay-card" aria-label="优化方案">
    <b>{terrain}</b>
    {plan.ecologyComparison && <div className="eco-plan-choices" role="group" aria-label="生态作业策略">
      {plan.ecologyComparison.map(row => <button key={row.policy} aria-pressed={row.policy === policy} onClick={() => select?.(row.policy)} disabled={!select}>
        <strong>{ecoPolicyNames[row.policy]}</strong><span>{row.score} 分</span><small>{whole(row.seconds)}</small>
        <small>{row.indicators[0].name} {row.indicators[0].value}{row.indicators[0].unit}</small>
      </button>)}
    </div>}
    <dl>
      {plan.headlandTurns !== undefined && <><dt>作业带</dt><dd>{plan.rows} 条</dd>
        <dt>地头掉头</dt><dd><strong>{plan.headlandTurns}</strong> <small>换向对照 {plan.baselineTurns}</small></dd></>}
      {plan.steepestGrade !== undefined && site !== 'farm' && <><dt>路线最大坡度</dt><dd>{Math.round(plan.steepestGrade * 100)}%</dd></>}
      <dt>总路线</dt><dd>{(plan.routeMeters / 1000).toFixed(2)} km</dd>
      <dt>预计完工</dt><dd><strong>{whole(plan.scheduledSeconds)}</strong> <small>轮派 {whole(plan.baselineSeconds)}</small></dd>
    </dl>
  </aside>;
}

interface Props {
  active: boolean;
  returnHome: () => void;
  project: Project;
  catalog: Catalog;
  configure: (config: RunConfig) => void;
  record: (result: Experiment) => void;
  switchProject: (id: string) => void;
  importCatalog: (value: Catalog) => void;
  storageError: string;
}

export function GameStage({ active, returnHome, project, catalog, configure, record, switchProject, importCatalog, storageError }: Props) {
  const [draft, setDraft] = useState<RunConfig | null>(null);
  const [replay, setReplay] = useState<Experiment | null>(null);
  const [replayTime, setReplayTime] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);
  const [radioOpen, setRadioOpen] = useState(true);
  const [suggestions, showSuggestions] = useState(false);
  const [popup, setPopup] = useState<GamePopup | null>(null);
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
  const baseline = useMemo(() => replay ? createEngine(replay.config).snapshot() : null, [replay]);
  const playback = useMemo(() => replay && baseline ? replayFrame(replay, replayTime, baseline) : null, [replay, replayTime, baseline]);
  const snapshot = playback ?? session.snapshot;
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
    if (!active) return;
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
  }, [active, popup, suggestions, replay]);

  function leave() {
    if (status === 'running') session.act('pause');
    if (replayPlaying) setReplayPlaying(false);
    setPopup(null);
    returnHome();
  }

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
    if (playing) { setMessage('暂停后发送'); return; }

    const id = ++generation.current;
    setReplay(null);
    setReplayPlaying(false);
    setBusy(true);
    setMessage('');
    setDraft(null);
    setInput('');
    const state: LanguageState = { battery: unit?.battery ?? 94, link: unit?.linked === false ? 'lost' : 'ok', sensor: 'ok', wind: config.environment.wind > 10 ? 'windy' : 'calm' };
    try {
      const named = namedSite(instruction);
      const context = named && isEcoTask(named.id) ? named :
        !named && isEcoTask(site.id) && !/换到|切换|另开/u.test(instruction) ? site : undefined;
      const receipt = await model.infer(instruction, state, context);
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
    const mentioned = mentionedPlatforms(phrase);
    const devices = platformIds.filter(platform => mentioned.includes(platform) || stated[platform] !== undefined);
    const requestedPlatform = phrase.includes('空水协同') ? 'both' : groupFor(devices);
    if (devices.length && !requestedPlatform) throw new Error('请选择同一场景的设备');
    const destination = namedSite(phrase);
    let task = destination?.id ?? proposed.task;
    if (asksForDelivery && !destination && !isLandTask(task) && !devices.some(platform => platform === 'ugv' || platform === 'dog')) {
      if (requestedPlatform === 'usv') task = 'freight';
      else if (requestedPlatform === 'uav') task = 'airmail';
      else if (/港内运|船运|运到.{0,8}泊位|water freight/u.test(phrase)) task = 'freight';
      else if (/空运|离岛|air delivery/u.test(phrase)) task = 'airmail';
      else if (taskUsesCargo(display.site)) task = display.site;
    }
    const scenario = createGameConfig(task, project.config.seed);
    const platform = requestedPlatform ?? (task === proposed.task ? proposed.platform : scenario.mission.platform);
    if (!taskPlatforms(task).includes(platform)) throw new Error('本场景使用' + PLATFORM_NAMES[scenario.mission.platform]);
    const targetCount = explicitTargetCount(instruction);
    const allCargo = (taskUsesCargo(task) || isLandTask(task)) && /所有|全部|全都|都送|都运|各个泊位|\ball\b/u.test(phrase);
    const count = (taskUsesCargo(task) ? cargoCount ?? targetCount : targetCount) ??
      (allCargo ? getSite(task).anchors.length : proposed.count);
    const stay = /不(?:用|必|要)?返(?:航|程|场)|原地结束|就地结束|hold on site/u.test(phrase);
    const returnHome = task === 'energy' || !stay && (/返航|返程|返场|(?:送|做|巡|播|查)完(?:就)?回来|return to base/u.test(phrase) || proposed.returnHome);
    const mission = validateMission({ ...proposed, task, platform, count, returnHome });
    const next: RunConfig = { ...scenario, fleet: configuredFleet(mission, instruction), mission, interpretation: receipt };
    if (isEcoTask(task)) {
      next.ecoPolicy = /赶工|最快|优先完工|连续作业/u.test(phrase) ? 'quick' : 'habitat';
      if (task === 'orchard' && /不喷|不要喷|暂停喷洒|停喷|只运|只补播/u.test(phrase)) next.spray = 'off';
    }
    validateConfig(next);
    setDraft(next);
  }

  const information = message || session.error || (draft && status === 'failed' ? '航线不可用' : '') || storageError;
  const canStart = Boolean(draft && status === 'ready' && session.snapshot);
  const stageTitle = replay ? '回放' : labels[status];
  const progress = targets ? Math.min(100, completed / targets * 100) : 0;
  const togglePopup = (kind: GamePopup) => { setPopup(old => old === kind ? null : kind); showSuggestions(false); };
  const landScene = isLandTask(site.id);
  const plan = snapshot?.landPlan;
  const ecology = snapshot?.ecology;
  const observing = Boolean(ecology && completed === targets && status === 'running');
  function selectPolicy(ecoPolicy: EcoPolicy) {
    if (ecoPolicy !== (config.ecoPolicy ?? 'habitat')) setDraft({ ...config, ecoPolicy });
  }

  return <main className="game-stage" data-site={site.id} aria-label={appName}>
    <Viewport key={site.id} fullscreen site={site} config={display} snapshot={snapshot} selected={unit?.platform ?? 'uav'}
      selectedDevice={unit?.id} onSelect={() => {}} onSelectDevice={setSelected} showPlan={Boolean(draft || replay || showTransport || popup === 'plan')} />
    <header className="game-bar" data-tauri-drag-region>
      <div className="game-location">
        <button className="game-home game-icon overlay-card" aria-label="返回主页" title="返回主页" onClick={leave}><House size={20} /></button>
        <button className="game-scene-button overlay-card" aria-expanded={popup === 'scenes'} aria-label="选择场景" onClick={() => togglePopup('scenes')}>
          <span><small>{site.location}</small><b>{site.name}</b></span><ChevronDown size={16} />
        </button>
      </div>
      <div className="game-task overlay-card" data-status={replay ? 'replay' : status} aria-label="任务进度">
        <div className="game-task-indicator">{status === 'completed' ? <Check size={17} /> : <PackageCheck size={17} />}</div>
        <div className="game-task-copy">
          <span className="game-task-status"><i aria-hidden="true" />{stageTitle}</span>
          <strong>{site.metric}</strong>
        </div>
        <b className="mono game-progress-count">{completed}<span> / {targets}</span></b>
        <div className="game-task-meter"><i style={{ width: `${progress}%` }} /></div>
      </div>
      <div className="game-window overlay-card">
        {plan && <button className="game-tool-btn" aria-label="优化方案" title="优化方案" aria-expanded={popup === 'plan'}
          onClick={() => togglePopup('plan')}><Route size={16} /><span>方案</span></button>}
        <button className="game-tool-btn" aria-label="任务记录" title="任务记录" onClick={() => togglePopup('archive')}><History size={16} /><span>记录</span></button><WindowControls />
      </div>
    </header>

    {popup === 'scenes' && <><button className="game-dismiss" aria-label="关闭场景选择" onClick={() => setPopup(null)} /><SceneSelect current={site.id} choose={chooseScene} /></>}
    {popup === 'plan' && plan && <><button className="game-dismiss" aria-label="关闭优化方案" onClick={() => setPopup(null)} />
      <PlanReadout plan={plan} site={site.id} policy={display.ecoPolicy ?? 'habitat'}
        select={isEcoTask(site.id) && !replay && status === 'ready' ? selectPolicy : undefined} /></>}
    {popup === 'archive' && <GameArchive catalog={catalog} project={project} close={() => setPopup(null)} replay={result => {
      if (status === 'running') session.act('pause');
      setReplay(result); setReplayTime(0); setReplayPlaying(false); setSelected(undefined);
    }} switchProject={switchProject} importCatalog={importCatalog} />}
    {ecology && popup !== 'scenes' && <EcologyReadout frame={ecology} resolved={status === 'completed'} observing={observing} />}

    <aside className="game-fleet overlay-card" aria-label="编队">
      <div className="game-fleet-count"><FleetCount fleet={fleet} /></div>
      {unit && <><GlassSelect ariaLabel="选择设备" value={unit.id}
        options={(snapshot?.vehicles ?? []).map(device => ({ value: device.id, label: device.id, badge: phases[device.phase] }))}
        onChange={setSelected} direction="up" align="left" /><span className="game-unit-phase">{phases[unit.phase]}</span></>}
    </aside>

    {showTransport && <div className="game-transport overlay-card" aria-label={replay ? '回放控制' : '运行控制'}>
      {replay && <button className="game-icon" onClick={() => { setReplay(null); setReplayPlaying(false); }} aria-label="退出回放"><X size={15} /></button>}
      <button className="game-icon" onClick={play} aria-label={playing ? '暂停' : replay ? '播放回放' : '继续执行'}>{playing ? <Pause size={16} /> : <Play size={16} />}</button>
      <button className="game-icon" onClick={reset} aria-label="重置时间"><RotateCcw size={15} /></button>
      {!replay && <button className="game-icon" disabled={status !== 'running' && status !== 'paused'} onClick={() => session.act('finish')} aria-label="运行至结束"><SkipForward size={16} /></button>}
      <span className="mono game-clock">{clockText(snapshot?.time ?? 0)}</span>
      {replay ? <input className="game-replay-slider" type="range" min={0} max={replay.time || 1} step={.05} value={replayTime}
        aria-label="回放时间" onChange={event => setReplayTime(event.target.valueAsNumber)} /> :
        <GlassSelect ariaLabel="运行倍率" value={session.speed}
          options={(landScene ? [1, 4, 16, 48, 128] : [1, 4, 8, 16]).map(speed => ({ value: speed, label: `${speed}×` }))}
          onChange={session.changeSpeed} direction="up" align="right" />}
    </div>}

    <div className="game-radio">
      {!radioOpen ? <button className="radio-restore overlay-card game-icon" onClick={() => { setRadioOpen(true); window.setTimeout(() => command.current?.focus(), 0); }} aria-label="打开对话">
        <MessageCircle size={19} /></button> : <>
        {!suggestions && !information && !busy && !draft && !replay && status === 'ready' && !submitted && <div className="radio-quickstart">
          <button type="button" className="quick-launch-btn" onClick={play}><Play size={14} />一键开始默认任务</button>
          <button type="button" className="quick-prompt-chip overlay-card" onClick={() => void send(examples[site.id])}>
            <Sparkles size={13} /><span>试试指令：{examples[site.id]}</span>
          </button>
        </div>}
        {suggestions && <div className="radio-suggestions overlay-card" aria-label="指令示例">
          {[site.id, ...(isEcoTask(site.id) ? ecoTasks : ['farm', 'pasture', 'mountain', 'airmail'] as const).filter(id => id !== site.id).slice(0, 2)].map(id => <button key={id} onClick={() => {
            setInput(examples[id]); showSuggestions(false); command.current?.focus();
          }}><span>{getSite(id).method}</span><small>{examples[id]}</small></button>)}
        </div>}
        {Boolean(information || busy || draft) && <div className="radio-response overlay-card" aria-live="polite">
          {information ? <p>{information}</p> : busy ? <p>小语言模型正在解析任务方案…</p> : draft &&
            <div className="radio-action"><b>{taskName(draft.mission.task)}</b><span>{describeFleet(fleetOf(draft))}
              {' · '}{draft.mission.count}{taskUsesCargo(draft.mission.task) ? '件货物' : draft.site === 'farm' ? '块田' : '个目标'}</span>
              <small className="radio-return">{draft.mission.returnHome ? landScene ? '完成后返场' : '完成后返航' : '就地结束'}</small>
              {draft.ecoPolicy && <small className="radio-return">{ecoPolicyNames[draft.ecoPolicy]}</small>}
              <button className="game-action" onClick={play} disabled={!canStart}><Play size={14} />开始任务</button></div>}
        </div>}
        <form className="radio-input overlay-card" onSubmit={event => { event.preventDefault(); void send(input); }}>
          <button className="game-icon" type="button" aria-label="指令示例" title="指令示例" aria-expanded={suggestions} onClick={() => showSuggestions(open => !open)}><Sparkles size={18} /></button>
          <input ref={command} aria-label="任务指令" placeholder="给编队发指令，或点击上方快捷任务直接执行…" maxLength={300} value={input} onChange={event => setInput(event.target.value)} autoComplete="off" />
          <button className="game-action radio-send" type="submit" aria-label="发送指令" title="发送指令" disabled={busy || !input.trim()}><ArrowUp size={18} /></button>
          <button className="game-icon radio-collapse" type="button" aria-label="收起对话" title="收起对话" onClick={() => { setRadioOpen(false); showSuggestions(false); }}><ChevronDown size={19} /></button>
        </form>
      </>}
    </div>
  </main>;
}
