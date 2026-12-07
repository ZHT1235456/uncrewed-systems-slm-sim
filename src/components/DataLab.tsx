import { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Database, Download, Search } from 'lucide-react';
import { DIAGNOSIS_NAMES, isLanguageState, taskIds, taskName, validateMission } from '../../algorithms/planning/mission';
import type { LanguageState } from '../../algorithms/planning/mission';
import type { Mission, TaskId } from '../../simulation/types';
import { localFile } from '../lib/assets';
import { download } from '../lib/catalog';
import { ErrorText, Heading, Modal, Status } from './ui';

const splits = ['train', 'validation', 'test'] as const;
type Split = typeof splits[number];
const splitNames = { train: '训练', validation: '验证', test: '测试' };
interface RecordRow { id: string; instruction: string; state: LanguageState; label: Mission; lang: 'zh' | 'en'; split: Split; template: string; site: string; heldPair: boolean }
interface Metadata { version: string; counts: Record<Split, number>; sha256: Record<Split, string>; testHeldPairs: number; seed: number }
interface EditorState { revision: number; entries: Record<string, { instruction: string; label: Mission }> }
const localKey = 'mission-data-v1-edits';
const pageSize = 16;

export function DataLab() {
  const [records, setRecords] = useState<RecordRow[]>([]);
  const [meta, setMeta] = useState<Metadata | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [split, setSplit] = useState<'all' | Split>('all');
  const [task, setTask] = useState('');
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<RecordRow | null>(null);
  const [draft, setDraft] = useState({ instruction: '', json: '' });
  const [editError, setEditError] = useState('');
  const [edits, setEdits] = useState<EditorState>(() => {
    try { return JSON.parse(localStorage.getItem(localKey) ?? 'null') ?? { revision: 0, entries: {} }; }
    catch { return { revision: 0, entries: {} }; }
  });

  useEffect(() => {
    const abort = new AbortController();
    async function fetchFile(name: string) {
      const result = await fetch(localFile(`datasets/v1/${name}`), { signal: abort.signal });
      if (!result.ok) throw new Error(`数据文件加载失败：${name}`);
      return result.text();
    }
    Promise.all([fetchFile('manifest.json'), ...splits.map(name => fetchFile(`${name}.jsonl`))]).then(([info, ...files]) => {
      setMeta(JSON.parse(info));
      setRecords(files.flatMap(source => source.trim().split('\n').map(line => JSON.parse(line) as RecordRow)));
    }).catch(err => { if (!abort.signal.aborted) setError(String(err.message ?? err)); })
      .finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, []);
  const current = useMemo(() => records.map(row => edits.entries[row.id] ? { ...row, ...edits.entries[row.id] } : row), [records, edits]);
  const filtered = useMemo(() => current.filter(row => (split === 'all' || row.split === split) && (!task || row.label.task === task) &&
    (!query.trim() || `${row.instruction} ${row.site} ${row.id}`.toLowerCase().includes(query.trim().toLowerCase()))), [current, query, split, task]);
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const index = Math.min(page, pages - 1);
  const version = edits.revision ? `v1.r${edits.revision}` : 'v1';
  const counters = taskIds.map(id => ({ id, count: current.reduce((sum, item) => sum + Number(item.label.task === id), 0) }));
  const maxCount = Math.max(1, ...counters.map(entry => entry.count));

  function save(next: EditorState) {
    localStorage.setItem(localKey, JSON.stringify(next));
    setEdits(next);
    setSelected(null);
  }

  return <>
    <Heading title="数据集管理" subtitle="双语任务指令、仿真环境状态与结构化监督标签" actions={<button className="secondary" disabled={!current.length} onClick={() => download(`mission-dataset-${version}.json`,
      JSON.stringify({ version, source: meta?.version, rows: current }))}><Download size={16} />导出当前版本</button>} />
    <ErrorText>{error}</ErrorText>
    <section className="panel content-panel"><header><h2><Database size={18} />任务语义语料</h2><Status kind="good">{version} · 合成数据</Status></header>
      <div className="metric-grid dataset-metrics"><div><span>样本总数</span><b>{meta ? records.length.toLocaleString('zh-CN') : '—'}</b></div>
        {splits.map(key => <div key={key}><span>{splitNames[key]}集</span><b>{meta?.counts[key].toLocaleString('zh-CN') ?? '—'}</b></div>)}
        <div><span>未见参数组合</span><b>{meta?.testHeldPairs ?? '—'}</b></div><div><span>本地样本修订</span><b>{Object.keys(edits.entries).length}</b></div></div>
      <div className="dataset-dist">{counters.map(item => <div key={item.id}><dt>{taskName(item.id)}</dt><dd><i style={{ width: `${item.count / maxCount * 100}%` }} /></dd><b className="mono">{item.count}</b></div>)}</div>
    </section>
    <section className="panel content-panel">
      <header><h2>指令记录</h2><div className="filter-row">
        <label className="search-field"><Search size={15} /><input value={query} placeholder="搜索指令或编号" aria-label="搜索指令" onChange={e => { setQuery(e.target.value); setPage(0); }} /></label>
        <select aria-label="数据划分" value={split} onChange={e => { setSplit(e.target.value as typeof split); setPage(0); }}><option value="all">所有划分</option>{splits.map(key => <option value={key} key={key}>{splitNames[key]}</option>)}</select>
        <select aria-label="任务类型" value={task} onChange={e => { setTask(e.target.value); setPage(0); }}><option value="">所有任务</option>{taskIds.map(id => <option key={id} value={id}>{taskName(id)}</option>)}</select>
      </div></header>
      {loading ? <p className="notice">正在加载数据。</p> : !filtered.length ? <p className="notice">当前条件下没有样本。</p> : <div className="scroller"><table className="data-table dataset-table">
        <thead><tr><th>指令</th><th>任务</th><th>划分</th><th>诊断标签</th><th>样本</th></tr></thead>
        <tbody>{filtered.slice(index * pageSize, (index + 1) * pageSize).map(row => <tr key={row.id}>
          <td><button className="text-button data-instruction" onClick={() => { setSelected(row); setDraft({ instruction: row.instruction, json: JSON.stringify(row.label, null, 2) }); setEditError(''); }}>{row.instruction}</button></td>
          <td>{taskName(row.label.task as TaskId)}</td><td>{splitNames[row.split]}</td><td>{DIAGNOSIS_NAMES[row.label.diagnosis]}</td><td className="mono">{row.id.slice(0, 8)}</td></tr>)}</tbody>
      </table></div>}
      <div className="pagination"><span>{filtered.length} 条 · 第 {index + 1} / {pages} 页</span><button className="secondary square" aria-label="上一页" disabled={index === 0} onClick={() => setPage(index - 1)}><ChevronLeft size={16} /></button><button className="secondary square" aria-label="下一页" disabled={index + 1 >= pages} onClick={() => setPage(index + 1)}><ChevronRight size={16} /></button></div>
    </section>
    {selected && <Modal title={`样本 ${selected.id.slice(0, 8)}`} onClose={() => setSelected(null)}>
      <form className="dialog-form" onSubmit={event => {
        event.preventDefault();
        try {
          const label = validateMission(JSON.parse(draft.json));
          const instruction = draft.instruction.trim();
          if (!instruction || !isLanguageState(selected.state)) throw new Error('样本指令或环境状态无效');
          if (current.some(row => row.id !== selected.id && row.instruction.normalize('NFKC').trim().toLowerCase() === instruction.normalize('NFKC').toLowerCase())) {
            throw new Error('该指令与其他样本重复');
          }
          save({ revision: edits.revision + 1, entries: { ...edits.entries, [selected.id]: { instruction, label } } });
        } catch (err) { setEditError(err instanceof Error ? err.message : String(err)); }
      }}>
        <p className="subtle">{selected.site} · {selected.template} · {splitNames[selected.split]}集{selected.heldPair ? ' · 未见参数组合' : ''}</p>
        <label>自然语言指令<textarea rows={3} value={draft.instruction} maxLength={300} onChange={e => setDraft({ ...draft, instruction: e.target.value })} required /></label>
        <details><summary>环境输入</summary><pre>{JSON.stringify(selected.state, null, 2)}</pre></details>
        <label>结构化标签<textarea className="mono" rows={9} value={draft.json} onChange={e => setDraft({ ...draft, json: e.target.value })} required /></label>
        <ErrorText>{editError}</ErrorText>
        <div className="form-actions">{edits.entries[selected.id] && <button className="secondary" type="button" onClick={() => {
          const entries = { ...edits.entries }; delete entries[selected.id];
          try { save({ revision: edits.revision + 1, entries }); } catch { setEditError('无法写入本地修订'); }
        }}>恢复原标签</button>}<button className="primary">保存为本地修订</button></div>
      </form>
    </Modal>}
  </>;
}
