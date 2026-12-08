import { validateConfig } from '../algorithms/planning/mission';
import { groundDistance } from '../algorithms/planning/land';
import { inPlot, isLandTask, landMap, terrainHeight } from './land';
import type { LandMap } from './land';
import { motionAt, planLand } from './landDispatch';
import type { DispatchUnit, Motion } from './landDispatch';
import { Ecology, ecologyHorizon, isEcoTask } from './ecology';
import { ENGINE_VERSION, initialMetrics } from './metrics';
import { STEP } from './sites';
import type { Cargo, EcoFrame, Experiment, LandPlatform, LogEntry, MissionObservation, Point, Reading, RunConfig, RunState, Snapshot, Vehicle } from './types';

interface Agent {
  plan: DispatchUnit;
  state: Vehicle<LandPlatform>;
  index: number;
  baseX: number;
  baseZ: number;
  avoidX: number;
  avoidZ: number;
}

const power = {
  uav: { idle: 54, transit: 230, work: 280, capacity: 1100 },
  ugv: { idle: 380, transit: 4350, work: 8400, capacity: 54000 },
  dog: { idle: 48, transit: 180, work: 220, capacity: 1400 },
};

export class LandEngine {
  readonly config: RunConfig;
  readonly map: LandMap;
  readonly plan: ReturnType<typeof planLand>;
  readonly stats = initialMetrics();
  readonly observations: MissionObservation[] = [];
  readonly readings: Reading[] = [];
  readonly logs: LogEntry[] = [];
  readonly agents: Agent[];
  readonly cargo: Cargo[] = [];
  status: RunState = 'ready';
  step = 0;
  private elapsed = 0;
  private lostAt: number | null = null;
  private readonly recordStep: number;
  private readonly jobs: Map<number, ReturnType<typeof planLand>['jobs'][number]>;
  private readonly ecology: Ecology | undefined;
  private readonly ecologyFrames: EcoFrame[] = [];
  private readonly endAt: number;
  private readonly goals: Point[];

  constructor(config: RunConfig) {
    validateConfig(config);
    if (!isLandTask(config.site)) throw new Error('请选择陆地场景');
    this.config = structuredClone(config);
    this.map = landMap(config.site);
    const started = performance.now();
    this.plan = planLand(this.map, config);
    this.stats.planningMs = performance.now() - started;
    this.stats.targets = this.plan.jobs.length;
    this.stats.plannedDistance = this.plan.summary.routeMeters;
    this.jobs = new Map(this.plan.jobs.map(job => [job.id, job]));
    this.ecology = isEcoTask(config.site) ? new Ecology(config.site, config, this.map.targets.length) : undefined;
    this.endAt = this.ecology ? ecologyHorizon(this.plan.summary.scheduledSeconds) : this.plan.summary.scheduledSeconds;
    this.goals = this.ecology ? [...new Set(this.plan.jobs.map(job => job.plot))].map(i => this.map.targets[i]) :
      this.map.targets.slice(0, config.mission.count);
    this.recordStep = Math.max(10, Math.ceil(this.endAt / (1250 * STEP)));
    this.agents = this.plan.units.map(plan => ({
      plan, index: 0, baseX: plan.origin.x, baseZ: plan.origin.z, avoidX: 0, avoidZ: 0,
      state: { id: plan.id, platform: plan.platform, ...plan.origin, y: this.ground(plan.origin) + (plan.platform === 'uav' ? 1.16 : 0),
        yaw: plan.route[0] ? Math.atan2(plan.route[0].to.x - plan.origin.x, plan.route[0].to.z - plan.origin.z) : 0,
        pitch: 0, roll: 0, vx: 0, vz: 0, vy: 0, surge: 0, sway: 0, yawRate: 0, speed: 0,
        battery: 100, energyWh: 0, phase: 'wait', linked: true, error: 0, control: 0, distance: 0, completed: 0,
        total: plan.allocations.length, path: [plan.origin, ...plan.route.filter(part => groundDistance(part.from, part.to) > .01).map(part => part.to)],
        trail: [plan.origin] },
    }));
    for (const unit of this.plan.units) for (const job of unit.allocations) {
      if (job.payload) this.cargo.push({ id: job.id, pickup: job.pickup ?? unit.origin, destination: job.point, status: 'waiting', carrier: null });
    }
    if (this.ecology) this.ecologyFrames.push(this.ecology.frame(0));
    this.log('info', '地形路线与编队分配就绪');
    this.capture();
  }

  get time() { return this.step * STEP; }
  private ground(p: Point) { return terrainHeight(this.map.id, p); }
  private log(level: LogEntry['level'], text: string) { this.logs.push({ t: this.time, level, text }); }
  start() { if (this.status === 'ready' || this.status === 'paused') this.status = 'running'; }
  pause() { if (this.status === 'running') this.status = 'paused'; }

  private complete(agent: Agent, motion: Motion) {
    const job = this.jobs.get(motion.job!)!;
    const cargo = this.cargo.find(item => item.id === job.id);
    if (cargo) { cargo.status = 'delivered'; cargo.carrier = null; }
    this.ecology?.apply(job.kind, job.plot, motion.exposure);
    this.observations.push({ ...job.point, t: this.time, target: job.id, platform: agent.plan.platform, vehicleId: agent.plan.id,
      kind: job.kind, samples: job.coverage?.rows, value: job.coverage?.activeArea });
    agent.state.completed++;
    this.stats.completed++;
    if (job.kind === 'crop-spray' || job.kind === 'orchard-spray') this.stats.domainValue = (this.stats.domainValue ?? 0) + (job.coverage?.activeArea ?? 0);
    this.log('info', `${agent.plan.id} 完成目标 ${job.id}`);
  }

  private update(agent: Agent) {
    const { state: v, plan } = agent;
    while (plan.route[agent.index] && plan.route[agent.index].end <= this.elapsed + .0001) {
      const done = plan.route[agent.index++];
      v.distance += groundDistance({ x: agent.baseX, z: agent.baseZ }, done.to);
      agent.baseX = done.to.x;
      agent.baseZ = done.to.z;
      if (done.onboard) {
        const cargo = this.cargo.find(item => item.id === done.onboard)!;
        cargo.status = 'loaded';
        cargo.carrier = v.id;
        cargo.loadedAt = this.time;
        this.log('info', `${v.id} 装载货件 ${cargo.id}`);
      }
      if (done.job) this.complete(agent, done);
    }
    const section = plan.route[agent.index];
    const active = section && this.elapsed >= section.start;
    const airborne = v.platform === 'uav';
    v.spraying = Boolean(active && section.spraying);
    if (active) {
      const next = motionAt(section, this.elapsed);
      const dx = section.to.x - section.from.x, dz = section.to.z - section.from.z;
      const traveled = groundDistance({ x: agent.baseX, z: agent.baseZ }, next);
      agent.baseX = next.x;
      agent.baseZ = next.z;
      v.speed = Math.hypot(dx, dz) / Math.max(.01, section.end - section.start);
      if (Math.hypot(dx, dz) > .01) v.yaw = Math.atan2(dx, dz);
      v.phase = section.phase;
      v.distance += traveled;
    } else {
      v.speed = 0;
      v.phase = section ? 'wait' : 'complete';
    }
    v.x = agent.baseX + agent.avoidX;
    v.z = agent.baseZ + agent.avoidZ;
    const y = this.ground(v);
    if (airborne) {
      const first = plan.route[0]?.start ?? Infinity;
      const cruise = (this.map.id === 'mountain' || this.map.id === 'woodland' ? 50 : 28) + plan.rank * 3;
      let clearance = v.phase === 'load' ? 0 : v.phase === 'deliver' ? 6 :
        (this.map.id === 'farm' || this.map.id === 'orchard') && v.phase === 'work' ? this.map.id === 'orchard' ? 4.5 : 2.6 : cruise;
      const takeoff = Math.max(0, Math.min(1, (this.elapsed - first) / 6));
      const landing = this.config.mission.returnHome ? Math.max(0, Math.min(1, (plan.finish - this.elapsed) / 7)) : 1;
      if (v.phase === 'wait' || v.phase === 'complete' && this.config.mission.returnHome) {
        clearance = v.phase === 'wait' && this.map.id === 'orchard' && this.elapsed > first + 4 ? 6 : 0;
      }
      const nextY = y + 1.16 + clearance * Math.min(takeoff, landing);
      v.y = Math.max(y + 1.16, v.y + (nextY - v.y) * (1 - Math.exp(-STEP * 1.15)));
    } else {
      v.y = y;
      const dx = Math.sin(v.yaw), dz = Math.cos(v.yaw);
      v.pitch = Math.atan((this.ground({ x: v.x + dx, z: v.z + dz }) - this.ground({ x: v.x - dx, z: v.z - dz })) / 2);
      v.roll = Math.atan((this.ground({ x: v.x + dz, z: v.z - dx }) - this.ground({ x: v.x - dz, z: v.z + dx })) / 2);
    }
    const watts = power[v.platform];
    const work = v.phase === 'work' || v.phase === 'deliver' || v.phase === 'load';
    const use = work ? watts.work : v.speed > .01 ? watts.transit : watts.idle;
    v.energyWh += use * STEP / 3600;
    v.battery = Math.max(0, 100 * (1 - v.energyWh / watts.capacity));
    v.control = v.speed ? .65 : 0;
    const last = v.trail.at(-1)!;
    if (groundDistance(v, last) >= 16) {
      if (v.trail.length >= 940) v.trail.shift();
      v.trail.push({ x: v.x, z: v.z });
    }
  }

  tick() {
    if (this.status !== 'running') return;
    this.step++;
    const link = this.config.environment.communication;
    const lost = link === 'lost' || link === 'intermittent' && this.time >= 20 && this.time < 34;
    if (lost) {
      if (this.lostAt === null) { this.lostAt = this.time; this.log('warn', '链路中断，编队保持'); }
      this.agents.forEach(({ state }) => { state.linked = false; state.speed = 0; state.phase = 'hold'; state.spraying = false; });
      if (this.time - this.lostAt > 42) { this.status = 'failed'; this.log('error', '链路中断超时'); }
    } else {
      if (this.lostAt !== null) {
        this.stats.recoverySeconds += this.time - this.lostAt;
        this.lostAt = null;
        this.log('info', '链路恢复，继续作业');
      }
      this.elapsed = Math.min(this.endAt, this.elapsed + STEP);
      for (const agent of this.agents) { agent.state.linked = true; this.update(agent); }
      this.resolveCollisions();
      this.ecology?.advance(this.elapsed, this.endAt);
      if (this.ecology?.changed) this.ecologyFrames.push(this.ecology.frame(this.time));
      if (this.elapsed >= this.endAt) {
        this.status = 'completed';
        this.log('info', this.ecology ? '共生作业与生态观察完成' : '陆地任务完成');
      }
    }
    if (this.status !== 'running' || this.step % this.recordStep === 0) this.capture();
  }

  private safeGround(p: Point, platform: LandPlatform) {
    if (platform === 'uav') return true;
    const pad = platform === 'ugv' ? 2.4 : 1.1;
    if (this.map.pools?.some(pool => inPlot(p, pool, -pad))) return false;
    if (this.map.id === 'grazing') {
      if (this.map.plots.some(plot => inPlot(p, plot, -pad))) return false;
      const holding = { x: this.map.depot.x + 68, z: this.map.depot.z + 6, width: 65, depth: 48 };
      if (inPlot(p, holding, -pad)) return false;
    } else if (this.map.id === 'orchard') {
      if (this.map.plots.some(plot => inPlot(p, plot, 6.2))) return false;
    }
    return this.map.obstacles.every(obs => groundDistance(p, obs) > obs.radius + pad);
  }

  /** Continuous real-time multi-agent & tall-obstacle separation to prevent visual interpenetration */
  private resolveCollisions() {
    const relax = 1 - Math.exp(-STEP * 4.5);
    for (const a of this.agents) {
      const v = a.state;
      let targetX = 0, targetZ = 0;
      const isAir = v.platform === 'uav';

      // 1. Pairwise agent-to-agent separation (right-hand sidestep + radial push)
      for (const b of this.agents) {
        if (b === a) continue;
        const o = b.state;
        if ((o.platform === 'uav') !== isAir) continue;
        if (isAir && Math.abs(v.y - o.y) > 4.2) continue;
        const minSep = isAir ? 4.4 : v.platform === 'ugv' && o.platform === 'ugv' ? 5.2 :
          v.platform === 'dog' && o.platform === 'dog' ? 2.2 : 3.6;
        const dx = v.x - o.x, dz = v.z - o.z;
        const dist = Math.hypot(dx, dz);
        if (dist >= minSep) continue;
        const overlap = minSep - dist;
        const weight = v.speed > 0.05 ? (o.speed > 0.05 ? 0.55 : 1.0) : 0.15;
        let nx: number, nz: number;
        if (dist > 0.05) {
          nx = dx / dist; nz = dz / dist;
        } else {
          // Deterministic right-hand perpendicular breakout when exactly coincident
          const dir = a.plan.rank >= b.plan.rank ? 1 : -1;
          nx = Math.cos(v.yaw) * dir; nz = -Math.sin(v.yaw) * dir;
        }
        // Blend slight starboard bias so opposing vehicles pass cleanly on the right
        const sx = Math.cos(v.yaw), sz = -Math.sin(v.yaw);
        targetX += (nx * 0.8 + sx * 0.25) * overlap * weight;
        targetZ += (nz * 0.8 + sz * 0.25) * overlap * weight;
      }

      // 2. Airborne UAV lateral avoidance around tall windfarm turbines
      if (isAir && this.map.id === 'windfarm' && v.phase !== 'wait' && v.phase !== 'complete') {
        for (const obs of this.map.obstacles) {
          if (obs.radius > 12) continue; // turbine towers have radius 9
          const safeR = 17;
          const dx = v.x - obs.x, dz = v.z - obs.z;
          const dist = Math.hypot(dx, dz);
          if (dist < safeR && dist > 0.01) {
            const push = safeR - dist;
            targetX += (dx / dist) * push;
            targetZ += (dz / dist) * push;
          }
        }
      }

      const maxShift = isAir ? 14 : 4.6;
      const mag = Math.hypot(targetX, targetZ);
      if (mag > maxShift) { targetX = targetX / mag * maxShift; targetZ = targetZ / mag * maxShift; }

      const nextAvoidX = a.avoidX + (targetX - a.avoidX) * relax;
      const nextAvoidZ = a.avoidZ + (targetZ - a.avoidZ) * relax;
      const candidate = { x: a.baseX + nextAvoidX, z: a.baseZ + nextAvoidZ };
      if (this.safeGround(candidate, v.platform)) {
        a.avoidX = nextAvoidX;
        a.avoidZ = nextAvoidZ;
        v.x = candidate.x;
        v.z = candidate.z;
        if (!isAir) v.y = this.ground(v);
      }
    }
  }

  private capture() {
    for (const { state: v } of this.agents) this.readings.push({
      t: this.time, vehicleId: v.id, platform: v.platform, x: v.x, z: v.z, height: v.y, energyWh: v.energyWh, battery: v.battery,
      speed: v.speed, phase: v.phase, spraying: v.spraying, linked: v.linked, error: 0, control: v.control, controlMs: 0,
    });
  }

  private metrics() {
    return { ...this.stats, distance: this.agents.reduce((sum, a) => sum + a.state.distance, 0),
      energyWh: this.agents.reduce((sum, a) => sum + a.state.energyWh, 0),
      minReserve: Math.min(...this.agents.map(a => a.state.battery)) };
  }

  snapshot(): Snapshot {
    return structuredClone({ status: this.status, time: this.time, step: this.step, vehicles: this.agents.map(a => a.state),
      metrics: this.metrics(), goals: this.goals, flow: { x: 0, z: 0 },
      logs: this.logs, lines: [], floating: [], observations: this.observations, cargo: this.cargo, landPlan: this.plan.summary,
      ecology: this.ecologyFrames.at(-1) });
  }

  result(): Experiment | null {
    if (this.status !== 'completed' && this.status !== 'failed') return null;
    return { id: globalThis.crypto.randomUUID(), config: structuredClone(this.config), recordedAt: new Date().toISOString(), state: this.status,
      time: this.time, metrics: this.metrics(), readings: this.readings.slice(), logs: this.logs.slice(), engineVersion: ENGINE_VERSION,
      observations: this.observations.slice(), landPlan: this.plan.summary, landCargo: structuredClone(this.cargo),
      ecologyFrames: this.ecology ? structuredClone(this.ecologyFrames) : undefined };
  }
}
