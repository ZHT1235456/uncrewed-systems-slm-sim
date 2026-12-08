import * as T from 'three';
import type { WaterPlatform } from '../../simulation/types';
import { Assembly, paint } from './geometry';

function hull() {
  const profiles = [
    [-2.00, .17, .22, .56], [-1.75, .405, .10, .67], [-1.05, .47, -.11, .72], [-.10, .475, -.17, .75],
    [.92, .445, -.09, .79], [1.63, .347, .04, .83], [2.19, .216, .23, .88], [2.56, .071, .47, .94], [2.67, .026, .57, .95],
  ];
  const points = [], uv = [], indices = [];
  for (const [i, [z, width, keel, deck]] of profiles.entries()) {
    const profile = [[0, keel], [width * .59, keel + .095], [width * .93, keel * .58 + deck * .42],
      [width, deck - .13], [width * .93, deck], [-width * .93, deck], [-width, deck - .13],
      [-width * .93, keel * .58 + deck * .42], [-width * .59, keel + .095]];
    for (const [j, [x, y]] of profile.entries()) {
      points.push(x, y, z);
      uv.push(j / profile.length, i / (profiles.length - 1));
      if (i === 0) continue;
      const a = (i - 1) * profile.length + j, b = (i - 1) * profile.length + (j + 1) % profile.length;
      indices.push(a, b, a + profile.length, b, b + profile.length, a + profile.length);
    }
  }
  const ring = 9;
  for (let i = 1; i < ring - 1; i++) {
    const tail = (profiles.length - 1) * ring;
    indices.push(0, i + 1, i, tail, tail + i, tail + i + 1);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function hexShell(radius: number, depth: number, squish: number) {
  const shape = new T.Shape();
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + Math.PI / 6;
    const x = Math.cos(a) * radius * squish, y = Math.sin(a) * radius;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  const geometry = new T.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSize: .13, bevelThickness: .10,
    bevelSegments: 3, steps: 1, curveSegments: 6 });
  geometry.rotateX(-Math.PI / 2);
  return geometry;
}

function propeller() {
  const shape = new T.Shape();
  shape.moveTo(.09, .021);
  shape.bezierCurveTo(.21, .19, .41, .19, .73, .107);
  shape.bezierCurveTo(.79, .092, .80, .041, .72, .011);
  shape.bezierCurveTo(.50, -.033, .26, -.12, .09, -.039);
  shape.closePath();
  return new T.ShapeGeometry(shape, 10).rotateX(-Math.PI / 2);
}

export function buildVehicle(kind: WaterPlatform, freighter = false) {
  const group = new T.Group();
  group.userData.platform = kind;
  const hullEnamel = new T.MeshPhysicalMaterial({ color: 0xf4f6f2, roughness: .36, metalness: .06, clearcoat: .28, clearcoatRoughness: .25, side: T.DoubleSide });
  const carbon = paint(0x34444b, .47, .35), metal = paint(0xb1bfc0, .29, .47);
  const amber = paint(0xe6aa51, .48), green = paint(0x14998f, .41);
  const window = paint(0x456d81, .19, .32), rubber = paint(0x202c32, .72);
  const body = new Assembly();
  const rotors: T.Group[] = [];

  if (kind === 'uav') {
    body.add(hexShell(.81, .25, 1.07), hullEnamel, [0, .12, 0]);
    body.add(hexShell(.73, .11, 1.10), carbon, [0, -.10, 0]);
    body.box(metal, [1.29, .072, .76], [0, .446, -.019], undefined, .036);
    body.box(carbon, [.92, .043, .47], [0, .49, .01], undefined, .035);
    for (let i = -3; i <= 3; i++) body.box(hullEnamel, [.066, .027, .41], [i * .109, .516, .01]);
    const yawPivot = new T.Group();
    for (let i = 0; i < 6; i++) {
      const a = Math.PI / 6 + i * Math.PI / 3;
      const c = Math.cos(a), s = Math.sin(a);
      body.pole(carbon, .083, [.49 * s, .06, .49 * c], [2.00 * s, .11, 2.00 * c], 11);
      body.box(green, [.25, .16, .32], [1.69 * s, .13, 1.69 * c], [0, a, 0], .06);
      body.box(metal, [.23, .11, .30], [.85 * s, .12, .85 * c], [0, a, 0], .06);
      body.add(new T.CylinderGeometry(.213, .178, .28, 16), carbon, [2.05 * s, .22, 2.05 * c]);
      body.add(new T.CylinderGeometry(.216, .215, .048, 16), i % 2 ? metal : amber, [2.05 * s, .333, 2.05 * c]);
      const blades = new Assembly();
      blades.add(propeller(), rubber);
      blades.add(propeller(), rubber, [0, .012, 0], [0, Math.PI, 0]);
      blades.add(new T.CylinderGeometry(.097, .098, .073, 14), metal, [0, 0, 0]);
      rubber.side = T.DoubleSide;
      const rotor = blades.finish();
      rotor.position.set(2.05 * s, .4, 2.05 * c);
      rotors.push(rotor);
      yawPivot.add(rotor);
      body.add(new T.SphereGeometry(.062, 8, 6), i < 3 ? green : amber, [2.075 * s, .133, 2.13 * c]);
    }
    body.add(new T.CylinderGeometry(.18, .17, .24, 14), metal, [0, -.25, .31]);
    body.box(carbon, [.46, .25, .42], [0, -.459, .33], undefined, .08);
    body.add(new T.CylinderGeometry(.145, .157, .13, 18), window, [0, -.467, .57], [Math.PI / 2, 0, 0]);
    body.add(new T.CylinderGeometry(.106, .106, .02, 18), paint(0x163d53, .11, .52), [0, -.467, .64], [Math.PI / 2, 0, 0]);
    for (const x of [-.62, .62]) {
      for (const z of [-.43, .43]) body.pole(carbon, .053, [x * .82, -.06, z], [x * 1.13, -.62, z * 1.31]);
      body.pole(rubber, .065, [x * 1.13, -.62, -.73], [x * 1.13, -.62, .81], 11);
    }
    group.add(yawPivot);
    group.scale.setScalar(1.40);
  } else if (freighter) {
    body.add(hull(), paint(0x58666d, .58, .18), [0, 0, 0], [0, 0, 0], [2.76, .95, 1.23]);
    body.box(carbon, [2.67, .35, 4.56], [0, .54, 0], undefined, .16);
    body.box(metal, [2.4, .12, 3.82], [0, .79, -.20], undefined, .06);
    body.box(hullEnamel, [1.46, .65, .91], [0, 1.09, 1.38], undefined, .11);
    body.box(window, [1.17, .32, .071], [0, 1.17, 1.86], undefined, .05);
    body.pole(metal, .045, [.04, 1.39, 1.39], [.04, 2.02, 1.39]);
    for (const x of [-1.16, 1.16]) {
      body.box(amber, [.15, .18, 3.4], [x, .91, -.34], undefined, .038);
      for (const z of [-1.84, 1.2]) body.box(rubber, [.28, .35, .4], [x, .53, z], undefined, .052);
    }
    group.scale.setScalar(1.34);
  } else {
    for (const x of [-.91, .91]) {
      body.add(hull(), hullEnamel, [x, 0, 0]);
      body.box(green, [.87, .097, 2.83], [x, .71, .118], undefined, .045);
      body.box(rubber, [.67, .14, .34], [x, .37, -1.87], undefined, .07);
      body.box(metal, [.61, .10, .37], [x, .767, 1.41], undefined, .045);
      body.box(hullEnamel, [.18, .11, .24], [x, .80, 1.84], undefined, .04);
      for (const z of [-1.45, -.49, .72, 1.41]) body.pole(metal, .027, [x + Math.sign(x) * .30, .73, z], [x + Math.sign(x) * .30, 1.1, z]);
      body.pole(metal, .024, [x + Math.sign(x) * .30, 1.10, -1.45], [x + Math.sign(x) * .30, 1.1, 1.41], 7);
    }
    body.box(carbon, [2.28, .21, 2.71], [0, .684, -.13], undefined, .075);
    body.box(metal, [2.19, .099, 2.61], [0, .817, -.13], undefined, .045);
    body.box(hullEnamel, [1.14, .48, 1.47], [0, 1.103, -.16], undefined, .12);
    body.box(window, [1.01, .375, .11], [0, 1.208, .565], [-.32, 0, 0], .037);
    body.box(window, [.09, .267, .91], [.556, 1.199, .013], undefined, .033);
    body.box(window, [.09, .267, .91], [-.556, 1.199, .013], undefined, .033);
    body.box(hullEnamel, [1.21, .10, 1.32], [0, 1.367, -.192], undefined, .04);
    body.box(amber, [.32, .23, .41], [-.38, .968, .83], undefined, .043);
    body.box(hullEnamel, [.33, .19, .42], [.37, .971, .84], undefined, .08);
    body.pole(metal, .062, [.04, 1.24, -.49], [.04, 2.30, -.49]);
    body.add(new T.CylinderGeometry(.19, .17, .10, 16), hullEnamel, [.04, 2.34, -.49]);
    body.pole(carbon, .034, [-.34, 1.32, -.41], [-.34, 2.00, -.41]);
    body.add(new T.CylinderGeometry(.084, .083, .11, 10), amber, [-.34, 1.97, -.41]);
    for (let i = -4; i <= 4; i++) body.box(carbon, [.09, .025, .45], [.18 * i, .895, -1.12], undefined, .008);
    group.scale.setScalar(1.58);
  }
  group.add(body.finish());
  return { group, rotors };
}
