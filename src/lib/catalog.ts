import { invoke, isTauri } from '@tauri-apps/api/core';
import { validateConfig } from '../../algorithms/planning/mission';
import { isEcoTask } from '../../simulation/ecology';
import { deviceId, platformIds } from '../../simulation/fleet';
import { createGameConfig, getSite } from '../../simulation/sites';
import type { Experiment, MissionObservation, RunConfig } from '../../simulation/types';

export interface Project { id: string; name: string; config: RunConfig; experiments: Experiment[]; updatedAt: string }
export interface Catalog { version: 1; active: string; projects: Project[] }

const observationKinds = new Set<MissionObservation['kind']>(['air-survey', 'sounding', 'current', 'water-sample',
  'surface-photo', 'inspection', 'wetland', 'detection', 'verification', 'reserve', 'recovery', 'pickup', 'delivery',
  'crop-scan', 'row-seeding', 'forest-photo', 'trail-check', 'blade-check', 'tower-check', 'land-delivery',
  'crop-spray', 'forest-delivery', 'feed-delivery', 'forage-delivery', 'ridge-carry',
  'flower-seed', 'orchard-watch', 'orchard-spray', 'orchard-cargo',
  'clover-seed', 'pasture-feed', 'rest-paddock', 'woodland-cargo', 'tree-plant',
  'fish-feed', 'open-sluice', 'carry-leaves', 'return-silt', 'pond-supply']);

export function newProject(name: string, config = createGameConfig()): Project {
  return { id: crypto.randomUUID(), name, config, experiments: [], updatedAt: new Date().toISOString() };
}

export function initialCatalog(): Catalog {
  const project = newProject('无人系统任务');
  return { version: 1, active: project.id, projects: [project] };
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('uncrewed-systems-research', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('workspace');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function browserStorage(catalog?: Catalog): Promise<unknown> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('workspace', catalog ? 'readwrite' : 'readonly');
    const store = tx.objectStore('workspace');
    const request = catalog ? store.put(catalog, 'catalog') : store.get('catalog');
    tx.oncomplete = () => { db.close(); resolve(request.result); };
    tx.onerror = () => { db.close(); reject(tx.error); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export function verifyCatalog(value: unknown): Catalog {
  if (!value || typeof value !== 'object') throw new Error('项目文件无效');
  const c = value as Catalog;
  if (c.version !== 1 || !Array.isArray(c.projects) || !c.projects.length || !c.projects.some(project => project?.id === c.active)) {
    throw new Error('项目文件版本或活动项目无效');
  }
  const unique = new Set<string>();
  for (const project of c.projects) {
    if (!project || typeof project.id !== 'string' || unique.has(project.id) || typeof project.name !== 'string' ||
        !project.name.trim() || project.name.length > 72 || !Array.isArray(project.experiments) || !Number.isFinite(Date.parse(project.updatedAt))) {
      throw new Error('项目名称、编号或实验归档无效');
    }
    unique.add(project.id);
    validateConfig(project.config);
    for (const row of project.experiments) {
      validateConfig(row.config);
      if (!['completed', 'failed'].includes(row.state) || !Number.isFinite(row.time) || row.time < 0 ||
          !Array.isArray(row.readings) || !Array.isArray(row.logs) || !Number.isFinite(row.metrics?.rmse) ||
          !Number.isFinite(Date.parse(row.recordedAt)) || typeof row.id !== 'string' ||
          row.readings.some(record => !record || !platformIds.includes(record.platform) || !Number.isFinite(record.x) || !Number.isFinite(record.t))) {
        throw new Error('存在无效的实验档案');
      }
      if (row.observations !== undefined && (!Array.isArray(row.observations) || row.observations.some(item =>
        !item || !observationKinds.has(item.kind) || !platformIds.includes(item.platform) ||
        ![item.t, item.x, item.z].every(Number.isFinite) || !Number.isInteger(item.target) ||
        (item.value !== undefined && !Number.isFinite(item.value))))) throw new Error('场景作业观测无效');
      if (row.landCargo !== undefined && (!Array.isArray(row.landCargo) || row.landCargo.some(item => !item ||
        !Number.isInteger(item.id) || !['waiting', 'loaded', 'delivered'].includes(item.status) ||
        ![item.pickup?.x, item.pickup?.z, item.destination?.x, item.destination?.z].every(Number.isFinite) ||
        (item.loadedAt !== undefined && (!Number.isFinite(item.loadedAt) || item.loadedAt < 0 || item.loadedAt > row.time))))) {
        throw new Error('陆地货件回放数据无效');
      }
      const frames = row.ecologyFrames;
      if (frames !== undefined) {
        const plots = getSite(row.config.site).anchors.length;
        if (!isEcoTask(row.config.site) || !Array.isArray(frames) || !frames.length || frames.some((frame, i) =>
          !frame || !Number.isFinite(frame.t) || frame.t < 0 || frame.t > row.time || i > 0 && frame.t <= frames[i - 1].t ||
          !Number.isInteger(frame.day) || !Number.isInteger(frame.days) || frame.days < 1 || frame.day < 0 || frame.day > frame.days ||
          ![frame.score, frame.targetScore].every(score => Number.isFinite(score) && score >= 0 && score <= 100) ||
          !Number.isInteger(frame.activePlot) || frame.activePlot < -1 || frame.activePlot >= plots ||
          !Array.isArray(frame.habitats) || frame.habitats.length !== plots ||
          frame.habitats.some(value => !Number.isFinite(value) || value < 0 || value > 1) ||
          !Array.isArray(frame.indicators) || frame.indicators.some(item => !item || typeof item.name !== 'string' ||
            !['%', 'kg'].includes(item.unit) || !Number.isFinite(item.value) || item.value < 0))) throw new Error('生态回放数据无效');
      }
      if (row.floatingFrames !== undefined && (!Array.isArray(row.floatingFrames) || row.floatingFrames.some((frame, i) =>
        !frame || !Number.isFinite(frame.t) || (i > 0 && frame.t <= row.floatingFrames![i - 1].t) || !Array.isArray(frame.objects) || frame.objects.some(item =>
          !item || !Number.isInteger(item.id) || ![item.x, item.z, item.yaw].every(Number.isFinite) ||
          !['bottle', 'float', 'crate', 'timber'].includes(item.kind) || !['unseen', 'located', 'verified'].includes(item.status))))) {
        throw new Error('漂浮物回放数据无效');
      }
    }
  }
  return c;
}

export async function loadCatalog() {
  const value = isTauri() ? await invoke('load_catalog') : await browserStorage();
  return value ? verifyCatalog(value) : initialCatalog();
}

let pending: Promise<unknown> = Promise.resolve();
export function saveCatalog(catalog: Catalog) {
  pending = pending.catch(() => undefined).then(() => isTauri() ? invoke('save_catalog', { catalog }) : browserStorage(catalog));
  return pending;
}

export function download(name: string, content: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement('a');
  anchor.download = name.replace(/[<>:"/\\|?*]+/g, '-');
  anchor.href = url;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

export function exportExperiment(result: Experiment, format: 'json' | 'csv') {
  if (format === 'json') return download(`${result.config.title}-${result.id.slice(0, 6)}.json`, JSON.stringify(result, null, 2));
  const keys = ['t', 'platform', 'vehicleId', 'x', 'z', 'height', 'speed', 'energyWh', 'battery', 'error', 'control', 'controlMs', 'linked'] as const;
  const csv = [keys.join(','), ...result.readings.map(row => keys.map(key => key === 'vehicleId' ? row.vehicleId ?? deviceId(row.platform) : row[key]).join(','))].join('\r\n');
  download(`${result.config.title}-${result.id.slice(0, 6)}.csv`, `\ufeff${csv}`, 'text/csv;charset=utf-8');
}
