import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { asset } from '../lib/assets';
import { airmailBounds, airmailShoreDistance } from '../../simulation/airmail';
import { X_LIMIT, Z_LIMIT } from '../../simulation/sites';
import type { Point, Site } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import { buildLand, backgroundIslands } from './land';
import { buildLocation } from './locations';
import { buildOcean } from './ocean';
import { buildStation } from './station';

export const routeColors = { uav: 0x076e66, usv: 0xb85e15, ugv: 0xa84c20, dog: 0x5155a0 };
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
  world.add(ocean.group, buildLand(site, shore), buildLocation(site), limits, ...markers);
  site.islands.filter(island => island.built).forEach(island => world.add(buildStation(island)));
  return { ocean, markers, limits, disposeTextures: () => {
    alive = false;
    ocean.dispose();
    [surface, shore, panorama].forEach(texture => texture?.dispose());
  } };
}
