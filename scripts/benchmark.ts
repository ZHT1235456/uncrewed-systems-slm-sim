import { mkdirSync, writeFileSync } from 'node:fs';
import { runExperiment, ENGINE_VERSION } from '../simulation/engine';
import { createConfig, SITES } from '../simulation/sites';
import type { Experiment, Planner } from '../simulation/types';

const seeds = [42, 43, 44];
const planners: Planner[] = ['astar', 'direct'];
const runs: Experiment[] = [];
for (const scene of SITES) {
  for (const seed of seeds) {
    for (const planner of planners) {
      for (const controller of ['feedback', 'lqr'] as const) {
        runs.push(runExperiment({ ...createConfig(scene.id, seed), planner, controller }));
      }
    }
  }
}

const compact = runs.map(({ readings, logs, ...run }) => ({ ...run, observationCount: readings.length,
  haltReason: run.state === 'failed' ? logs.at(-1)?.text : undefined }));
const summary = planners.flatMap(planner => ['feedback', 'lqr'].map(controller => {
  const group = runs.filter(run => run.config.planner === planner && run.config.controller === controller);
  const successes = group.filter(run => run.state === 'completed');
  const avg = (read: (run: Experiment) => number) => successes.length ? successes.reduce((s, run) => s + read(run), 0) / successes.length : null;
  return { planner, controller, runs: group.length, success: successes.length, collisionRuns: group.filter(run => run.metrics.collisions).length,
    meanRmse: avg(run => run.metrics.rmse), meanTime: avg(run => run.time), meanEnergyWh: avg(run => run.metrics.energyWh),
    meanDistance: avg(run => run.metrics.distance), meanControlMs: avg(run => run.metrics.controlMs) };
}));
mkdirSync('experiments', { recursive: true });
writeFileSync('experiments/control-benchmark.json', JSON.stringify({ engine: ENGINE_VERSION, seeds, summary, runs: compact }, null, 2) + '\n');
const references = runs.filter(run => run.config.site === 'survey' && run.config.seed === 42 && run.config.planner === 'astar');
const csv = ['controller,platform,t,x,z,height,speed,battery,energyWh,error,control,controlMs,linked', ...references.flatMap(run =>
  run.readings.map(r => [run.config.controller, r.platform, r.t, r.x, r.z, r.height, r.speed, r.battery, r.energyWh, r.error, r.control, r.controlMs, r.linked].join(',')))];
writeFileSync('experiments/survey-trajectories.csv', csv.join('\n') + '\n');
console.table(summary);
