import assert from 'node:assert/strict';
import test from 'node:test';
import { clearSegment, plan } from '../algorithms/planning/routes';
import { parseRules, validateConfig, validateMission } from '../algorithms/planning/mission';
import { createEngine, Engine, runExperiment } from '../simulation/engine';
import { replayFrame } from '../simulation/replay';
import { createConfig, createGameConfig, namedSite, SITES } from '../simulation/sites';
import { explicitCargoCount, explicitFleet, explicitTargetCount, fleetEntries, fleetOf, launchOffsets } from '../simulation/fleet';
import { airmailDeck, airmailGround, airmailHome, airmailHover, airmailStops } from '../simulation/airmail';
import { gradeLimit } from '../algorithms/planning/land';
import { ecoTasks } from '../simulation/ecology';
import { inPlot, landMap } from '../simulation/land';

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

test('single-device baseline configurations complete under the default seed', () => {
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

test('game presets run complete, distinct fleets across multiple seeds', () => {
  for (const scene of SITES) for (const seed of [42, 43, 44]) {
    const config = createGameConfig(scene.id, seed);
    const fleetSize = fleetEntries(fleetOf(config)).reduce((total, entry) => total + entry.count, 0);
    const engine = createEngine(config);
    assert.equal(engine.snapshot().vehicles.length, fleetSize);
    const result = runExperiment(config);
    assert.equal(result.state, 'completed', `${scene.id}/${seed} ${result.logs.at(-1)?.text}`);
    assert.equal(new Set(result.readings.map(row => row.vehicleId)).size, fleetSize);
    assert.equal(result.metrics.collisions, 0);
  }
});

test('airmail and freight cargo is allocated, travels with individual carriers, and is restored in playback', () => {
  for (const task of ['airmail', 'freight'] as const) {
    const config = createGameConfig(task), engine = new Engine(config);
    const baseline = engine.snapshot();
    const fleet = fleetOf(config);
    assert.equal(baseline.cargo.filter(item => item.status === 'waiting').length, 6);
    engine.start();
    while (engine.status === 'running' && !engine.cargo.some(item => item.status === 'loaded')) engine.tick();
    assert.ok(engine.snapshot().cargo.some(item => item.status === 'loaded' && item.carrier));
    while (engine.status === 'running') engine.tick();
    const result = engine.result()!;
    const pickups = result.observations!.filter(row => row.kind === 'pickup');
    const delivered = result.observations!.filter(row => row.kind === 'delivery');
    assert.equal(delivered.length, 6);
    assert.equal(new Set(delivered.map(row => row.vehicleId)).size, fleet.uav + fleet.usv);
    assert.ok(delivered.every(row => pickups.some(load => load.target === row.target && load.t < row.t && load.vehicleId === row.vehicleId)));
    assert.ok(replayFrame(result, result.time, baseline).cargo.every(item => item.status === 'delivered'));
  }
  assert.deepEqual(explicitFleet('三架无人机和2艘无人艇'), { uav: 3, usv: 2 });
  assert.equal(explicitCargoCount('用三艘无人艇送六箱'), 6);
  assert.equal(explicitTargetCount('4架无人机和2艘无人艇，5个目标'), 5);
});

test('the postal depot and every airmail pad sit on dry land at the simulated approach elevation', () => {
  const apron = launchOffsets.map(([x, z]) => ({ x: x + airmailHome.x, z: z + airmailHome.z }));
  for (const pad of [...apron, ...airmailStops]) {
    for (const x of [-4.4, 4.4]) for (const z of [-4.4, 4.4]) {
      assert.ok(airmailGround({ x: pad.x + x, z: pad.z + z }) > .35);
    }
  }
  for (const x of [-21, 21]) for (const z of [-5.15, 18.15]) {
    assert.ok(airmailGround({ x: airmailHome.x + x, z: airmailHome.z + z }) > 1);
  }
  const result = runExperiment(createGameConfig('airmail'));
  assert.ok(result.readings.every(row => row.height >= airmailGround(row) + .85));
  assert.ok(result.observations!.filter(row => row.kind === 'delivery').every(row => {
    const track = result.readings.filter(reading => reading.vehicleId === row.vehicleId);
    const closest = track.reduce((a, b) => Math.abs(a.t - row.t) < Math.abs(b.t - row.t) ? a : b);
    return Math.abs(closest.height - airmailDeck(row) - airmailHover) < 1;
  }));
  assert.equal(namedSite('用无人机执行岛间邮航')?.id, 'airmail');
  assert.equal(namedSite('港内箱货转运六箱货')?.id, 'freight');
  assert.equal(namedSite('给丘陵牧场上坡送饲料')?.id, 'pasture');
});

test('land work is assigned by capability, with coverage and grade constraints reported', () => {
  const farm = runExperiment(createGameConfig('farm'));
  const plan = farm.landPlan!;
  assert.ok(plan.headlandTurns! < plan.baselineTurns!);
  assert.equal(farm.observations?.filter(row => row.kind === 'crop-spray').length, 4);
  for (const row of farm.observations!.filter(row => row.kind === 'crop-spray')) {
    assert.equal(row.platform, 'uav');
    assert.ok(farm.observations!.some(seed => seed.kind === 'row-seeding' && seed.target === row.target - 1 && seed.t <= row.t));
  }
  assert.ok(farm.readings.some(reading => reading.spraying && reading.platform === 'uav'));
  assert.ok(farm.readings.every(reading => !reading.spraying || reading.phase === 'work'));
  const mountain = runExperiment(createGameConfig('mountain'));
  assert.ok(mountain.landPlan!.scheduledSeconds <= mountain.landPlan!.baselineSeconds);
  assert.ok(mountain.landPlan!.steepestGrade! <= gradeLimit.dog);
  assert.ok(mountain.observations!.filter(row => row.kind === 'trail-check').every(row => row.platform === 'dog'));
  const wind = runExperiment(createGameConfig('windfarm'));
  assert.deepEqual(new Set(wind.observations!.map(row => row.kind)), new Set(['tower-check', 'land-delivery']));
  assert.ok(wind.landPlan!.scheduledSeconds <= wind.landPlan!.baselineSeconds);
  const restored = replayFrame(wind, wind.time, createEngine(wind.config).snapshot());
  assert.equal(restored.cargo.filter(item => item.status === 'delivered').length, 8);

  const pasture = runExperiment(createGameConfig('pasture'));
  assert.deepEqual(new Set(pasture.observations!.map(row => row.kind)), new Set(['feed-delivery', 'forage-delivery', 'ridge-carry']));
  assert.equal(pasture.landCargo!.length, 12);
  const pastureBaseline = createEngine(pasture.config).snapshot();
  for (const crate of pasture.landCargo!) {
    assert.ok(crate.loadedAt! > 0);
    const frame = replayFrame(pasture, crate.loadedAt!, pastureBaseline);
    assert.equal(frame.cargo.find(item => item.id === crate.id)?.status, 'loaded');
    assert.ok(new Set(frame.cargo.filter(item => item.carrier).map(item => item.carrier)).size === frame.cargo.filter(item => item.carrier).length);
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

test('all ecological sites evolve after the work ends and replay their original measurements', () => {
  const firstIndicator = ['访花活跃', '牧草覆盖', '补植存活', '溶氧指数', '已回用物料'];
  for (const [index, id] of ecoTasks.entries()) {
    const config = createGameConfig(id);
    const row = runExperiment(config);
    const frames = row.ecologyFrames!;
    const last = frames.at(-1)!;
    assert.equal(last.day, last.days, id);
    assert.equal(last.indicators[0].name, firstIndicator[index]);
    assert.notDeepEqual(last.indicators, frames[0].indicators, id);
    assert.ok(row.time > row.observations!.at(-1)!.t, id);
    assert.equal(last.score, row.landPlan!.ecologyComparison!.find(item => item.policy === 'habitat')!.score, id);
    assert.ok(frames.every((frame, i) => !i || frame.t > frames[i - 1].t), id);
    assert.deepEqual(replayFrame(row, row.time, createEngine(config).snapshot()).ecology, last);
  }
});

test('orchard conservation, connected paddies and the mulberry material handoff have measurable effects', () => {
  const orchard = runExperiment(createGameConfig('orchard'));
  const comparison = orchard.landPlan!.ecologyComparison!;
  const careful = comparison.find(row => row.policy === 'habitat')!, rapid = comparison.find(row => row.policy === 'quick')!;
  assert.ok(careful.seconds > rapid.seconds && careful.indicators[0].value > rapid.indicators[0].value);
  assert.ok(careful.indicators[3].value < rapid.indicators[3].value);
  const noSpray = runExperiment({ ...orchard.config, spray: 'off' });
  assert.ok(noSpray.readings.every(row => !row.spraying));
  assert.ok(noSpray.observations!.every(row => row.kind !== 'orchard-spray'));

  const rice = runExperiment(createGameConfig('ricefish'));
  for (const feed of rice.observations!.filter(row => row.kind === 'fish-feed')) {
    const gate = rice.observations!.find(row => row.target === feed.target - 1);
    assert.ok(gate?.kind === 'open-sluice' && gate.t < feed.t);
  }
  const pond = runExperiment(createGameConfig('mulberry'));
  for (const crate of pond.landCargo!.filter(row => row.id % 3 !== 1)) {
    const previous = pond.observations!.find(row => row.target === crate.id - 1)!;
    assert.ok(crate.loadedAt! > previous.t);
  }
  for (const result of [rice, pond]) {
    const pools = landMap(result.config.site === 'ricefish' ? 'ricefish' : 'mulberry').pools!;
    assert.ok(result.readings.every(row => row.platform !== 'ugv' || !pools.some(pool => inPlot(row, pool))));
  }
});

test('continuous loss of communication halts an experiment safely', () => {
  const config = createConfig('recovery');
  config.environment.communication = 'lost';
  const result = runExperiment(config);
  assert.equal(result.state, 'failed');
  assert.ok(result.logs.at(-1)?.text.includes('保持超时'));
  assert.equal(result.metrics.collisions, 0);
});

test('floating objects drift independently and the boat verifies an aerial report', () => {
  const engine = new Engine(createConfig('debris'));
  const baseline = engine.snapshot();
  assert.deepEqual(baseline.floating.map(item => item.kind), ['bottle', 'float', 'crate', 'timber']);
  engine.start();
  for (let step = 0; step < 40; step++) engine.tick();
  const searching = engine.snapshot();
  assert.equal(searching.vehicles.find(vehicle => vehicle.platform === 'usv')?.phase, 'wait');
  assert.equal(searching.observations.length, 0);
  assert.ok(searching.floating.every((item, i) => item.x > baseline.floating[i].x + .5));
  while (engine.status === 'running') engine.tick();
  const result = engine.result()!;
  assert.equal(result.state, 'completed');
  assert.equal(result.metrics.completed, baseline.floating.length);
  for (const item of baseline.floating) {
    const detection = result.observations?.find(row => row.target === item.id && row.kind === 'detection');
    const verification = result.observations?.find(row => row.target === item.id && row.kind === 'verification');
    assert.equal(detection?.platform, 'uav');
    assert.equal(verification?.platform, 'usv');
    assert.ok(detection && verification && verification.t > detection.t);
    assert.ok(verification.x > item.x + 1);
  }
  const replay = replayFrame(result, result.time, baseline);
  assert.deepEqual(replay.floating, result.floatingFrames?.at(-1)?.objects);
  assert.ok(replay.floating.every(item => item.status === 'verified'));
});

test('survey uses independent courses and flow records observations during reciprocal transects', () => {
  const survey = new Engine(createConfig('survey')).snapshot();
  const air = survey.lines.find(line => line.kind === 'air-survey');
  const sound = survey.lines.find(line => line.kind === 'sounding');
  assert.ok(air && sound);
  assert.equal(air.start.z, air.end.z);
  assert.equal(sound.start.x, sound.end.x);

  const tide = createConfig('flow');
  const [outbound, inbound] = new Engine(tide).snapshot().lines;
  assert.deepEqual(outbound.start, inbound.end);
  assert.deepEqual(outbound.end, inbound.start);
  const measured = runExperiment(tide);
  assert.equal(measured.observations?.length, tide.mission.count);
  assert.ok(measured.observations?.every(row => row.kind === 'current' && (row.samples ?? 0) >= 8 && (row.value ?? 0) > .5));
  assert.ok(measured.readings.some(row => row.phase === 'observe' && row.speed > 2));

  const samples = runExperiment(createConfig('sample'));
  assert.equal(samples.observations?.filter(row => row.kind === 'water-sample').length, 4);
  for (const observation of samples.observations ?? []) {
    const held = samples.readings.filter(row => row.t > observation.t - 3 && row.t <= observation.t);
    assert.ok(held.length > 8 && held.every(row => row.phase === 'observe' && row.speed < 1.25));
  }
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
