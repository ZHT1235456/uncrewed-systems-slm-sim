import { readFileSync, writeFileSync } from 'node:fs';
import { runExperiment } from '../simulation/engine';
import { createConfig } from '../simulation/sites';
import type { Mission } from '../simulation/types';

const methods = ['encoder', 'lexical', 'rules'] as const;
type Method = typeof methods[number];
type Prediction = { id: string; reference: Mission; held: boolean } & Record<Method, Mission | null>;
const predictionsPath = process.argv[2] ?? 'ml/runs/mission-encoder-v1/predictions.json';
const predictions = JSON.parse(readFileSync(predictionsPath, 'utf8')) as Prediction[];
const cache = new Map<string, boolean>();
const fields = ['task', 'platform', 'count', 'priority', 'returnHome'] as const;

function executable(mission: Mission) {
  const key = JSON.stringify(fields.map(field => mission[field]));
  const stored = cache.get(key);
  if (stored !== undefined) return stored;
  const simulated = runExperiment({ ...createConfig(mission.task, 42), mission });
  const completed = simulated.state === 'completed';
  cache.set(key, completed);
  return completed;
}

const methodsReport = Object.fromEntries(methods.map(method => {
  let simulated = 0, aligned = 0, fulfilled = 0;
  for (const item of predictions) {
    const result = item[method];
    if (!result) continue;
    const completed = executable(result);
    const matchesRequest = fields.every(field => result[field] === item.reference[field]);
    simulated += Number(completed);
    aligned += Number(matchesRequest);
    fulfilled += Number(completed && matchesRequest);
  }
  return [method, { simulated, aligned, fulfilled, n: predictions.length }];
}));

const report = { seed: 42, environment: 'predicted task preset, default environment', n: predictions.length,
  distinctPhysicalConfigurations: cache.size, operationalFields: fields, methods: methodsReport };
writeFileSync('experiments/mission-execution.json', `${JSON.stringify(report, null, 2)}\n`, 'utf8');
console.table(methodsReport);
