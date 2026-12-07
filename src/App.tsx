import { useEffect, useState } from 'react';
import { Activity, BookOpen, ChevronRight, Cpu, Database, FlaskConical, FolderOpen, LocateFixed, Radio, Waves, Workflow } from 'lucide-react';
import { isTauri } from '@tauri-apps/api/core';
import { AlgorithmLab, ResultsLab } from './components/ExperimentLabs';
import { DataLab } from './components/DataLab';
import { KnowledgeCenter } from './components/KnowledgeCenter';
import { MissionLab } from './components/MissionLab';
import { SimulationDesk } from './components/SimulationDesk';
import { TrainingCenter } from './components/TrainingCenter';
import { WindowControls } from './components/WindowControls';
import { Workbench } from './components/Workbench';
import { ErrorText, Status } from './components/ui';
import { createConfig } from '../simulation/sites';
import type { Experiment, Mission, RunConfig } from '../simulation/types';
import { appName, asset } from './lib/assets';
import { initialCatalog, loadCatalog, newProject, saveCatalog } from './lib/catalog';
import type { Catalog, Project } from './lib/catalog';

const navigation = [
  { id: 'projects', title: '项目工作台', icon: FolderOpen },
  { id: 'simulation', title: '三维仿真', icon: LocateFixed },
  { id: 'mission', title: '智能任务', icon: Workflow },
  { id: 'algorithms', title: '算法实验', icon: FlaskConical },
  { id: 'training', title: '模型训练', icon: Cpu },
  { id: 'data', title: '数据集管理', icon: Database },
  { id: 'results', title: '科研结果', icon: Activity },
  { id: 'knowledge', title: '文献与知识', icon: BookOpen },
] as const;
type Page = typeof navigation[number]['id'];

export function App() {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [ready, setReady] = useState(false);
  const [storageEnabled, setStorageEnabled] = useState(false);
  const [saved, setSaved] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [active, setActive] = useState<Page>('simulation');
  const [replay, setReplay] = useState<Experiment | null>(null);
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
  function show(page: Page) { setActive(page); document.querySelector('.main-scroll')?.scrollTo(0, 0); }
  function configure(config: RunConfig) { setReplay(null); update(row => ({ ...row, config })); }
  function openScene(config: RunConfig) { configure(config); show('simulation'); }
  function setMission(mission: Mission) { openScene({ ...createConfig(mission.task, project.config.seed), mission }); }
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
    <aside className="rail">
      <button className="brand" onClick={() => show('projects')} title={appName} aria-label={appName}>
        <img src={asset('branding/mark.png')} alt="" />
        <span><strong>基于小语言模型的<br />无人系统仿真平台</strong><small>RESEARCH PLATFORM</small></span>
      </button>
      <nav className="primary-nav" aria-label="工作模块">
        {navigation.map(({ id, title, icon: Icon }) => <button type="button" key={id} onClick={() => show(id)} className={active === id ? 'active' : ''}
          aria-current={active === id ? 'page' : undefined} title={title}><Icon size={17} strokeWidth={1.7} /><span>{title}</span>{active === id && <i />}</button>)}
      </nav>
      <div className="rail-footer">
        <button type="button" onClick={() => show('projects')} className="rail-project" title={project.name}><Waves size={19} /><span><strong>{project.name}</strong><small>本地项目</small></span><ChevronRight size={14} /></button>
        <div className="rail-runtime"><span><i />{isTauri() ? '桌面端' : '浏览器'}</span><span className="mono">v0.1.0</span></div>
      </div>
    </aside>
    <div className="stage">
      <header className="topbar" data-tauri-drag-region>
        <div className="crumb"><button onClick={() => show('projects')}><FolderOpen size={14} />{project.name}</button><ChevronRight size={13} /><span>{navigation.find(item => item.id === active)?.title}</span></div>
        <div className="shell-actions"><Status kind="good"><Radio size={14} />本地仿真</Status><WindowControls /></div>
      </header>
      <main className="main-scroll">
        {!ready ? <p className="notice">正在打开本地项目。</p> : <>
          {storageError && active !== 'projects' && <ErrorText>{storageError}</ErrorText>}
          <div hidden={active !== 'simulation'}>
            <SimulationDesk key={project.id} config={project.config} onConfig={configure} onFinish={result => record([result])} result={replay}
              exitReplay={() => setReplay(null)} openResults={() => show('results')} />
          </div>
          {active === 'projects' && <Workbench catalog={catalog} project={project} create={create} rename={name => update(row => ({ ...row, name }))}
            open={id => { setReplay(null); setCatalog(old => ({ ...old, active: id })); }} importProject={restore} loadScene={site => openScene(createConfig(site))}
            openSimulation={() => { setReplay(null); show('simulation'); }} saved={saved} storageError={storageError} />}
          {active === 'mission' && <MissionLab apply={setMission} />}
          {active === 'algorithms' && <AlgorithmLab base={project.config} onRecord={record} />}
          {active === 'training' && <TrainingCenter />}
          {active === 'data' && <DataLab />}
          {active === 'results' && <ResultsLab results={project.experiments} replay={result => { setReplay(result); show('simulation'); }} reproduce={openScene} />}
          {active === 'knowledge' && <KnowledgeCenter />}
        </>}
      </main>
    </div>
  </div>;
}
