import * as T from 'three';
import type { Point, Site } from '../../simulation/types';
import { launchOffsets } from '../../simulation/fleet';
import { Assembly, paint } from './geometry';

const concrete = 0x969c9b;
const deck = 0x4c5458;
const chalk = 0xeCE9d7;
const orange = 0xd27b42;

function pad(location: Point, size: number, loading: boolean) {
  const model = new Assembly();
  const metal = paint(concrete, .81), rubber = paint(deck, .84), white = paint(chalk, .71), frame = paint(loading ? 0x408b92 : orange, .6);
  model.box(metal, [size + .44, 1.12, size + .44], [0, -.15, 0], undefined, .12);
  model.box(rubber, [size, .17, size], [0, .45, 0], undefined, .1);
  for (const x of [-size * .43, size * .43]) model.box(white, [.14, .018, size * .86], [x, .546, 0]);
  for (const z of [-size * .43, size * .43]) model.box(white, [size * .86, .018, .14], [0, .546, z]);
  for (const x of [-.69, .69]) model.box(white, [.32, .02, 2.16], [x, .548, 0]);
  model.box(white, [1.08, .02, .31], [0, .55, 0]);
  for (const x of [-1, 1]) for (const z of [-1, 1]) {
    model.box(frame, [.5, .27, .5], [x * size * .48, .58, z * size * .48]);
    model.pole(metal, .12, [x * size * .4, -1.8, z * size * .4], [x * size * .4, .45, z * size * .4]);
  }
  const platform = model.finish();
  platform.position.set(location.x, 0, location.z);
  return platform;
}

function warehouse(kit: Assembly, x: number, z: number, width: number, length: number) {
  const wall = paint(0xb1b9bc, .72), roof = paint(0x597983, .63), vents = paint(0x444e53, .76), glass = paint(0x3f6169, .32);
  kit.box(wall, [width, 7.8, length], [x, 4.35, z], undefined, .22);
  kit.box(roof, [width + 1.1, .58, length + 1.15], [x, 8.45, z]);
  for (let k = 0; k < 5; k++) {
    kit.box(k % 2 === 0 ? glass : vents, [width * .13, 3.0, .12], [x + width * (.15 * k - .3), 2.88, z + length * .506]);
  }
  for (const offset of [-.24, .24]) kit.box(vents, [2.4, .54, 1.52], [x + offset * width, 8.95, z + 1]);
}

function portCrane(kit: Assembly, x: number, z: number, variant: number) {
  const steel = paint(variant % 2 ? 0xb88945 : 0xb3634c, .67, .21), rope = paint(0x46515d, .69), cabin = paint(0x52646d, .34);
  for (const dx of [-5.7, 5.7]) {
    kit.pole(steel, .39, [x + dx, .7, z - 4], [x + dx * .83, 19, z - 4]);
    kit.pole(steel, .39, [x + dx, .7, z + 5], [x + dx * .83, 19, z + 5]);
    kit.pole(steel, .22, [x + dx, 11, z - 4], [x + dx * .83, 19, z + 5]);
    kit.box(rope, [2, .73, 1.2], [x + dx, .75, z + 5]);
  }
  kit.box(steel, [12.4, 1.05, 1.65], [x, 19.25, z - 4]);
  kit.box(steel, [1.8, 1.15, 24.5], [x, 20.1, z + 2.2]);
  kit.pole(steel, .19, [x, 19.4, z + 11.4], [x, 23.4, z - 2]);
  kit.pole(rope, .043, [x, 19.5, z + 10.5], [x, 8.7 + variant * .7, z + 10.5]);
  kit.box(cabin, [2.6, 1.7, 2.0], [x + 1.7, 18.5, z + 4.7]);
  kit.box(steel, [2.45, .42, .78], [x, 8.5 + variant * .7, z + 10.5]);
}

function harbor(site: Site) {
  const kit = new Assembly();
  const wharf = paint(concrete, .91), lane = paint(deck, .89), white = paint(chalk, .89);
  const colors = [paint(0x386577, .65), paint(0xa55845, .65), paint(0xbba470, .68), paint(0x737e77, .72)];
  const seawall = paint(0x697379, .91);
  kit.box(seawall, [260, 5, 112], [-1, -.64, -114.2]);
  kit.box(wharf, [259.4, .26, 111.5], [-1, 1.98, -114.35]);
  kit.box(lane, [253, .027, 8.3], [-1, 2.13, -68.8]);
  for (let i = -12; i <= 12; i++) {
    const x = i * 10.1;
    kit.box(white, [4.8, .033, .22], [x, 2.151, -69]);
    kit.box(seawall, [.82, 1.27, .76], [x, 1.81, -58.4]);
  }
  kit.box(lane, [246, .035, 27], [-3, 2.13, -150]);
  for (let row = 0; row < 2; row++) for (let i = 0; i < 22; i++) {
    const x = i * 10.8 - 117, z = -158 + row * 16;
    kit.box(white, [.11, .024, 7.2], [x - 4.6, 2.16, z]);
    if ((i + row * 3) % 7 < 5) {
      const pack = colors[(i + row) % colors.length];
      kit.box(pack, [7.8, 1.8, 2.6], [x, 3.02, z], undefined, .06);
      if ((i + row) % 3 === 0) kit.box(colors[(i + 1) % colors.length], [7.8, 1.8, 2.6], [x + .18, 4.82, z], undefined, .06);
    }
  }
  site.anchors.forEach((point, index) => {
    const x = point.x, z = point.z - 9;
    if (z > -54) {
      const length = z + 61;
      kit.box(wharf, [5.8, 1.9, length], [x, .19, (z - 61) * .5]);
      kit.box(lane, [5.1, .07, length], [x, 1.20, (z - 61) * .5]);
      for (let at = -56; at < z - 3; at += 4) kit.box(white, [.11, .025, 1.85], [x, 1.252, at]);
    }
    kit.box(wharf, [18, 2.8, 10], [x, -.55, z], undefined, .42);
    kit.box(lane, [17, .09, 8.5], [x, .897, z]);
    for (const sign of [-1, 1]) kit.box(white, [.22, .045, 6.2], [x + sign * 7.9, .96, z + .5]);
    if (index % 2 === 0) portCrane(kit, x - 2.3, z - 4.4, index / 2);
    for (let i = 0; i < 3 + index % 3; i++) {
      const color = colors[(index + i) % colors.length];
      const boxX = x - 6.9 + (i % 3) * 5.3;
      const boxZ = z - 2.8;
      const y = 1.58 + Math.floor(i / 3) * 1.36;
      kit.box(color, [4.85, 1.34, 1.8], [boxX, y, boxZ], undefined, .045);
      for (let rib = 0; rib < 9; rib++) kit.box(color, [.12, 1.29, .075], [boxX - 2.1 + .52 * rib, y, boxZ + .915]);
    }
  });
  for (const [x, z, width, length] of [[-105, -65, 32, 25], [-32, -82, 29, 23], [44, -87, 32, 20], [111, -65, 25, 27]]) {
    kit.box(wharf, [width + 6, 1.75, length + 6], [x, 1.29, z - 12]);
    warehouse(kit, x, z - 12, width, length);
    for (let row = 0; row < 3; row++) for (let stack = 0; stack < 4; stack++) {
      const pack = colors[(row + stack) % colors.length];
      kit.box(pack, [4.35, 1.21, 1.71], [x - 9 + stack * 5.2, 2.72 + (stack % 3 === 1 ? 1.21 : 0), z + 2.4 + row * 2.15], undefined, .042);
    }
  }
  const { x, z } = site.home.usv;
  kit.box(seawall, [63, 3.4, 21], [x - 14, -.44, z + 25]);
  kit.box(wharf, [62.5, .22, 20.5], [x - 14, 1.32, z + 25]);
  for (const dx of [-31, -18, -5, 8, 16]) kit.box(seawall, [.64, 1.0, .64], [x + dx, 1.47, z + 15.5]);
  warehouse(kit, x - 12, z + 25, 23, 12);
  return kit.finish();
}

function lab(site: Site) {
  const kit = new Assembly();
  const alloy = paint(0x5b6d71, .61, .20), glass = paint(0x39656d, .33), white = paint(chalk, .66), timber = paint(0x8f6847, .91);
  const { x, z } = site.home.usv;
  if (site.id === 'sample' || site.id === 'ecology') {
    const n = site.id === 'sample' ? 4 : 12;
    for (let i = 0; i < n; i++) {
      const ax = x - 15 + (i % 4) * 6.5, az = z + 13 + Math.floor(i / 4) * 3.6;
      kit.box(timber, [6.5, .50, 3.6], [ax, .93, az]);
      kit.pole(alloy, .19, [ax - 2.42, -.73, az + 1.4], [ax - 2.42, 1.8, az + 1.4]);
      kit.pole(alloy, .19, [ax + 2.42, -.73, az - 1.4], [ax + 2.42, 1.8, az - 1.4]);
      if (site.id === 'sample') kit.add(new T.CylinderGeometry(.78, .78, 1.4, 18), white, [ax, 1.83, az]);
    }
    if (site.id === 'ecology') {
      kit.box(timber, [5.8, 3.1, 5.2], [x - 7, 2.8, z + 24.1]);
      kit.box(glass, [4.7, .96, .08], [x - 7, 3.45, z + 21.4]);
      kit.box(alloy, [6.4, .28, 5.6], [x - 7, 4.53, z + 24]);
    }
  } else if (site.id === 'energy') {
    for (let bank = 0; bank < 3; bank++) {
      const ox = x + (bank - 1) * 15, oz = z + 24;
      kit.box(alloy, [13, 1, 8.4], [ox, .17, oz], undefined, .08);
      for (let panel = 0; panel < 4; panel++) {
        const px = ox - 4.5 + panel * 3.0;
        kit.pole(white, .08, [px, .5, oz], [px, 1.84, oz]);
        kit.box(glass, [2.6, .14, 5.2], [px, 1.85, oz], [-.29, 0, 0]);
        for (let strip = -1; strip <= 1; strip++) kit.box(white, [2.53, .012, .06], [px, 1.94 + strip * .30, oz + strip * 1.05], [-.29, 0, 0]);
      }
    }
  } else if (site.id === 'recovery') {
    const landmark = site.islands[2];
    const y = landmark.height * .66;
    for (const offset of [-1.6, 1.6]) kit.pole(white, .11, [landmark.x + offset, y - 2, landmark.z - 1], [landmark.x, y + 24, landmark.z]);
    for (let rung = 0; rung < 9; rung++) kit.pole(alloy, .12, [landmark.x - 1.3, y + rung * 2.5, landmark.z], [landmark.x + 1.3, y + rung * 2.5, landmark.z]);
    kit.add(new T.SphereGeometry(1.38, 22, 14), white, [landmark.x, y + 25.6, landmark.z]);
  } else if (site.id === 'inspect') {
    for (const island of site.islands.filter(item => item.built)) {
      const ox = island.x, oz = island.z + island.radius * .46;
      portCrane(kit, ox + 9, oz - 8, 1);
    }
  } else if (site.id === 'survey') {
    for (let row = 0; row < 3; row++) for (let i = 0; i < 4; i++) {
      const p = site.anchors[row];
      kit.add(new T.CylinderGeometry(.29, .34, .31, 16), paint(orange), [p.x + i * 4.2 - 8, .12, p.z + 9]);
    }
  }
  return kit.finish();
}

export function buildLocation(site: Site) {
  if (site.id === 'freight') return harbor(site);
  if (site.id !== 'airmail') return lab(site);
  const group = new T.Group();
  const depot = new Assembly();
  const deckMaterial = paint(concrete, .87), metal = paint(0x65777c, .69);
  const limestone = paint(0xc9bc9f, .98), crest = paint(0x9b9b78, .97);
  const door = paint(0x41636c, .64), roof = paint(0x758589, .85);
  site.anchors.forEach((point, index) => {
    const { x, z } = point;
    const side = index % 2 === 0 ? -1 : 1;
    depot.add(new T.CylinderGeometry(7.4, 11.2, 3.5, 9), limestone, [x, -1.89, z - 1.1], [0, .39 * index, 0], [1.24, 1, .92]);
    depot.add(new T.CylinderGeometry(5.9, 7.3, .48, 9), crest, [x, -.21, z - 1.1], [0, .39 * index, 0], [1.24, 1, .92]);
    depot.box(deckMaterial, [9.5, .37, 10], [x, .09, z - 1], undefined, .15);
    depot.box(limestone, [2.4, 2.05, 2.6], [x + side * 5.35, .99, z - 3.7], undefined, .06);
    depot.box(roof, [2.73, .28, 2.87], [x + side * 5.35, 2.14, z - 3.7], [0, 0, side * .12], .08);
    depot.box(door, [1.1, 1.7, .07], [x + side * 5.35, .91, z - 2.38]);
    for (const dx of [-1.45, 1.45]) depot.pole(metal, .13, [x + dx, -1.4, z - 7.5], [x + dx, .63, z - 7.5]);
    depot.box(deckMaterial, [3.4, .25, 3.9], [x, .01, z - 7.34]);
    group.add(pad(point, 8.4, false));
  });
  const home = site.home.uav;
  for (const [x, z] of launchOffsets) group.add(pad({ x: home.x + x, z: home.z + z }, 8.5, true));
  depot.box(metal, [40, 1.35, 22], [home.x, -.59, home.z + 6.5], undefined, .12);
  depot.box(deckMaterial, [39.6, .18, 21.6], [home.x, .17, home.z + 6.5]);
  depot.box(deckMaterial, [6.5, .56, 10], [home.x - 4, -.05, home.z + 20.5]);
  depot.box(deckMaterial, [25, 1.5, 11], [home.x - 4, -.61, home.z + 28], undefined, .16);
  warehouse(depot, home.x - 4, home.z + 28, 19, 8.5);
  for (const dx of [-9.2, 9.2]) depot.pole(metal, .24, [home.x + dx, -1.7, home.z + 22.8], [home.x + dx, 1.2, home.z + 22.8]);
  group.add(depot.finish());
  return group;
}

export function buildCargoBox(airmail: boolean) {
  const kit = new Assembly();
  const body = paint(airmail ? 0xca9a64 : 0xc4773c, .72), strap = paint(0x624f47, .81), tag = paint(0xf1ebde, .87);
  const size = airmail ? 1 : 1.3;
  kit.box(body, [1.36 * size, .80 * size, 1.02 * size], [0, .40 * size, 0], undefined, .052);
  for (const x of [-.47, .47]) {
    kit.box(strap, [.082, .038, 1.05 * size], [x * size, .814 * size, 0]);
    for (const z of [-1, 1]) kit.box(strap, [.082, .80 * size, .029], [x * size, .40 * size, z * .521 * size]);
  }
  kit.box(tag, [.43 * size, .021, .31 * size], [.07, .815 * size, .11]);
  return kit.finish();
}
