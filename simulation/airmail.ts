import type { Point } from './types';

export const airmailHome: Point = { x: -75, z: 28 };
export const airmailStops: Point[] = [
  { x: -55, z: -42 }, { x: -15, z: -63 }, { x: 37, z: -46 },
  { x: 68, z: -16 }, { x: 49, z: 34 }, { x: 5, z: 62 },
];
export const airmailBounds = { x: -180, z: -117, width: 316, depth: 224 };
export const airmailPadRise = .48;
export const airmailHover = 2.25;

const islands = [
  { x: -96, z: 44, rx: 62, rz: 41, bearing: -.17, phase: .4,
    hill: { x: -124, z: 60, rx: 42, rz: 22, height: 13 } },
  { x: -47, z: -65, rx: 54, rz: 31, bearing: .17, phase: 1.6,
    hill: { x: -65, z: -80, rx: 43, rz: 23, height: 17 } },
  { x: 63, z: -41, rx: 50, rz: 36, bearing: -.47, phase: 3.8,
    hill: { x: 91, z: -52, rx: 38, rz: 25, height: 21 } },
  { x: 28, z: 57, rx: 48, rz: 31, bearing: -.33, phase: 5.3,
    hill: { x: 27, z: 75, rx: 47, rz: 18, height: 7.5 } },
].map(island => ({ ...island, cos: Math.cos(island.bearing), sin: Math.sin(island.bearing) }));

const smooth = (edge: number, span: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - edge) / span));
  return t * t * (3 - 2 * t);
};

function shoreRatio(p: Point, island: typeof islands[number]) {
  const dx = p.x - island.x, dz = p.z - island.z;
  const x = (island.cos * dx + island.sin * dz) / island.rx;
  const z = (island.cos * dz - island.sin * dx) / island.rz;
  const angle = Math.atan2(z, x);
  const rim = .99 + .105 * Math.sin(3 * angle + island.phase) + .073 * Math.cos(2 * angle - island.phase) +
    .048 * Math.sin(5 * angle - island.phase) + .023 * Math.cos(9 * angle + island.phase);
  return Math.hypot(x, z) / rim;
}

export function airmailShoreDistance(p: Point) {
  return Math.min(...islands.map(island => (shoreRatio(p, island) - 1) * island.rz));
}

export function airmailGround(p: Point) {
  let y = -10;
  for (const island of islands) {
    const inland = 1 - shoreRatio(p, island);
    if (inland < 0) { y = Math.max(y, inland * 20); continue; }
    const { hill } = island;
    const inlandSlope = smooth(0, .19, inland);
    const dx = p.x - hill.x, dz = p.z - hill.z;
    const spine = (island.cos * dx + island.sin * dz) / hill.rx;
    const side = (island.cos * dz - island.sin * dx) / hill.rz;
    const bend = .20 * Math.sin(2.8 * spine + island.phase);
    const ridge = 1 - Math.hypot(spine, (side - bend) * (side < bend ? 1.2 : .82));
    const bluff = smooth(0, .87, ridge) * smooth(0, .16, inland);
    const outcrops = .83 + .14 * Math.cos(6.4 * spine + island.phase) + .07 * Math.sin(.13 * (p.x - p.z));
    const folds = .35 * Math.sin(.15 * p.x + .19 * p.z) + .25 * Math.cos(.32 * p.z - .17 * p.x);
    y = Math.max(y, (2.5 + folds) * inlandSlope + hill.height * bluff * outcrops);
  }
  if (y <= 0) return y;

  const apron = Math.max(Math.abs(p.x - airmailHome.x) / 22, Math.abs(p.z - (airmailHome.z + 12)) / 24);
  let level = (1 - smooth(.90, .31, apron)) * smooth(.15, 1.2, y);
  for (const stop of airmailStops) {
    const radius = Math.hypot(p.x - stop.x, p.z - stop.z);
    level = Math.max(level, (1 - smooth(5.2, 4.6, radius)) * smooth(.15, .9, y));
  }
  return y + (2.05 - y) * level;
}

export const airmailDeck = (p: Point) => airmailGround(p) + airmailPadRise;
