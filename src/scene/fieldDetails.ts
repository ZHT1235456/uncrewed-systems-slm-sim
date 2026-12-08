import * as T from 'three';
import { roadDistance, terrainHeight } from '../../simulation/land';
import type { LandMap } from '../../simulation/land';
import { seeded } from '../../simulation/sites';
import type { Point } from '../../simulation/types';
import { Assembly, paint } from './geometry';

export function buildRoughGround(map: LandMap, surface: (point: Point) => number) {
  const random = seeded(map.width + 1823), rocks: (Point & { radius: number })[] = [];
  const places = [map.dogBase ?? map.depot, ...map.targets, ...map.roads.flat()];
  for (const center of places) for (let i = 0; i < 63; i++) {
    const x = center.x + (random() - .5) * 42, z = center.z + (random() - .5) * 38;
    if (Math.hypot(x - map.depot.x, z - map.depot.z) < 37) continue;
    const radius = .08 + random() ** 2 * (i % 11 ? .35 : 1.9);
    if (radius > .25 && roadDistance(map, { x, z }) < 6) continue;
    rocks.push({ x, z, radius });
  }
  const material = paint(0xbeb7a1, .94);
  const boulders = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), material, rocks.length);
  const transform = new T.Object3D();
  const tone = new T.Color();
  rocks.forEach(({ x, z, radius }, i) => {
    transform.position.set(x, surface({ x, z }) - .018, z);
    transform.rotation.set(.32 + random() * .57, random() * 6.29, random() * .85);
    transform.scale.set(radius * (1.1 + random()), radius * (.31 + random() * .28), radius * (1 + random() * .6));
    transform.updateMatrix();
    boulders.setMatrixAt(i, transform.matrix);
    boulders.setColorAt(i, tone.setHSL(.085 + random() * .065, .10 + random() * .17, .47 + random() * .26));
  });
  boulders.castShadow = true;
  boulders.receiveShadow = true;
  return boulders;
}

function cow(color: number) {
  const kit = new Assembly(), body = paint(color, .89), dark = paint(0x474238, .91), muzzle = paint(0xb99776, .91);
  const mild = paint(0xe0d8bf, .85), milk = paint(0xdfc6a6, .87);
  kit.add(new T.SphereGeometry(1, 15, 11), body, [0, 1.14, 0], [0, 0, 0], [.37, .44, .84]);
  kit.add(new T.SphereGeometry(1, 15, 9), body, [0, 1.17, .68], [.47, 0, 0], [.27, .38, .39]);
  kit.add(new T.SphereGeometry(1, 15, 9), body, [0, .985, 1.02], [0, 0, 0], [.20, .246, .267]);
  kit.add(new T.SphereGeometry(1, 13, 8), muzzle, [0, .887, 1.208], [0, 0, 0], [.184, .097, .107]);
  kit.add(new T.SphereGeometry(1, 11, 7), milk, [.025, .762, -.33], [0, 0, 0], [.22, .13, .26]);
  for (const s of [-1, 1]) {
    kit.box(mild, [.096, .074, .17], [s * .26, 1.161, .924], [0, s * -.37, s * -.17], .024);
    kit.add(new T.SphereGeometry(.036, 9, 6), dark, [s * .159, 1.043, 1.095]);
    kit.pole(mild, .026, [s * .108, 1.18, .944], [s * .150, 1.33, .883], 9);
    kit.add(new T.SphereGeometry(1, 11, 8), mild, [s * .309, 1.18, -.29], [0, s * .26, .05], [.087, .25, .29]);
  }
  kit.pole(body, .037, [0, 1.24, -.76], [.039, .82, -.909], 9);
  kit.pole(dark, .045, [.039, .82, -.909], [.067, .69, -.899], 8);
  const legs: T.Group[] = [];
  for (const s of [-1, 1]) for (const f of [-1, 1]) {
    const leg = new Assembly(), pivot = new T.Group();
    leg.pole(body, .087, [0, .03, 0], [0, -.32, f * .026], 9);
    leg.pole(dark, .052, [0, -.28, f * .025], [0, -.70, f * .03], 9);
    leg.box(dark, [.11, .107, .15], [0, -.72, .057], undefined, .028);
    pivot.position.set(s * .223, .77, f * .455);
    pivot.add(leg.finish());
    legs.push(pivot);
  }
  const group = kit.finish();
  group.add(...legs);
  return { group, legs };
}

export function buildPasture(map: LandMap, surface: (point: Point) => number) {
  const kit = new Assembly();
  const fence = paint(0xb39a6a, .93), shade = paint(0x846647, .94), zinc = paint(0x758f89, .65, .30);
  const cleanWater = paint(0x498f9d, .27, .36), straw = paint(0xc8a05a, .93);
  const fair = paint(0xf4dec0, .69), red = paint(0xa96444, .70);
  const animals: (ReturnType<typeof cow> & { origin: Point; start: number; rank: number })[] = [];
  const random = seeded(51216);
  function paddock(center: Point, width: number, depth: number) {
    const path: Point[] = [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([x, z]) => ({
      x: center.x + x * width / 2, z: center.z + z * depth / 2,
    }));
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1], b = path[i], segments = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 4.6);
      let last: [number, number, number] | null = null;
      for (let j = 0; j <= segments; j++) {
        const f = j / segments, x = T.MathUtils.lerp(a.x, b.x, f), z = T.MathUtils.lerp(a.z, b.z, f);
        const y = surface({ x, z });
        if (j < segments) kit.box(fence, [.15, 1.5, .16], [x, y + .64, z], [0, .12, 0], .021);
        if (last && (i !== 3 || j < segments / 2 - 1 || j > segments / 2 + 1)) {
          for (const yLift of [.52, 1.02]) kit.pole(shade, .055, [last[0], last[1] + yLift, last[2]], [x, y + yLift, z], 5);
        }
        last = [x, y, z];
      }
    }
  }

  for (const [index, target] of map.targets.entries()) {
    const center = { x: target.x, z: target.z - 51 };
    paddock(center, 115 + (index % 2) * 33, 82);
    const a = { x: target.x + 24, z: target.z - 26 }, y = surface(a);
    kit.box(zinc, [3.2, .56, .89], [a.x, y + .18, a.z + 1.25], undefined, .047);
    kit.box(cleanWater, [2.94, .028, .69], [a.x, y + .48, a.z + 1.25], undefined, .025);
    kit.box(fair, [3.7, .15, .9], [a.x, y + 2.5, a.z + 1.26]);
    for (const dx of [-1.72, 1.72]) kit.pole(zinc, .045, [a.x + dx, y, a.z + 1.25], [a.x + dx, y + 2.52, a.z + 1.25], 8);
    const station = { x: target.x, z: target.z + .5 }, level = terrainHeight(map.id, station);
    kit.box(red, [6.3, .16, 6.3], [station.x, level + .13, station.z], undefined, .035);
    for (const x of [-2.8, 2.8]) kit.box(fair, [.096, .022, 5.2], [station.x + x, level + .225, station.z]);
    for (let j = 0; j < 5; j++) {
      const origin = { x: center.x + (random() - .5) * 75, z: center.z + (random() - .5) * 41 };
      animals.push({ ...cow([0x97714c, 0xd1b38a, 0x5e5446, 0xb17d4c, 0x989184][j]), origin,
        start: random() * Math.PI * 2, rank: j });
    }
  }
  for (let i = 0; i < 43; i++) {
    const angle = i * 2.399, radius = 47 + random() * 240;
    const point = { x: map.depot.x - 125 + Math.cos(angle) * radius, z: map.depot.z + Math.sin(angle) * radius };
    const y = terrainHeight(map.id, point);
    kit.add(new T.CylinderGeometry(1.95, 1.95, 2.6, 17), straw, [point.x, y + 1.65, point.z], [Math.PI / 2, 0, angle]);
    for (const s of [-1, 1]) kit.add(new T.TorusGeometry(1.95, .026, 5, 20), shade, [point.x, y + 1.65, point.z + s * .70]);
  }
  const group = kit.finish();
  group.add(...animals.map(animal => animal.group));
  return { group, update(t: number) {
    for (const { group, legs, origin, start, rank } of animals) {
      const phase = start + t * (.043 + rank * .006), x = origin.x + Math.sin(phase) * 8, z = origin.z + Math.cos(phase) * 6;
      group.position.set(x, surface({ x, z }), z);
      group.rotation.y = Math.atan2(Math.cos(phase) * 8, -Math.sin(phase) * 6);
      legs.forEach((leg, index) => { leg.rotation.x = Math.sin(t * 2.8 + start + (index === 0 || index === 3 ? 0 : Math.PI)) * .26; });
    }
  } };
}
