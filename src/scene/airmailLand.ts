import * as T from 'three';
import { airmailBounds, airmailGround, airmailHome, airmailShoreDistance, airmailStops } from '../../simulation/airmail';
import { seeded } from '../../simulation/sites';
import { paint } from './geometry';

export function buildAirmailLand(material: T.Material) {
  const { x, z, width, depth } = airmailBounds;
  const geometry = new T.PlaneGeometry(width, depth, 208, 148);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(x + width / 2, 0, z + depth / 2);
  const positions = geometry.attributes.position;
  const colors = [], coordinates = [];
  for (let i = 0; i < positions.count; i++) {
    const point = { x: positions.getX(i), z: positions.getZ(i) };
    positions.setY(i, airmailGround(point));
    coordinates.push(point.x / 8, point.z / 8);
  }
  geometry.computeVertexNormals();

  const stone = new T.Color(0xa9a194), strataColor = new T.Color(0xd2c5ad), sand = new T.Color(0xb8a58a);
  const heath = new T.Color(0x5a7451), meadow = new T.Color(0x8b945d), wet = new T.Color(0x686c62);
  const paintAt = new T.Color(), grass = new T.Color();
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const speckle = .5 + .2 * Math.sin(x * .24 - z * .18) * Math.cos(z * .52) + .22 * Math.sin(x * .075 + z * .113);
    const slope = T.MathUtils.smoothstep(1 - geometry.attributes.normal.getY(i), .075, .49);
    const grassCover = T.MathUtils.smoothstep(y, .65, 2.31) * (1 - slope);
    const strata = .48 + .24 * Math.sin(y * 1.70 + x * .046 + z * .086) + .10 * Math.sin(y * 5.30 - z * .14);
    paintAt.copy(stone).lerp(strataColor, strata).lerp(sand, (1 - slope) * .6);
    paintAt.lerp(wet, 1 - T.MathUtils.smoothstep(y, -.34, .68));
    grass.copy(heath).lerp(meadow, speckle);
    paintAt.lerp(grass, grassCover * .96).multiplyScalar(.91 + .17 * speckle);
    colors.push(paintAt.r, paintAt.g, paintAt.b);
  }
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(coordinates, 2));
  const land = new T.Mesh(geometry, material);
  land.castShadow = land.receiveShadow = true;
  const group = new T.Group();
  group.add(land, coastalStones(), hillsideScrub());
  return group;
}

function hillsideScrub() {
  const { x, z, width, depth } = airmailBounds;
  const random = seeded(11292026);
  const shrubs: { x: number; y: number; z: number; size: number }[] = [];
  for (let i = 0; i < 2700; i++) {
    const point = { x: x + width * random(), z: z + depth * random() };
    const centralYard = point.x > airmailHome.x - 34 && point.x < airmailHome.x + 24 &&
      point.z > airmailHome.z - 8 && point.z < airmailHome.z + 40;
    if (centralYard || airmailStops.some(stop => Math.hypot(point.x - stop.x, point.z - stop.z) < 11)) continue;
    const y = airmailGround(point);
    if (y < .65 || y > 13.5 || airmailShoreDistance(point) > -3.6) continue;
    const rise = Math.abs(airmailGround({ x: point.x + .9, z: point.z }) - y) +
      Math.abs(airmailGround({ x: point.x, z: point.z + .9 }) - y);
    const patch = .47 + .41 * Math.sin(point.x * .16 - point.z * .10) * Math.cos(point.z * .23);
    if (rise < .7 && random() < patch * .58) shrubs.push({ ...point, y, size: .37 + random() ** 2.3 * 1.18 });
  }
  const scrub = new T.InstancedMesh(new T.IcosahedronGeometry(1, 1), paint(0x8b9a6d, .97), shrubs.length);
  const tuft = new T.Object3D(), color = new T.Color();
  shrubs.forEach(({ x, y, z, size }, i) => {
    tuft.position.set(x, y + size * .26, z);
    tuft.rotation.y = random() * Math.PI;
    tuft.scale.set(size * 1.25, size * (.48 + random() * .25), size);
    tuft.updateMatrix();
    scrub.setMatrixAt(i, tuft.matrix);
    scrub.setColorAt(i, color.setHSL(.18 + random() * .07, .16 + random() * .12, .32 + random() * .25));
  });
  scrub.castShadow = scrub.receiveShadow = true;
  return scrub;
}

function coastalStones() {
  const { x, z, width, depth } = airmailBounds;
  const random = seeded(19680316), rocks: { x: number; y: number; z: number; size: number }[] = [];
  for (let i = 0; i < 4200; i++) {
    const point = { x: x + width * random(), z: z + depth * random() };
    const dist = airmailShoreDistance(point);
    if (dist < -4.5 || dist > 1.9) continue;
    const y = airmailGround(point);
    if (y > 1.25 || airmailStops.some(stop => Math.hypot(point.x - stop.x, point.z - stop.z) < 10) ||
      Math.hypot(point.x - airmailHome.x, point.z - airmailHome.z) < 28) continue;
    const patch = .58 + .35 * Math.sin(point.x * .15) * Math.cos(point.z * .17);
    if (random() < patch * .84) rocks.push({ ...point, y, size: .18 + 1.04 * random() ** 2.4 });
  }
  const geometry = new T.IcosahedronGeometry(1, 1);
  const stones = new T.InstancedMesh(geometry, paint(0xe0d9c7, .92), rocks.length);
  const rock = new T.Object3D();
  const color = new T.Color();
  rocks.forEach(({ x, y, z, size }, i) => {
    rock.position.set(x, y + size * .11, z);
    rock.rotation.set(random() * .17, random() * Math.PI, random() * .20);
    rock.scale.set(size * (1.35 + random() * .6), size * .49, size);
    rock.updateMatrix();
    stones.setMatrixAt(i, rock.matrix);
    stones.setColorAt(i, color.setHSL(.09 + random() * .048, .12, .44 + random() * .22));
  });
  stones.receiveShadow = true;
  return stones;
}
