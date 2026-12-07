import { useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Download, FolderOpen, FolderPlus, History, LocateFixed, Save } from 'lucide-react';
import { getSite, SITES } from '../../simulation/sites';
import type { RunConfig } from '../../simulation/types';
import { appName, asset } from '../lib/assets';
import { download, verifyCatalog } from '../lib/catalog';
import type { Catalog, Project } from '../lib/catalog';
import { ErrorText, Heading, Modal, Status } from './ui';

export function Workbench({ catalog, project, create, open, rename, importProject, loadScene, openSimulation, saved, storageError }:
  { catalog: Catalog; project: Project; create: (name: string) => void; open: (id: string) => void; rename: (name: string) => void;
    importProject: (workspace: Catalog) => void; loadScene: (id: RunConfig['site']) => void; openSimulation: () => void;
    saved: boolean; storageError: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [edit, setEdit] = useState<'create' | 'rename' | null>(null);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  return <>
    <Heading title="项目工作台" actions={<>
      <input type="file" ref={file} hidden accept="application/json,.json" aria-label="导入项目文件" onChange={async event => {
        const input = event.currentTarget;
        const source = input.files?.[0];
        if (!source) return;
        try {
          if (source.size > 16 * 1024 * 1024) throw new Error('项目文件超过 16 MiB');
          importProject(verifyCatalog(JSON.parse(await source.text())));
          setError('');
        } catch (err) { setError(err instanceof Error ? err.message : String(err)); }
        input.value = '';
      }} />
      <button className="secondary" onClick={() => file.current?.click()}><FolderOpen size={16} />打开项目文件</button>
      <button className="primary" onClick={() => { setName(''); setEdit('create'); }}><FolderPlus size={16} />新建项目</button>
    </>} />
    <ErrorText>{error || storageError}</ErrorText>
    <section className="workbench-hero" style={{ backgroundImage: `linear-gradient(90deg, #f9fdfffa 4%, #f5fbf9db 40%, #e8f5f238 71%, #e8f5f200 100%), url(${asset('generated/field-station.webp')})` }}>
      <div><div className="hero-brand"><img src={asset('branding/mark.png')} alt="" /><span>水域无人系统科研工作区</span></div>
        <h2>{appName}</h2><p>{project.name} <span> / </span> {getSite(project.config.site).location}</p>
        <button className="primary" onClick={openSimulation}><LocateFixed size={16} />打开三维仿真<ArrowRight size={15} /></button></div>
    </section>
    <section className="panel content-panel project-list"><header><h2>本地项目</h2><Status kind={saved ? 'good' : 'quiet'}>{saved ? '已写入本地' : '正在保存'}</Status></header>
      {catalog.projects.map(row => <div className="project-row" key={row.id}><FolderOpen size={20} /><div><strong>{row.name}</strong><small>{getSite(row.config.site).name} · {row.experiments.length} 次实验</small></div>
        <span className="mono saved-date">{row.updatedAt.slice(0, 10)}</span>
        {row.id === project.id ? <><button className="text-button" onClick={() => { setName(row.name); setEdit('rename'); }}>重命名</button><button className="text-button" onClick={() => download(`${row.name}.json`, JSON.stringify({ version: 1, active: row.id, projects: [row] }))}><Download size={14} />导出</button></> : <button className="secondary" onClick={() => open(row.id)}>打开<ArrowUpRight size={14} /></button>}
      </div>)}
      <div className="storage-note"><Save size={14} />场景与实验结果自动写入项目。</div>
    </section>
    <div className="section-heading"><div><History size={18} /><h2>场景目录</h2></div><span>{SITES.length} 个研究场景</span></div>
    <div className="site-gallery">{SITES.map(site => <button className="gallery-tile" key={site.id} onClick={() => loadScene(site.id)}>
      <img src={asset(`scenarios/${site.id}.webp`)} alt="" /><div><span className="mono">{site.code}</span><strong>{site.name}</strong><small>{site.category}</small></div><ArrowUpRight size={15} />
    </button>)}</div>
    {edit && <Modal title={edit === 'create' ? '新建项目' : '重命名项目'} onClose={() => setEdit(null)}><form className="dialog-form" onSubmit={event => {
      event.preventDefault();
      if (!name.trim()) return;
      if (edit === 'create') create(name.trim());
      else rename(name.trim());
      setEdit(null);
    }}><label>项目名称<input autoFocus value={name} maxLength={72} required onChange={e => setName(e.target.value)} /></label>
      <div className="form-actions"><button type="button" className="secondary" onClick={() => setEdit(null)}>取消</button><button className="primary" type="submit" disabled={!name.trim()}>保存</button></div>
    </form></Modal>}
  </>;
}
