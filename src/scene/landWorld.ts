import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { inPlot, roadDistance, terrainDetail, terrainHeight, terrainNoise } from '../../simulation/land';
import type { LandMap } from '../../simulation/land';
import { isEcoTask } from '../../simulation/ecology';
import { seeded } from '../../simulation/sites';
import type { Environment, Point, Snapshot } from '../../simulation/types';
import { asset } from '../lib/assets';
import { Assembly, paint } from './geometry';
import { buildPasture, buildRoughGround } from './fieldDetails';
import { buildEcologyFields } from './ecologyWorld';
import { buildEcologyPonds } from './pondWorld';

const horizon = new T.Color(0xc4d8e5);
const overcast = new T.Color(0xcbd5d7);
const columns = 254, rows = 206;
const spread = (n: number) => Math.sign(n) * (Math.abs(n) * 1560 + 6100 * Math.abs(n) ** 7);

function cell(value: number, scale: number, sections: number) {
  const world = value / scale;
  let left = 0, right = sections;
  while (right - left > 1) {
    const mid = (left + right) >> 1;
    if (spread(mid / sections * 2 - 1) > world) right = mid;
    else left = mid;
  }
  const a = spread(left / sections * 2 - 1) * scale, b = spread(right / sections * 2 - 1) * scale;
  return [a, b, T.MathUtils.clamp((value - a) / (b - a), 0, 1)] as const;
}

function coarseSurface(map: LandMap, point: Point) {
  const [x0, x1, u] = cell(point.x, map.width / 1920, columns);
  const [z0, z1, v] = cell(point.z, map.depth / 1450, rows);
  const b = terrainHeight(map.id, { x: x0, z: z1 }), d = terrainHeight(map.id, { x: x1, z: z0 });
  return u + v <= 1
    ? (1 - u - v) * terrainHeight(map.id, { x: x0, z: z0 }) + u * d + v * b
    : (u + v - 1) * terrainHeight(map.id, { x: x1, z: z1 }) + (1 - u) * b + (1 - v) * d;
}

const woodland = (map: LandMap) => map.id === 'mountain' || map.id === 'woodland';
const roadWidth = (map: LandMap) => isEcoTask(map.id) ? map.id === 'woodland' ? 4.6 : 7.1 :
  map.id === 'mountain' ? 9 : map.id === 'pasture' ? 10 : 19;

function yardBounds(map: LandMap) {
  if (isEcoTask(map.id)) return { x: map.depot.x, z: map.depot.z + 2, width: 94, depth: 58 };
  return { x: map.depot.x - 13, z: map.depot.z + 8,
    width: map.id === 'farm' ? 142 : map.id === 'mountain' ? 106 : 127,
    depth: map.id === 'farm' ? 106 : map.id === 'mountain' ? 83 : 95 };
}

export function landSurface(map: LandMap, point: Point) {
  const plaza = inPlot(point, yardBounds(map)) ? .54 : 0;
  const field = map.id === 'farm' && map.plots.some(plot => inPlot(point, plot)) ? .48 : 0;
  const lane = roadDistance(map, point) < roadWidth(map) / 2 ? map.id === 'mountain' ? .65 : .29 : 0;
  const underlying = coarseSurface(map, point);
  const overlay = Math.max(plaza, field, lane);
  return overlay ? Math.max(underlying, terrainHeight(map.id, point) + overlay) :
    underlying + terrainDetail(map.id, point.x, point.z);
}

function ground(map: LandMap, texture: T.Texture) {
  const g = new T.PlaneGeometry(2, 2, columns, rows).rotateX(-Math.PI / 2);
  const vertices = g.attributes.position;
  const coordinates: number[] = [];
  for (let i = 0; i < vertices.count; i++) {
    const point = { x: spread(vertices.getX(i)) * map.width / 1920, z: spread(vertices.getZ(i)) * map.depth / 1450 };
    vertices.setXYZ(i, point.x, terrainHeight(map.id, point), point.z);
    const detail = map.id === 'farm' ? 27 : 12;
    coordinates.push(point.x / detail, point.z / detail);
  }
  g.computeVertexNormals();
  const tones = {
    farm: [0x68864c, 0x9e9a62, 0x55483e],
    mountain: [0x375947, 0x6e8062, 0x9b9383],
    windfarm: [0x76894b, 0xa29b5c, 0x8f7960],
    pasture: [0x678142, 0xa29354, 0x886e49],
    orchard: [0x66814d, 0x96a270, 0x80674c],
    grazing: [0x73934f, 0x9eaa61, 0x9a815b],
    woodland: [0x466751, 0x74835c, 0x887965],
    ricefish: [0x829659, 0xa7a071, 0x8e7855],
    mulberry: [0x66834e, 0x9a9c67, 0x79674c],
  }[map.id].map(color => new T.Color(color));
  const color = new T.Color(), colors: number[] = [];
  const normal = g.attributes.normal;
  for (let i = 0; i < vertices.count; i++) {
    const x = vertices.getX(i), z = vertices.getZ(i), y = vertices.getY(i);
    const patch = .65 * terrainNoise(x * .004, z * .004) + .35 * terrainNoise(x * .023, z * .019);
    const rock = woodland(map)
      ? T.MathUtils.smoothstep(1 - normal.getY(i), .14, .45) + .23 * T.MathUtils.smoothstep(y, 237, 370)
      : .23 * terrainNoise(x * .017, z * .017);
    color.copy(tones[0]).lerp(tones[1], patch).lerp(tones[2], Math.min(.94, rock));
    if (woodland(map) && y < 312 && rock < .67) {
      const firs = T.MathUtils.smoothstep(terrainNoise(x * .009, z * .009), .38, .73);
      color.lerp(tones[0], firs * .58);
    }
    color.multiplyScalar(.89 + .23 * terrainNoise(x * .01 + 1.2, z * .015));
    colors.push(color.r, color.g, color.b);
  }
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(coordinates, 2));
  const material = new T.MeshStandardMaterial({ vertexColors: true, map: texture, bumpMap: texture, bumpScale: .38, roughness: .98 });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        diffuseColor.rgb *= mix(vec3(.87), texture2D(map, vMapUv).rgb * 1.55, .29);
      #endif`);
  };
  material.customProgramCacheKey = () => 'land-ground-microtexture';
  const landscape = new T.Mesh(g, material);
  landscape.receiveShadow = true;
  return landscape;
}

function sheet(map: LandMap, width: number, depth: number, point: Point, raise: number, detail: number) {
  const g = new T.PlaneGeometry(width, depth, Math.ceil(width / detail), Math.ceil(depth / detail)).rotateX(-Math.PI / 2);
  const vertices = g.attributes.position;
  const uv: number[] = [];
  for (let i = 0; i < vertices.count; i++) {
    const p = { x: vertices.getX(i) + point.x, z: vertices.getZ(i) + point.z };
    vertices.setXYZ(i, p.x, terrainHeight(map.id, p) + raise, p.z);
    uv.push(p.x / 14, p.z / 14);
  }
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function furrowTexture() {
  const side = 256, pixels = new Uint8Array(side * side * 4);
  const random = seeded(19880520);
  for (let row = 0; row < side; row++) for (let col = 0; col < side; col++) {
    const phase = 2 * Math.PI * (row / side * 17 + .035 * Math.sin(col / side * Math.PI * 8));
    const furrow = T.MathUtils.smoothstep(Math.cos(phase), -.7, .75);
    const implementPass = 13 * Math.cos(row / side * Math.PI * 6) + 8 * Math.sin(col / side * Math.PI * 8);
    const soil = 88 + 98 * furrow + 36 * random() + 14 * Math.sin(col * .24 + row * .34) + implementPass;
    const i = (row * side + col) * 4;
    pixels[i] = Math.min(255, soil * 1.04);
    pixels[i + 1] = Math.min(255, soil);
    pixels[i + 2] = Math.min(255, soil * .91);
    pixels[i + 3] = 255;
  }
  const texture = new T.DataTexture(pixels, side, side);
  texture.colorSpace = T.SRGBColorSpace;
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.magFilter = T.LinearFilter;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

function fieldSurface(map: LandMap, plot: LandMap['plots'][number], material: T.Material, trim = 0) {
  const surface = new T.Mesh(sheet(map, plot.width - trim, plot.depth - trim, plot, .48 + trim * .008, 11), material);
  surface.receiveShadow = true;
  return surface;
}

function outlyingFields(map: LandMap, texture: T.Texture) {
  const kit = new Assembly();
  const palette = [0x677a48, 0x898b50, 0x6e5e44, 0xa28e59, 0x777542, 0x566a45].map(color =>
    new T.MeshStandardMaterial({ color, map: texture, roughness: .96 }));
  const random = seeded(20251202);
  for (let row = -8; row <= 4; row++) for (let col = -6; col <= 5; col++) {
    if (row >= -1 && row <= 1 && col >= -1 && col <= 1 || random() < .07) continue;
    const point = { x: col * 454 - 48 + (random() - .5) * 26, z: row * 323 + 52 + (random() - .5) * 24 };
    kit.add(sheet(map, 400 + random() * 32, 265 + random() * 25, point, .64, 33),
      palette[Math.floor(random() * palette.length)]);
  }
  return kit.finish(false);
}

function track(map: LandMap, path: Point[], width: number, offset = 0, level = .27) {
  const points: Point[] = [];
  path.forEach((p, i) => {
    if (i === 0) { points.push(p); return; }
    const from = path[i - 1], n = Math.ceil(Math.hypot(p.x - from.x, p.z - from.z) / 7);
    for (let j = 1; j <= n; j++) points.push({ x: T.MathUtils.lerp(from.x, p.x, j / n), z: T.MathUtils.lerp(from.z, p.z, j / n) });
  });
  const positions: number[] = [], indices: number[] = [];
  points.forEach((point, i) => {
    const from = points[Math.max(0, i - 1)], to = points[Math.min(points.length - 1, i + 1)];
    const angle = Math.atan2(to.x - from.x, to.z - from.z);
    for (const side of [-1, 1]) {
      const edge = offset + width * side / 2;
      const p = { x: point.x + Math.cos(angle) * edge, z: point.z - Math.sin(angle) * edge };
      positions.push(p.x, terrainHeight(map.id, p) + level, p.z);
    }
    if (i > 0) {
      const j = i * 2;
      indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function roadNetwork(map: LandMap) {
  const group = new T.Group();
  const width = roadWidth(map);
  const surface = paint(map.id === 'farm' ? 0x9f927b : 0xa78f70, .96);
  const wear = paint(map.id === 'farm' ? 0x827969 : 0x91795e, .96);
  [surface, wear].forEach(material => { material.side = T.DoubleSide; });
  const far = map.id === 'farm' ? [
    [{ x: -2750, z: -445 }, { x: 2410, z: -445 }],
    [{ x: -2320, z: 415 }, { x: 2310, z: 412 }],
    [{ x: -2180, z: -761 }, { x: 2150, z: -759 }],
    [{ x: -738, z: -1910 }, { x: -738, z: -592 }],
    [{ x: 650, z: 550 }, { x: 651, z: 1460 }],
  ] : [];
  for (const road of [...map.roads, ...far]) {
    const lift = map.id === 'mountain' ? .65 : .29;
    const deck = new T.Mesh(track(map, road, width, 0, lift), surface);
    deck.receiveShadow = true;
    group.add(deck);
    for (const side of [-1, 1]) {
      const tire = new T.Mesh(track(map, road, width * .12, side * width * .23, lift + .09), wear);
      tire.receiveShadow = true;
      group.add(tire);
    }
  }
  return group;
}

function coniferCrown() {
  const levels = Array.from({ length: 5 }, (_, i) => {
    const shape = new T.ConeGeometry(2.77 - i * .39, 3.35 - i * .27, 16, 1);
    shape.rotateY(i * .277);
    shape.translate(0, -1.48 + i * .87, 0);
    const p = shape.attributes.position;
    for (let j = 0; j < p.count; j++) {
      const sway = .9 + .16 * Math.cos(Math.atan2(p.getZ(j), p.getX(j)) * 5 + i);
      p.setX(j, p.getX(j) * sway);
      p.setZ(j, p.getZ(j) * sway);
    }
    shape.computeVertexNormals();
    return shape;
  });
  const crown = mergeGeometries(levels)!;
  levels.forEach(level => level.dispose());
  return crown;
}

function vegetation(map: LandMap) {
  const random = seeded(20261208 ^ map.width), trees: (Point & { y: number; scale: number; color: T.Color })[] = [];
  function plant(x: number, z: number, size: number) {
    const p = { x, z }, y = terrainHeight(map.id, p);
    if (map.obstacles.some(obstacle => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 15) ||
        Math.hypot(x - map.depot.x, z - map.depot.z) < 75 || roadDistance(map, p) < 13 ||
        map.plots.some(plot => inPlot(p, plot, -5)) || map.pools?.some(pool => inPlot(p, pool, -10))) return;
    const shade = woodland(map) ? .15 + random() * .20 : .25 + random() * .23;
    if (map.dogBase && Math.hypot(x - map.dogBase.x, z - map.dogBase.z) < 6) return;
    trees.push({ x, z, y, scale: size, color: new T.Color().setHSL(.215 + random() * .075, .24 + random() * .13, shade) });
  }
  if (map.id === 'farm') {
    for (const x of [-756, -304, 669]) for (let z = -570; z <= 260; z += 11.5) {
      if (random() > .10) plant(x + 4 * (random() - .5), z, .75 + random() * .64);
    }
    for (let x = -883; x < 880; x += 13) {
      plant(x, -472 - random() * 8, .94 + random() * .83);
      if (random() > .38) plant(x, 318 + random() * 13, .59 + random() * .62);
    }
    for (const row of [-784, -1090, -1408, 440]) for (let x = -1900; x < 1900; x += 16) {
      if (random() > .35) plant(x + random() * 8, row - 5 * random(), .84 + random() * .77);
    }
  } else {
    const budget = map.id === 'mountain' ? 24000 : map.id === 'woodland' ? 9100 : isEcoTask(map.id) ? 2400 : 5100;
    for (let i = 0; i < budget; i++) {
      const spread = map.id === 'mountain' && i < 16000 ? 1.42 : 2.55;
      const x = (random() - .5) * map.width * spread, z = (random() - .5) * map.depth * spread;
      const grove = .69 * terrainNoise(x * .004, z * .004) + .31 * terrainNoise(x * .0127, z * .0127);
      const above = terrainHeight(map.id, { x, z });
      if (grove < (woodland(map) ? .49 : .735) || above > 345) continue;
      plant(x, z, .63 + random() * 1.13);
    }
  }
  const group = new T.Group();
  const trunk = new T.InstancedMesh(new T.CylinderGeometry(.23, .36, 5.2, 6), paint(0x6c5442, .98), trees.length);
  const tiers = woodland(map) ? 1 : 2;
  const foliage = new T.InstancedMesh(woodland(map) ? coniferCrown() : new T.IcosahedronGeometry(2.4, 1),
    paint(0xc0caa4, .94), trees.length * tiers);
  const transform = new T.Object3D();
  trees.forEach((t, i) => {
    transform.position.set(t.x, t.y + t.scale * 2.6, t.z);
    transform.scale.setScalar(t.scale);
    transform.rotation.set(0, i * 2.39996, 0);
    transform.updateMatrix();
    trunk.setMatrixAt(i, transform.matrix);
    for (let layer = 0; layer < tiers; layer++) {
      const height = t.scale * (5.2 + layer * 2.56), radius = t.scale * (1.0 - layer * .22);
      transform.position.set(t.x + Math.sin(i) * layer * .5, t.y + height, t.z);
      transform.scale.set(radius, t.scale * (map.id === 'farm' ? 1.55 : .95), radius);
      transform.updateMatrix();
      foliage.setMatrixAt(i * tiers + layer, transform.matrix);
      foliage.setColorAt(i * tiers + layer, t.color.clone().multiplyScalar(.87 + layer * .19));
    }
  });
  foliage.castShadow = foliage.receiveShadow = true;
  group.add(trunk, foliage);
  return group;
}

function facilities(map: LandMap, texture: T.Texture) {
  const kit = new Assembly();
  const concrete = paint(0xa8a297, .93), steel = paint(0xaab6b8, .67, .24), trim = paint(0x435459, .63);
  const siding = paint(map.id === 'mountain' ? 0x8c694b : 0xbcc5b8, .90);
  const roof = paint(map.id === 'mountain' ? 0x3b4341 : map.id === 'pasture' ? 0x95583d : 0x526e78, .68);
  const yard = yardBounds(map);
  const paving = new T.MeshStandardMaterial({ color: map.id === 'mountain' ? 0x9b876c : 0x99988d, map: texture, roughness: .96 });
  const pad = new T.Mesh(sheet(map, yard.width, yard.depth, yard, .54, 7), paving);
  pad.receiveShadow = true;
  function shed(point: Point, width: number, depth: number, height: number) {
    const { x, z } = point, y = terrainHeight(map.id, point);
    const footing = Math.min(y - 1, ...[-1, 1].flatMap(dx => [-1, 1].map(dz =>
      terrainHeight(map.id, { x: x + dx * width * .5, z: z + dz * depth * .5 }))));
    const floor = y + .7;
    kit.box(concrete, [width + .8, floor - footing, depth + .8], [x, (floor + footing) / 2, z]);
    kit.box(siding, [width, height, depth], [x, floor + height * .5, z], undefined, .24);
    for (const d of [-1, 1]) kit.box(roof, [width + 2.2, .47, depth * .572],
      [x, floor + height + depth * .07, z + d * depth * .245], [d * .28, 0, 0]);
    for (const i of [-1, 0, 1]) {
      const ax = x + i * width * .26;
      kit.box(trim, [width * .13, height * .66, .16], [ax, floor + height * .33, z + depth * .503]);
      for (let j = 1; j <= 4; j++) kit.box(steel, [width * .115, .09, .12], [ax, floor + j * height * .135, z + depth * .508]);
    }
  }
  const { x, z } = map.depot;
  if (map.id === 'farm') {
    shed({ x: x - 57, z: z + 22 }, 44, 28, 10.8);
    shed({ x: x - 86, z: z - 23 }, 30, 19, 7.5);
    for (const dz of [-27, 4, 35]) {
      const at = { x: x - 113, z: z + dz }, y = terrainHeight(map.id, at);
      kit.add(new T.CylinderGeometry(10.3, 10.7, 22, 36), steel, [at.x, y + 11, at.z]);
      kit.add(new T.ConeGeometry(10.7, 5.8, 36), roof, [at.x, y + 24.5, at.z]);
      for (let i = 0; i < 7; i++) kit.add(new T.TorusGeometry(10.55, .09, 5, 40), trim, [at.x, y + 3.0 * i, at.z], [Math.PI / 2, 0, 0]);
    }
    const lineY = terrainHeight(map.id, map.depot) + 26;
    kit.box(steel, [3.1, 2.2, 80], [x - 113, lineY, z + 7]);
    kit.pole(steel, .64, [x - 126, lineY - 27, z + 35], [x - 126, lineY, z + 35]);
    const villageZ = -448;
    for (let i = 0; i < 9; i++) {
      const x = -705 + i * 22;
      shed({ x, z: villageZ + (i % 3) * 8 }, 14.2, 10.8, 4.8 + (i % 4) * .78);
    }
  } else if (isEcoTask(map.id)) {
    shed({ x: x - 29, z: z + 17 }, 16, 12.5, 4.9);
    shed({ x: x - 43, z: z - 7 }, 11, 8.5, 3.3);
  } else if (map.id === 'pasture') {
    shed({ x: x - 55, z: z + 35 }, 38, 24, 8.5);
    shed({ x: x - 58, z: z - 3 }, 32, 18, 6.5);
    for (const dx of [-74, -63]) {
      const point = { x: x + dx, z: z + 59 }, y = terrainHeight(map.id, point);
      kit.add(new T.CylinderGeometry(3.2, 3.5, 9.8, 21), steel, [point.x, y + 4.8, point.z]);
      kit.add(new T.ConeGeometry(3.51, 2.0, 23), roof, [point.x, y + 10.6, point.z]);
    }
  } else {
    shed({ x: x - 43, z: z + 11 }, map.id === 'mountain' ? 27 : 42, 16, map.id === 'mountain' ? 5.8 : 8);
    shed({ x: x - 71, z: z + 4 }, 17, 12, 5);
  }
  const mark = paint(0xd7d3bc, .93), dark = paint(0x666c66, .92);
  for (let i = -3; i <= 3; i++) {
    const spot = { x: x + i * 11, z: z - 23 }, y = terrainHeight(map.id, spot) + .4;
    kit.box(dark, [8.7, .11, 8.7], [spot.x, y, spot.z]);
    for (const side of [-1, 1]) kit.box(mark, [.23, .035, 6.6], [spot.x + side * 3.65, y + .061, spot.z]);
  }
  return [pad, kit.finish()] as const;
}

function turbine(map: LandMap, point: Point) {
  const porcelain = paint(0xe3e8e4, .43, .14), flange = paint(0x899797, .68, .27);
  const glass = paint(0x5d6f76, .37, .36), red = paint(0xb85f58, .59);
  const base = new Assembly();
  base.add(new T.CylinderGeometry(7.4, 8.1, 1.4, 28), flange, [0, .10, 0]);
  base.add(new T.CylinderGeometry(1.76, 3.6, 93, 24), porcelain, [0, 46.8, 0]);
  base.box(glass, [1.23, 2.35, .11], [0, 1.81, 3.52]);
  base.box(porcelain, [5.4, 4.65, 11.3], [0, 94.4, -1.4], undefined, 1.12);
  base.box(glass, [2.2, .40, 1.3], [0, 96.75, -1.2], undefined, .20);
  const group = base.finish();
  const rotor = new T.Group();
  rotor.position.set(0, 94.6, 5.12);
  const hub = new T.Mesh(new T.SphereGeometry(2.36, 22, 13), porcelain);
  hub.scale.z = 1.42;
  hub.castShadow = true;
  rotor.add(hub);
  for (let i = 0; i < 3; i++) {
    const blade = new T.Shape();
    blade.moveTo(-1.07, .9);
    blade.bezierCurveTo(-2.6, 14, -4.4, 21, -3.5, 28.5);
    blade.bezierCurveTo(-3.3, 40, -1.8, 55.2, .95, 62.5);
    blade.bezierCurveTo(2.43, 59.8, 2.0, 50.9, 1.39, 42.6);
    blade.bezierCurveTo(.93, 27, 3.41, 19, 1.3, .9);
    blade.closePath();
    const part = new T.Mesh(new T.ExtrudeGeometry(blade, { depth: .29, bevelEnabled: true, bevelSize: .23, bevelThickness: .32,
      bevelSegments: 2, curveSegments: 6 }), porcelain);
    part.rotation.set(0, .15, i * Math.PI * 2 / 3);
    part.castShadow = true;
    const beacon = new T.Mesh(new T.BoxGeometry(.36, .36, .42), red);
    beacon.position.set(.56, 60.8, .37);
    part.add(beacon);
    rotor.add(part);
  }
  group.add(rotor);
  group.rotation.y = -.48;
  group.position.set(point.x, terrainHeight(map.id, point), point.z);
  return { group, rotor };
}

function skyDome(map: LandMap) {
  const material = new T.ShaderMaterial({
    side: T.BackSide, depthWrite: false, depthTest: false,
    uniforms: { horizon: { value: horizon }, highSky: { value: new T.Color(map.id === 'windfarm' ? 0x679cbf : 0x79abcd) } },
    vertexShader: `varying vec3 direction;
      void main() {
        direction = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `uniform vec3 horizon;
      uniform vec3 highSky;
      varying vec3 direction;
      float clouds(vec2 p) {
        float streak = sin(p.x*2.34 + p.y*1.11 + sin(p.y*2.29)*.66);
        return streak * .44 + sin(p.x*4.37 - p.y*4.33)*.27 + sin(p.y*7.9 + p.x*5.1)*.18;
      }
      void main() {
        vec3 ray = normalize(direction);
        float height = max(0., ray.y);
        vec2 plate = ray.xz / (height + .36);
        vec3 color = mix(horizon, highSky, smoothstep(.02, .78, height));
        float cover = smoothstep(.27,.61,clouds(plate * 2.)) * smoothstep(.03,.24,height);
        gl_FragColor = vec4(mix(color, vec3(.95,.98,1.), cover * .61), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new T.Mesh(new T.SphereGeometry(1, 44, 24), material);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  return dome;
}

export function buildLandWorld(scene: T.Scene, map: LandMap, fog: T.FogExp2) {
  const terrain = new T.TextureLoader().load(asset('textures/shore.webp'));
  terrain.wrapS = terrain.wrapT = T.RepeatWrapping;
  terrain.colorSpace = T.SRGBColorSpace;
  terrain.anisotropy = 8;
  const furrows = map.id === 'farm' ? furrowTexture() : null;
  const completed = new Set<number>();
  const fields = furrows ? map.plots.map((plot, i) => {
    const color = new T.Color([0x567144, 0x938449, 0x637744, 0x6b553c, 0x738341, 0x7c6949][i]);
    const material = new T.MeshStandardMaterial({ color, map: furrows, bumpMap: furrows, bumpScale: .23, roughness: .96 });
    return { mesh: fieldSurface(map, plot, material), color, material };
  }) : [];
  const backdrop = [
    { x: -1550, z: -930 }, { x: -1070, z: -1010 }, { x: -578, z: -1112 }, { x: -125, z: -1060 }, { x: 380, z: -1230 },
    { x: 873, z: -1140 }, { x: 1340, z: -1180 }, { x: 1835, z: -944 },
  ];
  const turbines = map.id === 'windfarm' ? [...map.targets, ...backdrop].map(point => turbine(map, point)) : [];
  const pasture = map.id === 'pasture' ? buildPasture(map, point => landSurface(map, point)) : null;
  const biology = buildEcologyFields(map, point => landSurface(map, point));
  const ponds = buildEcologyPonds(map, point => landSurface(map, point));
  scene.add(ground(map, terrain), skyDome(map), roadNetwork(map), ...facilities(map, terrain), vegetation(map),
    ...fields.map(field => field.mesh), ...turbines.map(item => item.group));
  if (pasture) scene.add(pasture.group);
  if (biology) scene.add(biology.group);
  if (ponds) scene.add(ponds.group);
  if (woodland(map) || ['pasture', 'grazing', 'windfarm'].includes(map.id)) scene.add(buildRoughGround(map, point => landSurface(map, point)));
  if (furrows) scene.add(outlyingFields(map, furrows));
  let active = true, light: T.Texture | null = null;
  new HDRLoader().load(asset('textures/daylight.hdr'), texture => {
    if (!active) { texture.dispose(); return; }
    light = texture;
    texture.mapping = T.EquirectangularReflectionMapping;
    scene.environment = texture;
    scene.environmentIntensity = .53;
  }, undefined, () => {});
  const finished = new T.Color(0x7e9b59);
  return {
    update(time: number, environment: Environment, data: Snapshot | null) {
      fog.color.copy(environment.weather === 'clear' ? horizon : overcast);
      fog.density = isEcoTask(map.id) ? environment.weather === 'clear' ? .00069 : .0013 :
        environment.weather === 'clear' ? (map.id === 'mountain' ? .00028 : .000232) : .00057;
      turbines.forEach((item, i) => { item.rotor.rotation.z = .57 * time * (environment.wind / 7) + i * 1.7; });
      pasture?.update(time);
      biology?.update(time, data?.ecology);
      ponds?.update(time, data);
      completed.clear();
      for (const row of data?.observations ?? []) if (row.kind === 'crop-spray' || row.kind === 'row-seeding') {
        const job = data?.landPlan?.jobs.find(item => item.id === row.target);
        const plot = job ? map.plots.findIndex(item => inPlot(job.point, item)) : -1;
        if (plot >= 0) completed.add(plot);
      }
      fields.forEach((field, i) => { field.material.color.copy(completed.has(i) ? finished : field.color); });
    },
    dispose() {
      active = false;
      terrain.dispose();
      furrows?.dispose();
      light?.dispose();
    },
  };
}
