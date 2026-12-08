import type { LandTask, Point, TaskId } from './types';

export interface Plot extends Point {
  width: number;
  depth: number;
}

export interface LandMap {
  id: LandTask;
  width: number;
  depth: number;
  depot: Point;
  targets: Point[];
  roads: Point[][];
  plots: Plot[];
  obstacles: (Point & { radius: number })[];
  dogBase?: Point;
}

const p = (x: number, z: number): Point => ({ x, z });
const road = (...points: [number, number][]) => points.map(([x, z]) => p(x, z));
const plots: Plot[] = [
  { x: -505, z: -273, width: 420, depth: 224 }, { x: -54, z: -273, width: 414, depth: 224 },
  { x: 405, z: -273, width: 432, depth: 224 }, { x: -505, z: 57, width: 420, depth: 292 },
  { x: -54, z: 57, width: 414, depth: 292 }, { x: 405, z: 57, width: 432, depth: 292 },
];
const turbines = road([-565, -292], [-100, -299], [395, -275], [618, 133], [154, 147], [-365, 148]);
const woodland = road([-121, 535], [-112, 405], [-22, 300], [53, 196], [19, 65],
  [-88, -58], [-181, -175], [-206, -288], [-122, -416], [-217, -565]);
const paddocks = road([-405, -205], [-158, -270], [121, -223], [402, -137], [611, -301], [278, -485]);
const maps: Record<LandTask, LandMap> = {
  farm: {
    id: 'farm', width: 1920, depth: 1360, depot: p(-245, 365), targets: plots, plots,
    roads: [
      road([-890, 270], [-245, 270], [176, 270], [860, 270]), road([-885, -128], [875, -128]),
      road([-885, -415], [880, -415]), road([-734, -610], [-734, 525]),
      road([-280, -525], [-280, 265], [-245, 365], [-245, 500]), road([174, -600], [174, 510]),
      road([645, -593], [645, 562]),
    ],
    obstacles: [{ x: -302, z: 387, radius: 22 }, { x: -331, z: 344, radius: 16 }],
  },
  mountain: {
    id: 'mountain', width: 1860, depth: 1450, depot: woodland[0],
    dogBase: p(-17, 314),
    targets: road([-230, 286], [184, 112], [-268, -118], [47, -300], [-390, -393], [-107, -560]),
    roads: [
      woodland, road([-112, 405], [-188, 370], [-208, 338], [-230, 286]),
      road([53, 196], [102, 160], [123, 119], [184, 112]),
      road([-88, -58], [-157, -93], [-198, -147], [-268, -118]),
      road([-206, -288], [-112, -337], [-61, -290], [47, -300]),
      road([-206, -288], [-305, -315], [-330, -350], [-390, -393]),
      road([-217, -565], [-107, -560]),
    ], plots: [], obstacles: [{ x: -163, z: 547, radius: 12 }, { x: -191, z: 539, radius: 10 }],
  },
  windfarm: {
    id: 'windfarm', width: 2070, depth: 1460, depot: p(-445, 452), targets: turbines,
    dogBase: p(-382, 385),
    roads: [
      road([-445, 452], [-444, 271], [-365, 170], [154, 170], [638, 156]),
      road([-444, 271], [-637, 69], [-585, -268], [-122, -275], [378, -251], [638, 156]),
    ], plots: [], obstacles: turbines.map(point => ({ ...point, radius: 9 })),
  },
  pasture: {
    id: 'pasture', width: 1710, depth: 1380, depot: p(-355, 368), dogBase: p(-490, 120),
    targets: paddocks, plots: [],
    roads: [
      road([-355, 368], [-355, 175], [-510, 88], [-627, -65], [-624, -360]),
      road([-355, 175], [-106, 117], [130, 145], [390, 104], [660, 37]),
      road([-106, 117], [-143, -80], [-122, -258], [-97, -472]),
      road([390, 104], [367, -99], [434, -247], [433, -468]),
    ],
    obstacles: [{ x: -394, z: 403, radius: 18 }, { x: -415, z: 342, radius: 13 }],
  },
};

export const isLandTask = (id: TaskId): id is LandTask => Object.prototype.hasOwnProperty.call(maps, id);
export const landMap = (id: LandTask) => maps[id];

const unit = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const u = unit(x); return u * u * (3 - 2 * u); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const hash = (x: number, z: number) => {
  const n = Math.imul(x, 374761393) + Math.imul(z, 668265263) | 0;
  return ((Math.imul(n ^ (n >>> 13), 1274126177) ^ (n >>> 16)) >>> 0) / 4294967295;
};

export function terrainNoise(x: number, z: number) {
  const left = Math.floor(x), top = Math.floor(z);
  const u = smooth(x - left), v = smooth(z - top);
  return mix(mix(hash(left, top), hash(left + 1, top), u), mix(hash(left, top + 1), hash(left + 1, top + 1), u), v);
}

export function roughness(id: LandTask, { x, z }: Point) {
  return id === 'farm' ? 0 : .32 + .57 * terrainNoise(x * .023 + 7, z * .019);
}

export function terrainHeight(id: LandTask, point: Point) {
  const { x, z } = point;
  if (id === 'farm') return 3.8 + 2.6 * Math.sin(x * .0021 - z * .0014) + 2.1 * terrainNoise(x * .008, z * .007);
  if (id === 'windfarm') return 24 + 22 * Math.sin(x * .0022 - z * .0013) * Math.cos(z * .0021) +
    14 * terrainNoise(x * .0034 + 4, z * .0034) + 4 * terrainNoise(x * .016, z * .013);
  if (id === 'pasture') {
    const ridge = 56 * Math.exp(-(((z + 240 + Math.sin(x * .004) * 125) / 210) ** 2));
    return 12 + ridge + 19 * terrainNoise(x * .004, z * .005) + 6 * terrainNoise(x * .02 + 4, z * .02);
  }
  const valley = -95 + 154 * Math.sin((z + 140) * .0042) + 31 * Math.sin(z * .0105);
  const side = Math.abs(x - valley);
  const wall = smooth((side - 42) / 445);
  const broad = terrainNoise(x * .0022 + 5.1, z * .0027 + .74);
  const folds = terrainNoise(x * .0067 - z * .0012, z * .0051);
  const rock = terrainNoise(x * .0171 + 22, z * .0121);
  return 18 + 16 * (1 - unit((z + 730) / 1480)) + 12 * broad +
    wall * (94 + 254 * broad + 106 * folds + 35 * rock) +
    (1 - wall) * (folds * 7 + rock * 4);
}

export function terrainDetail(id: LandTask, x: number, z: number) {
  return roughness(id, { x, z }) * (.22 * (terrainNoise(x * .47, z * .49) - .5) +
    .11 * (terrainNoise(x * 1.9 + 11, z * 1.5) - .5));
}

export function roadDistance(map: LandMap, point: Point) {
  let nearest = Infinity;
  for (const track of map.roads) for (let i = 1; i < track.length; i++) {
    const a = track[i - 1], b = track[i];
    const dx = b.x - a.x, dz = b.z - a.z;
    const fraction = unit(((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz));
    nearest = Math.min(nearest, Math.hypot(point.x - a.x - dx * fraction, point.z - a.z - dz * fraction));
  }
  return nearest;
}

export function inPlot(point: Point, plot: Plot, inset = 0) {
  return Math.abs(point.x - plot.x) <= plot.width / 2 - inset && Math.abs(point.z - plot.z) <= plot.depth / 2 - inset;
}
