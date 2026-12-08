import type { Disturbance } from '../algorithms/control/dynamics';
import { clamp, clearSegment, distance, safePoint } from '../algorithms/planning/routes';
import { seeded, STEP, X_LIMIT, Z_LIMIT } from './sites';
import { fleetOf } from './fleet';
import type { FloatKind, FloatingObject, Island, Platform, Point, RunConfig, SurveyLine } from './types';

export function findSafe(point: Point, obstacles: Island[], clearance: number): Point {
  for (let radius = 0; radius <= 45; radius += 3) {
    for (let i = 0; i < (radius ? 12 : 1); i++) {
      const sample = { x: point.x + radius * Math.cos(i * Math.PI / 6), z: point.z + radius * Math.sin(i * Math.PI / 6) };
      if (safePoint(sample, obstacles, clearance)) return sample;
    }
  }
  throw new Error('目标附近没有可用的水域航点');
}

function fitLine(center: Point, heading: number, halfLength: number, obstacles: Island[], allowRotation = true) {
  for (const offset of allowRotation ? [0, Math.PI / 8, -Math.PI / 8, Math.PI / 4, -Math.PI / 4, Math.PI / 2] : [0]) {
    const dx = Math.cos(heading + offset), dz = Math.sin(heading + offset);
    const limit = (sign: number) => {
      let point = center;
      for (let length = 3; length <= halfLength; length += 3) {
        const next = { x: center.x + dx * length * sign, z: center.z + dz * length * sign };
        if (!clearSegment(center, next, obstacles, 4)) break;
        point = next;
      }
      return point;
    };
    const start = limit(-1), end = limit(1);
    if (distance(start, end) >= halfLength * .83) return { start, end };
  }
  throw new Error('目标周围缺少连续可通行的测线');
}

export function surveyLines(config: RunConfig, goals: Point[], platforms: Platform[], obstacles: Island[]): SurveyLine[] {
  const task = config.mission.task;
  if (task === 'flow') {
    const heading = -config.environment.direction * Math.PI / 180;
    const boats = Math.min(fleetOf(config).usv, Math.ceil(goals.length / 2));
    return goals.map((center, index) => {
      const offset = boats > 1 ? ((Math.floor(index / 2) % boats) - (boats - 1) / 2) * 15 : 0;
      const section = findSafe({ x: center.x - Math.sin(heading) * offset, z: center.z + Math.cos(heading) * offset }, obstacles, 5);
      const line = fitLine(section, heading, 51, obstacles, false);
      return { id: index + 1, kind: 'current', start: index % 2 ? line.end : line.start, end: index % 2 ? line.start : line.end };
    });
  }
  if (task !== 'survey') return [];
  return platforms.flatMap(platform => goals.map((center, index) => {
    const air = platform === 'uav';
    const line = fitLine(center, air ? 0 : Math.PI * .5, air ? 33 : 24, obstacles);
    return { id: index + 1, kind: air ? 'air-survey' : 'sounding', start: index % 2 ? line.end : line.start,
      end: index % 2 ? line.start : line.end };
  }));
}

export function observationPoint(goal: Point, origin: Point, obstacles: Island[], standOff: number) {
  const heading = Math.atan2(origin.z - goal.z, origin.x - goal.x);
  for (const angle of [0, 30, -30, 60, -60, 90, -90, 135, -135, 180]) {
    const dir = heading + angle * Math.PI / 180;
    const point = { x: goal.x + standOff * Math.cos(dir), z: goal.z + standOff * Math.sin(dir) };
    if (safePoint(point, obstacles, 4)) return point;
  }
  return findSafe(goal, obstacles, 4);
}

const kinds: FloatKind[] = ['bottle', 'float', 'crate', 'timber'];
const windage: Record<FloatKind, number> = { bottle: .026, float: .034, crate: .021, timber: .011 };

interface Contact {
  object: FloatingObject;
  report: { position: Point; velocity: Point; t: number } | null;
}

export function driftEstimate(d: Disturbance, wind: number, gain = .021): Point {
  return { x: d.flow.x + gain * wind, z: d.flow.z + gain * wind * .18 };
}

export class DebrisField {
  readonly contacts: Contact[];

  constructor(goals: Point[], seed: number, private readonly obstacles: Island[]) {
    const random = seeded(seed ^ 0x2bc1f51b);
    this.contacts = goals.map((goal, index) => ({ object: {
      ...findSafe({ x: goal.x + 8 * (random() - .5), z: goal.z + 8 * (random() - .5) }, obstacles, 5),
      id: index + 1, kind: kinds[index % kinds.length], yaw: Math.PI * 2 * random(), status: 'unseen',
    }, report: null }));
  }

  get objects() { return this.contacts.map(item => item.object); }

  drift(d: Disturbance, wind: number, t: number) {
    for (const { object } of this.contacts) {
      const speed = driftEstimate(d, wind, windage[object.kind]);
      const spread = .056 * d.wave * Math.sin(t * .23 + object.id * 1.9);
      const move = { x: clamp(object.x + (speed.x + spread) * STEP, -X_LIMIT + 6, X_LIMIT - 6),
        z: clamp(object.z + (speed.z - spread) * STEP, -Z_LIMIT + 6, Z_LIMIT - 6) };
      if (safePoint(move, this.obstacles, 5)) Object.assign(object, move);
      else if (safePoint({ x: move.x, z: object.z }, this.obstacles, 5)) object.x = move.x;
      else if (safePoint({ x: object.x, z: move.z }, this.obstacles, 5)) object.z = move.z;
      object.yaw += STEP * (.02 * Math.hypot(speed.x, speed.z) + .10 * d.waveSlope * Math.sin(t * .36 + object.id));
    }
  }

  observe(observer: Point, range: number, t: number, fallback: Point, allowDiscovery = true) {
    const newlyLocated: FloatingObject[] = [];
    for (const item of this.contacts) {
      const { object, report } = item;
      if (object.status === 'verified' || (!allowDiscovery && !report) || distance(observer, object) > range || !clearSegment(observer, object, this.obstacles, 0)) continue;
      if (report && t - report.t < .95) continue;
      const position = { x: object.x, z: object.z };
      const velocity = report ? { x: (position.x - report.position.x) / (t - report.t), z: (position.z - report.position.z) / (t - report.t) } : fallback;
      item.report = { position, velocity, t };
      if (object.status === 'unseen') { object.status = 'located'; newlyLocated.push(object); }
    }
    return newlyLocated;
  }

  predict(id: number, t: number): Point {
    const report = this.contacts[id - 1].report!;
    const dt = Math.min(80, t - report.t + 1.5);
    return findSafe({ x: clamp(report.position.x + report.velocity.x * dt, -X_LIMIT + 6, X_LIMIT - 6),
      z: clamp(report.position.z + report.velocity.z * dt, -Z_LIMIT + 6, Z_LIMIT - 6) }, this.obstacles, 4);
  }

  closestReport(from: Point, t: number, reserved: ReadonlySet<number>) {
    let closest: FloatingObject | undefined;
    let best = Infinity;
    for (const { object } of this.contacts) {
      if (object.status !== 'located' || reserved.has(object.id)) continue;
      const range = distance(from, this.predict(object.id, t));
      if (range < best) { best = range; closest = object; }
    }
    return closest;
  }
}
