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

export function buildFieldRover(seeder: boolean) {
  const kit = new Assembly(), shell = paint(0xcad1c3, .50, .19);
  const coal = paint(0x313e3d, .57, .22), steel = paint(0x8b9b91, .51, .43), pipe = paint(0xbf5736, .48, .42);
  const lens = paint(0x477578, .26, .40), hopper = paint(0xe6d6a1, .57, .06);
  const lamps = new T.MeshStandardMaterial({ color: 0xffda89, emissive: 0xc59240, emissiveIntensity: .55 });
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
  kit.add(new T.CylinderGeometry(.094, .106, .053, 22), shell, [-.26, 1.081, .43]);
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
  return { group, rotors: [] as T.Group[], animate(v: Vehicle, time: number) {
    const spin = (v.distance || time * v.speed) / .268;
    axles.forEach(mesh => { mesh.rotation.x = spin; });
  } };
}
