import { useEffect, useState } from 'react';
import { GameStage } from './components/GameStage';
import { HomeScreen } from './components/HomeScreen';
import { RobotTraining } from './components/RobotTraining';
import { configuredFleet } from '../simulation/fleet';
import { createGameConfig } from '../simulation/sites';
import type { Experiment, RunConfig, TaskId } from '../simulation/types';
import { initialCatalog, loadCatalog, saveCatalog } from './lib/catalog';
import type { Catalog, Project } from './lib/catalog';
import './game.css';
import './home.css';

export function App() {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [ready, setReady] = useState(false);
  const [storageEnabled, setStorageEnabled] = useState(false);
  const [storageError, setStorageError] = useState('');
  const [screen, setScreen] = useState<'home' | 'game' | 'training'>('home');
  const [opened, setOpened] = useState(false);
  const [gameVersion, setGameVersion] = useState(0);
  const project = catalog.projects.find(row => row.id === catalog.active)!;

  useEffect(() => {
    let ignore = false;
    loadCatalog().then(value => {
      if (ignore) return;
      const projects = value.projects.map(row => row.config.fleet ? row : { ...row,
        config: { ...row.config, fleet: configuredFleet(row.config.mission, '') } });
      setCatalog({ ...value, projects });
      setStorageEnabled(true);
    }).catch(() => {
      if (!ignore) setStorageError('项目读取失败');
    }).finally(() => { if (!ignore) setReady(true); });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!ready || !storageEnabled) return;
    let stale = false;
    saveCatalog(catalog).then(() => { if (!stale) setStorageError(''); })
      .catch(() => { if (!stale) setStorageError('记录保存失败'); });
    return () => { stale = true; };
  }, [catalog, ready, storageEnabled]);

  function update(edit: (entry: Project) => Project) {
    const id = project.id;
    setCatalog(old => ({ ...old, projects: old.projects.map(row => row.id === id ? { ...edit(row), updatedAt: new Date().toISOString() } : row) }));
  }
  function configure(config: RunConfig) { update(row => ({ ...row, config })); }
  function record(result: Experiment) {
    update(row => row.experiments.some(previous => previous.id === result.id) ? row : { ...row, experiments: [result, ...row.experiments] });
  }
  function restore(source: Catalog) {
    const imported = source.projects.map(row => ({ ...row, id: crypto.randomUUID() }));
    const active = imported[source.projects.findIndex(row => row.id === source.active)].id;
    setStorageEnabled(true);
    setCatalog(old => ({ ...old, active, projects: [...imported, ...old.projects] }));
  }
  function enter(site?: TaskId) {
    if (site && site !== project.config.site) {
      configure(createGameConfig(site, project.config.seed));
      setGameVersion(value => value + 1);
    }
    setOpened(true);
    setScreen('game');
  }

  if (!ready) return <main className="game-loading" role="status">载入作业基地…</main>;
  return <div className="app-shell">
    {opened && <div hidden={screen !== 'game'}><GameStage key={`${project.id}:${gameVersion}`} active={screen === 'game'}
      returnHome={() => setScreen('home')} project={project} catalog={catalog} configure={configure} record={record}
      switchProject={id => setCatalog(old => ({ ...old, active: id }))} importCatalog={restore} storageError={storageError} /></div>}
    {screen !== 'game' && <HomeScreen tab={screen} switchTab={setScreen} current={project.config.site}
      opened={opened} enter={enter}>{screen === 'training' && <RobotTraining />}</HomeScreen>}
  </div>;
}
