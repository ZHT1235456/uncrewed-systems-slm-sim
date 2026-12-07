import assert from 'node:assert/strict';
import test from 'node:test';
import { clearSegment, plan } from '../algorithms/planning/routes';
import { parseRules, validateConfig, validateMission } from '../algorithms/planning/mission';
import { Engine, runExperiment } from '../simulation/engine';
import { createConfig, SITES } from '../simulation/sites';

test('A* routes around an island and preserves the continuous clearance', () => {
  const start = { x: -35, z: 0 }, goal = { x: 39, z: 0 };
  const islands = [{ x: 0, z: 0, radius: 17, height: 4 }];
  assert.equal(plan(start, goal, islands, 4, 'direct'), null);
  const route = plan(start, goal, islands, 4, 'astar');
  assert.ok(route && route.length > 2);
  assert.deepEqual(route[0], start);
  assert.deepEqual(route.at(-1), goal);
  route.slice(1).forEach((p, i) => assert.ok(clearSegment(route[i], p, islands, 4)));
});

test('all eight preset missions end under the default seed', () => {
  for (const scene of SITES) {
    const result = runExperiment(createConfig(scene.id));
    assert.equal(result.state, 'completed', `${scene.id} ${result.logs.at(-1)?.text}`);
    assert.ok(result.readings.length > 0);
    assert.equal(result.metrics.collisions, 0);
    if (scene.id === 'recovery') assert.ok(result.metrics.recoverySeconds > 13);
    if (scene.id === 'energy') assert.ok(result.logs.some(row => row.text.includes('余量保护')));
    if (scene.id === 'flow') assert.ok(result.metrics.domainValue && result.metrics.domainValue > 0);
  }
});

test('the same seed reproduces physical observations across pause and reset', () => {
  const config = createConfig('survey', 81);
  const real = runExperiment(config);
  const interactive = new Engine(config);
  interactive.start();
  for (let i = 0; i < 45; i++) interactive.tick();
  interactive.pause();
  const paused = interactive.time;
  interactive.tick();
  assert.equal(interactive.time, paused);
  interactive.start();
  while (interactive.status === 'running') interactive.tick();
  const sample = interactive.result()!;
  const physical = (result: typeof sample) => result.readings.map(({ controlMs, ...row }) => row);
  assert.deepEqual(physical(sample), physical(real));
});

test('continuous loss of communication halts an experiment safely', () => {
  const config = createConfig('recovery');
  config.environment.communication = 'lost';
  const result = runExperiment(config);
  assert.equal(result.state, 'failed');
  assert.ok(result.logs.at(-1)?.text.includes('保持超时'));
  assert.equal(result.metrics.collisions, 0);
});

test('configuration and mission validation reject incompatible platforms and unsafe targets', () => {
  assert.throws(() => validateMission({ ...createConfig('sample').mission, platform: 'uav' }), /设备能力/);
  assert.throws(() => validateConfig({ ...createConfig(), customTargets: [{ x: 150, z: 12 }] }), /自定义/);
  assert.throws(() => validateConfig({ ...createConfig(), controllerGain: Infinity }), /配置/);
  const result = parseRules('高优先级，请在林溪口用无人艇采集水样；完成后返航；目标数3。', { battery: 18, link: 'lost', sensor: 'ok', wind: 'calm' });
  assert.equal(result.diagnosis, 'energy');
  assert.equal(result.count, 3);
  assert.equal(result.task, 'sample');
});
