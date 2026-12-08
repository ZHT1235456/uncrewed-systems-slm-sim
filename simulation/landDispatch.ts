import { coverPlot, groundDistance, polylineLength, TerrainRouter } from '../algorithms/planning/land';
import type { CoverageRoute, GroundRoute } from '../algorithms/planning/land';
import { deviceId, fleetEntries, fleetOf } from './fleet';
import { Ecology, ecologyHorizon, isEcoTask, orchardCrosswind, orchardStart } from './ecology';
import { makeEcoJobs } from './ecoJobs';
import type { LandMap } from './land';
import { STEP } from './sites';
import type { LandPlanSummary, LandPlatform, MissionObservation, Phase, Point, RunConfig } from './types';

export interface LandJob {
  id: number;
  plot: number;
  kind: MissionObservation['kind'];
  platform: LandPlatform;
  point: Point;
  path: Point[];
  dwell: number;
  requires?: number;
  coverage?: CoverageRoute;
  payload?: boolean;
  pickup?: Point;
}

export interface Motion {
  from: Point;
  to: Point;
  start: number;
  end: number;
  phase: Phase;
  job?: number;
  onboard?: number;
  spraying?: boolean;
  exposure?: number;
}

export interface DispatchUnit {
  id: string;
  platform: LandPlatform;
  rank: number;
  origin: Point;
  last: Point;
  finish: number;
  route: Motion[];
  allocations: LandJob[];
}

const transit: Record<LandPlatform, number> = { uav: 16, ugv: 7, dog: 2.7 };
const working: Record<LandPlatform, number> = { uav: 7, ugv: 4.3, dog: 1.8 };

function makeJobs(map: LandMap, config: RunConfig, fleet: LandPlatform[]) {
  if (isEcoTask(map.id)) return makeEcoJobs(map.id, map, config, fleet);
  const jobs: LandJob[] = [];
  map.targets.slice(0, config.mission.count).forEach((point, plot) => {
    let preceding: number | undefined;
    const platforms = map.id === 'farm' ? fleet.toSorted((a, b) => Number(a === 'uav') - Number(b === 'uav')) : fleet;
    for (const platform of platforms) {
      const id = jobs.length + 1, aerial = platform === 'uav';
      if (map.id === 'farm') {
        if (platform === 'dog') continue;
        const coverage = coverPlot(map.plots[plot], platform);
        jobs.push({ id, platform, plot, kind: aerial ? 'crop-spray' : 'row-seeding', point,
          path: coverage.points, coverage, dwell: 2, requires: aerial ? preceding : undefined });
        if (!aerial) preceding = id;
      } else if (map.id === 'mountain') {
        const target = aerial ? { x: point.x - 16, z: point.z + 12 } : point;
        jobs.push({ id, platform, plot, kind: aerial ? 'forest-delivery' : 'trail-check', point: target,
          path: [target], dwell: aerial ? 11 : 8, payload: aerial });
      } else if (map.id === 'pasture') {
        const target = platform === 'ugv' ? { x: point.x, z: 124 + 25 * Math.sin(point.x * .01) } :
          platform === 'dog' ? { x: point.x + 24, z: point.z - 26 } : point;
        jobs.push({ id, platform, plot, point: target,
          kind: aerial ? 'feed-delivery' : platform === 'ugv' ? 'forage-delivery' : 'ridge-carry',
          path: [target], dwell: aerial ? 11 : 7, payload: true });
      } else {
        const taskPoint = platform === 'dog' ? { x: point.x + 16, z: point.z + 7 } :
          platform === 'ugv' ? { x: point.x - 22, z: point.z + 24 } : { x: point.x + 25, z: point.z - 18 };
        jobs.push({ id, platform, plot, point: taskPoint, kind: platform === 'dog' ? 'tower-check' : 'land-delivery',
          path: [taskPoint], dwell: aerial ? 11 : 9, payload: platform !== 'dog' });
      }
    }
  });
  return jobs;
}

function spawnUnits(map: LandMap, roster: { platform: LandPlatform; count: number }[]): DispatchUnit[] {
  return roster.flatMap(({ platform, count }) => Array.from({ length: count }, (_, rank) => {
    const across = rank - (count - 1) / 2;
    const offset = platform === 'uav' ? [0, -23, 10] : platform === 'ugv' ? [19, 12, 12] : [0, 0, 6];
    const base = platform === 'dog' ? map.dogBase ?? map.depot : map.depot;
    const origin = { x: base.x + offset[0] + across * offset[2], z: base.z + offset[1] };
    return { id: deviceId(platform, rank), platform, rank, origin, last: origin, finish: 0, route: [], allocations: [] };
  }));
}

function stretch(path: Point[], start: number, seconds: number, phase: Phase, sprays = false): Motion[] {
  const length = polylineLength(path);
  if (length < .001) return [];
  let time = start;
  return path.slice(1).flatMap((point, i) => {
    const meters = groundDistance(path[i], point);
    if (meters < .001) return [];
    const motion = { from: path[i], to: point, start: time, end: time + seconds * meters / length, phase, spraying: sprays && i % 5 === 0 };
    time = motion.end;
    return [motion];
  });
}

export function motionAt(motion: Motion, time: number): Point {
  const f = motion.end > motion.start ? Math.max(0, Math.min(1, (time - motion.start) / (motion.end - motion.start))) : 1;
  return { x: motion.from.x + (motion.to.x - motion.from.x) * f, z: motion.from.z + (motion.to.z - motion.from.z) * f };
}

type Reservation = { id: string; point: Point; platform: LandPlatform };

class GroundReservations {
  private slots = new Map<number, Reservation[]>();
  private last = 0;

  private each(unit: DispatchUnit, motions: Motion[], check: (slot: number, point: Point) => boolean) {
    if (unit.platform === 'uav') return true;
    // Sample at 0.5 s resolution so opposing ground vehicles (up to 14 m/s closing speed) never tunnel through each other
    for (const motion of motions) for (let half = Math.ceil(motion.start * 2); half <= motion.end * 2; half++) {
      if (!check(half, motionAt(motion, half * 0.5))) return false;
    }
    return true;
  }

  fits(unit: DispatchUnit, motions: Motion[]) {
    return this.each(unit, motions, (slot, point) => !this.slots.get(slot)?.some(other => {
      const margin = unit.platform === other.platform ? unit.platform === 'ugv' ? 7.5 : 2 : 4.3;
      return other.id !== unit.id && groundDistance(point, other.point) < margin;
    }));
  }

  reserve(unit: DispatchUnit, motions: Motion[]) {
    this.each(unit, motions, (slot, point) => {
      const current = this.slots.get(slot) ?? [];
      current.push({ id: unit.id, point, platform: unit.platform });
      this.slots.set(slot, current);
      this.last = Math.max(this.last, slot);
      return true;
    });
  }

  shift(unit: DispatchUnit, motions: Motion[]) {
    const move = (delay: number) => delay ? motions.map(segment => ({ ...segment, start: segment.start + delay, end: segment.end + delay })) : motions;
    for (let delay = 0; delay <= 120; delay += 4) {
      const shifted = move(delay);
      if (this.fits(unit, shifted)) return shifted;
    }
    return motions.length ? move(Math.max(0, Math.ceil(this.last * 0.5) + 1 - motions[0].start)) : motions;
  }
}

interface LandSchedule {
  units: DispatchUnit[];
  jobs: LandJob[];
  summary: LandPlanSummary;
}

function forecast(map: LandMap, config: RunConfig, plan: LandSchedule) {
  if (!isEcoTask(map.id)) throw new Error('请选择共生场景');
  const model = new Ecology(map.id, config, map.targets.length);
  const jobs = new Map(plan.jobs.map(job => [job.id, job]));
  const horizon = ecologyHorizon(plan.summary.scheduledSeconds);
  for (const segment of plan.units.flatMap(unit => unit.route).filter(part => part.job).sort((a, b) => a.end - b.end)) {
    const job = jobs.get(segment.job!)!;
    const beforeTick = Math.max(0, (Math.ceil((segment.end - .0001) / STEP) - 1) * STEP);
    model.advance(beforeTick, horizon);
    model.apply(job.kind, job.plot, segment.exposure);
  }
  model.advance(horizon, horizon);
  const { score, indicators } = model.frame(horizon);
  return { policy: config.ecoPolicy ?? 'habitat', seconds: plan.summary.scheduledSeconds, score, indicators };
}

export function planLand(map: LandMap, config: RunConfig, compare = true): LandSchedule {
  const roster = fleetEntries(fleetOf(config)).flatMap(entry => entry.platform === 'usv' ? [] : [{ platform: entry.platform, count: entry.count }]);
  const jobs = makeJobs(map, config, roster.map(unit => unit.platform));
  const routers = { ugv: new TerrainRouter(map, 'ugv'), dog: new TerrainRouter(map, 'dog') };
  const cache = new Map<string, GroundRoute | null>();
  function connect(unit: DispatchUnit, to: Point, from = unit.last) {
    if (unit.platform === 'uav') return { points: [from, to], grade: 0, cost: groundDistance(from, to) };
    const key = `${unit.platform}:${from.x},${from.z}:${to.x},${to.z}`;
    if (!cache.has(key)) cache.set(key, routers[unit.platform].route(from, to, config.planner === 'direct'));
    return cache.get(key) ?? null;
  }
  const priority = (config.mission.priority === 'high' ? 1.09 : config.mission.priority === 'low' ? .86 : 1) *
    (isEcoTask(map.id) && config.ecoPolicy === 'quick' ? 1.14 : 1);
  function schedule(balanced: boolean, ordered = jobs) {
    const units = spawnUnits(map, roster);
    const finishTimes = new Map<number, number>();
    const reservations = new GroundReservations();
    const rotation = { uav: 0, ugv: 0, dog: 0 };
    let grade = 0;
    for (const job of ordered) {
      const compatible = units.filter(unit => unit.platform === job.platform);
      const first = rotation[job.platform]++ % compatible.length;
      const earliestWork = job.requires ? finishTimes.get(job.requires)! : 0;
      const build = (unit: DispatchUnit) => {
        const pickupPoint = job.pickup ?? unit.origin;
        const collect = job.payload ? connect(unit, pickupPoint) : undefined;
        const route = connect(unit, job.path[0], job.payload ? pickupPoint : unit.last);
        if (!route || collect === null) return [];
        const speed = transit[unit.platform] * priority;
        const loadTime = collect ? 6 : 0;
        const toDepot = (collect?.cost ?? 0) / speed;
        const travelTime = route.cost / speed;
        const workTime = polylineLength(job.path) / (working[unit.platform] * priority);
        const departure = Math.max(unit.finish, earliestWork - (job.pickup && job.requires ? toDepot : toDepot + loadTime + travelTime));
        const loaded = departure + toDepot + loadTime;
        const rawArrival = loaded + travelTime;
        const orchard = job.kind === 'orchard-spray';
        const spray = job.kind === 'crop-spray' || orchard;
        const habitat = config.ecoPolicy !== 'quick';
        const arrival = orchard && habitat ? orchardStart(config.environment, rawArrival) : rawArrival;
        const exposure = orchard ? (habitat ? .12 : .34) * (.43 + orchardCrosswind(config.environment, arrival) * .17) : undefined;
        const place = job.path.at(-1)!;
        const phase = job.payload ? 'deliver' : 'work';
        const pickup: Motion[] = collect ? [...stretch(collect.points, departure, toDepot, 'transit'),
          { from: pickupPoint, to: pickupPoint, start: loaded - loadTime, end: loaded, phase: 'load', onboard: job.id }] : [];
        const moves = reservations.shift(unit, [...pickup, ...stretch(route.points, loaded, travelTime, 'transit'),
          ...stretch(job.path, arrival, workTime, phase, spray),
          { from: place, to: place, start: arrival + workTime, end: arrival + workTime + job.dwell, phase, job: job.id, exposure }]);
        return [{ unit, moves, grade: Math.max(route.grade, collect?.grade ?? 0), finish: moves.at(-1)!.end, place }];
      };
      const order = [...compatible.slice(first), ...compatible.slice(0, first)];
      const choices = order.flatMap(build);
      if (!choices.length) return null;
      const choice = balanced ? choices.reduce((a, b) => b.finish < a.finish ? b : a) : choices[0];
      choice.unit.route.push(...choice.moves);
      choice.unit.allocations.push(job);
      choice.unit.last = choice.place;
      choice.unit.finish = choice.finish;
      finishTimes.set(job.id, choice.finish);
      reservations.reserve(choice.unit, choice.moves);
      grade = Math.max(grade, choice.grade);
    }
    if (config.mission.returnHome) for (const unit of units.filter(unit => unit.allocations.length)) {
      const path = connect(unit, unit.origin);
      if (!path) return null;
      const moves = reservations.shift(unit, stretch(path.points, unit.finish, path.cost / transit[unit.platform], 'return'));
      reservations.reserve(unit, moves);
      unit.route.push(...moves);
      unit.finish = unit.route.at(-1)!.end;
      grade = Math.max(grade, path.grade);
    }
    return { units, grade, time: Math.max(...units.map(unit => unit.finish)) };
  }

  const balanced = schedule(true), baseline = schedule(false);
  if (!balanced || !baseline) throw new Error('目标之间缺少可通行路线');
  const longLegsFirst = map.id === 'windfarm' ? schedule(true,
    jobs.slice().sort((a, b) => groundDistance(map.depot, b.point) - groundDistance(map.depot, a.point))) : null;
  const candidates = longLegsFirst ? [balanced, baseline, longLegsFirst] : [balanced, baseline];
  const selected = candidates.reduce((best, candidate) => candidate.time < best.time ? candidate : best);
  const summary: LandPlanSummary = {
    jobs: selected.units.flatMap(unit => unit.allocations.map(job => ({ id: job.id, point: job.point, kind: job.kind, vehicleId: unit.id }))),
    scheduledSeconds: selected.time, baselineSeconds: baseline.time,
    routeMeters: selected.units.reduce((sum, unit) => sum + unit.route.reduce((length, segment) => length + groundDistance(segment.from, segment.to), 0), 0),
  };
  if (map.id === 'farm' || map.id === 'orchard' && jobs.some(job => job.coverage)) {
    const lines = jobs.flatMap(job => job.coverage ? [job.coverage] : []);
    summary.rows = lines.reduce((sum, line) => sum + line.rows, 0);
    summary.headlandTurns = lines.reduce((sum, line) => sum + line.turns, 0);
    summary.baselineTurns = lines.reduce((sum, line) => sum + line.baselineTurns, 0);
  }
  if (roster.some(unit => unit.platform !== 'uav')) summary.steepestGrade = selected.grade;
  const plan = { units: selected.units, jobs, summary };
  if (compare && isEcoTask(map.id)) {
    const alternative: RunConfig = { ...config, ecoPolicy: config.ecoPolicy === 'quick' ? 'habitat' : 'quick' };
    summary.ecologyComparison = [forecast(map, config, plan), forecast(map, alternative, planLand(map, alternative, false))]
      .sort((a, b) => a.policy.localeCompare(b.policy));
  }
  return plan;
}
