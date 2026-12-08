import { Anchor, ArrowLeft, ArrowRight, ArchiveRestore, Download, Flower2, FolderDown, Mountain, Navigation2 as Drone, Package, Play, ScanLine, Trees, Waves, Wheat, Wind, X } from 'lucide-react';
import { useState } from 'react';
import { fleetPresets } from '../../simulation/fleet';
import { getSite } from '../../simulation/sites';
import type { Experiment, TaskId } from '../../simulation/types';
import type { Catalog, Project } from '../lib/catalog';
import { download, exportExperiment, verifyCatalog } from '../lib/catalog';
import { clockText } from './ui';
import { FleetCount } from './GameFleet';

const uses = [
  { label: '生态共生', tasks: ['orchard', 'grazing', 'woodland', 'ricefish', 'mulberry'], icon: Flower2 },
  { label: '农业', tasks: ['farm'], icon: Wheat },
  { label: '牧业', tasks: ['pasture'], icon: Mountain },
  { label: '林业', tasks: ['mountain'], icon: Trees },
  { label: '风电', tasks: ['windfarm'], icon: Wind },
  { label: '运输', tasks: ['airmail', 'freight'], icon: Package },
  { label: '测绘巡检', tasks: ['survey', 'inspect'], icon: ScanLine },
  { label: '水域观测', tasks: ['sample', 'flow', 'ecology'], icon: Waves },
  { label: '漂浮物', tasks: ['debris'], icon: Anchor },
  { label: '设备演练', tasks: ['energy', 'recovery'], icon: Drone },
] as const;

export function SceneSelect({ current, choose }: { current: TaskId; choose: (id: TaskId) => void }) {
  const [group, setGroup] = useState(() => Math.max(0, uses.findIndex(item => (item.tasks as readonly TaskId[]).includes(current))));
  return <aside className="scene-picker overlay-card" aria-label="场景选择">
    <div className="scene-types" role="tablist" aria-label="按用途选择">{uses.map(({ label }, i) => <button type="button" key={label} role="tab" aria-selected={group === i}
      onClick={() => setGroup(i)}>{label}</button>)}</div>
    {uses[group].tasks.map(id => {
      const scene = getSite(id), fleet = fleetPresets[id], Icon = uses[group].icon;
      return <button className="scene-choice" key={id} aria-current={id === current ? 'true' : undefined} onClick={() => choose(id)}>
        <span className="scene-choice-icon"><Icon size={19} strokeWidth={1.7} /></span>
        <span className="scene-choice-name"><b>{scene.name}</b><small>{scene.location}</small></span>
        <span className="scene-choice-fleet"><FleetCount fleet={fleet} compact /></span><ArrowRight size={15} />
      </button>;
    })}
  </aside>;
}

export function GameArchive({ catalog, project, close, replay, switchProject, importCatalog }: {
  catalog: Catalog; project: Project; close: () => void; replay: (row: Experiment) => void;
  switchProject: (id: string) => void; importCatalog: (source: Catalog) => void;
}) {
  const [page, setPage] = useState(0);
  const [failure, setFailure] = useState('');
  const size = 4, count = Math.max(1, Math.ceil(project.experiments.length / size));
  const cursor = Math.min(count - 1, page);
  const items = project.experiments.slice(cursor * size, (cursor + 1) * size);
  async function importFile(file?: File) {
    if (!file) return;
    try { importCatalog(verifyCatalog(JSON.parse(await file.text()))); setPage(0); setFailure(''); }
    catch { setFailure('备份无法打开'); }
  }
  return <div className="archive-scrim" onClick={close}><section className="archive-panel overlay-card" role="dialog" aria-label="任务记录" aria-modal="true" onClick={event => event.stopPropagation()}>
    <header><h2>任务记录</h2><button className="game-icon" onClick={close} aria-label="关闭任务记录"><X size={18} /></button></header>
    <div className="archive-tools">
      <select aria-label="项目" value={project.id} onChange={event => { setPage(0); switchProject(event.target.value); }}>
        {catalog.projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
      <label className="game-icon file-action" title="打开项目备份"><ArchiveRestore size={17} /><input className="visually-hidden" type="file" accept=".json,application/json"
        aria-label="打开项目备份" onChange={event => void importFile(event.target.files?.[0])} /></label>
      <button className="game-icon" aria-label="备份项目" title="备份项目" onClick={() => download(`${project.name}.json`, JSON.stringify({ version: 1, active: project.id, projects: [project] }, null, 2))}>
        <FolderDown size={17} /></button>
    </div>
    {failure && <p role="alert" className="archive-error">{failure}</p>}
    <div className="archive-items">{items.length ? items.map(row => <div className="archive-row" key={row.id}>
      <button className="archive-play" onClick={() => { close(); replay(row); }}><Play size={15} /><span><b>{getSite(row.config.site).name}</b>
        <small>{getSite(row.config.site).method}</small></span></button>
      <span className="archive-tally mono">{row.metrics.completed}/{row.metrics.targets}<small>{clockText(row.time)}</small></span>
      <button className="game-icon" aria-label="导出实验" title="导出实验" onClick={() => exportExperiment(row, 'json')}><Download size={16} /></button>
      <button className="game-icon archive-csv" title="导出轨迹 CSV" aria-label="导出轨迹 CSV" onClick={() => exportExperiment(row, 'csv')}>CSV</button>
    </div>) : <p className="archive-empty">还没有任务记录</p>}</div>
    {count > 1 && <footer className="archive-pager"><button className="game-icon" aria-label="上一页" disabled={cursor === 0} onClick={() => setPage(cursor - 1)}><ArrowLeft size={17} /></button>
      <span className="mono">{cursor + 1} / {count}</span><button className="game-icon" aria-label="下一页" disabled={cursor + 1 >= count} onClick={() => setPage(cursor + 1)}><ArrowRight size={17} /></button></footer>}
  </section></div>;
}
