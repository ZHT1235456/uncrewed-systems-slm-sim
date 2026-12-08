import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { asset } from '../lib/assets';
import { airmailBounds, airmailGround, airmailShoreDistance } from '../../simulation/airmail';
import { X_LIMIT, Z_LIMIT } from '../../simulation/sites';
import type { Point, Site } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import { buildLand, backgroundIslands, campus } from './land';
import { buildLocation } from './locations';
import { buildOcean } from './ocean';
import { buildWalkers } from './people';
import type { WalkerRoute } from './people';
import { buildStation } from './station';

export const routeColors = { uav: 0x0ea68d, usv: 0xe6841c, ugv: 0xd95626, dog: 0x5d5fe0 };
const inlandWater: Partial<Record<Site['id'], T.Vector3>> = {
  sample: new T.Vector3(.101, .165, .144),
  ecology: new T.Vector3(.136, .181, .119),
  energy: new T.Vector3(.058, .169, .147),
};

function buoys(points: Point[]) {
  const body = paint(0xeabd55, .44), poles = paint(0xe8efe8, .52), collar = paint(0x547783, .53);
  const beacon = new T.MeshStandardMaterial({ color: 0xffe294, emissive: 0xab6b11, emissiveIntensity: .26, roughness: .34 });
  return points.map(p => {
    const d = new Assembly();
    d.add(new T.CylinderGeometry(.49, .78, .49, 15), body, [0, .24, 0]);
    d.add(new T.CylinderGeometry(.78, .76, .081, 18), collar, [0, .12, 0]);
    d.pole(poles, .059, [0, .41, 0], [0, 1.77, 0]);
    for (const x of [-.29, .29]) d.pole(collar, .038, [x, .46, .24], [0, 1.31, 0]);
    d.add(new T.CylinderGeometry(.13, .136, .15, 12), beacon, [0, 1.76, 0]);
    d.add(new T.SphereGeometry(.057, 10, 6), poles, [0, 1.89, 0]);
    const mark = d.finish(false);
    mark.position.set(p.x, 0, p.z);
    return mark;
  });
}

function surveyBoundary() {
  const line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-X_LIMIT, .37, -Z_LIMIT),
    new T.Vector3(X_LIMIT, .37, -Z_LIMIT), new T.Vector3(X_LIMIT, .37, Z_LIMIT), new T.Vector3(-X_LIMIT, .37, Z_LIMIT),
    new T.Vector3(-X_LIMIT, .37, -Z_LIMIT)]), new T.LineDashedMaterial({ color: 0x286d7e, dashSize: 2.0, gapSize: 1.8, transparent: true, opacity: .57 }));
  line.computeLineDistances();
  return line;
}

export function buildWorld(scene: T.Scene, site: Site, fog: T.FogExp2, lightDirection: T.Vector3) {
  const world = new T.Group();
  scene.add(world);
  const loader = new T.TextureLoader();
  const surface = loader.load(asset('textures/water.webp'));
  const shore = loader.load(asset('textures/shore.webp'));
  shore.colorSpace = T.SRGBColorSpace;
  surface.wrapS = surface.wrapT = shore.wrapS = shore.wrapT = T.RepeatWrapping;
  surface.anisotropy = shore.anisotropy = 8;
  const field = site.id === 'airmail' ? { bounds: airmailBounds, distance: airmailShoreDistance } : undefined;
  const ocean = buildOcean(surface, [...site.islands, ...backgroundIslands(site)], fog, lightDirection, field, inlandWater[site.id]);
  let alive = true;
  let panorama: T.Texture | null = null;
  new HDRLoader().load(asset('textures/daylight.hdr'), texture => {
    if (!alive) { texture.dispose(); return; }
    panorama = texture;
    texture.mapping = T.EquirectangularReflectionMapping;
    scene.environment = texture;
    scene.environmentIntensity = .36;
    ocean.setSky(texture);
  }, undefined, () => {});
  const limits = surveyBoundary();
  const markers = site.id === 'energy' || site.id === 'recovery' ? buoys(site.anchors) : [];
  const walkerRoutes: WalkerRoute[] = [];
  let walkerSurface: (p: Point) => number = () => 2.15;
  let walkerDry: ((p: Point) => boolean) | undefined;
  if (site.id === 'airmail') {
    const h = site.home.uav;
    walkerSurface = airmailGround;
    walkerDry = p => airmailGround(p) > 0.35;
    // 4 postal depot attendants so all 4 airmail drones can load simultaneously with helpers
    walkerRoutes.push(
      { from: { x: h.x - 14, z: h.z + 8 }, to: { x: h.x - 6, z: h.z + 9 }, hat: 'cap' },
      { from: { x: h.x - 4, z: h.z + 9 }, to: { x: h.x + 4, z: h.z + 9 }, hat: 'straw' },
      { from: { x: h.x + 6, z: h.z + 8 }, to: { x: h.x + 14, z: h.z + 9 }, hat: 'cap' },
      { from: { x: h.x - 16, z: h.z + 18 }, to: { x: h.x + 6, z: h.z + 19 }, hat: 'straw' },
      { from: { x: h.x - 24, z: h.z + 29 }, to: { x: h.x - 12, z: h.z + 29 }, hat: 'none' },
    );
    // Island residents stationed near EVERY delivery helipad (fallback to pad rim if hillside is steep)
    site.anchors.forEach((pad, idx) => {
      const side = idx % 2 === 0 ? -1 : 1;
      const p1 = { x: pad.x + side * 5.2, z: pad.z - 2.2 };
      const p2 = { x: pad.x + side * 7.5, z: pad.z - 3.8 };
      if (airmailGround(p1) > 0.4 && airmailGround(p2) > 0.4) {
        walkerRoutes.push({ from: p1, to: p2, hat: idx % 2 === 0 ? 'straw' : 'none' });
      } else {
        walkerRoutes.push({
          from: { x: pad.x + side * 3.2, z: pad.z - 2.6 },
          to: { x: pad.x + side * 3.8, z: pad.z + 1.4 },
          hat: idx % 2 === 0 ? 'straw' : 'none',
        });
      }
    });
  } else if (site.id === 'freight') {
    const uh = site.home.usv;
    walkerSurface = p => (p.z > 0 ? 1.48 : p.z < -58 ? 2.14 : 0.96);
    // Strictly keep dockworkers on concrete wharves and berth piers (never step off into water!)
    walkerDry = p =>
      (p.x >= uh.x - 43 && p.x <= uh.x + 15 && p.z >= uh.z + 15.8 && p.z <= uh.z + 40) ||
      (p.z <= -59.5 && p.z >= -168 && Math.abs(p.x + 1) <= 126) ||
      site.anchors.some(berth => Math.abs(p.x - berth.x) <= 8.0 && Math.abs(p.z - (berth.z - 9)) <= 4.0);
    // West loading wharf dockworkers (assist USV cargo loading)
    walkerRoutes.push(
      { from: { x: uh.x - 24, z: uh.z + 19 }, to: { x: uh.x - 12, z: uh.z + 19 }, hat: 'cap' },
      { from: { x: uh.x - 10, z: uh.z + 19 }, to: { x: uh.x + 4, z: uh.z + 19 }, hat: 'cap' },
      { from: { x: -75, z: -69 }, to: { x: -35, z: -69 }, hat: 'cap' },
      { from: { x: 10, z: -69 }, to: { x: 58, z: -69 }, hat: 'cap' },
    );
    // Berth dockworkers on every freight delivery pier
    site.anchors.forEach((berth, idx) => {
      const bz = berth.z - 9;
      walkerRoutes.push({
        from: { x: berth.x - 5.5, z: bz + 1.8 },
        to: { x: berth.x + 5.5, z: bz + 1.8 },
        hat: idx % 2 === 0 ? 'cap' : 'none',
      });
    });
  } else {
    const built = site.islands.find(island => island.built);
    if (built) {
      const pad = campus(built);
      walkerSurface = () => pad.y + 0.14;
      walkerDry = p => Math.abs(p.x - pad.x) <= 13.5 * pad.scale && Math.abs(p.z - pad.z) <= 8.5 * pad.scale;
      walkerRoutes.push(
        { from: { x: pad.x - 9 * pad.scale, z: pad.z + 5.2 * pad.scale }, to: { x: pad.x + 6 * pad.scale, z: pad.z + 5.2 * pad.scale }, hat: 'cap' },
        { from: { x: pad.x - 11 * pad.scale, z: pad.z + 3.2 * pad.scale }, to: { x: pad.x - 11 * pad.scale, z: pad.z - 4 * pad.scale }, hat: 'none' },
      );
    }
  }
  const people = walkerRoutes.length ? buildWalkers(walkerRoutes, walkerSurface, 8800 + site.code.charCodeAt(0), walkerDry) : null;
  world.add(ocean.group, buildLand(site, shore), buildLocation(site), limits, ...markers);
  if (people) world.add(people.group);
  site.islands.filter(island => island.built).forEach(island => world.add(buildStation(island)));
  return { ocean, markers, limits, people, disposeTextures: () => {
    alive = false;
    ocean.dispose();
    [surface, shore, panorama].forEach(texture => texture?.dispose());
  } };
}
