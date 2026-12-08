import { useEffect, useState } from 'react';
import { GameStage } from './components/GameStage';
import { configuredFleet } from '../simulation/fleet';
import type { Experiment, RunConfig } from '../simulation/types';
import { initialCatalog, loadCatalog, saveCatalog } from './lib/catalog';
import type { Catalog, Project } from './lib/catalog';
import './game.css';

export function App() {
  const [catalog, setCatalog] = useState(initialCatalog);
  const [ready, setReady] = useState(false);
  const [storageEnabled, setStorageEnabled] = useState(false);
  const [storageError, setStorageError] = useState('');
  const project = catalog.projects.find(row => row.id === catalog.active)!;

  useEffect(() => {
    let ignore = false;
    loadCatalog().then(value => {
      if (ignore) return;
      const projects = value.projects.map(row => row.config.fleet ? row : { ...row,
        config: { ...row.config, fleet: configuredFleet(row.config.mission, '') } });
      setCatalog({ ...value, projects });
      setStorageEnabled(true);
    }).catch(error => {
      if (!ignore) setStorageError('项目读取失败。' + String(error instanceof Error ? error.message : error));
    }).finally(() => { if (!ignore) setReady(true); });
    return () => { ignore = true; };
  }, []);

  useEffect(() => {
    if (!ready || !storageEnabled) return;
    let stale = false;
    saveCatalog(catalog).then(() => { if (!stale) setStorageError(''); })
      .catch(error => { if (!stale) setStorageError('任务记录写入失败。' + String(error instanceof Error ? error.message : error)); });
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

  return ready ? <GameStage key={project.id} project={project} catalog={catalog} configure={configure} record={record}
    switchProject={id => setCatalog(old => ({ ...old, active: id }))} importCatalog={restore} storageError={storageError} /> :
    <main className="game-loading" role="status">载入场景…</main>;
}
