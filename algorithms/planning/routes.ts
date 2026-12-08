import { X_LIMIT, Z_LIMIT } from '../../simulation/sites';
import type { Island, Planner, Point } from '../../simulation/types';

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
export const wrap = (radians: number) => Math.atan2(Math.sin(radians), Math.cos(radians));

export function pointSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSquared = dx * dx + dz * dz;
  if (lengthSquared < 1e-9) return distance(point, a);
  const t = clamp(((point.x - a.x) * dx + (point.z - a.z) * dz) / lengthSquared, 0, 1);
  return Math.hypot(point.x - a.x - t * dx, point.z - a.z - t * dz);
}

export function safePoint(p: Point, islands: Island[], margin = 0) {
  return Math.abs(p.x) <= X_LIMIT - margin && Math.abs(p.z) <= Z_LIMIT - margin &&
    islands.every(island => distance(p, island) > island.radius + margin);
}

export function clearSegment(a: Point, b: Point, islands: Island[], margin: number) {
  return safePoint(a, islands, margin) && safePoint(b, islands, margin) &&
    islands.every(island => pointSegment(island, a, b) > island.radius + margin);
}

const grid = 5;
const moves = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]];
const key = (p: Point) => `${p.x},${p.z}`;

export function plan(start: Point, goal: Point, islands: Island[], margin: number, planner: Planner): Point[] | null {
  const first = { x: start.x, z: start.z };
  if (clearSegment(first, goal, islands, margin)) return [first, goal];
  if (planner === 'direct' || !safePoint(first, islands, margin) || !safePoint(goal, islands, margin)) return null;

  const open: { p: Point; cost: number; score: number }[] = [];
  const best = new Map<string, number>();
  const parent = new Map<string, Point>();
  function offer(p: Point, prev: Point, cost: number) {
    if (cost >= (best.get(key(p)) ?? Infinity) || !clearSegment(prev, p, islands, margin)) return;
    best.set(key(p), cost);
    parent.set(key(p), prev);
    open.push({ p, cost, score: cost + distance(p, goal) });
  }
  const x = Math.round(first.x / grid) * grid;
  const z = Math.round(first.z / grid) * grid;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const p = { x: x + i * grid, z: z + j * grid };
      offer(p, first, distance(p, first));
    }
  }
  while (open.length > 0) {
    open.sort((a, b) => b.score - a.score);
    const { p, cost } = open.pop()!;
    if (cost !== best.get(key(p))) continue;
    if (distance(p, goal) <= grid * 2 && clearSegment(p, goal, islands, margin)) {
      const path = [goal, p];
      for (let prev = parent.get(key(p)); prev; prev = parent.get(key(prev))) {
        path.push(prev);
        if (prev === first) break;
      }
      path.reverse();
      const simplified = [first];
      for (let i = 0; i < path.length - 1;) {
        let j = path.length - 1;
        while (j > i + 1 && !clearSegment(path[i], path[j], islands, margin)) j--;
        simplified.push(path[j]);
        i = j;
      }
      if (simplified.length <= 2) return simplified;
      // Safety-verified Chaikin corner-cutting B-spline smoothing
      let smooth = simplified;
      for (let pass = 0; pass < 2; pass++) {
        const next: Point[] = [smooth[0]];
        for (let i = 0; i < smooth.length - 1; i++) {
          const a = smooth[i], b = smooth[i + 1];
          const len = distance(a, b);
          if (len < 3) {
            if (i > 0) next.push(a);
            continue;
          }
          const cut = Math.min(0.24, 9 / len);
          const q = { x: a.x + (b.x - a.x) * cut, z: a.z + (b.z - a.z) * cut };
          const r = { x: a.x + (b.x - a.x) * (1 - cut), z: a.z + (b.z - a.z) * (1 - cut) };
          const prev = next[next.length - 1];
          if (clearSegment(prev, q, islands, margin) && clearSegment(q, r, islands, margin)) {
            if (i > 0) next.push(q);
            if (i < smooth.length - 2) next.push(r);
          } else if (i > 0) {
            next.push(a);
          }
        }
        next.push(smooth[smooth.length - 1]);
        if (clearSegment(next[next.length - 2], next[next.length - 1], islands, margin)) smooth = next;
        else break;
      }
      return smooth;
    }
    for (const [i, j] of moves) {
      const next = { x: p.x + i * grid, z: p.z + j * grid };
      offer(next, p, cost + distance(p, next));
    }
  }
  return null;
}

export function routeLength(route: Point[]) {
  return route.slice(1).reduce((length, point, i) => length + distance(route[i], point), 0);
}
