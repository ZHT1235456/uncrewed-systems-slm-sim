import { useEffect, useRef, useState } from 'react';
import { Activity, ChevronDown, Cpu, Database, FlaskConical, FolderOpen, LocateFixed, MessageSquareText } from 'lucide-react';
import { AlgorithmLab, ResultsLab } from './components/ExperimentLabs';
import { DataLab } from './components/DataLab';
import { SimulationDesk } from './components/SimulationDesk';
import { TrainingCenter } from './components/TrainingCenter';
import { WindowControls } from './components/WindowControls';
import { Workbench } from './components/Workbench';
import { ErrorText } from './components/ui';
import { createConfig } from '../simulation/sites';
import type { Experiment, RunConfig } from '../simulation/types';
import { appName, asset } from './lib/assets';
import { initialCatalog, loadCatalog, newProject, saveCatalog } from './lib/catalog';
import type { Catalog, Project } from './lib/catalog';

const primary = [
  { id: 'mission', title: '任务工作台', icon: MessageSquareText },
  { id: 'results', title: '实验记录', icon: Activity },
  { id: 'projects', title: '项目管理', icon: FolderOpen },
] as const;
const research = [
  { id: 'simulation', title: '手动仿真', icon: LocateFixed },
  { id: 'algorithms', title: '算法实验', icon: FlaskConical },
  { id: 'training', title: '模型训练', icon: Cpu },
  { id: 'data', title: '数据集管理', icon: Database },
] as const;
type Page = (typeof primary[number] | typeof research[number])['id'];

export function App() {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [ready, setReady] = useState(false);
  const [storageEnabled, setStorageEnabled] = useState(false);
  const [saved, setSaved] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [active, setActive] = useState<Page>('mission');
  const [desk, setDesk] = useState<'language' | 'manual'>('language');
  const [replay, setReplay] = useState<Experiment | null>(null);
  const researchMenu = useRef<HTMLDetailsElement>(null);
  const project = catalog.projects.find(row => row.id === catalog.active)!;

  useEffect(() => {
    let ignore = false;
    loadCatalog().then(value => {
      if (!ignore) { setCatalog(value); setStorageEnabled(true); }
    }).catch(err => {
      if (!ignore) setStorageError(`项目册读取失败。可从备份打开项目文件。${String(err instanceof Error ? err.message : err)}`);
    }).finally(() => { if (!ignore) setReady(true); });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!ready || !storageEnabled) return;
    let stale = false;
    setSaved(false);
    saveCatalog(catalog).then(() => { if (!stale) { setSaved(true); setStorageError(''); } })
      .catch(err => { if (!stale) setStorageError(`项目写入失败。${String(err instanceof Error ? err.message : err)}`); });
    return () => { stale = true; };
  }, [catalog, ready, storageEnabled]);

  function update(edit: (project: Project) => Project, target = project.id) {
    setCatalog(old => ({ ...old, projects: old.projects.map(row => row.id === target ? { ...edit(row), updatedAt: new Date().toISOString() } : row) }));
  }
  function show(page: Page) {
    if (researchMenu.current) researchMenu.current.open = false;
    if (page === 'mission') { setDesk('language'); setReplay(null); }
    if (page === 'simulation') setDesk('manual');
    setActive(page);
    document.querySelector('.main-scroll')?.scrollTo(0, 0);
  }
  function configure(config: RunConfig) { setReplay(null); update(row => ({ ...row, config })); }
  function openScene(config: RunConfig) { configure(config); show('simulation'); }
  function record(results: Experiment[]) {
    update(row => ({ ...row, experiments: [...results.filter(result => !row.experiments.some(other => other.id === result.id)), ...row.experiments] }));
  }
  function create(name: string) {
    const next = newProject(name);
    setReplay(null);
    setCatalog(old => ({ ...old, active: next.id, projects: [next, ...old.projects] }));
  }
  function restore(source: Catalog) {
    const imported = source.projects.map(row => ({ ...row, id: crypto.randomUUID() }));
    const currentId = imported[source.projects.findIndex(row => row.id === source.active)].id;
    setStorageEnabled(true);
    setReplay(null);
    setCatalog(old => ({ ...old, active: currentId, projects: [...imported, ...old.projects] }));
  }

  return <div className="app-shell">
    <header className="topbar" data-tauri-drag-region>
      <button className="brand" onClick={() => show('mission')} title={appName} aria-label={appName}>
        <img src={asset('branding/mark.png')} alt="" />
        <strong>{appName}</strong>
      </button>
      <nav className="workspace-nav" aria-label="工作模块">
        {primary.map(({ id, title, icon: Icon }) => <button type="button" key={id} onClick={() => show(id)} className={active === id ? 'active' : ''}
          aria-current={active === id ? 'page' : undefined} title={title}><Icon size={15} /><span>{title}</span></button>)}
        <details ref={researchMenu} className={research.some(item => item.id === active) ? 'research-menu active' : 'research-menu'}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}
          onKeyDown={event => { if (event.key === 'Escape' && event.currentTarget.open) { event.currentTarget.open = false; event.currentTarget.querySelector('summary')?.focus(); } }}>
          <summary>研究工具<ChevronDown size={14} /></summary>
          <div className="research-options">{research.map(({ id, title, icon: Icon }) => <button type="button" key={id} onClick={() => show(id)}
            aria-current={active === id ? 'page' : undefined}><Icon size={16} />{title}</button>)}</div>
        </details>
      </nav>
      <div className="shell-actions"><span className="shell-project" title={project.name}><FolderOpen size={15} />{project.name}</span><WindowControls /></div>
    </header>
    <main className="main-scroll">
      {!ready ? <p className="notice">正在打开本地项目。</p> : <>
        {storageError && active !== 'projects' && <ErrorText>{storageError}</ErrorText>}
        <div hidden={active !== 'simulation' && active !== 'mission'}>
          <SimulationDesk key={project.id} mode={desk} config={project.config} onConfig={configure} onFinish={result => record([result])} result={replay}
            exitReplay={() => setReplay(null)} openResults={() => show('results')} />
        </div>
        {active === 'projects' && <Workbench catalog={catalog} project={project} create={create} rename={name => update(row => ({ ...row, name }))}
          open={id => { setReplay(null); setCatalog(old => ({ ...old, active: id })); }} importProject={restore} loadScene={site => openScene(createConfig(site))}
          openSimulation={() => { setReplay(null); show('simulation'); }} saved={saved} storageError={storageError} />}
        {active === 'algorithms' && <AlgorithmLab base={project.config} onRecord={record} />}
        {active === 'training' && <TrainingCenter />}
        {active === 'data' && <DataLab />}
        {active === 'results' && <ResultsLab results={project.experiments} replay={result => { setReplay(result); show('simulation'); }} reproduce={openScene} />}
      </>}
    </main>
  </div>;
}
