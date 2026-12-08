import * as T from 'three';
import type { Vehicle } from '../../simulation/types';
import { Assembly, paint } from './geometry';

function wheel(radius: number, width: number, tractor: boolean) {
  const rubber = paint(0x252928, .88), treads = paint(0x313530, .9), alloy = paint(tractor ? 0xb8a36c : 0x9eaaa9, .52, .33);
  const dark = paint(0x3c4b4b, .63, .16), marker = paint(0xe89c3a, .45);
  const kit = new Assembly();
  const cylinder = (r: number, w: number) => new T.CylinderGeometry(r, r, w, 26).rotateZ(Math.PI / 2);
  kit.add(cylinder(radius * .955, width), rubber);
  for (const side of [-1, 1]) {
    kit.add(cylinder(radius * .60, .08), alloy, [side * width * .53, 0, 0]);
    kit.add(cylinder(radius * .27, .114), dark, [side * width * .59, 0, 0]);
    // Asymmetric spoke bar + rim index marker so wheel rotation is unmistakable up close
    kit.box(dark, [.06, radius * 1.04, .055], [side * width * .64, 0, 0]);
    kit.box(marker, [.07, .075, .06], [side * width * .66, radius * .44, 0]);
    for (let i = 0; i < 6; i++) {
      const a = i * Math.PI / 3;
      kit.box(alloy, [.08, .055, .055], [side * width * .67, Math.cos(a) * radius * .29, Math.sin(a) * radius * .29]);
    }
  }
  for (let i = 0; i < 22; i++) {
    const a = i * Math.PI * 2 / 22;
    kit.box(treads, [width * .94, radius * .10, radius * .125], [0, Math.cos(a) * radius * .955, Math.sin(a) * radius * .955],
      [a, 0, tractor ? .34 : .12]);
  }
  return kit.finish();
}

export function buildFieldRover(seeder: boolean) {
  const kit = new Assembly();
  const shell = new T.MeshPhysicalMaterial({ color: 0xe3e8df, roughness: .36, metalness: .12, clearcoat: .36, clearcoatRoughness: .22 });
  const coal = paint(0x263233, .50, .26), steel = paint(0x9aa9a3, .38, .54), pipe = paint(0xd96038, .40, .35);
  const lens = new T.MeshPhysicalMaterial({ color: 0x265a63, roughness: .14, metalness: .45, clearcoat: .75 });
  const hopper = paint(0xe8d597, .48, .08);
  const lamps = new T.MeshStandardMaterial({ color: 0xffe49e, emissive: 0xffb732, emissiveIntensity: 1.35 });
  const lidarGlow = new T.MeshStandardMaterial({ color: 0x45f0c0, emissive: 0x0ea87d, emissiveIntensity: 1.3 });
  const group = new T.Group(), axles: T.Group[] = [];

  kit.box(coal, [.87, .14, 1.81], [0, .34, 0], undefined, .045);
  kit.box(shell, [.91, .38, 1.58], [0, .57, .019], undefined, .10);
  kit.box(coal, [.85, .16, .26], [0, .43, .87], undefined, .04);
  kit.box(coal, [.75, .12, .05], [0, .62, .813], undefined, .015);
  kit.box(lens, [.32, .078, .045], [0, .636, .843], undefined, .018);
  kit.box(steel, [.78, .059, 1.12], [0, .758, -.17], undefined, .013);
  for (let i = 0; i < 8; i++) kit.box(coal, [.42, .016, .014], [0, .762, -.66 + i * .084]);
  for (const side of [-1, 1]) {
    const x = side * .422;
    kit.pole(pipe, .036, [x, .44, .73], [x, .83, .49], 12);
    kit.pole(pipe, .036, [x, .83, .49], [x, .84, -.67], 12);
    kit.pole(pipe, .036, [x, .84, -.67], [x, .45, -.83], 12);
    kit.pole(pipe, .026, [x, .36, -.69], [x, .36, .71], 10);
    kit.box(lamps, [.102, .062, .042], [side * .33, .587, .849], undefined, .018);
    for (let z = 0; z < 8; z++) kit.box(coal, [.018, .039, .032], [x + side * .043, .53, -.27 + z * .047], [0, .06, .20]);
  }
  kit.pole(steel, .032, [-.26, .724, .43], [-.26, 1.07, .43], 12);
  kit.add(new T.CylinderGeometry(.104, .112, .072, 22), coal, [-.26, 1.086, .43]);
  kit.add(new T.CylinderGeometry(.108, .108, .024, 22), lidarGlow, [-.26, 1.092, .43]);
  kit.add(new T.CylinderGeometry(.051, .059, .061, 17), lens, [.245, .836, .44]);
  kit.add(new T.CylinderGeometry(.042, .048, .082, 16), lamps, [.367, .90, -.50]);

  if (seeder) {
    kit.box(hopper, [.69, .40, .74], [0, .979, -.18], undefined, .115);
    kit.box(coal, [.66, .065, .67], [0, 1.191, -.19], undefined, .026);
    kit.box(hopper, [.28, .035, .31], [0, 1.234, -.22], undefined, .021);
    for (const x of [-.23, .23]) {
      kit.pole(steel, .031, [x, .87, -.45], [x, .45, -.90], 12);
      kit.add(new T.CylinderGeometry(.155, .155, .045, 24), steel, [x, .445, -.953]);
      for (let b = 0; b < 4; b++) kit.box(coal, [.105, .03, .023], [x, .48, -.953], [0, b * Math.PI / 4, 0]);
    }
  } else {
    kit.box(coal, [.82, .04, 1.085], [0, .839, -.14], undefined, .025);
    for (const x of [-.413, .413]) kit.pole(steel, .021, [x, .92, -.67], [x, .92, .37], 12);
    const spring = new T.CatmullRomCurve3(Array.from({ length: 72 }, (_, i) => {
      const angle = i / 71 * Math.PI * 12;
      return new T.Vector3(.362 + .034 * Math.sin(angle), .30 + i / 71 * .205, .535 + .034 * Math.cos(angle));
    }));
    const suspension = new T.TubeGeometry(spring, 68, .008, 7);
    kit.add(suspension, pipe);
    kit.add(suspension.clone(), pipe, [-.724, 0, 0]);
  }
  for (const side of [-1, 1]) for (const z of [-.59, .59]) {
    const mesh = wheel(.268, .165, false);
    mesh.position.set(side * .505, .268, z);
    group.add(mesh);
    axles.push(mesh);
  }
  group.add(kit.finish());
  group.userData.platform = 'ugv';
  let wheelAngle = 0;
  let lastX = NaN, lastZ = NaN, lastTime = NaN;
  return { group, rotors: [] as T.Group[], animate(v: Vehicle, time: number) {
    const dt = Number.isFinite(lastTime) && time > lastTime ? Math.min(0.1, time - lastTime) : 0;
    lastTime = time;
    // Integrate wheel spin smoothly every render frame from actual visual travel (fallback to v.speed * dt)
    let stepDist = 0;
    if (Number.isFinite(lastX)) {
      const dx = group.position.x - lastX, dz = group.position.z - lastZ;
      const moved = Math.hypot(dx, dz);
      if (moved < 5) stepDist = moved;
    }
    lastX = group.position.x;
    lastZ = group.position.z;
    const travel = stepDist > 0.0005 ? stepDist : (v.speed > 0.05 ? v.speed * dt : 0);
    wheelAngle += travel / .268;
    axles.forEach(mesh => { mesh.rotation.x = wheelAngle; });
  } };
}
