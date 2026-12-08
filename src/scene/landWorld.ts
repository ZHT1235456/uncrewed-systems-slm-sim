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
import {
  branchingTrunkGeometry, broadleafCanopyGeometry, coniferCanopyGeometry,
  createBarkTexture, createBroadleafTexture, createConiferTexture,
  createFoliageMaterial, createGrassMaterial, grassClumpGeometry,
} from './foliage';
import { buildPasture, buildRoughGround } from './fieldDetails';
import { buildEcologyFields } from './ecologyWorld';
import { buildEcologyPonds } from './pondWorld';
import { buildWalkers } from './people';
import type { WalkerRoute } from './people';

const horizon = new T.Color(0xcde9fb);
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
  const plaza = inPlot(point, yardBounds(map)) ? .56 : 0;
  const field = map.id === 'farm' && map.plots.some(plot => inPlot(point, plot)) ? .74 : 0;
  const lane = roadDistance(map, point) < roadWidth(map) / 2 ? map.id === 'mountain' ? .67 : .34 : 0;
  const ecoCarpet = map.id === 'orchard' || map.id === 'grazing' || map.id === 'woodland' ? .08 : 0;
  const underlying = coarseSurface(map, point);
  const overlay = Math.max(plaza, field, lane);
  return overlay ? Math.max(underlying, terrainHeight(map.id, point) + overlay) :
    underlying + terrainDetail(map.id, point.x, point.z) + ecoCarpet;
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
    farm: [0x58843e, 0x9ca458, 0x5c4b3c],
    mountain: [0x2b5742, 0x628058, 0x958c7d],
    windfarm: [0x678842, 0xa8a056, 0x8d765c],
    pasture: [0x5c853c, 0xaba054, 0x8a6d48],
    orchard: [0x588244, 0x91a666, 0x7d6247],
    grazing: [0x659446, 0xa2b35c, 0x967c55],
    woodland: [0x396649, 0x6c8656, 0x867662],
    ricefish: [0x749450, 0xa8a46b, 0x8a7452],
    mulberry: [0x578346, 0x94a262, 0x756348],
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
  const material = new T.MeshStandardMaterial({ vertexColors: true, map: texture, bumpMap: texture, bumpScale: .52, roughness: .94 });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec3 microA = texture2D(map, vMapUv).rgb;
        vec3 microB = texture2D(map, mat2(.8, -.6, .6, .8) * vMapUv * 3.65).rgb;
        vec3 macro = texture2D(map, vMapUv * .16).rgb;
        vec3 meadow = texture2D(map, mat2(.6, .8, -.8, .6) * vMapUv * .055).rgb;
        vec3 detail = mix(microA, microB, .45) * mix(vec3(.82), macro * 1.56, .42) * mix(vec3(.90), meadow * 1.32, .34);
        diffuseColor.rgb *= mix(vec3(.78), detail * 1.76, .52);
      #endif`);
  };
  material.customProgramCacheKey = () => 'land-ground-multiscale-v3';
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
  const surface = new T.Mesh(sheet(map, plot.width - trim, plot.depth - trim, plot, .72 + trim * .008, 11), material);
  surface.receiveShadow = true;
  return surface;
}

function outlyingFields(map: LandMap, texture: T.Texture) {
  const kit = new Assembly();
  const palette = [0x677a48, 0x898b50, 0x6e5e44, 0xa28e59, 0x777542, 0x566a45].map(color =>
    new T.MeshStandardMaterial({ color, map: texture, roughness: .96, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const random = seeded(20251202);
  for (let row = -8; row <= 4; row++) for (let col = -6; col <= 5; col++) {
    if (row >= -1 && row <= 1 && col >= -1 && col <= 1 || random() < .07) continue;
    const point = { x: col * 454 - 48 + (random() - .5) * 26, z: row * 323 + 52 + (random() - .5) * 24 };
    kit.add(sheet(map, 400 + random() * 32, 265 + random() * 25, point, .95, 33),
      palette[Math.floor(random() * palette.length)]);
  }
  return kit.finish(false);
}

function createRoadTexture(style: 'asphalt' | 'dirt') {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const rand = seeded(style === 'asphalt' ? 44127 : 88219);

  if (style === 'asphalt') {
    // Soft gravel shoulder outer 10%, crisp weathered asphalt inner 80%
    const bg = ctx.createLinearGradient(0, 0, 256, 0);
    bg.addColorStop(0.00, '#8d8672');
    bg.addColorStop(0.09, '#7a786e');
    bg.addColorStop(0.12, '#62686b');
    bg.addColorStop(0.32, '#53595c'); // left wheel track
    bg.addColorStop(0.50, '#646a6d'); // center crown
    bg.addColorStop(0.68, '#53595c'); // right wheel track
    bg.addColorStop(0.88, '#62686b');
    bg.addColorStop(0.91, '#7a786e');
    bg.addColorStop(1.00, '#8d8672');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 512);

    // Fine mineral aggregate asphalt speckles & subtle longitudinal wear
    for (let i = 0; i < 6500; i++) {
      const x = rand() * 256, y = rand() * 512;
      const v = Math.round(72 + rand() * 58);
      ctx.fillStyle = `rgba(${v}, ${v + 2}, ${v + 3}, ${0.14 + rand() * 0.22})`;
      ctx.fillRect(x, y, 1 + rand() * 2.2, 1 + rand() * 3.2);
    }
    // Subtle tar/weather cracks
    ctx.strokeStyle = 'rgba(38, 42, 44, 0.26)';
    ctx.lineWidth = 1;
    for (let i = 0; i < 9; i++) {
      let cx = 35 + rand() * 186, cy = rand() * 512;
      ctx.beginPath(); ctx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) { cx += (rand() - .5) * 18; cy += 10 + rand() * 18; ctx.lineTo(cx, cy); }
      ctx.stroke();
    }
    // Weathered white edge lines
    ctx.fillStyle = 'rgba(235, 236, 228, 0.72)';
    ctx.fillRect(32, 0, 5, 512);
    ctx.fillRect(219, 0, 5, 512);
    // Dashed centerline
    ctx.fillStyle = 'rgba(238, 224, 178, 0.68)';
    for (let y = 18; y < 512; y += 128) ctx.fillRect(126, y, 4, 62);
  } else {
    // Compacted rural gravel & earthen country track with twin wheel ruts + grassy crown
    const bg = ctx.createLinearGradient(0, 0, 256, 0);
    bg.addColorStop(0.00, '#7c8256'); // grassy verge
    bg.addColorStop(0.14, '#a48e6c');
    bg.addColorStop(0.30, '#856e50'); // compacted left rut
    bg.addColorStop(0.50, '#9e8f68'); // slightly grassy/loose center crown
    bg.addColorStop(0.70, '#856e50'); // compacted right rut
    bg.addColorStop(0.86, '#a48e6c');
    bg.addColorStop(1.00, '#7c8256');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 512);

    // Pebbles, gravel grit, and subtle grass tufts along verges
    for (let i = 0; i < 6000; i++) {
      const x = rand() * 256, y = rand() * 512;
      const onVerge = x < 34 || x > 222 || (x > 114 && x < 142 && rand() > 0.55);
      if (onVerge) {
        ctx.fillStyle = `rgba(${86 + Math.round(rand() * 35)}, ${112 + Math.round(rand() * 38)}, ${58 + Math.round(rand() * 24)}, ${0.18 + rand() * 0.25})`;
      } else {
        const lum = Math.round(108 + rand() * 68);
        ctx.fillStyle = `rgba(${lum}, ${Math.round(lum * .91)}, ${Math.round(lum * .76)}, ${0.18 + rand() * 0.26})`;
      }
      ctx.fillRect(x, y, 1.5 + rand() * 2.8, 1.5 + rand() * 3.5);
    }
  }

  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = T.ClampToEdgeWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  return tex;
}

function track(map: LandMap, path: Point[], width: number, offset = 0, level = .27) {
  const points: Point[] = [];
  path.forEach((p, i) => {
    if (i === 0) { points.push(p); return; }
    const from = path[i - 1], n = Math.ceil(Math.hypot(p.x - from.x, p.z - from.z) / 7);
    for (let j = 1; j <= n; j++) points.push({ x: T.MathUtils.lerp(from.x, p.x, j / n), z: T.MathUtils.lerp(from.z, p.z, j / n) });
  });
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  let distance = 0;
  points.forEach((point, i) => {
    if (i > 0) distance += Math.hypot(point.x - points[i - 1].x, point.z - points[i - 1].z);
    const from = points[Math.max(0, i - 1)], to = points[Math.min(points.length - 1, i + 1)];
    const angle = Math.atan2(to.x - from.x, to.z - from.z);
    for (const [sIdx, side] of ([-1, 1] as const).entries()) {
      const edge = offset + width * side / 2;
      const p = { x: point.x + Math.cos(angle) * edge, z: point.z - Math.sin(angle) * edge };
      positions.push(p.x, terrainHeight(map.id, p) + level, p.z);
      uvs.push(sIdx, distance / Math.max(14, width * 1.9));
    }
    if (i > 0) {
      const j = i * 2;
      indices.push(j - 2, j, j - 1, j - 1, j, j + 1);
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

function roadNetwork(map: LandMap, textures: T.Texture[]) {
  const group = new T.Group();
  const width = roadWidth(map);
  const dirt = ['mountain', 'pasture', 'grazing', 'woodland'].includes(map.id);
  const roadTex = createRoadTexture(dirt ? 'dirt' : 'asphalt');
  textures.push(roadTex);
  const surface = new T.MeshStandardMaterial({
    map: roadTex,
    bumpMap: roadTex,
    bumpScale: dirt ? 0.24 : 0.14,
    roughness: dirt ? 0.94 : 0.84,
    metalness: 0.02,
    side: T.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -3,
    polygonOffsetUnits: -3,
  });
  const far = map.id === 'farm' ? [
    [{ x: -2750, z: -445 }, { x: 2410, z: -445 }],
    [{ x: -2320, z: 415 }, { x: 2310, z: 412 }],
    [{ x: -2180, z: -761 }, { x: 2150, z: -759 }],
    [{ x: -738, z: -1910 }, { x: -738, z: -592 }],
    [{ x: 650, z: 550 }, { x: 651, z: 1460 }],
  ] : [];
  for (const road of [...map.roads, ...far]) {
    const lift = map.id === 'mountain' ? .65 : .32;
    const deck = new T.Mesh(track(map, road, width, 0, lift), surface);
    deck.receiveShadow = true;
    group.add(deck);
  }

  // Roadside guide bollards / wooden delineator posts along primary roads
  const posts = new Assembly();
  const postBody = paint(dirt ? 0x7b6043 : 0xe4e8e6, .78);
  const reflector = new T.MeshStandardMaterial({ color: 0xffb830, emissive: 0xd98014, emissiveIntensity: .35, roughness: .35 });
  const spacing = isEcoTask(map.id) ? 38 : 56;
  for (const road of map.roads) {
    for (let i = 1; i < road.length; i++) {
      const a = road[i - 1], b = road[i];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const steps = Math.floor(len / spacing);
      if (steps < 1) continue;
      const nx = -(b.z - a.z) / len, nz = (b.x - a.x) / len;
      for (let s = 1; s < steps; s++) {
        const f = s / steps;
        const side = s % 2 ? 1 : -1;
        const px = T.MathUtils.lerp(a.x, b.x, f) + nx * side * (width * .56 + .5);
        const pz = T.MathUtils.lerp(a.z, b.z, f) + nz * side * (width * .56 + .5);
        const py = terrainHeight(map.id, { x: px, z: pz });
        posts.box(postBody, [.14, .92, .14], [px, py + .44, pz], undefined, .02);
        if (!dirt) posts.box(reflector, [.15, .14, .15], [px, py + .74, pz]);
      }
    }
  }
  group.add(posts.finish());
  return group;
}

function vegetation(map: LandMap, wind: { uTime: { value: number } }, textures: T.Texture[]) {
  const random = seeded(20261208 ^ map.width), trees: (Point & { y: number; scale: number; color: T.Color })[] = [];
  function plant(x: number, z: number, size: number) {
    const p = { x, z }, y = terrainHeight(map.id, p);
    if (map.obstacles.some(obstacle => Math.hypot(x - obstacle.x, z - obstacle.z) < obstacle.radius + 15) ||
        Math.hypot(x - map.depot.x, z - map.depot.z) < 75 || roadDistance(map, p) < 13 ||
        map.plots.some(plot => inPlot(p, plot, -5)) || map.pools?.some(pool => inPlot(p, pool, -10))) return;
    const shade = woodland(map) ? .24 + random() * .16 : .34 + random() * .18;
    if (map.dogBase && Math.hypot(x - map.dogBase.x, z - map.dogBase.z) < 6) return;
    trees.push({ x, z, y, scale: size, color: new T.Color().setHSL(.225 + random() * .075, .34 + random() * .16, shade) });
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
    const budget = map.id === 'mountain' ? 18000 : map.id === 'woodland' ? 7600 : isEcoTask(map.id) ? 2400 : 4800;
    for (let i = 0; i < budget; i++) {
      const spread = map.id === 'mountain' && i < 12000 ? 1.42 : 2.55;
      const x = (random() - .5) * map.width * spread, z = (random() - .5) * map.depth * spread;
      const grove = .69 * terrainNoise(x * .004, z * .004) + .31 * terrainNoise(x * .0127, z * .0127);
      const above = terrainHeight(map.id, { x, z });
      if (grove < (woodland(map) ? .49 : .735) || above > 345) continue;
      plant(x, z, .68 + random() * 1.12);
    }
  }
  const group = new T.Group();
  const isConifer = woodland(map);
  const barkTex = createBarkTexture();
  const leafTex = isConifer ? createConiferTexture() : createBroadleafTexture();
  textures.push(barkTex, leafTex);

  const trunkMat = new T.MeshStandardMaterial({ map: barkTex, roughness: .94, metalness: 0 });
  const trunk = new T.InstancedMesh(branchingTrunkGeometry(isConifer ? 4.4 : 4.8, .36, .14), trunkMat, trees.length);
  const foliageGeo = isConifer ? coniferCanopyGeometry(3.15, 8.2) : broadleafCanopyGeometry(2.95, 3.6);
  const foliageMat = createFoliageMaterial(leafTex, wind, isConifer ? 'conifer' : 'broadleaf');
  const foliage = new T.InstancedMesh(foliageGeo, foliageMat, trees.length);
  const transform = new T.Object3D();
  trees.forEach((t, i) => {
    transform.position.set(t.x, t.y - 0.12, t.z);
    transform.scale.setScalar(t.scale);
    transform.rotation.set(0, i * 2.39996, 0);
    transform.updateMatrix();
    trunk.setMatrixAt(i, transform.matrix);

    const crownY = isConifer ? t.scale * 4.9 : t.scale * 5.2;
    transform.position.set(t.x, t.y + crownY, t.z);
    transform.scale.set(t.scale, t.scale * (map.id === 'farm' ? 1.25 : 1.0), t.scale);
    transform.rotation.set((random() - .5) * .08, i * 2.39996, (random() - .5) * .08);
    transform.updateMatrix();
    foliage.setMatrixAt(i, transform.matrix);
    foliage.setColorAt(i, t.color);
  });
  trunk.castShadow = trunk.receiveShadow = true;
  foliage.castShadow = foliage.receiveShadow = true;
  group.add(trunk, foliage);
  return group;
}

function meadowGrass(map: LandMap, wind: { uTime: { value: number } }) {
  const random = seeded(90210 ^ map.depth);
  const tufts: { x: number; y: number; z: number; s: number; h: number; rot: number; color: T.Color }[] = [];
  const yard = yardBounds(map);
  const targetCount = isEcoTask(map.id) ? 6800 : 4800;
  const spanX = Math.min(map.width * 1.15, 680);
  const spanZ = Math.min(map.depth * 1.15, 580);
  const focusX = isEcoTask(map.id) ? 0 : map.depot.x;
  const focusZ = isEcoTask(map.id) ? -20 : map.depot.z;

  // Generate organic grass clusters (clumps of 5-9 tufts) so meadows look naturally lush instead of uniform dots
  for (let i = 0; i < targetCount && tufts.length < targetCount; i++) {
    const cx = focusX + (random() - .5) * spanX;
    const cz = focusZ + (random() - .5) * spanZ;
    const cluster = terrainNoise(cx * .022, cz * .022);
    if (cluster < .34 && random() > .25) continue;
    const members = 4 + Math.floor(random() * 5);
    for (let m = 0; m < members && tufts.length < targetCount; m++) {
      const a = random() * Math.PI * 2;
      const r = random() * 6.5;
      const x = cx + Math.cos(a) * r;
      const z = cz + Math.sin(a) * r;
      const p = { x, z };
      if (inPlot(p, yard, -4) || roadDistance(map, p) < roadWidth(map) * .62) continue;
      if (map.pools?.some(pool => inPlot(p, pool, -3))) continue;
      if (map.id === 'farm' && map.plots.some(plot => inPlot(p, plot, -2))) continue;
      const y = terrainHeight(map.id, p);
      if (y > 315) continue;
      const s = (isEcoTask(map.id) ? .75 : 1.05) + random() * 1.15;
      const h = s * (.72 + random() * .62);
      const hue = .215 + random() * .055;
      const sat = .40 + random() * .20;
      const lum = .74 + random() * .22;
      tufts.push({ x, y, z, s, h, rot: random() * Math.PI * 2, color: new T.Color().setHSL(hue, sat, lum) });
    }
  }

  const mesh = new T.InstancedMesh(grassClumpGeometry(10), createGrassMaterial(wind, 0xffffff), tufts.length);
  const dummy = new T.Object3D();
  tufts.forEach((t, i) => {
    dummy.position.set(t.x, t.y - 0.04, t.z);
    dummy.rotation.set(0, t.rot, 0);
    dummy.scale.set(t.s, t.h, t.s);
    dummy.updateMatrix();
    mesh.setMatrixAt(i, dummy.matrix);
    mesh.setColorAt(i, t.color);
  });
  mesh.receiveShadow = true;
  return mesh;
}

function facilities(map: LandMap, texture: T.Texture) {
  const kit = new Assembly();
  const concrete = paint(0xa6a095, .91), stoneBase = paint(0x7d7a72, .94), steel = paint(0xb5c0c2, .52, .38), trim = paint(0x3a4a4f, .55, .18);
  const siding = paint(map.id === 'mountain' ? 0x9c7856 : 0xe4e6dc, .84);
  const roof = paint(map.id === 'mountain' ? 0x364242 : map.id === 'pasture' ? 0x9c5538 : 0x45626d, .62, .12);
  const roofCap = paint(0x2d3a3e, .48, .28);
  const warmGlass = new T.MeshPhysicalMaterial({ color: 0x3b6575, emissive: 0x5c4a28, emissiveIntensity: .22, roughness: .14, metalness: .32, clearcoat: .75 });
  const timber = paint(0x7c5a3c, .84);
  const yard = yardBounds(map);
  const paving = new T.MeshStandardMaterial({ color: map.id === 'mountain' ? 0x9b876c : 0x99988d, map: texture, roughness: .96,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const pad = new T.Mesh(sheet(map, yard.width, yard.depth, yard, .54, 7), paving);
  pad.receiveShadow = true;
  const solar = new T.MeshPhysicalMaterial({ color: 0x1a3f59, roughness: .16, metalness: .42, clearcoat: .65 });
  const beaconMat = new T.MeshStandardMaterial({ color: 0xffd166, emissive: 0xffa62b, emissiveIntensity: 1.15, roughness: .3 });
  function shed(point: Point, width: number, depth: number, height: number) {
    const { x, z } = point, y = terrainHeight(map.id, point);
    const footing = Math.min(y - 1, ...[-1, 1].flatMap(dx => [-1, 1].map(dz =>
      terrainHeight(map.id, { x: x + dx * width * .5, z: z + dz * depth * .5 }))));
    const floor = y + .7;
    const pitch = .28;
    const rise = Math.tan(pitch) * (depth * .5);
    // Stone plinth & foundation
    kit.box(concrete, [width + 1.2, floor - footing, depth + 1.2], [x, (floor + footing) / 2, z]);
    kit.box(stoneBase, [width + .36, Math.min(1.1, height * .18), depth + .36], [x, floor + Math.min(.55, height * .09), z]);
    // Main walls + sealed triangular gable ends
    kit.box(siding, [width, height, depth], [x, floor + height * .5, z], undefined, .14);
    kit.gable(siding, width - .06, depth - .06, rise, [x, floor + height - .02, z]);
    // Corner pilasters & horizontal fascia belt
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      kit.box(trim, [.38, height, .38], [x + sx * (width * .5 - .06), floor + height * .5, z + sz * (depth * .5 - .06)]);
    }
    kit.box(trim, [width + .32, .22, depth + .32], [x, floor + height - .05, z]);
    // Pitched roof slopes with generous eaves overhang & ridge cap
    const slopeLen = (depth * .5) / Math.cos(pitch) + 1.1;
    for (const d of [-1, 1]) {
      kit.box(roof, [width + 2.4, .34, slopeLen],
        [x, floor + height + rise * .52, z + d * (depth * .25 + .22)], [d * pitch, 0, 0], .05);
    }
    kit.box(roofCap, [width + 2.55, .28, .55], [x, floor + height + rise + .12, z], undefined, .06);
    // Rooftop solar panels on larger depots/sheds
    if (width >= 15) {
      const panels = Math.min(4, Math.floor(width / 6));
      for (let p = 0; p < panels; p++) {
        const px = x + (p - (panels - 1) / 2) * (width * .72 / panels);
        kit.box(solar, [width * .58 / panels, .09, depth * .30], [px, floor + height + rise * .58 + .14, z + depth * .23], [pitch, 0, 0]);
      }
    }
    // Front entrance bays, awning canopy, and warm glazed windows
    const bayCount = width >= 22 ? 3 : width >= 13 ? 2 : 1;
    for (let idx = 0; idx < bayCount; idx++) {
      const ax = x + (idx - (bayCount - 1) / 2) * (width * .28);
      const doorW = Math.min(4.2, width * .16);
      const doorH = Math.min(4.8, height * .64);
      kit.box(trim, [doorW + .28, doorH + .14, .22], [ax, floor + doorH * .5, z + depth * .505]);
      kit.box(steel, [doorW, doorH, .14], [ax, floor + doorH * .5, z + depth * .512]);
      for (let j = 1; j <= 4; j++) kit.box(trim, [doorW - .15, .07, .16], [ax, floor + j * doorH * .19, z + depth * .518]);
      // Protective awning over bay
      kit.box(roofCap, [doorW + .9, .14, 1.35], [ax, floor + doorH + .34, z + depth * .5 + .62], [.16, 0, 0]);
    }
    // Side & upper clerestory windows with crisp frames
    const winW = Math.min(2.6, width * .16);
    const winH = Math.min(1.6, height * .26);
    for (const sz of [-1, 1]) {
      for (const sx of [-.34, .34]) {
        if (sz === 1 && bayCount >= 3) continue;
        const wx = x + sx * width;
        const wy = floor + height * .62;
        kit.box(trim, [winW + .24, winH + .24, .18], [wx, wy, z + sz * (depth * .5 + .03)]);
        kit.box(warmGlass, [winW, winH, .10], [wx, wy, z + sz * (depth * .5 + .09)]);
      }
    }
    for (const sx of [-1, 1]) {
      kit.box(trim, [.18, winH + .24, Math.min(3.2, depth * .34) + .24], [x + sx * (width * .5 + .03), floor + height * .56, z]);
      kit.box(warmGlass, [.10, winH, Math.min(3.2, depth * .34)], [x + sx * (width * .5 + .09), floor + height * .56, z]);
    }
    // Small roof vent / chimney stack
    kit.box(timber, [.75, 1.4, .75], [x + width * .28, floor + height + rise * .75, z - depth * .15]);
    kit.box(roofCap, [.96, .16, .96], [x + width * .28, floor + height + rise * .75 + .74, z - depth * .15]);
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
  const mark = paint(0xe8e4cf, .86), dark = paint(0x4b5553, .88);
  for (let i = -3; i <= 3; i++) {
    const spot = { x: x + i * 11, z: z - 23 }, y = terrainHeight(map.id, spot) + .4;
    kit.box(dark, [8.7, .12, 8.7], [spot.x, y, spot.z], undefined, .04);
    for (const side of [-1, 1]) {
      kit.box(mark, [.23, .035, 6.6], [spot.x + side * 3.65, y + .065, spot.z]);
      kit.box(mark, [.24, .035, 3.2], [spot.x + side * 1.15, y + .065, spot.z]);
      for (const dz of [-3.65, 3.65]) kit.add(new T.CylinderGeometry(.11, .14, .18, 10), beaconMat, [spot.x + side * 3.85, y + .12, spot.z + dz]);
    }
    kit.box(mark, [2.3, .035, .24], [spot.x, y + .065, spot.z]);
  }
  return [pad, kit.finish()] as const;
}

function turbine(map: LandMap, point: Point) {
  const porcelain = paint(0xe3e8e4, .43, .14), flange = paint(0x899797, .68, .27);
  const glass = paint(0x5d6f76, .37, .36), red = new T.MeshStandardMaterial({ color: 0xe6534b, emissive: 0xc92a22, emissiveIntensity: .9, roughness: .35 });
  const base = new Assembly();
  base.add(new T.CylinderGeometry(7.4, 8.1, 1.4, 28), flange, [0, .10, 0]);
  base.add(new T.CylinderGeometry(1.76, 3.6, 93, 24), porcelain, [0, 46.8, 0]);
  for (const h of [24, 52, 78]) base.add(new T.TorusGeometry(3.6 - h * .019, .09, 6, 28), flange, [0, h, 0], [Math.PI / 2, 0, 0]);
  base.box(glass, [1.23, 2.35, .11], [0, 1.81, 3.52]);
  base.box(porcelain, [5.4, 4.65, 11.3], [0, 94.4, -1.4], undefined, 1.12);
  base.box(glass, [2.2, .40, 1.3], [0, 96.75, -1.2], undefined, .20);
  base.add(new T.SphereGeometry(.42, 12, 8), red, [0, 97.35, -5.2]);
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
    uniforms: {
      horizon: { value: horizon },
      highSky: { value: new T.Color(map.id === 'windfarm' ? 0x1e6fc4 : 0x267dd1) },
      sunDir: { value: new T.Vector3(-720, 1350, 480).normalize() },
      time: { value: 0 },
    },
    vertexShader: `varying vec3 direction;
      void main() {
        direction = position;
        vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: `uniform vec3 horizon;
      uniform vec3 highSky;
      uniform vec3 sunDir;
      uniform float time;
      varying vec3 direction;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x),
                   mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float v = 0., a = .5;
        mat2 rot = mat2(.8, .6, -.6, .8);
        for (int i = 0; i < 4; i++) { v += a * noise(p); p = rot * p * 2.04; a *= .5; }
        return v;
      }
      void main() {
        vec3 ray = normalize(direction);
        float height = max(0., ray.y);
        vec3 warmHorizon = mix(horizon, vec3(.96, .98, 1.0), .28);
        vec3 sky = mix(warmHorizon, highSky, pow(smoothstep(.0, .68, height), .76));
        float sunCos = max(dot(ray, sunDir), 0.);
        float mie = pow(sunCos, 5.) * .28 + pow(sunCos, 42.) * .48 + smoothstep(.9982, .9996, sunCos) * 1.25;
        sky += vec3(1.0, .96, .84) * mie * smoothstep(-.02, .12, ray.y);
        vec2 plate = ray.xz / (height + .28) + vec2(time * .006, time * .0025);
        float c1 = fbm(plate * 1.45);
        float c2 = fbm(plate * 3.1 - vec2(time * .004, .0));
        float cover = smoothstep(.58, .82, c1 * .72 + c2 * .36) * smoothstep(.05, .28, height);
        vec3 cloudLit = mix(vec3(.93, .96, 1.0), vec3(1., .99, .95), .65 + .35 * pow(sunCos, 3.));
        vec3 color = mix(sky, cloudLit, cover * .52);
        gl_FragColor = vec4(color, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const dome = new T.Mesh(new T.SphereGeometry(1, 48, 28), material);
  dome.frustumCulled = false;
  dome.renderOrder = -1000;
  return dome;
}

function landVillagers(map: LandMap, surface: (p: Point) => number) {
  const routes: WalkerRoute[] = [];
  const { x, z } = map.depot;
  // Multiple attendants at the depot UAV helipads & UGV loading yard (so simultaneous loads each have a helper)
  routes.push(
    { from: { x: x - 16, z: z - 16 }, to: { x: x - 4, z: z - 15 }, hat: 'cap' },
    { from: { x: x + 2, z: z - 16 }, to: { x: x + 14, z: z - 15 }, hat: 'straw' },
    { from: { x: x + 12, z: z + 4 }, to: { x: x + 26, z: z + 5 }, hat: 'cap' },
    { from: { x: x - 34, z: z + 4 }, to: { x: x - 12, z: z + 16 }, hat: 'straw' },
    { from: { x: x - 46, z: z + 18 }, to: { x: x - 22, z: z + 24 }, hat: 'none' },
  );
  if (map.dogBase) {
    routes.push({
      from: { x: map.dogBase.x - 5, z: map.dogBase.z + 5 },
      to: { x: map.dogBase.x + 5, z: map.dogBase.z + 6 },
      hat: 'cap',
    });
  }
  // Dedicated villagers/attendants at every cargo drop-off, relay, and pickup point per scenario
  if (map.id !== 'farm') {
    for (const [i, target] of map.targets.entries()) {
      const side = i % 2 === 0 ? 1 : -1;
      const hat = i % 2 === 0 ? 'straw' : 'cap';
      if (map.id === 'mountain') {
        // UAV forest drop-off point is at (target.x - 16, target.z + 12)
        routes.push({ from: { x: target.x - 20, z: target.z + 16 }, to: { x: target.x - 11, z: target.z + 18 }, hat });
      } else if (map.id === 'windfarm') {
        // UAV drop-off (+25, -18) and UGV drop-off (-22, +24)
        routes.push(
          { from: { x: target.x + 20, z: target.z - 13 }, to: { x: target.x + 29, z: target.z - 12 }, hat: 'cap' },
          { from: { x: target.x - 26, z: target.z + 29 }, to: { x: target.x - 17, z: target.z + 30 }, hat: 'none' },
        );
      } else if (map.id === 'pasture') {
        // UAV drop-off at target, Dog trough at (+24, -26), AND UGV roadside forage stop at z ≈ 124
        const ugvZ = 124 + 25 * Math.sin(target.x * .01);
        routes.push(
          { from: { x: target.x + side * 6, z: target.z + 5 }, to: { x: target.x + side * 12, z: target.z + 7 }, hat },
          { from: { x: target.x + 20, z: target.z - 21 }, to: { x: target.x + 28, z: target.z - 20 }, hat: 'straw' },
          { from: { x: target.x - 5, z: ugvZ + 6 }, to: { x: target.x + 5, z: ugvZ + 6 }, hat: 'cap' },
        );
      } else if (map.id === 'woodland') {
        // UAV-to-dog sapling relay at (+15, +10)
        routes.push({ from: { x: target.x + 11, z: target.z + 15 }, to: { x: target.x + 19, z: target.z + 14 }, hat });
      } else if (map.id === 'mulberry' && map.pools?.[i]) {
        // Mulberry leaf grove pickup (west of pond) + silk cottage porch handoff (+1, +10) + pond bank delivery
        const pond = map.pools[i];
        const leafX = pond.x - pond.width / 2 - 12;
        routes.push(
          { from: { x: leafX - 4, z: target.z + 1 }, to: { x: leafX - 3, z: target.z + 8 }, hat: 'straw' },
          { from: { x: target.x + 5, z: target.z + 8 }, to: { x: target.x + 9, z: target.z + 12 }, hat: 'none' },
        );
      } else {
        routes.push({
          from: { x: target.x + side * 6.5, z: target.z + 5.5 },
          to: { x: target.x + side * 11.5, z: target.z + 8.5 },
          hat,
        });
      }
    }
  }
  // Strollers along actual road segments (slightly offset to roadside shoulder)
  for (const [rIdx, road] of map.roads.entries()) {
    if (road.length < 2 || routes.length >= 12) continue;
    const a = road[0], b = road[1];
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    if (dist < 16) continue;
    const fracA = 0.15 + (rIdx % 3) * 0.12;
    const fracB = Math.min(0.88, fracA + Math.min(34 / dist, 0.35));
    const nx = -(b.z - a.z) / dist, nz = (b.x - a.x) / dist;
    const shoulder = (rIdx % 2 ? 1 : -1) * Math.min(2.6, roadWidth(map) * 0.32);
    routes.push({
      from: { x: T.MathUtils.lerp(a.x, b.x, fracA) + nx * shoulder, z: T.MathUtils.lerp(a.z, b.z, fracA) + nz * shoulder },
      to: { x: T.MathUtils.lerp(a.x, b.x, fracB) + nx * shoulder, z: T.MathUtils.lerp(a.z, b.z, fracB) + nz * shoulder },
    });
  }
  // Farm village street walkers
  if (map.id === 'farm') {
    for (let i = 0; i < 4; i++) {
      const vx = -690 + i * 48;
      routes.push({ from: { x: vx, z: -433 }, to: { x: vx + 30, z: -435 }, hat: i % 2 ? 'straw' : 'none' });
    }
  }
  // Pond & cottage embankment walkers in ricefish & mulberry
  for (const [i, pool] of (map.pools ?? []).slice(0, 3).entries()) {
    const px = pool.x - pool.width / 2 - 2.4;
    routes.push({
      from: { x: px, z: pool.z - pool.depth * 0.32 },
      to: { x: px, z: pool.z + pool.depth * 0.32 },
      hat: i % 2 === 0 ? 'straw' : 'none',
    });
  }
  // Orchard corridor growers
  if (map.id === 'orchard') {
    for (const [i, plot] of map.plots.slice(0, 3).entries()) {
      const cx = plot.x + (i % 2 ? 13.5 : -13.5);
      routes.push({
        from: { x: cx, z: plot.z - 28 },
        to: { x: cx, z: plot.z + 24 },
        hat: 'straw',
      });
    }
  }
  const dryLand = (p: Point) => !map.pools?.some(pool => inPlot(p, pool, -1.2));
  return buildWalkers(routes, surface, 5100 + map.width, dryLand);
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
    const material = new T.MeshStandardMaterial({ color, map: furrows, bumpMap: furrows, bumpScale: .23, roughness: .96,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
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
  const walkers = landVillagers(map, point => landSurface(map, point));
  const wind = { uTime: { value: 0 } };
  const foliageTextures: T.Texture[] = [];
  const sky = skyDome(map);
  scene.add(ground(map, terrain), sky, roadNetwork(map, foliageTextures), ...facilities(map, terrain),
    vegetation(map, wind, foliageTextures), meadowGrass(map, wind), walkers.group,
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
      fog.density = isEcoTask(map.id) ? environment.weather === 'clear' ? .00032 : .0013 :
        environment.weather === 'clear' ? (map.id === 'mountain' ? .00016 : .00014) : .00057;
      (sky.material as T.ShaderMaterial).uniforms.time.value = time;
      wind.uTime.value = time;
      turbines.forEach((item, i) => { item.rotor.rotation.z = .57 * time * (environment.wind / 7) + i * 1.7; });
      pasture?.update(time);
      biology?.update(time, data?.ecology);
      ponds?.update(time, data);
      walkers.update(time, data);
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
      foliageTextures.forEach(tex => tex.dispose());
    },
  };
}
