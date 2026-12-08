import * as T from 'three';
import type { Vehicle } from '../../simulation/types';
import { Assembly, paint } from './geometry';

function wheel(radius: number, width: number, tractor: boolean) {
  const rubber = paint(0x252928, .88), treads = paint(0x313530, .9), alloy = paint(tractor ? 0xb8a36c : 0x9eaaa9, .52, .33);
  const dark = paint(0x3c4b4b, .63, .16);
  const kit = new Assembly();
  const cylinder = (r: number, w: number) => new T.CylinderGeometry(r, r, w, 26).rotateZ(Math.PI / 2);
  kit.add(cylinder(radius * .955, width), rubber);
  for (const side of [-1, 1]) {
    kit.add(cylinder(radius * .60, .08), alloy, [side * width * .53, 0, 0]);
    kit.add(cylinder(radius * .27, .114), dark, [side * width * .59, 0, 0]);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      kit.box(alloy, [.08, .07, .07], [side * width * .67, Math.cos(a) * radius * .29, Math.sin(a) * radius * .29]);
    }
  }
  for (let i = 0; i < 22; i++) {
    const a = i * Math.PI * 2 / 22;
    kit.box(treads, [width * .94, radius * .10, radius * .125], [0, Math.cos(a) * radius * .955, Math.sin(a) * radius * .955],
      [a, 0, tractor ? .34 : .12]);
  }
  return kit.finish();
}

function rover(tractor: boolean) {
  const kit = new Assembly();
  const shell = paint(tractor ? 0x678442 : 0xd1d7cf, .46, .14);
  const coal = paint(0x344347, .57, .2), metal = paint(0x8b9996, .42, .39);
  const glass = paint(0x3c535e, .24, .47), beacon = paint(0xeab34b, .49);
  const headlamp = new T.MeshStandardMaterial({ color: 0xe1ecdf, emissive: 0xc3d9df, emissiveIntensity: .32, roughness: .23 });
  const lamp = paint(0xb25443, .38, .12);
  const group = new T.Group(), wheels: { mesh: T.Group; radius: number }[] = [];
  if (tractor) {
    kit.box(coal, [2.5, .78, 4.7], [0, .93, .17], undefined, .23);
    kit.box(shell, [2.68, 1.06, 2.75], [0, 1.83, 1.04], undefined, .30);
    kit.box(coal, [2.09, .78, .09], [0, 1.77, 2.43]);
    for (let i = 0; i < 7; i++) kit.box(metal, [1.67, .042, .046], [0, 1.51 + i * .08, 2.49]);
    kit.box(shell, [2.22, .88, 1.86], [0, 2.03, -1.12], undefined, .23);
    kit.box(glass, [1.51, .29, 1.17], [0, 2.61, -.95], undefined, .13);
    kit.box(shell, [2.0, .21, 1.57], [0, 2.71, -.99], undefined, .082);
    kit.pole(metal, .12, [.63, 2.64, -1.36], [.63, 3.47, -1.36]);
    kit.add(new T.CylinderGeometry(.27, .27, .18, 16), coal, [.63, 3.52, -1.36]);
    kit.box(beacon, [.26, .26, .26], [-.7, 2.92, -1.25], undefined, .08);
    kit.box(coal, [.44, .34, 2.0], [0, .89, -2.52]);
    kit.box(beacon, [10.6, .25, .44], [0, .86, -3.78], undefined, .055);
    kit.box(shell, [6.8, .71, 1.15], [0, 1.27, -3.78], undefined, .16);
    for (const x of [-.31, .31]) {
      kit.pole(coal, .049, [x, 1.24, -2.03], [x, .75, -2.9]);
      kit.pole(coal, .049, [x, .75, -2.9], [x, 1.15, -3.35]);
      kit.box(metal, [.17, .16, .22], [x, 1.23, -2.08], undefined, .02);
    }
    for (let i = -6; i <= 6; i++) {
      const x = i * .79;
      kit.pole(metal, .055, [x, .87, -3.92], [x, .23, -4.42]);
      kit.add(new T.CylinderGeometry(.24, .24, .10, 12), coal, [x, .25, -4.42], [0, 0, Math.PI / 2]);
    }
    for (const side of [-1, 1]) {
      kit.box(shell, [.57, .24, 1.66], [side * 1.27, 2.24, -1.48], undefined, .08);
      kit.box(headlamp, [.54, .27, .09], [side * .83, 1.96, 2.51], undefined, .045);
      kit.box(lamp, [.27, .14, .10], [side * 1.29, 1.42, -2.28], undefined, .03);
    }
  } else {
    kit.box(coal, [2.19, .58, 4.76], [0, .76, 0], undefined, .16);
    kit.box(shell, [2.58, .79, 4.42], [0, 1.15, .17], undefined, .24);
    kit.box(glass, [1.86, .53, 1.06], [0, 1.74, 1.15], undefined, .18);
    kit.box(shell, [2.03, .16, 1.18], [0, 2.04, 1.12], undefined, .065);
    kit.box(coal, [2.16, .13, 1.87], [0, 1.59, -1.14], undefined, .075);
    kit.box(metal, [2.44, .17, .30], [0, .86, 2.45], undefined, .04);
    for (const side of [-1, 1]) {
      kit.box(headlamp, [.47, .22, .12], [side * .84, 1.27, 2.40], undefined, .040);
      kit.box(lamp, [.34, .20, .07], [side * .95, 1.26, -2.10], undefined, .04);
      kit.pole(metal, .038, [side * 1.12, 1.72, -.48], [side * 1.12, 1.72, -1.95]);
      for (const dz of [-.47, -1.91]) kit.pole(metal, .052, [side * 1.12, 1.56, dz], [side * 1.12, 1.72, dz]);
    }
    kit.pole(metal, .082, [.29, 1.97, 1.0], [.29, 2.54, 1.0]);
    kit.add(new T.CylinderGeometry(.27, .29, .22, 19), coal, [.29, 2.66, 1.0]);
    kit.box(metal, [.62, .42, .19], [0, 1.83, 1.74], undefined, .06);
  }
  for (const side of [-1, 1]) for (const z of (tractor ? [-1.52, 1.72] : [-1.64, -.23, 1.65])) {
    const radius = tractor ? z < 0 ? 1.13 : .77 : .62;
    const width = tractor && z < 0 ? .69 : .44;
    const mesh = wheel(radius, width, tractor);
    mesh.position.set(side * (tractor && z < 0 ? 1.53 : 1.21), radius, z);
    group.add(mesh);
    wheels.push({ mesh, radius });
  }
  group.add(kit.finish());
  const animate = (v: Vehicle, time: number) => {
    const traveled = v.distance || time * v.speed;
    wheels.forEach(({ mesh, radius }) => { mesh.rotation.x = traveled / radius; });
  };
  return { group, rotors: [], animate };
}

function quadruped() {
  const coat = paint(0xc2a45b, .56, .18), frame = paint(0x30393b, .55, .22);
  const joints = paint(0x8c9b96, .42, .40), toes = paint(0x24282a, .84), lenses = paint(0x537c87, .30, .47);
  const body = new Assembly();
  body.box(coat, [.46, .29, 1.15], [0, .78, 0], undefined, .095);
  body.box(frame, [.39, .14, 1.10], [0, .64, -.012], undefined, .06);
  body.box(frame, [.34, .22, .19], [0, .82, .594], undefined, .044);
  body.box(lenses, [.18, .087, .04], [0, .849, .704], undefined, .018);
  body.box(joints, [.22, .14, .20], [0, 1.01, .19], undefined, .035);
  body.add(new T.CylinderGeometry(.115, .12, .13, 14), lenses, [0, 1.11, .19]);
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    body.box(frame, [.026, .135, .032], [side * .23, .79, -.20 + i * .068], [side * .21, 0, 0]);
  }
  const group = body.finish();
  const legs: { hip: T.Group; lower: T.Group; side: number; front: number }[] = [];
  for (const side of [-1, 1]) for (const front of [-1, 1]) {
    const shoulder = new Assembly(), shin = new Assembly();
    const hip = new T.Group(), lower = new T.Group();
    hip.position.set(side * .243, .671, front * .40);
    shoulder.add(new T.CylinderGeometry(.078, .078, .16, 14).rotateZ(Math.PI / 2), joints, [0, 0, 0]);
    shoulder.pole(coat, .047, [side * .035, -.023, 0], [side * .053, -.31, .018]);
    shoulder.pole(frame, .021, [side * .074, -.039, -.030], [side * .073, -.28, -.02]);
    lower.position.set(side * .053, -.302, .019);
    shin.add(new T.CylinderGeometry(.058, .058, .099, 14).rotateZ(Math.PI / 2), joints);
    shin.pole(frame, .035, [0, -.02, 0], [0, -.31, .019]);
    shin.box(toes, [.105, .068, .142], [0, -.328, .026], undefined, .025);
    lower.add(shin.finish());
    hip.add(shoulder.finish(), lower);
    group.add(hip);
    legs.push({ hip, lower, side, front });
  }
  const animate = (v: Vehicle, time: number) => {
    for (const { hip, lower, side, front } of legs) {
      const phase = (v.speed > .07 ? time * 9 : 0) + (side !== front ? Math.PI : 0);
      const stride = v.speed > .07 ? Math.min(.62, .19 + v.speed * .15) : 0;
      hip.rotation.x = -.14 + Math.sin(phase) * stride;
      lower.rotation.x = .29 + Math.max(0, Math.cos(phase)) * stride * .80;
    }
  };
  return { group, rotors: [], animate };
}

export function buildGroundVehicle(kind: 'ugv' | 'dog', farm: boolean): {
  group: T.Group; rotors: T.Group[]; animate: (vehicle: Vehicle, time: number) => void;
} {
  const craft = kind === 'dog' ? quadruped() : rover(farm);
  craft.group.userData.platform = kind;
  return craft;
}
