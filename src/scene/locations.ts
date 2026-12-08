import * as T from 'three';
import type { Point, Site } from '../../simulation/types';
import { airmailDeck, airmailGround } from '../../simulation/airmail';
import { launchOffsets } from '../../simulation/fleet';
import { Assembly, paint } from './geometry';
import { islandGroundAt } from './land';

const concrete = 0x969c9b;
const deck = 0x4c5458;
const chalk = 0xeCE9d7;
const orange = 0xd27b42;

function warehouse(kit: Assembly, x: number, z: number, width: number, length: number, floor = .45) {
  const wall = paint(0xd4dce0, .68), plinth = paint(0x7c868a, .86), roof = paint(0x476975, .56, .16);
  const vents = paint(0x3a464c, .66, .24), accent = paint(0xd98038, .48);
  const glass = new T.MeshPhysicalMaterial({ color: 0x2b5868, emissive: 0x3b484d, emissiveIntensity: .18, roughness: .14, metalness: .38, clearcoat: .75 });
  const solar = new T.MeshPhysicalMaterial({ color: 0x1a3f59, roughness: .16, metalness: .42, clearcoat: .65 });
  kit.box(plinth, [width + .5, 1.1, length + .5], [x, floor + .55, z]);
  kit.box(wall, [width, 7.8, length], [x, floor + 3.9, z], undefined, .18);
  kit.box(accent, [width + .14, .28, length + .14], [x, floor + 6.95, z]);
  kit.box(roof, [width + 1.4, .56, length + 1.45], [x, floor + 8.05, z], undefined, .08);
  // Clerestory ribbon windows & loading bay doors with overhang canopy
  kit.box(glass, [width * .82, 1.05, .12], [x, floor + 5.75, z + length * .506]);
  kit.box(vents, [width * .86, .16, 1.65], [x, floor + 4.35, z + length * .5 + .78]);
  for (let k = 0; k < 5; k++) {
    const bx = x + width * (.16 * k - .32);
    kit.box(k % 2 === 0 ? glass : vents, [width * .12, 3.2, .14], [bx, floor + 2.1, z + length * .506]);
  }
  for (const offset of [-.24, .24]) {
    kit.box(vents, [2.6, .62, 1.65], [x + offset * width, floor + 8.55, z + 1.2]);
    kit.box(solar, [width * .32, .12, length * .36], [x + offset * width, floor + 8.42, z - length * .18], [.14, 0, 0]);
  }
}

function reclaimedBank(kit: Assembly, outline: [number, number][], top: number) {
  const shape = new T.Shape();
  outline.forEach(([x, z], index) => {
    if (index === 0) shape.moveTo(x, -z);
    else shape.lineTo(x, -z);
  });
  shape.closePath();
  kit.add(new T.ExtrudeGeometry(shape, { depth: top + 2.9, bevelEnabled: false }),
    paint(0x969680, .97), [0, -2.9, 0], [-Math.PI / 2, 0, 0]);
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
  reclaimedBank(kit, [[-182, -235], [202, -227], [169, -155], [134, -128], [-138, -127], [-175, -167]], 1.79);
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
    warehouse(kit, x, z - 12, width, length, 2.12);
    for (let row = 0; row < 3; row++) for (let stack = 0; stack < 4; stack++) {
      const pack = colors[(row + stack) % colors.length];
      kit.box(pack, [4.35, 1.21, 1.71], [x - 9 + stack * 5.2, 2.72 + (stack % 3 === 1 ? 1.21 : 0), z + 2.4 + row * 2.15], undefined, .042);
    }
  }
  const { x, z } = site.home.usv;
  reclaimedBank(kit, [[-208, 42], [-151, 34], [x - 42, z + 17], [x + 8, z + 24], [x + 18, z + 69], [-89, 174], [-209, 157]], 1.25);
  kit.box(seawall, [63, 3.4, 27], [x - 14, -.44, z + 28]);
  kit.box(wharf, [62.5, .22, 26.5], [x - 14, 1.32, z + 28]);
  kit.box(lane, [7.5, .07, 57], [x - 15, 1.48, z + 63]);
  for (const dx of [-31, -18, -5, 8, 16]) kit.box(seawall, [.64, 1.0, .64], [x + dx, 1.47, z + 15.5]);
  warehouse(kit, x - 12, z + 25, 23, 12, 1.44);
  for (const [ax, az] of [[x - 41, z + 38], [x - 38, z + 56], [x + 2, z + 43]]) {
    kit.box(wharf, [17, .36, 12], [ax, 1.39, az]);
    for (let i = 0; i < 3; i++) kit.box(colors[i], [4.1, 1.51, 2.1], [ax - 5 + i * 5, 2.32, az - 1]);
  }
  for (let i = 0; i < 9; i++) {
    const px = i * 24 - 102;
    kit.pole(seawall, .19, [px, 2.16, -132], [px, 10.6, -132]);
    kit.box(white, [.6, .30, 2.35], [px, 10.65, -131.2]);
  }
  return kit.finish();
}

function bayBridge(kit: Assembly, concrete: T.Material, steel: T.Material) {
  const spanZ = (x: number) => -54 - x * .12;
  kit.box(concrete, [153, 1.2, 5.5], [-5, 10.1, spanZ(-5)], [0, Math.atan(.12), 0]);
  for (let x = -65; x <= 65; x += 13) for (const side of [-1, 1]) {
    kit.box(concrete, [1.4, 10.3, 1.3], [x, 4.46, spanZ(x) + side * 1.65]);
  }
  for (const x of [-25, 22]) for (const side of [-1, 1]) {
    const z = spanZ(x) + side * 2.15;
    kit.pole(concrete, .78, [x, 4, z], [x, 22.8, z]);
    for (const dx of [-22, -15, -8, 8, 15, 22]) {
      kit.pole(steel, .063, [x, 20.8 + Math.abs(dx) * .058, z], [x + dx, 10.7, spanZ(x + dx) + side * 2.15]);
    }
  }
}

function lab(site: Site) {
  const kit = new Assembly();
  const alloy = paint(0x5b6d71, .61, .20), glass = paint(0x39656d, .33), white = paint(chalk, .66), timber = paint(0x8f6847, .91);
  const { x, z } = site.home.usv;
  if (site.id === 'sample') {
    for (let i = 0; i < 4; i++) {
      const ax = x - 15 + i * 6.5, az = z + 13;
      kit.box(timber, [6.5, .50, 3.6], [ax, .93, az]);
      kit.pole(alloy, .19, [ax - 2.42, -.73, az + 1.4], [ax - 2.42, 1.8, az + 1.4]);
      kit.pole(alloy, .19, [ax + 2.42, -.73, az - 1.4], [ax + 2.42, 1.8, az - 1.4]);
      kit.add(new T.CylinderGeometry(.78, .78, 1.4, 18), white, [ax, 1.83, az]);
    }
  } else if (site.id === 'ecology') {
    const bank = site.islands.at(-1)!;
    const shelter = { x: bank.x - 10, z: bank.z };
    const ground = islandGroundAt(bank, shelter, site);
    kit.box(timber, [7.3, 3, 5.2], [shelter.x, ground + 1.4, shelter.z]);
    kit.box(glass, [4.9, .85, .08], [shelter.x, ground + 1.91, shelter.z + 2.62]);
    kit.box(alloy, [8.0, .3, 5.7], [shelter.x, ground + 3.05, shelter.z]);
    for (let i = 0; i < 6; i++) {
      const px = shelter.x - 5.5 - i * 3.1;
      const y = Math.max(.82, islandGroundAt(bank, { x: px, z: shelter.z + 1.0 }, site) + .27);
      kit.box(timber, [3.22, .31, 2.4], [px, y, shelter.z + 1.0]);
      for (const side of [-.9, .9]) kit.pole(alloy, .095, [px, -.94, shelter.z + side + 1], [px, y + .18, shelter.z + side + 1]);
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
    bayBridge(kit, paint(0xbabbb4, .86), alloy);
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
  const kit = new Assembly();
  const concretePad = paint(0x868981, .96), asphalt = paint(0x454e4e, .9), white = paint(chalk, .81);
  const marker = paint(0xb97b44, .8), gravel = paint(0xa9a28c, .98);
  const wall = paint(0xdfd5bd, .93), roof = paint(0x505552, .94), dark = paint(0x455450, .85);
  const home = site.home.uav;
  function landing({ x, z }: Point, size: number) {
    const y = airmailDeck({ x, z });
    kit.box(concretePad, [size + .45, 1.72, size + .45], [x, y - .9, z], undefined, .07);
    kit.box(asphalt, [size, .09, size], [x, y - .046, z], undefined, .08);
    for (const sign of [-1, 1]) {
      kit.box(white, [.14, .025, size * .83], [x + sign * size * .42, y, z]);
      kit.box(white, [size * .83, .025, .14], [x, y, z + sign * size * .42]);
      kit.box(white, [.27, .027, 2.1], [x + sign * .64, y, z]);
    }
    kit.box(white, [1.23, .027, .29], [x, y, z]);
  }
  const warmGlass = new T.MeshPhysicalMaterial({ color: 0x355f6e, emissive: 0x6b5328, emissiveIntensity: .26, roughness: .14, metalness: .35, clearcoat: .75 });
  const timber = paint(0x7c5b40, .84);
  function shoreHouse(point: Point, width: number, depth: number, height: number, tiles: T.Material) {
    const { x, z } = point, y = airmailGround(point);
    const pitch = .34;
    const rise = Math.tan(pitch) * (depth * .5);
    const slopeLen = (depth * .5) / Math.cos(pitch) + .55;
    kit.box(concretePad, [width + 1.0, 1.16, depth + 1.0], [x, y - .24, z]);
    kit.box(wall, [width, height, depth], [x, y + .28 + height / 2, z], undefined, .05);
    kit.gable(wall, width - .05, depth - .05, rise, [x, y + .26 + height, z]);
    for (const sign of [-1, 1]) {
      kit.box(tiles, [width + .85, .16, slopeLen],
        [x, y + .30 + height + rise * .52, z + sign * (depth * .25 + .14)], [sign * pitch, 0, 0], .03);
      kit.box(dark, [width * .19 + .14, height * .28 + .14, .10], [x + sign * width * .30, y + .28 + height * .58, z + depth * .505]);
      kit.box(warmGlass, [width * .19, height * .28, .08], [x + sign * width * .30, y + .28 + height * .58, z + depth * .53]);
    }
    kit.box(dark, [width + .92, .16, .26], [x, y + .32 + height + rise + .04, z]);
    kit.box(timber, [width * .24, height * .68, .12], [x, y + .28 + height * .34, z + depth * .51]);
    kit.box(dark, [width * .36, .10, .85], [x, y + .28 + height * .72, z + depth * .5 + .38], [.16, 0, 0]);
  }
  const depot = { x: home.x - 5, z: home.z + 25 };
  const apronHeight = airmailGround(home);
  kit.box(concretePad, [42, .52, 23.3], [home.x, apronHeight - .15, home.z + 6.5], undefined, .14);
  kit.box(gravel, [11.8, .37, 17], [depot.x, airmailGround(depot), home.z + 22]);
  shoreHouse(depot, 19.5, 8.6, 4.9, roof);
  const clay = paint(0x8b5946, .94);
  shoreHouse({ x: home.x - 22, z: home.z + 25 }, 8.6, 6.2, 3.4, clay);
  shoreHouse({ x: home.x - 18, z: home.z + 33 }, 9.2, 6.4, 3.3, roof);
  shoreHouse({ x: home.x - 26, z: home.z + 34 }, 7.8, 6.2, 3.4, clay);
  shoreHouse({ x: home.x - 29, z: home.z + 22 }, 8.4, 6.0, 3.3, roof);
  const cape = { x: 81, z: -44 }, foot = airmailGround(cape), lamp = paint(0x779699, .28, .26);
  const bed = Math.min(foot - .7, ...[-3.5, 0, 3.5].flatMap(x => [-3.5, 0, 3.5].map(z => airmailGround({ x: cape.x + x, z: cape.z + z }))));
  kit.add(new T.CylinderGeometry(3.15, 3.65, foot + .46 - bed, 24), concretePad, [cape.x, (foot + .46 + bed) / 2, cape.z]);
  kit.add(new T.CylinderGeometry(1.81, 2.12, 5.2, 24), white, [cape.x, foot + 2.77, cape.z]);
  kit.add(new T.CylinderGeometry(1.58, 1.81, 5.0, 24), roof, [cape.x, foot + 7.87, cape.z]);
  kit.add(new T.CylinderGeometry(2.47, 2.19, .5, 24), roof, [cape.x, foot + 10.59, cape.z]);
  kit.add(new T.CylinderGeometry(1.45, 1.50, 1.69, 20), lamp, [cape.x, foot + 11.65, cape.z]);
  kit.add(new T.ConeGeometry(1.83, 1.1, 24), roof, [cape.x, foot + 12.9, cape.z]);
  kit.box(clay, [1.0, 2.08, .15], [cape.x, foot + 1.09, cape.z + 2.08]);
  for (let i = 0; i < 12; i++) {
    const angle = i * Math.PI / 6, x = cape.x + 2.28 * Math.cos(angle), z = cape.z + 2.28 * Math.sin(angle);
    kit.pole(roof, .041, [x, foot + 10.8, z], [x, foot + 11.67, z]);
  }
  const railing = new T.TorusGeometry(2.28, .048, 6, 24);
  kit.add(railing, roof, [cape.x, foot + 11.67, cape.z], [Math.PI / 2, 0, 0]);
  for (const [dx, dz] of launchOffsets) landing({ x: home.x + dx, z: home.z + dz }, 8.4);
  site.anchors.forEach((point, index) => {
    const { x, z } = point, y = airmailDeck(point);
    const side = index % 2 === 0 ? -1 : 1;
    landing(point, index % 3 === 0 ? 8.4 : 7.6);
    kit.box(marker, [.68, .86, .56], [x + side * 3.2, y + .42, z - 3.1], undefined, .06);
    const shelter = { x: x + side * 6.5, z: z - 2.5 };
    if (airmailGround(shelter) > 1.3) {
      kit.box(gravel, [6.4, .25, 3.6], [x + side * 4.8, airmailGround(shelter) + .10, z - 2.1]);
      shoreHouse(shelter, 4.6, 3.8, 2.8, index % 3 === 0 ? clay : roof);
    }
  });
  return kit.finish();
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
