import * as T from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../../simulation/sites';
import type { Island, Site } from '../../simulation/types';
import { paint } from './geometry';

const TAU = Math.PI * 2;

export function shorelineRadius(angle: number, island: Island) {
  return island.radius * (0.928 + 0.044 * Math.sin(3 * angle + island.z * .12) +
    0.029 * Math.sin(6 * angle + island.x * .15) + 0.019 * Math.cos(10 * angle + island.z * .08));
}

export function campus(island: Island) {
  const scale = Math.min(1.1, Math.max(.58, island.radius / 53));
  return { scale, x: island.x - 4 * scale, z: island.z + island.radius * .47, y: island.height * .26 };
}

function elevation(island: Island, p: number, a: number, x: number, z: number) {
  const hump = Math.max(0, 1 - p ** 1.13) ** 1.26 * .76;
  const ridges = Math.sin(3 * a + p * 9 + island.x * .13) * .104 + Math.cos(6 * a - p * 8 + island.z * .17) * .062;
  const grit = Math.sin(x * .52 + z * .34) * Math.cos(z * .78 - x * .11) * .4;
  const plateau = Math.max(0, 1 - p ** 6) * (hump + p * (1 - p) * ridges * 2.2) * island.height;
  const ground = plateau + grit * Math.sin(Math.PI * p) - .9;
  if (!island.built) return ground;
  const pad = campus(island);
  const edge = Math.max(Math.abs(x - pad.x) / (15.5 * pad.scale), Math.abs(z - pad.z) / (10 * pad.scale));
  return T.MathUtils.lerp(pad.y - .33, ground, T.MathUtils.smoothstep(edge, .88, 1.5));
}

function surface(island: Island, fraction: number, angle: number) {
  const r = fraction * shorelineRadius(angle, island);
  const x = island.x + Math.cos(angle) * r;
  const z = island.z + Math.sin(angle) * r;
  return { x, z, y: elevation(island, fraction, angle, x, z) };
}

function terrain(island: Island, material: T.Material, detail: boolean) {
  const rings = detail ? 52 : 25, segments = detail ? 120 : 62;
  const positions = [], colors = [], coordinates = [], indices = [];
  const stone = new T.Color(0x9b9789);
  const dry = new T.Color(0xbcb59d);
  const wet = new T.Color(0x748e81);
  const plant = new T.Color(0x587754);
  const meadow = new T.Color(0x829966);
  const base = new T.Color();
  for (let r = 0; r <= rings; r++) {
    const fraction = r / rings;
    for (let j = 0; j <= segments; j++) {
      const a = j / segments * TAU;
      const p = surface(island, fraction, a);
      positions.push(p.x, p.y, p.z);
      coordinates.push(p.x / 11, p.z / 11);
      const grain = .5 + .24 * Math.sin(p.x * .19 + p.z * .13) * Math.cos(p.z * .39 - p.x * .09) + .17 * Math.sin(a * 7.3 + fraction * 18);
      const grass = .54 + .23 * Math.sin(p.x * .08 + p.z * .15) * Math.cos(p.z * .17) + .23 * grain;
      const bands = .46 + .24 * Math.sin(p.y * 2.8 + p.z * .11) + .12 * Math.cos(p.y * 5.5 + p.x * .30);
      const coast = T.MathUtils.smoothstep(fraction, .66, .965);
      base.copy(plant).lerp(meadow, grass).lerp(stone, coast * .8 + (1 - grass) * .13).lerp(dry, coast * bands);
      if (p.y < 1.05) base.lerp(wet, .37 * Math.max(0, (1.05 - p.y) / 2));
      base.multiplyScalar(.92 + .19 * grain);
      colors.push(base.r, base.g, base.b);
      if (r && j) {
        const k = r * (segments + 1) + j;
        indices.push(k, k - 1, k - segments - 2, k, k - segments - 2, k - segments - 1);
      }
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(coordinates, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const view = new T.Mesh(geometry, material);
  view.castShadow = detail;
  view.receiveShadow = true;
  return view;
}

function irregularStone(detail = 1, foliage = false) {
  const geometry = new T.IcosahedronGeometry(1, detail);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const multiplier = 1 + .125 * Math.sin(17 * x + 9 * z - 6 * y) * Math.cos(13 * y - 5 * z);
    positions.setXYZ(i, x * multiplier, Math.min(.79, y * multiplier), z * multiplier);
  }
  if (foliage) {
    geometry.deleteAttribute('normal');
    geometry.deleteAttribute('uv');
    const smooth = mergeVertices(geometry);
    smooth.computeVertexNormals();
    geometry.dispose();
    return smooth;
  }
  geometry.computeVertexNormals();
  return geometry;
}

function decorate(site: Site) {
  const group = new T.Group();
  const random = seeded(711006 + site.code.charCodeAt(1));
  const features: { x: number; y: number; z: number; size: number; angle: number; color: T.Color }[] = [];
  const rocks: { x: number; y: number; z: number; size: number; angle: number; color: T.Color }[] = [];
  for (const island of [...site.islands, ...distantIslands]) {
    const distant = distantIslands.includes(island);
    const forest = distant ? 90 : Math.min(258, Math.round(island.radius * (island.built ? 3.1 : 4.5)));
    const pad = island.built ? campus(island) : null;
    for (let i = 0; i < forest; i++) {
      const angle = random() * TAU;
      const p = Math.sqrt(random()) * .86;
      const at = surface(island, p, angle);
      if (at.y < .65 || (pad && Math.abs(at.x - pad.x) < 19 * pad.scale && Math.abs(at.z - pad.z) < 15 * pad.scale)) continue;
      const cluster = Math.sin(at.x * .18) * Math.cos(at.z * .16 + .3) + .71;
      if (random() > Math.min(.99, cluster)) continue;
      const species = (site.id === 'ecology' ? .53 : island.height < 10 ? .72 : 1) * (.52 + random() * .89);
      const hue = .24 + random() * .080;
      features.push({ ...at, angle, size: species * (distant ? 1.29 : 1),
        color: new T.Color().setHSL(hue, .40 + random() * .25, .115 + random() * .13) });
    }
    const rockCount = Math.round(island.radius * (distant ? 1.15 : 3));
    for (let i = 0; i < rockCount; i++) {
      const angle = random() * TAU, margin = .84 + random() * .16;
      const at = surface(island, margin, angle);
      if (pad && Math.abs(at.x - pad.x) < 13 * pad.scale && at.z > pad.z) continue;
      const size = (.35 + random() ** 2 * 2.1) * Math.min(1.12, island.radius / 21);
      rocks.push({ ...at, angle, size, color: new T.Color().setHSL(.10 + random() * .065, .065 + random() * .11, .31 + random() * .24) });
    }
  }

  const trunk = new T.InstancedMesh(new T.CylinderGeometry(.105, .18, 2.75, 6), paint(0x96836b, .91), features.length);
  const foliage = new T.InstancedMesh(irregularStone(2, true), paint(0xe5e8d9, .95), features.length * 3);
  const granite = new T.InstancedMesh(irregularStone(1), paint(0xe4e4db, .94), rocks.length);
  const object = new T.Object3D();
  for (const [i, tree] of features.entries()) {
    object.rotation.set(0, tree.angle, 0);
    object.scale.setScalar(tree.size);
    object.position.set(tree.x, tree.y + 1.35 * tree.size, tree.z);
    object.updateMatrix();
    trunk.setMatrixAt(i, object.matrix);
    for (let layer = 0; layer < 3; layer++) {
      const s = tree.size;
      const shift = tree.angle + layer * 2.39996;
      const wide = 1.42 - layer * .34;
      object.position.set(tree.x + Math.cos(shift) * s * .29, tree.y + s * (2.45 + layer * 1.19), tree.z + Math.sin(shift) * s * .31);
      object.rotation.set(.18 * Math.sin(shift), shift, .14 * Math.cos(shift));
      object.scale.set(wide * s, (1.47 - layer * .105) * s, wide * s * .87);
      object.updateMatrix();
      foliage.setMatrixAt(i * 3 + layer, object.matrix);
      foliage.setColorAt(i * 3 + layer, tree.color.clone().multiplyScalar(.81 + layer * .16));
    }
  }
  for (const [i, rock] of rocks.entries()) {
    object.position.set(rock.x, rock.y + .14, rock.z);
    object.rotation.set(rock.angle * .12, rock.angle, Math.sin(rock.angle * 3) * .35);
    object.scale.set(rock.size * 1.35, rock.size * (.49 + .16 * Math.sin(rock.angle)), rock.size * .78);
    object.updateMatrix();
    granite.setMatrixAt(i, object.matrix);
    granite.setColorAt(i, rock.color);
  }
  foliage.castShadow = granite.castShadow = true;
  foliage.receiveShadow = granite.receiveShadow = true;
  group.add(trunk, foliage, granite);
  return group;
}

export const distantIslands: Island[] = [
  { x: -203, z: -163, radius: 81, height: 28 }, { x: -116, z: -189, radius: 65, height: 35 },
  { x: 36, z: -192, radius: 70, height: 30 }, { x: 122, z: -176, radius: 64, height: 42 },
];

export function buildLand(site: Site, texture: T.Texture) {
  const group = new T.Group();
  const material = new T.MeshStandardMaterial({ vertexColors: true, roughness: .89, map: texture, bumpMap: texture,
    bumpScale: .42, side: T.DoubleSide, emissive: new T.Color(0x404434), emissiveIntensity: .13 });
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `
      #ifdef USE_MAP
        vec3 grit = texture2D(map, vMapUv).rgb;
        diffuseColor.rgb *= mix(vec3(.98), grit*1.62, .40);
      #endif`);
  };
  material.customProgramCacheKey = () => 'coastal-grit-v2';
  for (const island of distantIslands) group.add(terrain(island, material, false));
  for (const island of site.islands) group.add(terrain(island, material, true));
  group.add(decorate(site));
  return group;
}
