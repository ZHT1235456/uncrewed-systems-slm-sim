import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowRight, Braces, ChevronRight, CircleCheck, Cpu, ListFilter, Play, Sparkles } from 'lucide-react';
import { DIAGNOSIS_NAMES, missionSteps, parseRules, PLATFORM_NAMES, PRIORITY_NAMES, taskName } from '../../algorithms/planning/mission';
import type { LanguageState } from '../../algorithms/planning/mission';
import type { Mission } from '../../simulation/types';
import { localFile } from '../lib/assets';
import type { InferReply, InferRequest } from '../lib/inference.worker';
import { ErrorText, Heading, number, percent, Status } from './ui';

const samples = [
  { title: '协同测绘', text: '白沙湾安排空水协同做测绘，4个目标，完成后返航，常规优先级。' },
  { title: '水样采集', text: '高优先级，请在林溪口用无人艇采集水样；完成后返航；目标数3。' },
  { title: '低扰动观测', text: '用无人机对白沙湾的3个点开展湿地监测。就地结束，低优先级。' },
];

type Output = { mission?: Mission; error?: string; elapsedMs?: number; confidence?: Record<string, number>; version?: string };

function labels(mission: Mission) {
  return [taskName(mission.task), PLATFORM_NAMES[mission.platform], `${mission.count} 个`, PRIORITY_NAMES[mission.priority],
    mission.returnHome ? '返航' : '就地结束', DIAGNOSIS_NAMES[mission.diagnosis]];
}

export function MissionLab({ apply }: { apply: (mission: Mission) => void }) {
  const [instruction, setInstruction] = useState(samples[0].text);
  const [state, setState] = useState<LanguageState>({ battery: 94, link: 'ok', sensor: 'ok', wind: 'calm' });
  const [mode, setMode] = useState<'model' | 'rules' | 'both'>('both');
  const [notes, setNotes] = useState<{ model?: Output; rules?: Output }>({});
  const [selected, setSelected] = useState<'model' | 'rules'>('model');
  const [busy, setBusy] = useState(false);
  const request = useRef(0);
  const worker = useRef<Worker>(null);

  useEffect(() => () => { worker.current?.terminate(); }, []);

  function invalidate() { request.current++; setNotes({}); setBusy(false); }
  const change = <K extends keyof LanguageState>(name: K, value: LanguageState[K]) => { invalidate(); setState(old => ({ ...old, [name]: value })); };
  function run() {
    const id = ++request.current;
    const output: typeof notes = {};
    setSelected(mode === 'rules' ? 'rules' : 'model');
    if (mode !== 'model') {
      const start = performance.now();
      try { output.rules = { mission: parseRules(instruction, state), elapsedMs: performance.now() - start }; }
      catch (err) { output.rules = { error: err instanceof Error ? err.message : String(err) }; }
    }
    setNotes(output);
    if (mode === 'rules') return;
    setBusy(true);
    if (!worker.current) {
      const instance = new Worker(new URL('../lib/inference.worker.ts', import.meta.url), { type: 'module' });
      instance.onmessage = ({ data }: MessageEvent<InferReply>) => {
        if (data.id !== request.current) return;
        setBusy(false);
        setNotes(result => ({ ...result, model: data }));
      };
      instance.onerror = () => { setBusy(false); setNotes(result => ({ ...result, model: { error: '本地 ONNX 推理线程启动失败' } })); };
      worker.current = instance;
    }
    const message: InferRequest = { id, instruction, state, modelBase: new URL(localFile('models/'), window.location.href).href };
    worker.current.postMessage(message);
  }

  const model = notes.model?.mission;
  const rules = notes.rules?.mission;
  const active = notes[selected]?.mission;
  const different = model && rules && JSON.stringify(model) !== JSON.stringify(rules);
  return <>
    <Heading title="智能任务实验室" subtitle="任务语义解析、结构化校验与规划审阅" />
    <div className="lab-flow"><span><ListFilter size={15} />任务指令</span><ChevronRight size={14} /><span><Cpu size={16} />语义解析</span><ChevronRight size={14} />
      <span><Braces size={16} />结构化任务</span><ChevronRight size={14} /><span><CircleCheck size={15} />约束校验</span></div>
    <div className="labs-grid">
      <form className="panel content-panel" onSubmit={event => { event.preventDefault(); run(); }}>
        <header><h2>自然语言指令</h2><span className="mono subtle">ZH / EN</span></header>
        <label>任务说明<textarea value={instruction} maxLength={300} rows={6} onChange={e => { invalidate(); setInstruction(e.target.value); }} required /></label>
        <div className="example-row">{samples.map(sample => <button type="button" key={sample.title} className="chip" onClick={() => { invalidate(); setInstruction(sample.text); }}>{sample.title}</button>)}</div>
        <h3>输入环境状态</h3>
        <div className="form-grid"><label>电量 (%)<input type="number" min="0" max="100" required value={state.battery} onChange={e => change('battery', e.target.valueAsNumber)} /></label>
          <label>链路<select value={state.link} onChange={e => change('link', e.target.value as LanguageState['link'])}><option value="ok">正常</option><option value="lost">失联</option></select></label>
          <label>传感器<select value={state.sensor} onChange={e => change('sensor', e.target.value as LanguageState['sensor'])}><option value="ok">正常</option><option value="degraded">异常</option></select></label>
          <label>风况<select value={state.wind} onChange={e => change('wind', e.target.value as LanguageState['wind'])}><option value="calm">平风</option><option value="windy">强风</option></select></label></div>
        <div className="form-actions"><label className="grow">解析方法<select value={mode} onChange={e => { invalidate(); setMode(e.target.value as typeof mode); }}>
          <option value="both">小语言模型与规则对比</option><option value="model">小语言模型 · INT8</option><option value="rules">确定性规则</option></select></label>
          <button className="primary" disabled={busy || !instruction.trim()} type="submit"><Sparkles size={16} />{busy ? '推理中' : '解析指令'}</button></div>
      </form>
      <section className="panel content-panel mission-output"><header><h2>结构化任务</h2>{different ? <Status kind="amber">方法结果不同</Status> : active ? <Status kind="good">约束已通过</Status> : <Status>等待解析</Status>}</header>
        {busy && <p className="notice" role="status">正在本机加载模型或执行推理。</p>}
        <ErrorText>{notes.model?.error && `小语言模型 · ${notes.model.error}`}</ErrorText><ErrorText>{notes.rules?.error && `规则 · ${notes.rules.error}`}</ErrorText>
        {(model || rules) ? <>
          <div className="tab-bar results-tabs">{model && <button className={selected === 'model' ? 'active' : ''} onClick={() => setSelected('model')}>模型</button>}
            {rules && <button className={selected === 'rules' ? 'active' : ''} onClick={() => setSelected('rules')}>规则</button>}</div>
          <table className="data-table compare-fields"><thead><tr><th>字段</th>{model && <th>小语言模型</th>}{rules && <th>规则</th>}</tr></thead><tbody>
            {['任务', '设备', '目标数', '优先级', '结束方式', '诊断'].map((label, i) => <tr key={label}><td>{label}</td>{model && <td>{labels(model)[i]}</td>}{rules && <td>{labels(rules)[i]}</td>}</tr>)}
          </tbody></table>
          {active && <>
            <div className="readouts"><span>推理 {number(notes[selected]?.elapsedMs, 1)} ms</span>
              {notes[selected]?.confidence && <span>最低字段置信度 {percent(Math.min(...Object.values(notes[selected]!.confidence!)))}</span>}</div>
            <details className="code-disclosure"><summary>查看结构化 JSON</summary><pre>{JSON.stringify(active, null, 2)}</pre></details>
            <button className="primary" onClick={() => apply(active)}><Play size={14} />载入{selected === 'model' ? '模型' : '规则'}任务<ArrowRight size={15} /></button>
          </>}
        </> : <div className="module-empty"><Braces size={28} /><p>解析指令后可审阅任务、参数与诊断。</p></div>}
      </section>
    </div>
    {active && <section className="panel content-panel task-steps"><header><h2>计划分解</h2><span>{taskName(active.task)}</span></header>
      <ol>{missionSteps(active).map((step, i) => <li key={step}><b className="mono">{i + 1}</b><span>{step}</span>{i < 3 && <ArrowDown size={13} />}</li>)}</ol>
    </section>}
  </>;
}
