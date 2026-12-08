import { coverPlot } from '../algorithms/planning/land';
import { orchardPests } from './ecology';
import type { LandMap } from './land';
import type { LandJob } from './landDispatch';
import type { EcoTask, LandPlatform, Point, RunConfig } from './types';

export function makeEcoJobs(id: EcoTask, map: LandMap, config: RunConfig, fleet: LandPlatform[]) {
  const jobs: LandJob[] = [];
  const habitat = config.ecoPolicy !== 'quick';
  const has = (platform: LandPlatform) => fleet.includes(platform);
  const plots = map.targets.map((_, i) => i);
  if (id === 'orchard' && habitat) plots.sort((a, b) => orchardPests(config.seed, b) - orchardPests(config.seed, a));
  for (const plot of plots.slice(0, config.mission.count)) {
    const point = map.targets[plot];
    const offset = (x: number, z: number) => ({ x: point.x + x, z: point.z + z });
    function add(platform: LandPlatform, kind: LandJob['kind'], target: Point, options: Partial<LandJob> = {}) {
      const job = { id: jobs.length + 1, plot, kind, platform, point: target, path: [target], dwell: 8, ...options };
      jobs.push(job);
      return job.id;
    }
    switch (id) {
      case 'orchard': {
        if (has('ugv')) {
          const row = map.plots[plot], border = row.x + (plot % 2 ? 16 : -16);
          add('ugv', 'flower-seed', { x: border, z: row.z }, {
            path: [{ x: border, z: row.z + 61 }, { x: border, z: row.z - 61 }], dwell: 5,
          });
        }
        if (!has('uav')) break;
        add('uav', 'orchard-cargo', offset(0, 2), { payload: true });
        if (config.spray !== 'off' && (!habitat || orchardPests(config.seed, plot) >= .53)) {
          const row = map.plots[plot];
          const coverage = coverPlot({ ...row, width: habitat ? 9 : 13, depth: 137 }, 'uav');
          add('uav', 'orchard-spray', row, { coverage, path: coverage.points, dwell: 5 });
        } else {
          add('uav', 'orchard-watch', offset(0, -22), { dwell: 5, path: [offset(0, 0), offset(0, -120)] });
        }
        break;
      }
      case 'grazing': {
        if (has('uav')) add('uav', 'pasture-feed', offset(6, 10), { payload: true });
        if (has('ugv')) {
          add('ugv', 'clover-seed', point, { path: [offset(0, 10), point, offset(0, -12)], dwell: 7 });
        }
        if (has('dog')) add('dog', 'rest-paddock', offset(3, -31), { dwell: 9 });
        break;
      }
      case 'woodland': {
        const landing = offset(15, 10);
        const supply = has('uav') ? add('uav', 'woodland-cargo', landing, { payload: true }) : undefined;
        if (has('dog')) add('dog', 'tree-plant', point, { payload: true, pickup: supply ? landing : undefined, requires: supply, dwell: 9 });
        break;
      }
      case 'ricefish': {
        const gate = has('ugv') ? add('ugv', 'open-sluice', point, { dwell: 10 }) : undefined;
        if (has('uav')) add('uav', 'fish-feed', offset(-9, 4), { payload: true, requires: habitat ? gate : undefined });
        break;
      }
      case 'mulberry': {
        const pond = map.pools![plot];
        const leaves = { x: pond.x - pond.width / 2 - 12, z: point.z + 4 };
        const shed = offset(1, 10);
        const ground = has('ugv') ? 'ugv' : 'uav';
        const air = has('uav') ? 'uav' : 'ugv';
        const first = add(ground, 'carry-leaves', shed, { pickup: leaves, payload: true });
        const second = add(air, 'pond-supply', point, { pickup: shed, payload: true, requires: first });
        add(ground, 'return-silt', leaves, { pickup: point, payload: true, requires: second });
        break;
      }
    }
  }
  return jobs;
}
