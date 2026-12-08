import { inPlot, roadDistance, roughness, terrainHeight } from '../../simulation/land';
import type { LandMap, Plot } from '../../simulation/land';
import type { Point } from '../../simulation/types';

export type GroundDevice = 'ugv' | 'dog';
export const gradeLimit: Record<GroundDevice, number> = { ugv: .22, dog: .53 };
export const groundDistance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);
export const polylineLength = (path: Point[]) => path.slice(1).reduce((sum, p, i) => sum + groundDistance(path[i], p), 0);

export interface GroundRoute {
  points: Point[];
  cost: number;
  grade: number;
}

type Candidate = { id: number; cost: number; score: number };

class Frontier {
  private items: Candidate[] = [];

  push(item: Candidate) {
    let i = this.items.length;
    this.items.push(item);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.items[parent].score <= item.score) break;
      this.items[i] = this.items[parent];
      i = parent;
    }
    this.items[i] = item;
  }

  pop() {
    const first = this.items[0], last = this.items.pop();
    if (!first || !last || this.items.length === 0) return first;
    let i = 0;
    while (2 * i + 1 < this.items.length) {
      const left = i * 2 + 1, right = left + 1;
      const child = right < this.items.length && this.items[right].score < this.items[left].score ? right : left;
      if (this.items[child].score >= last.score) break;
      this.items[i] = this.items[child];
      i = child;
    }
    this.items[i] = last;
    return first;
  }
}

const grid = 18;
const neighbors = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

export class TerrainRouter {
  private readonly columns: number;
  private readonly rows: number;
  private readonly weights = new Map<number, number>();
  private readonly edges = new Map<number, { cost: number; grade: number } | null>();

  constructor(readonly map: LandMap, readonly platform: GroundDevice) {
    this.columns = Math.floor(map.width / grid) + 1;
    this.rows = Math.floor(map.depth / grid) + 1;
  }

  private point(id: number): Point {
    return { x: id % this.columns * grid - this.map.width / 2, z: Math.floor(id / this.columns) * grid - this.map.depth / 2 };
  }

  private cell(p: Point) {
    return [Math.round((p.x + this.map.width / 2) / grid), Math.round((p.z + this.map.depth / 2) / grid)] as const;
  }

  private weight(p: Point) {
    if (this.platform === 'dog') return 1 + .26 * (1 - roughness(this.map.id, p));
    if (roadDistance(this.map, p) <= (this.platform === 'ugv' ? 12 : 9)) return 1;
    if (this.map.plots.some(plot => inPlot(p, plot, 5))) return 2.1;
    return this.platform === 'ugv' ? 1.28 : 1.09;
  }

  private passable(p: Point) {
    const halfW = this.map.width / 2, halfD = this.map.depth / 2;
    if (Math.abs(p.x) > halfW || Math.abs(p.z) > halfD) return false;
    if (this.map.pools?.some(pool => inPlot(p, pool, this.platform === 'ugv' ? -3.6 : -1.4))) return false;
    if (this.map.id === 'grazing') {
      const margin = this.platform === 'ugv' ? -2.8 : -1.4;
      if (this.map.plots.some(plot => inPlot(p, plot, margin))) return false;
      const holding = { x: this.map.depot.x + 68, z: this.map.depot.z + 6, width: 65, depth: 48 };
      if (inPlot(p, holding, margin)) return false;
    } else if (this.map.id === 'orchard') {
      // Protect inner fruit-tree trellis rows (at row.x +/- 6.6) while keeping flower corridors (row.x +/- 16) open
      if (this.map.plots.some(plot => inPlot(p, plot, 6.2))) return false;
    }
    return this.map.obstacles.every(obstacle => groundDistance(p, obstacle) > obstacle.radius + (this.platform === 'ugv' ? 3.6 : 1.5));
  }

  private edge(a: Point, b: Point, weight: number) {
    const length = groundDistance(a, b);
    if (!this.passable(a)) return null;
    if (length < .001) return { cost: 0, grade: 0 };
    const samples = Math.ceil(length / 6);
    let y = terrainHeight(this.map.id, a), grade = 0, ascent = 0;
    for (let i = 1; i <= samples; i++) {
      const t = i / samples;
      const p = { x: a.x + t * (b.x - a.x), z: a.z + t * (b.z - a.z) };
      if (!this.passable(p)) return null;
      const next = terrainHeight(this.map.id, p);
      grade = Math.max(grade, Math.abs(next - y) * samples / length);
      if (grade > gradeLimit[this.platform]) return null;
      ascent += Math.max(0, next - y);
      y = next;
    }
    return { grade, cost: length * (weight + grade * .65) + ascent * (this.platform === 'ugv' ? 3.4 : 2.0) };
  }

  private gridEdge(from: number, to: number) {
    const key = from * (this.columns * this.rows) + to;
    if (this.edges.has(key)) return this.edges.get(key)!;
    const a = this.point(from), b = this.point(to);
    let weight = this.weights.get(to);
    if (weight === undefined) { weight = this.weight(b); this.weights.set(to, weight); }
    const edge = this.edge(a, b, weight);
    this.edges.set(key, edge);
    return edge;
  }

  private neighbors(column: number, row: number, moves = neighbors) {
    return moves.flatMap(([du, dv]) => {
      const x = column + du, z = row + dv;
      return x >= 0 && z >= 0 && x < this.columns && z < this.rows ? [z * this.columns + x] : [];
    });
  }

  private smoothPath(raw: Point[]): Point[] {
    if (raw.length <= 2) return raw;
    // Stage 1: Line-of-sight string-pulling to remove 8-direction grid stair-stepping
    const pulled: Point[] = [raw[0]];
    for (let i = 0; i < raw.length - 1;) {
      let j = raw.length - 1;
      while (j > i + 1) {
        const mid = { x: (raw[i].x + raw[j].x) * 0.5, z: (raw[i].z + raw[j].z) * 0.5 };
        if (this.edge(raw[i], raw[j], this.weight(mid))) break;
        j--;
      }
      pulled.push(raw[j]);
      i = j;
    }
    if (pulled.length <= 2) return pulled;

    // Stage 2: Safety-verified Chaikin corner-cutting B-spline for smooth drivable curves
    let current = pulled;
    for (let pass = 0; pass < 2; pass++) {
      const next: Point[] = [current[0]];
      for (let i = 0; i < current.length - 1; i++) {
        const a = current[i], b = current[i + 1];
        const segLen = groundDistance(a, b);
        if (segLen < 3.5) {
          if (i > 0) next.push(a);
          continue;
        }
        // Keep corners rounded with a natural turning radius (clamp corner cut to 22% or 14 m)
        const cut = Math.min(0.24, 14 / segLen);
        const q = { x: a.x + (b.x - a.x) * cut, z: a.z + (b.z - a.z) * cut };
        const r = { x: a.x + (b.x - a.x) * (1 - cut), z: a.z + (b.z - a.z) * (1 - cut) };
        const prev = next[next.length - 1];
        const safeQ = this.passable(q) && Boolean(this.edge(prev, q, this.weight(q)));
        const safeR = this.passable(r) && Boolean(this.edge(safeQ ? q : prev, r, this.weight(r)));
        if (safeQ && safeR) {
          if (i > 0) next.push(q);
          if (i < current.length - 2) next.push(r);
        } else if (i > 0) {
          next.push(a);
        }
      }
      next.push(current[current.length - 1]);
      // Verify final closing segment is valid
      const lastPrev = next[next.length - 2], lastEnd = next[next.length - 1];
      if (this.edge(lastPrev, lastEnd, this.weight(lastEnd))) current = next;
      else break;
    }
    return current;
  }

  private finishRoute(points: Point[]): GroundRoute {
    const smooth = this.smoothPath(points);
    let cost = 0, grade = 0;
    for (let i = 1; i < smooth.length; i++) {
      const e = this.edge(smooth[i - 1], smooth[i], this.weight(smooth[i]));
      if (!e) return { points, cost: polylineLength(points), grade: 0 };
      cost += e.cost;
      grade = Math.max(grade, e.grade);
    }
    return { points: smooth, cost, grade };
  }

  route(start: Point, goal: Point, directOnly = false): GroundRoute | null {
    const direct = this.edge(start, goal, this.weight({ x: (start.x + goal.x) / 2, z: (start.z + goal.z) / 2 }));
    if (directOnly || (direct && direct.cost <= groundDistance(start, goal) * 1.045)) {
      return direct ? { ...direct, points: [start, goal] } : null;
    }
    const worldSize = this.columns * this.rows;
    const best = new Float64Array(worldSize).fill(Infinity);
    const previous = new Int32Array(worldSize).fill(-1);
    const grades = new Float32Array(worldSize);
    const frontier = new Frontier();
    const offer = (id: number, from: number, cost: number, grade: number) => {
      if (cost >= best[id]) return;
      best[id] = cost;
      previous[id] = from;
      grades[id] = grade;
      frontier.push({ id, cost, score: cost + groundDistance(this.point(id), goal) });
    };
    const [column, row] = this.cell(start);
    for (const id of this.neighbors(column, row, [[0, 0], ...neighbors])) {
      const next = this.point(id);
      const edge = this.edge(start, next, this.weight(next));
      if (edge) offer(id, -1, edge.cost, edge.grade);
    }
    let result: GroundRoute | null = direct ? { ...direct, points: [start, goal] } : null;
    for (let current = frontier.pop(); current; current = frontier.pop()) {
      const { id, cost, score } = current;
      if (cost !== best[id]) continue;
      if (result && score >= result.cost) break;
      const p = this.point(id);
      if (groundDistance(p, goal) <= grid * 1.6) {
        const connection = this.edge(p, goal, this.weight(goal));
        if (connection && cost + connection.cost < (result?.cost ?? Infinity)) {
          const path = [goal, p];
          for (let last = previous[id]; last >= 0; last = previous[last]) path.push(this.point(last));
          path.push(start);
          const candidate = this.finishRoute(path.reverse());
          if (candidate.cost < (result?.cost ?? Infinity)) result = candidate;
        }
      }
      for (const next of this.neighbors(id % this.columns, Math.floor(id / this.columns))) {
        const edge = this.gridEdge(id, next);
        if (edge) offer(next, id, cost + edge.cost, Math.max(grades[id], edge.grade));
      }
    }
    return result;
  }
}

export interface CoverageRoute {
  points: Point[];
  rows: number;
  turns: number;
  baselineTurns: number;
  activeArea: number;
}

export function coverPlot(plot: Plot, platform: 'ugv' | 'uav'): CoverageRoute {
  const swath = platform === 'ugv' ? 12 : 10;
  const headland = platform === 'ugv' ? 10 : 5;
  function orient(alongX: boolean) {
    const across = alongX ? plot.depth : plot.width;
    const along = (alongX ? plot.width : plot.depth) * .5 - headland;
    const rows = Math.ceil(across / swath);
    const spacing = across / rows;
    const points: Point[] = [];
    const position = (u: number, v: number) => points.push(alongX ?
      { x: plot.x + u, z: plot.z + v } : { x: plot.x + v, z: plot.z + u });
    for (let row = 0; row < rows; row++) {
      const direction = row % 2 ? -1 : 1, acrossPosition = -across / 2 + spacing * (row + .5);
      position(-along * direction, acrossPosition);
      position(along * direction, acrossPosition);
      if (row < rows - 1) for (let corner = 1; corner < 4; corner++) {
        const angle = corner * Math.PI / 4;
        position(direction * (along + Math.min(headland - .75, spacing / 2) * Math.sin(angle)),
          acrossPosition + spacing * .5 * (1 - Math.cos(angle)));
      }
    }
    const turns = rows - 1, turnCost = platform === 'ugv' ? 14 : 7;
    return { points, rows, turns, activeArea: across * along * 2, cost: polylineLength(points) + turns * turnCost };
  }
  const horizontal = orient(true), vertical = orient(false);
  const route = horizontal.cost <= vertical.cost ? horizontal : vertical;
  return { points: route.points, rows: route.rows, turns: route.turns, activeArea: route.activeArea,
    baselineTurns: Math.max(horizontal.turns, vertical.turns) };
}
