import { useEffect, useRef, useState } from 'react';
import { ArrowRight, Braces, ChevronDown, CircleCheck, Cpu, GitCompareArrows, MessageSquareText, Play, RotateCcw, SlidersHorizontal } from 'lucide-react';
import { DIAGNOSIS_NAMES, missionSteps, parseRules, PLATFORM_NAMES, PRIORITY_NAMES, taskIds, taskName, taskPlatforms } from '../../algorithms/planning/mission';
import type { LanguageState, Mission, MissionInterpretation, RunConfig, RunState, TaskId } from '../../simulation/types';
import { localFile } from '../lib/assets';
import type { InferReply, InferRequest } from '../lib/inference.worker';
import { ErrorText, number } from './ui';

const examples = [
  { title: '协同测绘', instruction: '安排空水协同做测绘，4个目标，完成后返航，常规优先级。' },
  { title: '水质采样', instruction: '高优先级，请用无人艇采集水样；完成后返航；目标数3。' },
  { title: '湿地观测', instruction: '用无人机对3个点开展湿地监测。就地结束，低优先级。' },
  { title: '漂浮物', instruction: '安排空水协同做漂浮物追踪，4个目标，完成后返航，常规优先级。' },
  { title: '潮流断面', instruction: '安排无人艇做潮流断面观测，4次横断，完成后返航，常规优先级。' },
];
const exampleContext: LanguageState = { battery: 94, link: 'ok', sensor: 'ok', wind: 'calm' };

interface Props {
  saved: RunConfig | null;
  preview: RunConfig | null;
  status: RunState;
  ready: boolean;
  locked: boolean;
  onPreview: (receipt: MissionInterpretation, mission: Mission) => void;
  onClear: () => void;
  onRun: () => void;
  onReset: () => void;
}

export function MissionComposer({ saved, preview, status, ready, locked, onPreview, onClear, onRun, onReset }: Props) {
  const stored = saved?.interpretation;
  const [instruction, setInstruction] = useState(stored?.instruction ?? examples[0].instruction);
  const [context, setContext] = useState(stored?.state ?? exampleContext);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [comparison, setComparison] = useState<MissionInterpretation | string | null>(null);
  const request = useRef(0);
  const worker = useRef<Worker>(null);
  const confirmation = useRef<HTMLButtonElement>(null);

  useEffect(() => () => { worker.current?.terminate(); }, []);

  const plan = preview ?? saved;
  const receipt = plan?.interpretation;
  const draftReceipt = preview?.interpretation;
  const mission = plan?.mission;
  const countTitle = mission?.task === 'debris' ? '漂浮物数' : mission?.task === 'flow' ? '横断次数' : '目标数';
  const done = !preview && (status === 'completed' || status === 'failed');
  useEffect(() => {
    if (draftReceipt) confirmation.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [draftReceipt]);

  function invalidate() {
    if (busy) {
      worker.current?.terminate();
      worker.current = null;
    }
    request.current++;
    setBusy(false);
    setError('');
    setComparison(null);
    onClear();
  }

  function changeContext<K extends keyof LanguageState>(key: K, value: LanguageState[K]) {
    invalidate();
    setContext(previous => ({ ...previous, [key]: value }));
  }

  function analyze() {
    invalidate();
    const id = request.current;
    const phrase = instruction.trim();
    if (!phrase) return;
    setBusy(true);
    try {
      const instance = worker.current ?? new Worker(new URL('../lib/inference.worker.ts', import.meta.url), { type: 'module' });
      worker.current = instance;
      instance.onmessage = ({ data }: MessageEvent<InferReply>) => {
        if (data.id !== request.current) return;
        setBusy(false);
        if ('error' in data) { setError(data.error); return; }
        try {
          onPreview({ instruction: phrase, state: context, proposed: data.mission, elapsedMs: data.elapsedMs,
            source: { kind: 'model', version: data.version, parameters: data.parameters }, confidence: data.confidence }, data.mission);
        } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
      };
      instance.onerror = () => {
        instance.terminate();
        if (worker.current === instance) worker.current = null;
        if (request.current !== id) return;
        setBusy(false);
        setError('无法启动本地模型。请重试解析。');
      };
      const message: InferRequest = { id, instruction: phrase, state: context, modelBase: new URL(localFile('models/'), window.location.href).href };
      instance.postMessage(message);
    } catch (err) {
      setBusy(false);
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function compareRules() {
    const start = performance.now();
    try {
      const proposed = parseRules(instruction, context);
      setComparison({ instruction: instruction.trim(), state: context, proposed, elapsedMs: performance.now() - start, source: { kind: 'rules' } });
    } catch (err) { setComparison(err instanceof Error ? err.message : String(err)); }
  }

  function edit(patch: Partial<Mission>) {
    if (receipt && mission) onPreview(receipt, { ...mission, ...patch });
  }

  return <aside className="mission-sidebar" aria-label="语言任务">
    <form className="panel command-panel" onSubmit={event => { event.preventDefault(); analyze(); }}>
      <header className="command-title"><span className="command-icon"><MessageSquareText size={19} /></span><h2>任务指令</h2></header>
      <label className="visually-hidden" htmlFor="mission-instruction">自然语言任务指令</label>
      <textarea id="mission-instruction" className="command-input" value={instruction} rows={3} maxLength={300} required disabled={locked}
        placeholder="描述设备、任务和目标数量"
        onChange={event => { invalidate(); setInstruction(event.target.value); }} />
      <div className="command-examples"><span>示例</span>{examples.map(example => <button type="button" key={example.title} disabled={locked}
        className="command-example" aria-pressed={instruction === example.instruction} onClick={() => { invalidate(); setInstruction(example.instruction); }}>
        {example.title}</button>)}</div>
      <button className={`${mission ? 'secondary' : 'primary'} analyze-button`} type="submit" disabled={busy || locked || !instruction.trim()}>
        <Cpu size={16} />{busy ? '正在解析指令' : mission ? '重新解析指令' : '用本地模型解析'}<ArrowRight size={17} />
      </button>
      {busy && <p className="command-help" role="status">正在本机运行小语言模型。</p>}
      <ErrorText>{error}</ErrorText>
      <details className="command-options"><summary><SlidersHorizontal size={14} />诊断输入<ChevronDown size={14} /></summary>
        <div className="form-grid"><label>电量 (%)<input type="number" min="0" max="100" required disabled={locked} value={Number.isFinite(context.battery) ? context.battery : ''}
          onChange={event => changeContext('battery', event.target.valueAsNumber)} /></label>
          <label>通信<select disabled={locked} value={context.link} onChange={event => changeContext('link', event.target.value as LanguageState['link'])}>
            <option value="ok">正常</option><option value="lost">失联</option></select></label>
          <label>传感器<select disabled={locked} value={context.sensor} onChange={event => changeContext('sensor', event.target.value as LanguageState['sensor'])}>
            <option value="ok">正常</option><option value="degraded">异常</option></select></label>
          <label>风况<select disabled={locked} value={context.wind} onChange={event => changeContext('wind', event.target.value as LanguageState['wind'])}>
            <option value="calm">平风</option><option value="windy">强风</option></select></label></div>
        <p className="command-help">这些数据用于模型诊断。仿真实验使用场景环境。</p>
      </details>
    </form>

    <section className={`panel mission-review${mission ? ' has-solution' : ''}`} aria-label="确认任务方案">
      <header className="command-title"><span className="command-icon review-icon"><CircleCheck size={19} /></span><h2>确认任务方案</h2></header>
      {mission && receipt ? <>
        <div className="solution-title" role="status"><h3>{taskName(mission.task)}</h3><span className="solution-source"><Cpu size={13} />
          {receipt.source.kind === 'model' ? '小语言模型' : '规则基线'}</span></div>
        <dl className="solution-grid"><div><dt>执行设备</dt><dd>{PLATFORM_NAMES[mission.platform]}</dd></div>
          <div><dt>{mission.platform === 'both' && countTitle === '目标数' ? '每台设备的目标数' : countTitle}</dt><dd>{mission.count} {mission.task === 'flow' ? '次' : '个'}</dd></div><div><dt>优先级</dt><dd>{PRIORITY_NAMES[mission.priority]}</dd></div>
          <div><dt>完成后</dt><dd>{mission.returnHome ? '返航' : '就地结束'}</dd></div></dl>
        <div className="solution-note"><span>诊断</span><b className={mission.diagnosis === 'nominal' ? '' : 'diagnosis-alert'}>{DIAGNOSIS_NAMES[mission.diagnosis]}</b>
          <span className="inference-time">{receipt.source.kind === 'model' ? '推理' : '解析'} <span className="mono">{number(receipt.elapsedMs, 1)} ms</span></span></div>
        <button ref={confirmation} className="primary confirm-button" type="button" disabled={locked || (!ready && !done)} onClick={done ? onReset : onRun}>
          {done ? <RotateCcw size={15} /> : <Play size={15} fill="currentColor" />}
          {locked ? status === 'paused' ? '任务已暂停' : '任务运行中' : done ? '重置本次任务' : ready ? '确认并运行仿真' : status === 'failed' ? '航线无法生成' : '正在准备航线'}
          {!locked && !done && <ArrowRight size={17} />}
        </button>
        <details className="command-options"><summary><SlidersHorizontal size={14} />修改任务参数<ChevronDown size={14} /></summary>
          <div className="form-grid"><label>任务类型<select value={mission.task} disabled={locked} onChange={event => {
            const task = event.target.value as TaskId;
            const available = taskPlatforms(task);
            edit({ task, platform: available.includes(mission.platform) ? mission.platform : available[0] as Mission['platform'] });
          }}>{taskIds.map(task => <option key={task} value={task}>{taskName(task)}</option>)}</select></label>
            <label>执行设备<select disabled={locked} value={mission.platform} onChange={event => edit({ platform: event.target.value as Mission['platform'] })}>
              {taskPlatforms(mission.task).map(platform => <option key={platform} value={platform}>{PLATFORM_NAMES[platform as Mission['platform']]}</option>)}</select></label>
            <label>{countTitle}<select disabled={locked} value={mission.count} onChange={event => edit({ count: Number(event.target.value) })}>
              {[1, 2, 3, 4, 5, 6].map(count => <option key={count} value={count}>{count}</option>)}</select></label>
            <label>优先级<select disabled={locked} value={mission.priority} onChange={event => edit({ priority: event.target.value as Mission['priority'] })}>
              {Object.entries(PRIORITY_NAMES).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
            <label>完成后<select disabled={locked || mission.task === 'energy'} value={mission.returnHome ? 'home' : 'stay'} onChange={event => edit({ returnHome: event.target.value === 'home' })}>
              <option value="home">返航</option><option value="stay">就地结束</option></select></label></div>
          {mission.task === 'energy' && <p className="command-help">续航验证包含返航和余量检查。</p>}
        </details>
        <details className="command-options"><summary><Braces size={14} />解析与规划详情<ChevronDown size={14} /></summary>
          {receipt.source.kind === 'model' && <p className="command-help">{receipt.source.version} · {number(receipt.source.parameters / 10000, 0)} 万参数 · ONNX INT8</p>}
          <pre aria-label="原始解析输出">{JSON.stringify(receipt.proposed, null, 2)}</pre>
          <ol className="command-plan">{missionSteps(mission).map(step => <li key={step}>{step}</li>)}</ol>
          <button className="text-button" type="button" disabled={locked} onClick={compareRules}><GitCompareArrows size={15} />与规则对照</button>
          {typeof comparison === 'string' ? <ErrorText>{comparison}</ErrorText> : comparison && <>
            <p className="command-help">规则结果 · {taskName(comparison.proposed.task)} · {PLATFORM_NAMES[comparison.proposed.platform]} · {comparison.proposed.count} 个目标</p>
            <pre aria-label="规则解析输出">{JSON.stringify(comparison.proposed, null, 2)}</pre>
            <button className="secondary" type="button" disabled={locked} onClick={() => onPreview(comparison, comparison.proposed)}>采用规则方案</button>
          </>}
        </details>
      </> : <p className="solution-empty">解析后可核对设备、目标数和返航条件，再运行仿真。</p>}
    </section>
  </aside>;
}
