import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const paint = (color: number, roughness = 0.61, metalness = 0.04) =>
  new T.MeshStandardMaterial({ color, roughness, metalness });

type XYZ = [number, number, number];
const zero: XYZ = [0, 0, 0];
const one: XYZ = [1, 1, 1];

export class Assembly {
  private readonly batches = new Map<T.Material, T.BufferGeometry[]>();
  private readonly transform = new T.Object3D();

  add(geometry: T.BufferGeometry, material: T.Material, offset: XYZ = zero, angles: XYZ = zero, scale: XYZ = one) {
    this.transform.position.set(...offset);
    this.transform.rotation.set(...angles);
    this.transform.scale.set(...scale);
    this.transform.updateMatrix();
    geometry.applyMatrix4(this.transform.matrix);
    const plain = geometry.index ? geometry.toNonIndexed() : geometry;
    if (plain !== geometry) geometry.dispose();
    const group = this.batches.get(material) ?? [];
    group.push(plain);
    this.batches.set(material, group);
  }

  box(material: T.Material, size: XYZ, at: XYZ, angles: XYZ = zero, bevel = 0) {
    const geometry = bevel > 0 ? new RoundedBoxGeometry(...size, 2, bevel) : new T.BoxGeometry(...size);
    this.add(geometry, material, at, angles);
  }

  pole(material: T.Material, radius: number, a: XYZ, b: XYZ, sides = 8) {
    const start = new T.Vector3(...a);
    const end = new T.Vector3(...b);
    const direction = end.clone().sub(start);
    const geometry = new T.CylinderGeometry(radius, radius, direction.length(), sides);
    const rotation = new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize());
    geometry.applyQuaternion(rotation);
    this.add(geometry, material, start.add(end).multiplyScalar(0.5).toArray());
  }

  finish(castShadow = true) {
    const group = new T.Group();
    for (const [material, list] of this.batches) {
      const geometry = list.length === 1 ? list[0] : mergeGeometries(list);
      if (list.length !== 1) list.forEach(item => item.dispose());
      const mesh = new T.Mesh(geometry, material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    this.batches.clear();
    return group;
  }
}
