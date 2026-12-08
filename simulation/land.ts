import type { LandTask, Point, TaskId } from './types';

export interface Plot extends Point {
  width: number;
  depth: number;
}
export interface Pool extends Plot {
  level: number;
  basinDepth: number;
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
  pools?: Pool[];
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
const orchardRows = [-131, -79, -27, 27, 79, 131].map(x => ({ x, z: -29, width: 30, depth: 168 }));
const rotationPlots = road([-154, 25], [-38, 32], [96, 28], [-142, -104], [-6, -120], [134, -124])
  .map((point, i) => ({ ...point, width: 84 + i % 2 * 6, depth: 87 }));
const restorationPlots = road([-136, 42], [-72, -26], [26, -65], [-111, -147], [12, -178], [134, -127])
  .map(point => ({ ...point, width: 50, depth: 35 }));
const ricePools: Pool[] = [
  { x: -120, z: 68, width: 160, depth: 47, level: 3.86, basinDepth: .83 },
  { x: 86, z: 61, width: 149, depth: 46, level: 4.48, basinDepth: .86 },
  { x: -118, z: -9, width: 149, depth: 40, level: 8.72, basinDepth: .88 },
  { x: 84, z: -17, width: 133, depth: 38, level: 9.65, basinDepth: .89 },
  { x: -88, z: -82, width: 124, depth: 35, level: 13.53, basinDepth: .90 },
  { x: 96, z: -94, width: 118, depth: 33, level: 14.71, basinDepth: .91 },
];
const silkPools: Pool[] = [48, -112].flatMap((z, row) => [-155, 0, 156].map((x, i) =>
  ({ x, z, width: [90, 99, 109][i], depth: 92 - 9 * (i % 2), level: row === 0 ? 2.35 : 2.67, basinDepth: 1.62 })));
const pondStops = (zones: Pool[]) => zones.map(zone => p(zone.x + zone.width / 2 + 11, zone.z + zone.depth / 2 + 8));
const straight = (x: number, height: number) => road([x, -height], [x, height]);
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
    ], plots: [], obstacles: [...turbines.map(point => ({ ...point, radius: 9 })), { x: -488, z: 463, radius: 18 }, { x: -516, z: 456, radius: 10 }],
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
  orchard: {
    id: 'orchard', width: 522, depth: 403, depot: p(-127, 140), plots: orchardRows,
    targets: orchardRows.map(row => p(row.x, 76)),
    roads: [road([-219, 78], [203, 78]), road([-211, -133], [205, -133]),
      road([-127, 140], [-184, 110], [-183, -161]), ...[-153, -105, -53, 0, 53, 105, 153].map(x => straight(x, 137))],
    obstacles: [{ x: -170, z: 159, radius: 6 }],
  },
  grazing: {
    id: 'grazing', width: 660, depth: 493, depot: p(-129, 161), dogBase: p(-201, 112),
    plots: rotationPlots, targets: rotationPlots.map(zone => p(zone.x + zone.width / 2 + 7, zone.z + 25)),
    roads: [road([-216, 107], [-129, 108], [-42, 94], [209, 102]), road([-216, -40], [211, -40]),
      ...[-211, -98, 24, 172].map(x => straight(x, 176)), road([-129, 161], [-129, 108])],
    obstacles: [{ x: -163, z: 188, radius: 7 }],
  },
  woodland: {
    id: 'woodland', width: 650, depth: 507, depot: p(25, 169), dogBase: p(-42, 110),
    plots: restorationPlots, targets: restorationPlots.map(zone => p(zone.x + 5, zone.z + 7)),
    roads: [road([25, 169], [6, 124], [-42, 106], [-76, 51], [-54, -22], [-20, -51], [-71, -108], [-114, -149]),
      road([-20, -51], [36, -68], [68, -86], [135, -129]), road([-71, -108], [-31, -156], [12, -178]), road([-76, 51], [-141, 55])],
    obstacles: [{ x: 5, z: 179, radius: 8 }, { x: -94, z: -70, radius: 9 }, { x: 51, z: -104, radius: 8 }],
  },
  ricefish: {
    id: 'ricefish', width: 653, depth: 519, depot: p(-35, 151), pools: ricePools, plots: [],
    targets: pondStops(ricePools),
    roads: [
      road([-235, 117], [-197, 105], [-55, 107], [3, 98], [148, 96], [218, 105]),
      road([-224, 116], [-221, 41], [-207, -28], [-177, -91], [-145, -127]),
      road([218, 105], [198, 33], [184, -26], [174, -82], [153, -124]),
      road([-35, 151], [-31, 105], [-24, 52], [-13, 15], [-6, -49], [14, -106]),
      road([-221, 41], [-181, 25], [-40, 21], [11, 18], [146, 12], [198, 33]),
      road([-207, -28], [-171, -57], [-42, -53], [7, -48], [134, -68], [174, -82]),
    ],
    obstacles: [{ x: -78, z: 169, radius: 7 }],
  },
  mulberry: {
    id: 'mulberry', width: 706, depth: 551, depot: p(-72, 182), pools: silkPools, plots: [],
    targets: pondStops(silkPools),
    roads: [road([-270, 114], [268, 114]), road([-268, -31], [263, -31]), road([-269, -172], [268, -172]),
      ...[-226, -81, 79, 225].map(x => straight(x, 184)), road([-72, 182], [-72, 109])],
    obstacles: [
      { x: -112, z: 188, radius: 8 },
      ...pondStops(silkPools).map(at => ({ x: at.x + 2, z: at.z + 17.8, radius: 3.8 })),
    ],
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
  return ['farm', 'orchard', 'ricefish', 'mulberry'].includes(id) ? 0 : .32 + .57 * terrainNoise(x * .023 + 7, z * .019);
}

export function terrainHeight(id: LandTask, point: Point) {
  const { x, z } = point;
  if (id === 'farm') return 3.8 + 2.6 * Math.sin(x * .0021 - z * .0014) + 2.1 * terrainNoise(x * .008, z * .007);
  if (id === 'orchard') return 3.5 + 6 * Math.sin((x + z) * .005) + 3.6 * terrainNoise(x * .011, z * .012);
  if (id === 'grazing') return 15 + 34 * Math.exp(-(((z + x * .29 + 92) / 154) ** 2)) +
    7.8 * terrainNoise(x * .011, z * .009) + 3.5 * terrainNoise(x * .035, z * .031);
  if (id === 'woodland') return 17 + 29 * Math.sin((z + x * .7) * .0044 + 1.25) +
    23 * terrainNoise(x * .004, z * .007) + 11 * terrainNoise(x * .019 + 4, z * .016);
  if (id === 'ricefish' || id === 'mulberry') {
    const rice = id === 'ricefish';
    const bank = rice ? 5.02 + .064 * Math.max(-32, Math.min(280, 60 - z)) + .0028 * Math.max(-260, Math.min(260, x)) :
      3.18 + .3 * smooth((-z + 44) / 100);
    const hill = rice ? smooth((-z - 133) / 125) * (24 + 34 * terrainNoise(x * .005, z * .005)) : 0;
    const plain = bank + .55 * terrainNoise(x * .013, z * .011) + 3.1 * smooth((Math.hypot(x, z) - 235) / 110) + hill;
    for (const pool of maps[id].pools!) {
      const margin = Math.max(Math.abs(x - pool.x) - pool.width / 2, Math.abs(z - pool.z) - pool.depth / 2);
      if (rice && margin < 12) {
        const levee = mix(pool.level + .71, plain, smooth((margin - 2) / 10));
        return mix(pool.level - pool.basinDepth, levee, smooth((margin + 4.5) / 6));
      }
      if (margin < 3.7) return mix(pool.level - pool.basinDepth, plain, smooth((margin + 4.5) / 8.2));
    }
    return plain;
  }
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
