import { disturbance, integrate } from '../algorithms/control/dynamics';
import type { Disturbance } from '../algorithms/control/dynamics';
import { PLATFORM_NAMES, validateConfig } from '../algorithms/planning/mission';
import { clamp, distance, plan, pointSegment, routeLength, safePoint } from '../algorithms/planning/routes';
import { getSite, seeded, STEP, X_LIMIT, Z_LIMIT } from './sites';
import type { Experiment, Island, LogEntry, Metrics, Platform, Point, Reading, RunConfig, RunState, Site, Snapshot, Vehicle } from './types';

export const ENGINE_VERSION = '1.0';
const STEP_LIMIT = 360 / STEP;
const DWELL = { survey: 0, sample: 3.2, inspect: 2.0, ecology: 4.5, debris: 1.2, flow: 2.4, energy: 0.6, recovery: 1.5 };

interface Leg { point: Point; returning: boolean; route: Point[] }
interface Agent {
  state: Vehicle;
  legs: Leg[];
  legIndex: number;
  node: number;
  dwell: number;
  lostSince: number | null;
  hold: Point;
  diverted: boolean;
  previousControl: number;
  controlMs: number;
}

function findSafe(p: Point, islands: Island[], clearance: number): Point {
  for (let radius = 0; radius <= 45; radius += 3) {
    for (let i = 0; i < (radius ? 12 : 1); i++) {
      const sample = { x: p.x + radius * Math.cos(i * Math.PI / 6), z: p.z + radius * Math.sin(i * Math.PI / 6) };
      if (safePoint(sample, islands, clearance)) return sample;
    }
  }
  throw new Error('目标附近没有可用的水域航点');
}

const metricStart = (): Metrics => ({ completed: 0, targets: 0, distance: 0, rmse: 0, maxError: 0, finalError: 0,
  controlVariation: 0, energyWh: 0, controlMs: 0, planningMs: 0, plannedDistance: 0, recoverySeconds: 0,
  collisions: 0, constraintRatio: 1, minReserve: 100, domainValue: null });

export class Engine {
  readonly config: RunConfig;
  readonly site: Site;
  readonly readings: Reading[] = [];
  readonly logs: LogEntry[] = [];
  readonly agents: Agent[] = [];
  readonly goals: Point[];
  readonly random: () => number;
  readonly phaseSeed: number;
  readonly stats = metricStart();
  status: RunState = 'ready';
  step = 0;
  private sumSquared = 0;
  private samples = 0;
  private safeSamples = 0;
  private measurementSum = 0;
  private measurements = 0;
  private quietSamples = 0;
  private observationSamples = 0;

  constructor(input: RunConfig) {
    validateConfig(input);
    this.config = structuredClone(input);
    this.site = getSite(input.site);
    this.random = seeded(input.seed);
    this.phaseSeed = this.random() * Math.PI * 2;
    const clearance = 4;
    this.goals = (input.customTargets ?? this.site.anchors).slice(0, input.mission.count)
      .map(p => findSafe(p, this.site.islands, clearance));
    const platforms: Platform[] = input.mission.platform === 'both' ? ['uav', 'usv'] : [input.mission.platform];
    try {
      for (const platform of platforms) this.agents.push(this.makeAgent(platform));
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
    if (this.status === 'ready') this.log('info', '任务约束已校验，参考航线已生成');
    this.capture();
  }

  get time() { return this.step * STEP; }

  private makeAgent(platform: Platform): Agent {
    const origin = this.site.home[platform];
    const isUav = platform === 'uav';
    const collaborative = this.config.mission.platform === 'both';
    const targetList = this.goals.map(p => {
      if (!collaborative || this.config.customTargets) return p;
      const offset = this.config.mission.task === 'survey' ? (isUav ? -5 : 8) : (isUav ? -5 : 0);
      return findSafe({ x: p.x, z: p.z + offset }, this.site.islands, 4);
    });
    const returnToBase = this.config.mission.returnHome || this.config.mission.task === 'energy';
    const legPoints = returnToBase ? [...targetList, origin] : targetList;
    const legs = legPoints.map((point, index) => ({ point, returning: index >= targetList.length,
      route: this.route(index === 0 ? origin : legPoints[index - 1], point) }));
    const path = legs.flatMap((leg, i) => i === 0 ? leg.route : leg.route.slice(1));
    this.stats.plannedDistance += routeLength(path);
    this.stats.targets += targetList.length;
    const first = legs[0].route[1];
    const state: Vehicle = { platform, x: origin.x, z: origin.z, y: isUav ? 12 : 0,
      yaw: Math.atan2(first.x - origin.x, first.z - origin.z), pitch: 0, roll: 0, vx: 0, vz: 0, vy: 0, surge: 0, sway: 0, yawRate: 0,
      speed: 0, battery: this.config.mission.task === 'energy' ? 30 : 100, energyWh: 0, phase: 'transit', linked: true,
      error: 0, control: 0, distance: 0, completed: 0, total: targetList.length, path, trail: [{ ...origin }] };
    return { state, legs, legIndex: 0, node: 1, dwell: 0, lostSince: null, hold: origin, diverted: false,
      previousControl: 0, controlMs: 0 };
  }

  private route(from: Point, to: Point): Point[] {
    const start = performance.now();
    const route = plan(from, to, this.site.islands, 4, this.config.planner);
    this.stats.planningMs += performance.now() - start;
    if (!route) throw new Error(`目标 (${to.x.toFixed(0)}, ${(-to.z).toFixed(0)}) 无满足岸线净距的路径`);
    return route;
  }

  private log(level: LogEntry['level'], text: string) {
    this.logs.push({ t: this.time, level, text });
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

  private updateRoute(a: Agent, to: Point) {
    const current = a.legs[a.legIndex];
    current.route = this.route(a.state, to);
    a.node = 1;
    a.state.path = [...current.route, ...a.legs.slice(a.legIndex + 1).flatMap(leg => leg.route)];
  }

  private linkState(t: number) {
    const { communication } = this.config.environment;
    if (communication === 'lost') return false;
    const faultStart = 18 + this.config.seed % 7;
    return communication === 'ok' || t < faultStart || t >= faultStart + 14;
  }

  private advance(a: Agent) {
    const { state: v } = a;
    const leg = a.legs[a.legIndex];
    if (!leg.returning) {
      v.completed++;
      this.log('info', `${PLATFORM_NAMES[v.platform]}完成目标 ${v.completed}/${v.total}`);
    }
    a.legIndex++;
    a.dwell = 0;
    a.node = 1;
    if (a.legIndex === a.legs.length) {
      v.phase = 'complete';
      v.speed = v.vx = v.vz = v.vy = v.control = v.yawRate = 0;
      v.roll = v.pitch = 0;
      this.log('info', leg.returning ? `${PLATFORM_NAMES[v.platform]}到达起始站` : `${PLATFORM_NAMES[v.platform]}结束观测`);
      return;
    }
    v.phase = a.legs[a.legIndex].returning ? 'return' : 'transit';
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
        a.hold = { x: v.x, z: v.z };
        this.log('warn', `${PLATFORM_NAMES[v.platform]}失联，进入保持状态`);
      }
      v.phase = 'hold';
      if (t - a.lostSince > 42) throw new Error('链路保持超时，实验终止');
    } else if (a.lostSince !== null) {
      this.stats.recoverySeconds = Math.max(this.stats.recoverySeconds, t - a.lostSince);
      a.lostSince = null;
      this.updateRoute(a, a.legs[a.legIndex].point);
      this.log('info', `${PLATFORM_NAMES[v.platform]}恢复链路并重算航线`);
    }
    if (v.linked && !a.diverted && !a.legs[a.legIndex].returning && v.battery < (mission.task === 'energy' ? 23 : 12)) {
      a.diverted = true;
      const origin = this.site.home[v.platform];
      a.legs = [{ point: origin, returning: true, route: this.route(v, origin) }];
      a.legIndex = 0;
      a.node = 1;
      a.dwell = 0;
      v.path = a.legs[0].route;
      this.log('warn', `${PLATFORM_NAMES[v.platform]}触发余量保护并返程`);
    }
    const leg = a.legs[a.legIndex];
    if (mission.task === 'debris' && v.linked && !leg.returning && this.step % 60 === 1 && a.dwell === 0) {
      const lead = Math.min(50, t + 2);
      const target = findSafe({ x: clamp(leg.point.x + d.flow.x * lead * 0.52, -X_LIMIT + 8, X_LIMIT - 8),
        z: clamp(leg.point.z + d.flow.z * lead * 0.52, -Z_LIMIT + 8, Z_LIMIT - 8) }, this.site.islands, 4);
      this.updateRoute(a, target);
    }
    const routePoint = leg.route[a.node];
    const terminal = a.node === leg.route.length - 1;
    const radius = terminal ? (isUav ? 1.8 : 2.5) : (isUav ? 2.35 : 2.65);
    const arrived = Boolean(v.linked && distance(v, routePoint) < radius);
    if (arrived && !terminal) a.node++;
    const target = v.linked ? leg.route[a.node] : a.hold;
    const dwelling = arrived && terminal;
    const seconds = leg.returning ? 0.8 : DWELL[mission.task];
    if (v.linked) v.phase = dwelling && !leg.returning ? 'observe' : leg.returning ? 'return' : 'transit';
    const quiet = mission.task === 'ecology';
    const speed = (isUav ? 7.1 : 4.0) * (mission.priority === 'high' ? 1.10 : mission.priority === 'low' ? 0.85 : 1) * (quiet ? 0.58 : 1);
    const command = { target, maxSpeed: v.linked ? dwelling ? 1.2 : speed : 1.1,
      stop: !v.linked || terminal, height: quiet ? 16 : 12 };
    const start = performance.now();
    integrate(v, command, d, STEP, controller, controllerGain);
    a.controlMs = performance.now() - start;
    this.stats.controlMs += a.controlMs;
    v.error = pointSegment(v, leg.route[a.node - 1], leg.route[a.node]);
    this.sumSquared += v.error ** 2;
    this.stats.maxError = Math.max(this.stats.maxError, v.error);
    this.stats.controlVariation += Math.abs(a.previousControl - v.control);
    a.previousControl = v.control;
    this.samples++;
    const safe = safePoint(v, this.site.islands, 0.65) && v.battery > 2;
    if (safe) this.safeSamples++;
    if (!safe) {
      if (v.battery > 2) this.stats.collisions++;
      throw new Error(v.battery <= 2 ? '到达最低能源限制' : '接触岸线或离开实验边界');
    }
    if (quiet) {
      this.observationSamples++;
      if (v.speed < (isUav ? 4.6 : 2.7)) this.quietSamples++;
    }
    if (dwelling) {
      a.dwell += STEP;
      if (!leg.returning && mission.task === 'flow' && v.platform === 'usv') {
        this.measurementSum += Math.hypot(d.flow.x, d.flow.z) + 0.2 * d.measure.x;
        this.measurements++;
      }
      if (a.dwell >= seconds) this.advance(a);
    } else {
      a.dwell = 0;
    }
  }

  tick() {
    if (this.status !== 'running') return;
    this.step++;
    const d = disturbance(this.config.environment, this.time, this.phaseSeed, this.random() * 2 - 1, this.random() * 2 - 1);
    try {
      for (const a of this.agents) this.update(a, d);
      if (this.agents.every(a => a.state.phase === 'complete')) {
        if (this.config.mission.task !== 'energy' && this.agents.some(a => a.diverted)) this.fail('余量保护已返程，目标未全部完成');
        else {
          this.status = 'completed';
          this.log('info', '实验完成，已记录轨迹与指标');
        }
      } else if (this.step >= STEP_LIMIT) this.fail('超过 360 秒实验时限');
    } catch (err) {
      this.fail(err instanceof Error ? err.message : String(err));
    }
    if (this.step % 5 === 0 || this.status !== 'running') this.capture();
  }

  private capture() {
    for (const a of this.agents) {
      const v = a.state;
      if (distance(v, v.trail[v.trail.length - 1]) >= 0.3) v.trail.push({ x: v.x, z: v.z });
      this.readings.push({ t: this.time, platform: v.platform, x: v.x, z: v.z, height: v.y, speed: v.speed,
        energyWh: v.energyWh, battery: v.battery, error: v.error, control: v.control, controlMs: a.controlMs, linked: v.linked });
    }
  }

  private metrics(): Metrics {
    const all = this.agents.map(a => a.state);
    const completed = all.reduce((sum, v) => sum + v.completed, 0);
    const minReserve = all.length ? Math.min(...all.map(v => v.battery)) : 100;
    const task = this.config.mission.task;
    const domainValue = task === 'flow' ? (this.measurements ? this.measurementSum / this.measurements : null) :
      task === 'ecology' ? (this.observationSamples ? 100 * this.quietSamples / this.observationSamples : null) :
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
      logs: this.logs.slice(-60), metrics: this.metrics(), goals: this.goals,
      flow: disturbance(this.config.environment, this.time, this.phaseSeed).flow });
  }

  result(): Experiment | null {
    if (this.status !== 'completed' && this.status !== 'failed') return null;
    return { id: globalThis.crypto.randomUUID(), recordedAt: new Date().toISOString(), config: structuredClone(this.config),
      state: this.status, time: this.time, metrics: this.metrics(), readings: this.readings.slice(), logs: this.logs.slice() };
  }
}

export function runExperiment(config: RunConfig) {
  const engine = new Engine(config);
  engine.start();
  while (engine.status === 'running') engine.tick();
  return engine.result()!;
}
