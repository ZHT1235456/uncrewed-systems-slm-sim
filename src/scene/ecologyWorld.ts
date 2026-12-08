import * as T from 'three';
import { seeded } from '../../simulation/sites';
import type { LandMap, Plot } from '../../simulation/land';
import type { EcoFrame, Point } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import {
  broadleafCanopyGeometry, coniferCanopyGeometry, createBlossomTexture,
  createBroadleafTexture, createConiferTexture, createFoliageMaterial,
  createGrassMaterial, grassClumpGeometry,
} from './foliage';

type Surface = (point: Point) => number;
type Patch = { group: T.Group; update: (seconds: number, frame?: EcoFrame) => void };
type Plant = Point & { y: number; height: number; radius: number; angle: number; tone: T.Color };
type V3 = [number, number, number];
const palette = (h: number, s: number, l: number) => new T.Color().setHSL(h, s, l);

function instances(geometry: T.BufferGeometry, plants: Plant[], material = paint(0xffffff, .94)) {
  const mesh = new T.InstancedMesh(geometry, material, plants.length);
  const part = new T.Object3D();
  plants.forEach((p, index) => {
    part.position.set(p.x, p.y, p.z);
    part.rotation.y = p.angle;
    part.scale.set(p.radius, p.height, p.radius);
    part.updateMatrix();
    mesh.setMatrixAt(index, part.matrix);
    mesh.setColorAt(index, p.tone);
  });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

function carpet(plot: Plot, surface: Surface, material: T.MeshStandardMaterial) {
  material.polygonOffset = true;
  material.polygonOffsetFactor = -2;
  material.polygonOffsetUnits = -2;
  const geometry = new T.PlaneGeometry(plot.width, plot.depth, Math.ceil(plot.width / 4), Math.ceil(plot.depth / 4)).rotateX(-Math.PI / 2);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const point = { x: plot.x + p.getX(i), z: plot.z + p.getZ(i) };
    p.setXYZ(i, point.x, surface(point) + .068, point.z);
  }
  geometry.computeVertexNormals();
  const mesh = new T.Mesh(geometry, material);
  mesh.receiveShadow = true;
  return mesh;
}

function fence(kit: Assembly, surface: Surface, points: Point[], material: T.Material, wire: T.Material, opens = false) {
  for (let side = 1; side < points.length; side++) {
    const a = points[side - 1], b = points[side];
    const count = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4.3);
    let previous: V3 | undefined;
    for (let i = 0; i <= count; i++) {
      const t = i / count;
      const x = T.MathUtils.lerp(a.x, b.x, t), z = T.MathUtils.lerp(a.z, b.z, t), y = surface({ x, z });
      if (i < count) kit.box(material, [.13, 1.25, .14], [x, y + .59, z], undefined, .017);
      if (previous && (!opens || side !== 3 || Math.abs(i - count / 2) > 1.2)) {
        for (const rail of [.48, .94]) kit.pole(wire, .028, [previous[0], previous[1] + rail, previous[2]], [x, y + rail, z], 5);
      }
      previous = [x, y, z];
    }
  }
}

function orchard(map: LandMap, surface: Surface): Patch {
  const group = new T.Group(), trunks = new Assembly(), random = seeded(815731);
  const bark = paint(0x534033, .96), trellis = paint(0x9a836d, .88, .08);
  const canopy: Plant[] = [], blossom: Plant[] = [], strips: T.Mesh[] = [];
  const flowers: T.InstancedMesh[] = [];
  const earth = paint(0x745844, .99);
  const flowerGround = new T.Color(0x78814c), stand = new T.Object3D();
  map.plots.forEach((row, band) => {
    const corridor = row.x + (band % 2 ? 16 : -16);
    group.add(carpet({ ...row, width: 18, depth: row.depth + 4 }, surface, earth));
    const mat = paint(0x667841, .96);
    strips.push(carpet({ x: corridor, z: row.z, width: 6.1, depth: row.depth + 7 }, surface, mat));
    const petals: Plant[] = [];
    for (let i = 0; i < 375; i++) {
      const x = corridor + (random() - .5) * 5.4, z = row.z + (random() - .5) * row.depth;
      const root = surface({ x, z }), variety = i % 5;
      petals.push({ x, z, y: root + .10 + random() * .16, angle: random() * 4.6, height: .045 + random() * .055, radius: .075 + random() * .085,
        tone: palette([.73, .82, .89, .13, .10][variety], .57 + random() * .2, .66 + random() * .18) });
    }
    flowers.push(instances(new T.CylinderGeometry(1, .35, 1, 6), petals));
    for (const dx of [-6.6, 6.6]) {
      const line = row.x + dx;
      for (let i = 0; i < 22; i++) {
        const x = line + (random() - .5) * .65, z = row.z - row.depth * .46 + i * 7.4;
        const root = surface({ x, z }), size = .76 + random() * .50;
        trunks.pole(bark, .17 * size, [x, root, z], [x, root + 2.8 * size, z], 9);
        for (let branch = 0; branch < 5; branch++) {
          const a = branch * 2.39996 + random() * .36, px = x + Math.cos(a) * size * 1.15, pz = z + Math.sin(a) * size * 1.12;
          const py = root + (2.61 + branch % 2 * .32) * size;
          trunks.pole(bark, .075 * size, [x, root + size * 1.12, z], [px, py, pz], 6);
          canopy.push({ x: px, z: pz, y: py, radius: size * (1 + random() * .54), height: size * (1.0 + random() * .38), angle: a,
            tone: palette(.22 + random() * .045, .43 + random() * .20, .26 + random() * .17) });
          for (let bloom = 0; bloom < 2; bloom++) blossom.push({ x: px + (random() - .5) * size * 1.9,
            z: pz + (random() - .5) * size * 2.3, y: py + (.57 + random() * .69) * size,
            radius: size * (.48 + random() * .51), height: size * (.42 + random() * .34), angle: a,
            tone: palette(.91 + random() * .084, .19 + random() * .25, .76 + random() * .19) });
        }
      }
      const a = { x: line, z: row.z - row.depth / 2 }, b = { x: line, z: row.z + row.depth / 2 };
      fence(trunks, surface, [a, b], trellis, trellis);
    }
    const nesting = { x: corridor + 3.8, z: row.z + 62 }, y = surface(nesting);
    trunks.box(bark, [.94, .92, .44], [nesting.x, y + 1.22, nesting.z], undefined, .039);
    trunks.box(trellis, [1.12, .10, .59], [nesting.x, y + 1.74, nesting.z], [0, 0, -.09]);
    trunks.pole(bark, .071, [nesting.x, y, nesting.z], [nesting.x, y + 1.1, nesting.z], 8);
  });
  const wind = { uTime: { value: 0 } };
  const leafMat = createFoliageMaterial(createBroadleafTexture(), wind, 'broadleaf');
  const blossomMat = createFoliageMaterial(createBlossomTexture(), wind, 'blossom');
  const beeMaterial = new T.MeshStandardMaterial({ color: 0xd39b37, roughness: .47, emissive: 0x9c6126, emissiveIntensity: .28 });
  const bees = new T.InstancedMesh(new T.SphereGeometry(.074, 7, 5), beeMaterial, map.plots.length * 34);
  bees.frustumCulled = false;
  group.add(trunks.finish(), instances(broadleafCanopyGeometry(1.12, 1.28), canopy, leafMat),
    instances(broadleafCanopyGeometry(0.95, 0.95), blossom, blossomMat), ...strips, ...flowers, bees);
  return { group, update(t, frame) {
    wind.uTime.value = t;
    map.plots.forEach((plot, index) => {
      const healthy = frame?.habitats[index] ?? .53;
      (strips[index].material as T.MeshStandardMaterial).color.copy(flowerGround).multiplyScalar(.60 + healthy * .6);
      const petals = flowers[index];
      petals.count = Math.floor(190 + 182 * healthy);
      const x = plot.x + (index % 2 ? 16 : -16);
      for (let i = 0; i < 34; i++) {
        const phase = t * .69 + index * 3.15 + i * 4.83;
        const cx = x + Math.sin(phase * 1.9) * (2 + i % 6), cz = plot.z - 70 + i * 4.0 + Math.sin(phase * 2) * 4;
        stand.position.set(cx, surface({ x: cx, z: cz }) + .82 + .8 * (1 + Math.cos(phase * 2.5)), cz);
        stand.scale.setScalar(i / 34 < healthy + .22 ? 1 : 0);
        stand.rotation.y = phase;
        stand.updateMatrix();
        bees.setMatrixAt(index * 34 + i, stand.matrix);
      }
    });
    bees.instanceMatrix.needsUpdate = true;
  } };
}

function makeSheep() {
  const kit = new Assembly();
  const wool = paint(0xe5ddcb, .91), skin = paint(0x433e37, .96), nose = paint(0x5d4f4b, .61);
  const torso: V3 = [.36, .34, .62];
  kit.add(new T.SphereGeometry(1, 14, 10), wool, [0, .76, 0], [0, 0, 0], torso);
  for (let i = 0; i < 16; i++) {
    const a = i * 2.39996, z = (i % 7 - 3) * .144;
    kit.add(new T.IcosahedronGeometry(.19 + i % 4 * .021, 1), wool,
      [Math.cos(a) * .254, .84 + Math.sin(a) * .225, z], [0, i * .28, 0]);
  }
  const head = new Assembly();
  head.add(new T.SphereGeometry(1, 14, 7), skin, [0, .949, .61], [.28, 0, 0], [.142, .218, .189]);
  head.add(new T.SphereGeometry(1, 12, 7), nose, [0, .824, .745], [.28, 0, 0], [.114, .103, .104]);
  for (const side of [-1, 1]) {
    head.add(new T.SphereGeometry(1, 10, 6), skin, [side * .174, 1.029, .615], [0, .4 * side, -.21 * side], [.13, .056, .067]);
    for (const at of [-.32, .32]) kit.pole(skin, .051, [side * .197, .64, at], [side * .212, .083, at + .052], 8);
  }
  const body = kit.finish();
  body.add(head.finish());
  return body;
}

function grazing(map: LandMap, surface: Surface): Patch {
  const group = new T.Group(), fencing = new Assembly(), random = seeded(9123481);
  const oak = paint(0x806545, .94), surfaces: T.MeshStandardMaterial[] = [];
  const grassColors = [new T.Color(0x9a8750), new T.Color(0x7f9d51), new T.Color(0x42683c)];
  const grazed = new T.Color();
  const swards: T.InstancedMesh[] = [];
  const wind = { uTime: { value: 0 } };
  const swardGeo = grassClumpGeometry(10);
  const swardMat = createGrassMaterial(wind, 0xffffff);
  for (const [i, plot] of map.plots.entries()) {
    const mat = paint(0x7d944c, .96);
    surfaces.push(mat);
    group.add(carpet(plot, surface, mat));
    const border = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5], [-.5, -.5]].map(([x, z]) =>
      ({ x: plot.x + plot.width * x, z: plot.z + plot.depth * z }));
    fence(fencing, surface, border, oak, oak, true);
    const grasses: Plant[] = [];
    for (let j = 0; j < 830; j++) {
      const x = plot.x + (random() - .5) * plot.width * .94, z = plot.z + (random() - .5) * plot.depth * .94;
      const height = .42 + .58 * random();
      grasses.push({ x, z, y: surface({ x, z }) - .03, radius: .48 + random() * .42, height, angle: random() * 6.28,
        tone: j % 7 === 0 ? palette(.20, .42, .84 + random() * .14) : palette(.21 + random() * .05, .48, .72 + random() * .20) });
    }
    swards.push(instances(swardGeo, grasses, swardMat));
    const at = map.targets[i], y = surface(at);
    fencing.box(paint(0x83928c, .71, .24), [2.75, .50, .86], [at.x - 1.3, y + .23, at.z], undefined, .054);
    fencing.box(paint(0x76b2af, .18, .23), [2.5, .032, .65], [at.x - 1.3, y + .49, at.z], undefined, .027);
    for (const x of [-1.36, .9]) fencing.pole(oak, .043, [at.x + x, y, at.z - 1.7], [at.x + x, y + 1.80, at.z - 1.7], 8);
  }
  const herdModel = makeSheep();
  const herd = Array.from({ length: 27 }, (_, i) => {
    const shape = i ? herdModel.clone() : herdModel, variation = .76 + random() * .38;
    shape.scale.setScalar(variation);
    return { shape, phase: random() * 7, offset: new T.Vector2((random() - .5) * 43, (random() - .5) * 35) };
  });
  let last = -1;
  const holding = { x: map.depot.x + 68, z: map.depot.z + 6, width: 65, depth: 48 };
  const perimeter = [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5], [-.5, -.5]];
  fence(fencing, surface, perimeter.map(([x, z]) => ({ x: holding.x + holding.width * x, z: holding.z + holding.depth * z })), oak, oak, true);
  group.add(fencing.finish(), ...swards, ...herd.map(item => item.shape));
  return { group, update(t, frame) {
    wind.uTime.value = t;
    const plot = map.plots[frame?.activePlot ?? 0] ?? holding;
    const reset = last < 0 || t + .01 < last;
    last = t;
    surfaces.forEach((surface, index) => {
      const grass = frame?.habitats[index] ?? .54;
      surface.color.copy(grazed.copy(grassColors[0]).lerp(grassColors[1], grass).lerp(grassColors[2], grass * .5));
      swards[index].count = Math.floor(195 + grass * 633);
    });
    for (const { shape, phase, offset } of herd) {
      const moving = t * .17 + phase, x = plot.x + offset.x + Math.sin(moving) * 4, z = plot.z + offset.y + Math.cos(moving) * 3;
      shape.position.x = T.MathUtils.lerp(shape.position.x, x, reset ? 1 : .039);
      shape.position.z = T.MathUtils.lerp(shape.position.z, z, reset ? 1 : .039);
      shape.position.y = surface(shape.position);
      shape.rotation.y = Math.atan2(Math.cos(moving) * 4, -Math.sin(moving) * 3);
    }
  } };
}

function woodland(map: LandMap, surface: Surface): Patch {
  const group = new T.Group(), details = new Assembly(), random = seeded(170421);
  const bark = paint(0x604d3c, .97), endgrain = paint(0xb18c58, .93), cloth = paint(0x768f76, .8);
  const stakes = paint(0x9e8159, .96), topsoil = paint(0x6c5a44, .97);
  const zones: T.InstancedMesh[] = [];
  const exposed = new T.Color(0x796149), recovered = new T.Color(0x496747);
  const wind = { uTime: { value: 0 } };
  const saplingGeo = coniferCanopyGeometry(0.95, 2.05);
  const saplingMat = createFoliageMaterial(createConiferTexture(), wind, 'conifer');
  const plots = map.plots.map((plot, index) => {
    const patch = carpet({ ...plot, width: plot.width - 6, depth: plot.depth - 6 }, surface, topsoil.clone());
    const plant: Plant[] = [];
    for (let i = 0; i < 78; i++) {
      const x = plot.x + (i % 13 - 6) * 3.12, z = plot.z + (Math.floor(i / 13) - 2.5) * 4.7;
      const h = .64 + random() * .54;
      plant.push({ x, z, y: surface({ x, z }) + h * .75, height: h, radius: .52 + random() * .28, angle: random() * 4.8,
        tone: palette(.24 + random() * .07, .42, .42 + random() * .20) });
      if (i % 11 === 0) details.pole(stakes, .028, [x - .17, surface({ x, z }), z], [x - .17, surface({ x, z }) + 1.35, z], 6);
    }
    zones.push(instances(saplingGeo, plant, saplingMat));
    const trail = map.targets[index];
    for (let i = 0; i < 16; i++) {
      const a = i * 2.39996, d = 2 + random() * 8, p = { x: trail.x + Math.cos(a) * d, z: trail.z + Math.sin(a) * d };
      const y = surface(p);
      details.add(new T.DodecahedronGeometry(.23 + .29 * random(), 0), topsoil, [p.x, y + .12, p.z], [a, p.x, .3]);
    }
    const a = { x: plot.x - 1, z: plot.z - plot.depth * .49 }, b = { x: plot.x + 11, z: plot.z - plot.depth * .57 };
    const y1 = surface(a) + .4, y2 = surface(b) + .4;
    details.pole(bark, .36, [a.x, y1, a.z], [b.x, y2, b.z], 14);
    details.pole(endgrain, .309, [b.x - .08, y2, b.z], [b.x + .04, y2, b.z], 14);
    return patch;
  });
  const at = { x: map.depot.x + 18, z: map.depot.z + 8 }, y = surface(at);
  for (const x of [-5, 5]) for (const z of [-4.4, 4.4]) {
    details.pole(stakes, .10, [at.x + x, y - .2, at.z + z], [at.x + x, y + 3.5, at.z + z], 7);
  }
  for (const side of [-1, 1]) details.box(cloth, [11.2, .09, 5.1], [at.x, y + 3.52, at.z + side * 2.37], [-side * .18, 0, 0]);
  for (let i = 0; i < 8; i++) {
    const x = at.x + (i % 4 - 1.5) * 2.12, z = at.z + (i >= 4 ? -1.39 : 1.39);
    details.box(bark, [1.66, .47, .90], [x, y + .55, z], undefined, .063);
    for (const offset of [-.5, 0, .5]) details.add(new T.ConeGeometry(.18, .57, 7), cloth, [x + offset, y + 1.0, z]);
  }
  group.add(details.finish(), ...plots, ...zones);
  return { group, update(t, frame) {
    wind.uTime.value = t;
    zones.forEach((mesh, index) => {
      const condition = frame?.habitats[index] ?? .07;
      mesh.count = Math.min(78, Math.floor(7 + condition * 71));
      plots[index].material.color.copy(exposed).lerp(recovered, .20 + condition * .65);
    });
  } };
}

export function buildEcologyFields(map: LandMap, surface: Surface): Patch | null {
  if (map.id === 'orchard') return orchard(map, surface);
  if (map.id === 'grazing') return grazing(map, surface);
  if (map.id === 'woodland') return woodland(map, surface);
  return null;
}
