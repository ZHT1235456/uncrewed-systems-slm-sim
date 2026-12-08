import { disturbance, integrate } from '../algorithms/control/dynamics';
import type { Disturbance } from '../algorithms/control/dynamics';
import { PLATFORM_NAMES, validateConfig } from '../algorithms/planning/mission';
import { clamp, distance, plan, pointSegment, routeLength, safePoint } from '../algorithms/planning/routes';
import { DebrisField, driftEstimate, findSafe, observationPoint, surveyLines } from './objectives';
import { deviceId, fleetOf, launchOffsets, taskUsesCargo } from './fleet';
import { airmailDeck, airmailGround, airmailHover } from './airmail';
import { isLandTask } from './land';
import { LandEngine } from './landEngine';
import { ENGINE_VERSION, initialMetrics } from './metrics';
import { getSite, seeded, STEP, X_LIMIT, Z_LIMIT } from './sites';
import type { Cargo, Experiment, FloatingFrame, Island, LogEntry, Metrics, MissionObservation, WaterPlatform as Platform, Point, Reading, RunConfig, RunState, Site, Snapshot, SurveyLine, Vehicle, TaskId } from './types';

export { ENGINE_VERSION };
const STEP_LIMIT = 360 / STEP;
const DWELL = { survey: 0, sample: 3.2, inspect: 2, ecology: 4.5, debris: 1.2, flow: 0, energy: .6, recovery: 1.5,
  airmail: 2, freight: 2.6 } satisfies Partial<Record<TaskId, number>>;

type Operation = 'transit' | 'station' | 'line' | 'search' | 'verify' | 'wait' | 'return' | 'load' | 'deliver';
interface Work { point: Point; operation: Operation; target?: number; line?: SurveyLine }
interface Leg extends Work { route: Point[] }
interface Agent {
  state: Vehicle<Platform>;
  origin: Point;
  rank: number;
  legs: Leg[];
  legIndex: number;
  node: number;
  dwell: number;
  lostSince: number | null;
  hold: Point;
  diverted: boolean;
  previousControl: number;
  controlMs: number;
  searchIndex: number;
  lastRouteStep: number;
  lineSum: number;
  lineSamples: number;
  lineSections: Set<number>;
}

const position = ({ x, z }: Point): Point => ({ x, z });
const contactName = (id: number) => 'D-' + String(id).padStart(2, '0');

export class Engine {
  readonly config: RunConfig;
  readonly site: Site;
  readonly readings: Reading[] = [];
  readonly logs: LogEntry[] = [];
  readonly agents: Agent[] = [];
  readonly goals: Point[];
  readonly obstacles: Island[];
  readonly routeObstacles: Island[];
  readonly debris: DebrisField | null;
  readonly cargo: Cargo[];
  readonly lines: SurveyLine[] = [];
  readonly observations: MissionObservation[] = [];
  readonly floatingFrames: FloatingFrame[] = [];
  readonly random: () => number;
  readonly phaseSeed: number;
  readonly stats = initialMetrics();
  status: RunState = 'ready';
  step = 0;
  private sumSquared = 0;
  private samples = 0;
  private safeSamples = 0;
  private quietSamples = 0;
  private observationSamples = 0;

  constructor(input: RunConfig) {
    validateConfig(input);
    this.config = structuredClone(input);
    this.site = getSite(input.site);
    this.random = seeded(input.seed);
    this.phaseSeed = this.random() * Math.PI * 2;
    this.goals = (input.customTargets ?? this.site.anchors).slice(0, input.mission.count)
      .map(p => findSafe(p, this.site.islands, 4));
    const physicalTarget = input.mission.task === 'inspect' ? { radius: 1.5, height: 5 } :
      input.mission.task === 'ecology' ? { radius: 4, height: .8 } : null;
    this.obstacles = physicalTarget ? [...this.site.islands, ...this.goals.map(point => ({ ...point, ...physicalTarget }))] : this.site.islands;
    const freightPiers: Island[] = input.site === 'freight'
      ? this.site.anchors.flatMap(point => [
          { x: point.x - 4.6, z: point.z - 9.4, radius: 5.2, height: 3 },
          { x: point.x + 4.6, z: point.z - 9.4, radius: 5.2, height: 3 },
        ])
      : [];
    this.routeObstacles = freightPiers.length ? [...this.obstacles, ...freightPiers] : this.obstacles;
    this.debris = input.mission.task === 'debris' ? new DebrisField(this.goals, input.seed, this.site.islands) : null;
    const mode = input.mission.platform;
    if (mode !== 'uav' && mode !== 'usv' && mode !== 'both') throw new Error('请选择陆地仿真');
    const platforms: Platform[] = mode === 'both' ? ['uav', 'usv'] : [mode];
    this.cargo = taskUsesCargo(input.mission.task) ? this.goals.map((destination, index) => ({
      id: index + 1, pickup: this.site.home[platforms[0]], destination, status: 'waiting', carrier: null,
    })) : [];
    this.stats.targets = this.goals.length * (this.debris || this.cargo.length ? 1 : platforms.length);
    try {
      this.lines.push(...surveyLines(input, this.goals, platforms, this.obstacles));
      const fleet = fleetOf(input);
      for (const platform of platforms) for (let rank = 0; rank < fleet[platform]; rank++) {
        this.agents.push(this.makeAgent(platform, rank, fleet[platform]));
      }
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
    if (this.status === 'ready') this.log('info', '任务约束已校验，参考航线已生成');
    this.capture();
    this.captureFloating();
  }

  get time() { return this.step * STEP; }

  private launchSlot(platform: Platform) {
    const home = this.site.home[platform];
    const candidates = [...launchOffsets, ...[26, -26, -13].flatMap(z => [0, 13, -13, 26, -26].map(x => [x, z] as const))];
    for (const [x, z] of candidates) {
      const point = { x: home.x + x, z: home.z + z };
      if (safePoint(point, this.obstacles, 4) && this.agents.every(a => a.state.platform !== platform || distance(a.origin, point) >= 12)) return point;
    }
    throw new Error('发航区域容纳不下这支编队');
  }

  private makeAgent(platform: Platform, rank: number, count: number): Agent {
    const origin = this.launchSlot(platform);
    const isUav = platform === 'uav';
    const { task, returnHome } = this.config.mission;
    const belongs = (index: number) => (task === 'flow' ? Math.floor(index / 2) : index) % count === rank;
    const lines = this.lines.filter(item => item.kind === (isUav ? 'air-survey' : task === 'flow' ? 'current' : 'sounding')).filter((_, index) => belongs(index));
    const searchIndex = Math.floor(this.goals.length * rank / count);
    let work: Work[];
    if (this.debris) {
      work = !isUav && this.config.mission.platform === 'both' ? [{ point: origin, operation: 'wait' }] :
        [{ point: this.goals[searchIndex], operation: 'search' }];
    } else if (this.cargo.length) {
      work = this.cargo.filter((_, index) => belongs(index)).flatMap(item => {
        item.pickup = origin;
        return [{ point: origin, operation: 'load', target: item.id }, { point: item.destination, operation: 'deliver', target: item.id }];
      });
    } else if (task === 'survey' || task === 'flow') {
      work = lines.flatMap(line => [{ point: line.start, operation: 'transit' }, { point: line.end, operation: 'line', line, target: line.id }]);
    } else {
      work = this.goals.map((goal, index) => ({ target: index + 1, operation: 'station',
        point: task === 'inspect' || task === 'ecology' ? observationPoint(goal, origin, this.obstacles, isUav ? 9 : 12) : goal })).filter((_, index) => belongs(index)) as Work[];
    }
    const total = this.debris ? this.goals.length : work.filter(item => ['station', 'line', 'deliver'].includes(item.operation)).length;
    if (!this.debris && work.length && (returnHome || task === 'energy')) work.push({ point: origin, operation: 'return' });
    const legs = work.map((item, index): Leg => ({ ...item, route: this.route(index ? work[index - 1].point : origin, item.point) }));
    const path = legs.flatMap((leg, i) => i === 0 ? leg.route : leg.route.slice(1));
    this.stats.plannedDistance += routeLength(path);
    const first = legs[0]?.route[1] ?? origin;
    const parked = this.site.id === 'airmail' ? airmailDeck(origin) + airmailHover : 2.6;
    const state: Vehicle<Platform> = { id: deviceId(platform, rank), platform, x: origin.x, z: origin.z, y: isUav ? (task === 'airmail' ? parked : 12 + rank * 3) : 0,
      yaw: Math.atan2(first.x - origin.x, first.z - origin.z), pitch: 0, roll: 0, vx: 0, vz: 0, vy: 0,
      surge: 0, sway: 0, yawRate: 0, speed: 0, battery: task === 'energy' ? 30 : 100, energyWh: 0,
      phase: !legs.length ? 'complete' : legs[0].operation === 'wait' ? 'wait' : legs[0].operation === 'search' ? 'search' : 'transit', linked: true,
      error: 0, control: 0, distance: 0, completed: 0, total, path, trail: [position(origin)] };
    return { state, origin, rank, legs, legIndex: 0, node: 1, dwell: 0, lostSince: null, hold: origin, diverted: false,
      previousControl: 0, controlMs: 0, searchIndex, lastRouteStep: 0, lineSum: 0, lineSamples: 0, lineSections: new Set() };
  }

  private route(from: Point, to: Point): Point[] {
    const start = performance.now();
    const route = plan(from, to, this.routeObstacles, 4, this.config.planner)
      ?? plan(from, to, this.obstacles, 4, this.config.planner);
    this.stats.planningMs += performance.now() - start;
    if (!route) throw new Error('目标 (' + to.x.toFixed(0) + ', ' + (-to.z).toFixed(0) + ') 无满足净距的路径');
    return route;
  }

  private log(level: LogEntry['level'], text: string) {
    this.logs.push({ t: this.time, level, text });
  }

  private record(a: Agent, kind: MissionObservation['kind'], target: number, at: Point, value?: number, samples?: number) {
    this.observations.push({ ...position(at), t: this.time, platform: a.state.platform, vehicleId: a.state.id, kind, target, value, samples });
  }

  private fail(text: string) {
    this.status = 'failed';
    for (const a of this.agents) if (a.state.phase !== 'complete') a.state.phase = 'abort';
    this.log('error', text);
  }

  start() {
    if (this.status === 'ready' || this.status === 'paused') {
      if (this.status === 'ready') this.log('info', '启动固定步长仿真');
      this.status = 'running';
    }
  }

  pause() { if (this.status === 'running') this.status = 'paused'; }

  private updateRoute(a: Agent, point: Point) {
    const current = a.legs[a.legIndex];
    current.route = this.route(a.state, point);
    current.point = point;
    a.node = 1;
    a.lastRouteStep = this.step;
    a.state.path = [...current.route, ...a.legs.slice(a.legIndex + 1).flatMap(leg => leg.route)];
  }

  private assign(a: Agent, work: Work) {
    const route = work.operation === 'wait' ? [position(a.state), work.point] : this.route(a.state, work.point);
    a.legs = [{ ...work, route }];
    a.legIndex = 0;
    a.node = 1;
    a.dwell = 0;
    a.lastRouteStep = this.step;
    a.state.path = route;
  }

  private linkState(t: number) {
    const { communication } = this.config.environment;
    if (communication === 'lost') return false;
    const faultStart = 18 + this.config.seed % 7;
    return communication === 'ok' || t < faultStart || t >= faultStart + 14;
  }

  private complete(a: Agent, returning: boolean) {
    const v = a.state;
    v.phase = 'complete';
    v.speed = v.vx = v.vz = v.vy = v.control = v.yawRate = 0;
    v.roll = v.pitch = 0;
    if (returning && this.config.mission.task === 'energy') this.record(a, 'reserve', 0, v, v.battery);
    this.log('info', PLATFORM_NAMES[v.platform] + (returning ? '到达起始站' : '结束观测'));
  }

  private advance(a: Agent) {
    const leg = a.legs[a.legIndex];
    if (leg.operation === 'line' || leg.operation === 'station' || leg.operation === 'deliver') {
      a.state.completed++;
      this.log('info', a.state.id + ' 完成目标 ' + a.state.completed + '/' + a.state.total);
    }
    a.legIndex++;
    a.dwell = 0;
    a.node = 1;
    a.lineSum = 0;
    a.lineSamples = 0;
    a.lineSections.clear();
    if (a.legIndex === a.legs.length) this.complete(a, leg.operation === 'return');
  }

  private search(a: Agent, d: Disturbance) {
    const goal = this.goals[a.searchIndex % this.goals.length];
    const speed = driftEstimate(d, this.config.environment.wind);
    const estimateTime = Math.min(180, this.time + 7);
    const point = findSafe({ x: clamp(goal.x + speed.x * estimateTime, -X_LIMIT + 7, X_LIMIT - 7),
      z: clamp(goal.z + speed.z * estimateTime, -Z_LIMIT + 7, Z_LIMIT - 7) }, this.obstacles, 4);
    this.assign(a, { operation: 'search', point });
  }

  private planDebris(a: Agent, d: Disturbance, field: DebrisField) {
    const v = a.state;
    const airborne = v.platform === 'uav';
    const collaborative = this.config.mission.platform === 'both';
    const observations = field.observe(v, airborne ? 31 : 20, this.time,
      driftEstimate(d, this.config.environment.wind), airborne || !collaborative);
    for (const item of observations) {
      if (airborne) v.completed++;
      this.record(a, 'detection', item.id, item);
      this.log('info', PLATFORM_NAMES[v.platform] + '定位漂浮物 ' + contactName(item.id));
    }
    const finished = airborne ? field.objects.every(item => item.status !== 'unseen') : field.objects.every(item => item.status === 'verified');
    if (finished) {
      if (this.config.mission.returnHome) this.assign(a, { point: a.origin, operation: 'return' });
      else this.complete(a, false);
      return true;
    }
    const leg = a.legs[a.legIndex];
    if (airborne) return;
    if (leg.operation === 'verify') {
      if (this.step - a.lastRouteStep >= 35) this.updateRoute(a, field.predict(leg.target!, this.time));
      return;
    }
    const reserved = new Set(this.agents.filter(other => other !== a).flatMap(other => {
      const current = other.legs[other.legIndex];
      return current?.operation === 'verify' && current.target !== undefined ? [current.target] : [];
    }));
    const report = field.closestReport(v, this.time, reserved);
    if (report) {
      this.assign(a, { point: field.predict(report.id, this.time), operation: 'verify', target: report.id });
      this.log('info', '无人艇按观测位置接近 ' + contactName(report.id));
    } else if (!collaborative && leg.operation !== 'search') {
      this.search(a, d);
    }
  }

  private sampleLine(a: Agent, line: SurveyLine, d: Disturbance) {
    const v = a.state;
    const length = distance(line.start, line.end);
    const dx = line.end.x - line.start.x, dz = line.end.z - line.start.z;
    const ratio = ((v.x - line.start.x) * dx + (v.z - line.start.z) * dz) / length ** 2;
    if (this.step % 4 || v.speed < .85 || ratio < .07 || ratio > .93 || pointSegment(v, line.start, line.end) > 3.5) return;
    a.lineSamples++;
    a.lineSections.add(Math.floor(ratio * 10));
    if (line.kind === 'current') {
      const shear = .70 + .3 * Math.sin(Math.PI * ratio);
      a.lineSum += Math.max(0, shear * Math.hypot(d.flow.x, d.flow.z) + d.measure.x * .09);
    } else if (line.kind === 'sounding') {
      const bank = Math.min(...this.site.islands.map(island => distance(v, island) - island.radius));
      a.lineSum += clamp(1.2 + bank * .095 + Math.sin(v.z * .05) + d.measure.z, .5, 18);
    }
  }

  private recordLeg(a: Agent, leg: Leg, d: Disturbance) {
    const target = leg.target!;
    if (leg.line) {
      if (a.lineSections.size < 8) throw new Error('测线有效采样覆盖不足 80%');
      const value = leg.line.kind === 'air-survey' ? distance(leg.line.start, leg.line.end) * a.lineSections.size / 10 : a.lineSum / a.lineSamples;
      this.record(a, leg.line.kind, target, a.state, value, a.lineSamples);
      return;
    }
    const { task } = this.config.mission;
    if (task === 'sample') {
      const seawater = clamp((this.goals[target - 1].z + 65) / 135, 0, 1);
      if (a.state.platform === 'usv') this.record(a, 'water-sample', target, a.state, 4 + 27 * seawater + d.measure.x * .3);
      else this.record(a, 'surface-photo', target, a.state);
    }
    if (task === 'inspect') this.record(a, 'inspection', target, a.state, distance(a.state, this.goals[target - 1]));
    if (task === 'ecology') this.record(a, 'wetland', target, a.state, distance(a.state, this.goals[target - 1]));
  }

  private cargoEvent(a: Agent, leg: Leg) {
    const item = this.cargo[leg.target! - 1];
    if (leg.operation === 'load') {
      item.status = 'loaded';
      item.carrier = a.state.id;
      this.record(a, 'pickup', item.id, item.pickup);
      this.log('info', a.state.id + ' 装载货件 ' + item.id);
    } else {
      item.status = 'delivered';
      item.carrier = null;
      this.record(a, 'delivery', item.id, item.destination);
      this.log('info', a.state.id + ' 交付货件 ' + item.id);
    }
  }

  private steerBoat(a: Agent, target: Point) {
    const v = a.state, remaining = distance(v, target);
    if (remaining < 2.5) return target;
    const isUav = v.platform === 'uav';
    const dx = (target.x - v.x) / remaining, dz = (target.z - v.z) / remaining;
    const detectRange = isUav ? 11 : 15;
    const minLateral = isUav ? 3.8 : 5.8;
    let avoidX = 0, avoidZ = 0;
    for (const other of this.agents) {
      const neighbor = other.state;
      if (neighbor.platform !== v.platform || other === a) continue;
      if (isUav && Math.abs(v.y - neighbor.y) > 4.2) continue;
      const dist = distance(v, neighbor);
      if (dist >= detectRange) continue;
      const rx = neighbor.x - v.x, rz = neighbor.z - v.z;
      const forward = dx * rx + dz * rz;
      const lateral = dz * rx - dx * rz;
      if (forward <= -1.2 || Math.abs(lateral) > minLateral) continue;
      // Starboard (right-hand) COLREGs evasive shift; stronger as distance shrinks
      const urgency = 1 - dist / detectRange;
      const side = lateral > 0.35 ? -1 : 1;
      const shift = side * (minLateral + 2.2) * (0.6 + urgency * 0.8);
      avoidX += dz * shift;
      avoidZ -= dx * shift;
    }
    if (Math.hypot(avoidX, avoidZ) > 0.1) {
      const next = { x: v.x + dx * 5 + avoidX, z: v.z + dz * 5 + avoidZ };
      if (safePoint(next, this.routeObstacles, 3)) return next;
    }
    return target;
  }

  private update(a: Agent, d: Disturbance) {
    const { state: v } = a;
    if (v.phase === 'complete') return;
    const { mission, controller, controllerGain } = this.config;
    const t = this.time;
    const isUav = v.platform === 'uav';
    v.linked = this.linkState(t);
    if (!v.linked) {
      if (a.lostSince === null) {
        a.lostSince = t;
        a.hold = position(v);
        this.log('warn', PLATFORM_NAMES[v.platform] + '失联，进入保持状态');
      }
      v.phase = 'hold';
      if (t - a.lostSince > 42) throw new Error('链路保持超时，实验终止');
    } else if (a.lostSince !== null) {
      const outage = t - a.lostSince;
      this.stats.recoverySeconds = Math.max(this.stats.recoverySeconds, outage);
      a.lostSince = null;
      this.updateRoute(a, a.legs[a.legIndex].point);
      this.record(a, 'recovery', 0, v, outage);
      this.log('info', PLATFORM_NAMES[v.platform] + '恢复链路并重算航线');
    }

    if (v.linked && a.legs[a.legIndex].operation !== 'return' && v.battery < (mission.task === 'energy' ? 23 : 12)) {
      a.diverted = true;
      this.assign(a, { point: a.origin, operation: 'return' });
      this.log('warn', PLATFORM_NAMES[v.platform] + '触发余量保护并返程');
    }
    if (this.debris && v.linked && a.legs[a.legIndex].operation !== 'return' && this.planDebris(a, d, this.debris)) return;

    const leg = a.legs[a.legIndex];
    const terminal = a.node === leg.route.length - 1;
    const radius = terminal ? (isUav ? 1.8 : 2.5) : (isUav ? 2.35 : 2.65);
    const arrived = Boolean(v.linked && distance(v, leg.route[a.node]) < radius);
    if (arrived && !terminal) a.node++;
    const target = v.linked ? this.steerBoat(a, leg.route[a.node]) : a.hold;
    const atEnd = arrived && terminal;
    const quiet = mission.task === 'ecology';
    const handlingCargo = leg.operation === 'load' || leg.operation === 'deliver';
    const islandFlight = isUav && this.site.id === 'airmail' && mission.task === 'airmail';
    const landing = islandFlight && (handlingCargo || leg.operation === 'return');
    const hoverHeight = landing ? airmailDeck(leg.point) + airmailHover : 2.6;
    const spot = leg.operation === 'verify' ? this.debris?.contacts[leg.target! - 1].object : undefined;
    const closeToObject = spot && distance(v, spot) <= 3.8;
    if (v.linked) {
      v.phase = leg.operation === 'return' ? 'return' : leg.operation === 'wait' ? 'wait' :
        leg.operation === 'search' ? 'search' : leg.operation === 'verify' ? 'intercept' :
        handlingCargo && atEnd ? leg.operation === 'load' ? 'load' : 'deliver' :
        leg.operation === 'line' || (leg.operation === 'station' && atEnd) ? 'observe' : 'transit';
    }

    const speed = (isUav ? 7.1 : 4) * (mission.priority === 'high' ? 1.10 : mission.priority === 'low' ? .85 : 1) * (quiet ? .58 : 1);
    const cruise = (quiet || (isUav && mission.task === 'survey') ? 16 : 12) + a.rank * 3;
    let flightHeight = cruise;
    if (isUav && v.linked && (handlingCargo || landing) && terminal && distance(v, leg.point) < 7) flightHeight = hoverHeight;
    else if (islandFlight) {
      const lead = Math.min(1, 18 / Math.max(1, distance(v, target)));
      const ahead = { x: v.x + lead * (target.x - v.x), z: v.z + lead * (target.z - v.z) };
      flightHeight = Math.max(cruise, airmailGround(v) + 5, airmailGround(ahead) + 5);
    }
    const command = { target, maxSpeed: !v.linked ? 1.1 : atEnd || closeToObject ? 1.2 : speed,
      stop: !v.linked || terminal, height: flightHeight };
    const start = performance.now();
    integrate(v, command, d, STEP, controller, controllerGain);
    a.controlMs = performance.now() - start;
    // Soft hull-separation guard so converging USVs/UAVs never physically clip through each other
    for (const other of this.agents) {
      if (other === a || other.state.platform !== v.platform) continue;
      if (isUav && Math.abs(v.y - other.state.y) > 3.5) continue;
      const minSep = isUav ? 3.2 : 5.2;
      const sepDx = v.x - other.state.x, sepDz = v.z - other.state.z;
      const sepDist = Math.hypot(sepDx, sepDz);
      if (sepDist < minSep && sepDist > 0.01) {
        const push = (minSep - sepDist) * 0.45;
        const cand = { x: v.x + (sepDx / sepDist) * push, z: v.z + (sepDz / sepDist) * push };
        if (safePoint(cand, this.routeObstacles, 1.2)) { v.x = cand.x; v.z = cand.z; }
      }
    }
    // Concrete freight pier fender deflection so boats slide cleanly along pier bumpers and never clip inside
    if (this.site.id === 'freight' && !isUav) {
      for (const pier of this.site.anchors) {
        const cx = pier.x, cz = pier.z - 9;
        const halfW = 10.6, halfD = 6.6; // 18x10 concrete pier + boat half-beam clearance
        const dx = v.x - cx, dz = v.z - cz;
        if (Math.abs(dx) < halfW && Math.abs(dz) < halfD) {
          const penX = halfW - Math.abs(dx);
          const penZ = halfD - Math.abs(dz);
          if (penZ <= penX) v.z = cz + (dz >= 0 ? halfD : -halfD);
          else v.x = cx + (dx >= 0 ? halfW : -halfW);
        }
      }
    }
    this.stats.controlMs += a.controlMs;
    v.error = pointSegment(v, leg.route[a.node - 1], leg.route[a.node]);
    this.sumSquared += v.error ** 2;
    this.stats.maxError = Math.max(this.stats.maxError, v.error);
    this.stats.controlVariation += Math.abs(a.previousControl - v.control);
    a.previousControl = v.control;
    this.samples++;
    const aboveGround = !islandFlight || v.y > airmailGround(v) + .85;
    const safe = safePoint(v, this.obstacles, .65) && aboveGround && v.battery > 2;
    if (!safe) {
      if (v.battery > 2) this.stats.collisions++;
      throw new Error(v.battery <= 2 ? '到达最低能源限制' : '接触岸线、作业设施或离开实验边界');
    }
    this.safeSamples++;
    if (quiet) {
      this.observationSamples++;
      if (v.speed < (isUav ? 4.6 : 2.7)) this.quietSamples++;
    }

    if (!v.linked || leg.operation === 'wait') { a.dwell = 0; return; }
    if (spot) {
      a.dwell = closeToObject && v.speed < 2.2 ? a.dwell + STEP : 0;
      if (a.dwell >= DWELL.debris) {
        spot.status = 'verified';
        v.completed++;
        this.record(a, 'verification', spot.id, spot);
        this.log('info', '无人艇近距核验 ' + contactName(spot.id));
        this.assign(a, { point: position(v), operation: 'wait' });
      }
      return;
    }
    if (leg.line) this.sampleLine(a, leg.line, d);
    const enteringLine = leg.operation === 'transit' && a.legs[a.legIndex + 1]?.operation === 'line';
    const needsStill = enteringLine || handlingCargo || landing || leg.operation === 'station' && ['sample', 'inspect', 'ecology'].includes(mission.task);
    const atCargoHeight = !isUav || !(handlingCargo || landing) || (Math.abs(v.y - hoverHeight) < .8 && Math.abs(v.vy) < .7);
    a.dwell = atEnd && atCargoHeight && (!needsStill || v.speed < (isUav ? 1.7 : 1.25)) ? a.dwell + STEP : 0;
    const required = leg.operation === 'return' ? .8 : enteringLine ? .30 :
      leg.operation === 'station' || handlingCargo ? (mission.task in DWELL ? DWELL[mission.task as keyof typeof DWELL] : 0) : 0;
    if (a.dwell > 0 && a.dwell >= required) {
      if (leg.operation === 'search') { a.searchIndex++; this.search(a, d); return; }
      if (leg.operation === 'station' || leg.operation === 'line') this.recordLeg(a, leg, d);
      if (handlingCargo) this.cargoEvent(a, leg);
      this.advance(a);
    }
  }

  tick() {
    if (this.status !== 'running') return;
    this.step++;
    const d = disturbance(this.config.environment, this.time, this.phaseSeed, this.random() * 2 - 1, this.random() * 2 - 1);
    try {
      this.debris?.drift(d, this.config.environment.wind, this.time);
      for (const a of this.agents) this.update(a, d);
      for (let i = 0; i < this.agents.length; i++) for (let j = 0; j < i; j++) {
        const a = this.agents[i].state, b = this.agents[j].state;
        if (a.platform !== b.platform) continue;
        const horizontal = distance(a, b), vertical = Math.abs(a.y - b.y);
        const keep = a.platform === 'usv' ? 3.6 : 3;
        if (horizontal > .001 && Math.hypot(horizontal, vertical) < keep) {
          const correction = (Math.sqrt(keep ** 2 - vertical ** 2) - horizontal) / (2 * horizontal);
          const dx = (a.x - b.x) * correction, dz = (a.z - b.z) * correction;
          const nextA = { x: a.x + dx, z: a.z + dz }, nextB = { x: b.x - dx, z: b.z - dz };
          if (safePoint(nextA, this.obstacles, .65) && safePoint(nextB, this.obstacles, .65)) {
            Object.assign(a, nextA);
            Object.assign(b, nextB);
          }
        }
        this.stats.fleetSeparation = Math.min(this.stats.fleetSeparation ?? Infinity, Math.hypot(a.x - b.x, a.z - b.z, a.y - b.y));
      }
      if (this.agents.every(a => a.state.phase === 'complete')) {
        if (this.config.mission.task !== 'energy' && this.agents.some(a => a.diverted)) this.fail('余量保护已返程，目标未全部完成');
        else {
          this.status = 'completed';
          this.log('info', '实验完成，已记录轨迹与指标');
        }
      } else if (this.step >= STEP_LIMIT * (this.cargo.length ? 2 : 1)) this.fail('超过任务仿真时限');
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
    if (this.step % (this.agents.length > 2 ? 10 : 5) === 0 || this.status !== 'running') this.capture();
    if (this.step % 20 === 0 || this.status !== 'running') this.captureFloating();
  }

  private captureFloating() {
    if (this.debris) this.floatingFrames.push({ t: this.time, objects: this.debris.objects.map(item => ({ ...item })) });
  }

  private capture() {
    for (const a of this.agents) {
      const v = a.state;
      if (distance(v, v.trail[v.trail.length - 1]) >= .3) v.trail.push(position(v));
      this.readings.push({ t: this.time, platform: v.platform, vehicleId: v.id, x: v.x, z: v.z, height: v.y, speed: v.speed,
        energyWh: v.energyWh, battery: v.battery, error: v.error, control: v.control, controlMs: a.controlMs, linked: v.linked, phase: v.phase });
    }
  }

  private metrics(): Metrics {
    const all = this.agents.map(a => a.state);
    const task = this.config.mission.task;
    const completed = this.debris ? this.debris.objects.filter(item => this.config.mission.platform === 'uav' ?
      item.status !== 'unseen' : item.status === 'verified').length : all.reduce((sum, v) => sum + v.completed, 0);
    const minReserve = all.length ? Math.min(...all.map(v => v.battery)) : 100;
    const transects = this.observations.filter(row => row.kind === 'current');
    const bottles = this.observations.filter(row => row.kind === 'water-sample');
    const domainValue = task === 'flow' ? (transects.length ? transects.reduce((sum, row) => sum + row.value!, 0) / transects.length : null) :
      task === 'sample' ? bottles.length : task === 'ecology' ? (this.observationSamples ? 100 * this.quietSamples / this.observationSamples : null) :
      task === 'energy' ? minReserve : task === 'recovery' ? this.stats.recoverySeconds :
      task === 'survey' ? (this.stats.targets ? 100 * completed / this.stats.targets : 0) : completed;
    return { ...this.stats, completed, minReserve, domainValue,
      distance: all.reduce((sum, v) => sum + v.distance, 0), energyWh: all.reduce((sum, v) => sum + v.energyWh, 0),
      finalError: all.length ? all.reduce((sum, v) => sum + v.error, 0) / all.length : 0,
      rmse: this.samples ? Math.sqrt(this.sumSquared / this.samples) : 0,
      controlVariation: this.samples ? this.stats.controlVariation / this.samples : 0,
      controlMs: this.samples ? this.stats.controlMs / this.samples : 0,
      constraintRatio: this.samples ? this.safeSamples / this.samples : 1 };
  }

  snapshot(): Snapshot {
    return structuredClone({ status: this.status, time: this.time, step: this.step, vehicles: this.agents.map(a => a.state),
      logs: this.logs.slice(-60), metrics: this.metrics(), goals: this.goals, lines: this.lines,
      flow: disturbance(this.config.environment, this.time, this.phaseSeed).flow,
      floating: this.debris?.objects ?? [], cargo: this.cargo, observations: this.observations });
  }

  result(): Experiment | null {
    if (this.status !== 'completed' && this.status !== 'failed') return null;
    return { id: globalThis.crypto.randomUUID(), recordedAt: new Date().toISOString(), config: structuredClone(this.config),
      state: this.status, time: this.time, metrics: this.metrics(), readings: this.readings.slice(), logs: this.logs.slice(),
      engineVersion: ENGINE_VERSION, observations: this.observations.slice(), floatingFrames: this.debris ? this.floatingFrames.slice() : undefined };
  }
}

export const createEngine = (config: RunConfig) => isLandTask(config.site) ? new LandEngine(config) : new Engine(config);

export function runExperiment(config: RunConfig) {
  const engine = createEngine(config);
  engine.start();
  while (engine.status === 'running') engine.tick();
  return engine.result()!;
}
