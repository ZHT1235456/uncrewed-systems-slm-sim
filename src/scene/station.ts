import * as T from 'three';
import type { Island } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import { campus } from './land';

const rad = T.MathUtils.degToRad;

export function buildStation(island: Island) {
  const pad = campus(island);
  const concrete = paint(0xd6d4cc, .82), facade = new T.MeshPhysicalMaterial({ color: 0xf4f6f1, roughness: .42, metalness: .04, clearcoat: .22 });
  const frame = paint(0x3a525a, .42, .42);
  const glass = new T.MeshPhysicalMaterial({ color: 0x3b7688, emissive: 0x45585e, emissiveIntensity: .18, roughness: .10, metalness: .45, clearcoat: .85 });
  const panels = new T.MeshPhysicalMaterial({ color: 0x1a3e54, roughness: .16, metalness: .42, clearcoat: .65 });
  const brackets = paint(0xdce5e2, .36, .48);
  const timber = [paint(0xbda480, .83), paint(0xcbb38b, .85), paint(0xd2bb95, .86)];
  const safety = paint(0xe8a43a, .46), rubber = paint(0x333f40, .82);
  const beacon = new T.MeshStandardMaterial({ color: 0x45f0c0, emissive: 0x10c88a, emissiveIntensity: 1.4, roughness: .2 });
  const assembly = new Assembly();

  assembly.box(concrete, [29.6, .60, 18.5], [0, -.18, 0], undefined, .22);
  assembly.box(facade, [17.8, 4.1, 8.45], [-4.05, 2.25, -1.8], undefined, .12);
  assembly.box(frame, [18.2, .30, 8.92], [-4.05, 4.4, -1.8]);
  assembly.box(facade, [18.55, .22, 9.08], [-4.05, 4.66, -1.8], undefined, .12);
  assembly.box(facade, [8.75, 3.18, 7.9], [9.0, 1.82, -.18], undefined, .09);
  assembly.box(frame, [9.20, .24, 8.15], [9.05, 3.52, -.18]);
  assembly.box(facade, [9.2, .16, 8.3], [9.05, 3.70, -.18]);
  assembly.box(glass, [15.60, 2.32, .09], [-4.06, 2.57, 2.48]);
  assembly.box(glass, [.09, 2.30, 6.43], [-13.0, 2.56, -1.72]);
  assembly.box(glass, [6.95, 1.89, .09], [9.09, 2.04, 3.81]);
  assembly.box(frame, [2.6, 2.8, .18], [2.28, 1.58, 2.58]);
  assembly.box(glass, [2.21, 2.56, .19], [2.28, 1.65, 2.68]);
  for (let i = -12; i <= 4; i += 2) assembly.box(brackets, [.075, 2.5, .15], [i, 2.56, 2.61]);
  for (let i = 5.6; i <= 12.9; i += 1.6) assembly.box(brackets, [.072, 2.0, .14], [i, 2.03, 3.88]);
  assembly.box(brackets, [15.9, .08, .17], [-4.06, 2.22, 2.65]);
  assembly.box(facade, [8.05, .13, 2.6], [-.9, 3.76, 3.33]);
  for (const x of [-4.6, 2.8]) assembly.pole(brackets, .13, [x, 0, 4.45], [x, 3.75, 4.45]);

  for (let i = 0; i < 6; i++) {
    const x = -11.2 + i * 2.2;
    assembly.box(frame, [1.99, .13, 2.8], [x, 4.96, -2.1], [rad(-11), 0, 0], .06);
    for (let j = 0; j < 5; j++) assembly.box(panels, [1.85, .026, .51], [x, 5.035 - (j - 2) * .106, -3.17 + j * .54], [rad(-11), 0, 0]);
  }
  assembly.box(concrete, [2.35, .53, 1.8], [10.87, 3.93, -1.9], undefined, .11);
  for (let i = 0; i < 6; i++) assembly.box(frame, [.08, .027, 1.48], [10.1 + .25 * i, 4.21, -1.9]);
  assembly.pole(brackets, .10, [11.9, 3.75, -2.26], [11.9, 7.27, -2.26]);
  assembly.pole(brackets, .085, [10.83, 6.7, -2.26], [12.99, 6.7, -2.26]);
  assembly.add(new T.CylinderGeometry(.32, .32, .19, 14), facade, [11.9, 7.3, -2.26]);
  assembly.add(new T.SphereGeometry(.16, 12, 8), beacon, [11.9, 7.52, -2.26]);

  const pierZ = island.radius * .43 / pad.scale;
  const pierY = (1.10 - pad.y) / pad.scale;
  const startZ = 8.15;
  const endZ = pierZ - 2.6;
  const dz = endZ - startZ;
  if (dz > 0.5) {
    const slope = Math.atan2(-pierY, dz);
    assembly.box(frame, [4.2, .38, Math.hypot(dz, pierY)], [-5.8, pierY / 2 - .08, (startZ + endZ) / 2], [slope, 0, 0]);
    for (let j = 0; j <= 12; j++) {
      const t = j / 12;
      const y = pierY * t + .10;
      assembly.box(timber[j % 3], [4.0, .11, dz / 13], [-5.8, y, startZ + t * dz], [slope, 0, 0]);
      if (j % 3 === 0) for (const x of [-7.75, -3.85]) assembly.pole(brackets, .057, [x, y, startZ + t * dz], [x, y + 1.0, startZ + t * dz]);
    }
    for (const x of [-7.75, -3.85]) assembly.pole(brackets, .057, [x, 1.12, startZ], [x, pierY + 1.12, endZ]);
  }
  assembly.box(frame, [23.4, .65, 7.8], [-1, pierY - .29, pierZ]);
  for (let j = 0; j < 24; j++) assembly.box(timber[j % 3], [.96, .18, 7.73], [-12.23 + j * .976, pierY + .08, pierZ]);
  assembly.box(safety, [23.45, .087, .21], [-1, pierY + .19, pierZ + 3.76]);
  for (let i = -11; i <= 11; i += 4) {
    for (const z of [pierZ - 2.88, pierZ + 2.86]) {
      assembly.pole(frame, .29, [i, pierY - 3.3, z], [i, pierY + .16, z], 12);
      assembly.pole(rubber, .23, [i, pierY - .68, z + .46], [i, pierY + .44, z + .46]);
    }
    assembly.box(rubber, [.6, .21, .31], [i, pierY + .24, pierZ + 3.49], undefined, .08);
  }
  for (const x of [-10.32, 7.80]) {
    assembly.box(facade, [2.1, 1.12, 1.23], [x, pierY + .75, pierZ - 1.4], undefined, .12);
    assembly.box(glass, [1.54, .37, .08], [x, pierY + .96, pierZ - .746]);
    assembly.pole(safety, .15, [x + 1.52, pierY + .14, pierZ - 1.5], [x + 1.52, pierY + 1.2, pierZ - 1.5]);
  }
  const station = assembly.finish();
  station.position.set(pad.x, pad.y, pad.z);
  station.scale.setScalar(pad.scale);
  return station;
}
