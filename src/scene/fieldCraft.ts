import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { Point, Vehicle } from '../../simulation/types';
import { asset } from '../lib/assets';
import { Assembly, paint } from './geometry';

type Model = { group: T.Group; rotors: T.Group[]; animate?: (vehicle: Vehicle, time: number) => void };
const clamp = T.MathUtils.clamp;

export function buildAgriculturalAircraft(sprayer: boolean): Model {
  const kit = new Assembly(), carbon = paint(0x253030, .48, .28);
  const shell = new T.MeshPhysicalMaterial({ color: 0xe6ece2, roughness: .32, metalness: .10, clearcoat: .42, clearcoatRoughness: .2 });
  const black = paint(0x1b2426, .52, .12), alloy = paint(0x94a8a2, .30, .62), accent = paint(sprayer ? 0x22b07d : 0xf0b43b, .38, .12);
  const lens = new T.MeshPhysicalMaterial({ color: 0x265866, roughness: .12, metalness: .45, clearcoat: .8 });
  const light = new T.MeshStandardMaterial({ color: 0xffd166, emissive: 0xff9f1c, emissiveIntensity: 1.35 });
  const statusRing = new T.MeshStandardMaterial({ color: 0x45f0c0, emissive: 0x10b981, emissiveIntensity: 1.25 });
  const group = new T.Group(), rotors: T.Group[] = [];
  const sprayFans: T.Mesh[] = [];

  kit.box(carbon, [.77, .28, 1.54], [0, .02, -.08], undefined, .09);
  kit.box(shell, [.78, .33, 1.36], [0, .22, .02], undefined, .147);
  kit.box(carbon, [.49, .16, .71], [0, .42, -.02], undefined, .045);
  kit.add(new T.CylinderGeometry(.11, .13, .08, 18), shell, [0, .54, -.10]);
  kit.add(new T.CylinderGeometry(.116, .116, .022, 18), statusRing, [0, .54, -.10]);
  kit.box(accent, [.27, .039, .24], [0, .51, .16], undefined, .012);
  kit.box(black, [.62, .13, .07], [0, .18, .684], undefined, .038);
  kit.box(lens, [.25, .089, .042], [0, .18, .728], undefined, .021);
  for (const x of [-.265, .265]) {
    kit.add(new T.CylinderGeometry(.055, .055, .038, 18), lens, [x, .188, .731], [Math.PI / 2, 0, 0]);
    kit.box(light, [.045, .04, .115], [x * 1.44, .27, -.48], undefined, .012);
  }
  for (const side of [-1, 1]) {
    const x = side * .53;
    kit.pole(carbon, .035, [side * .28, -.09, .38], [x, -.62, .56], 12);
    kit.pole(carbon, .035, [side * .28, -.09, -.54], [x, -.62, -.64], 12);
    kit.pole(black, .043, [x, -.62, -.82], [x, -.62, .72], 14);
    for (let i = 0; i < 6; i++) kit.box(alloy, [.022, .017, .048], [side * .366, .246, -.35 + i * .082]);
  }

  if (sprayer) {
    kit.box(paint(0xe0e3cd, .52, .02), [.67, .55, .93], [0, -.24, -.04], undefined, .17);
    kit.box(alloy, [.41, .17, .21], [0, -.12, -.66], undefined, .035);
    kit.add(new T.CylinderGeometry(.116, .116, .057, 26), accent, [.12, .08, -.55]);
    for (const x of [-1, 1]) {
      kit.pole(carbon, .022, [x * .35, -.08, -.36], [x * 1.08, -.26, -.63], 10);
      kit.pole(alloy, .012, [x * .43, -.122, -.36], [x * 1.14, -.34, -.68], 8);
      kit.add(new T.CylinderGeometry(.061, .105, .057, 18), alloy, [x * 1.13, -.355, -.68]);
      const fan = new T.Mesh(new T.ConeGeometry(1.36, 2.45, 28, 1, true),
        new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide,
          uniforms: { time: { value: 0 } },
          vertexShader: `varying vec2 coords; varying float face;
            void main() {
              coords = uv;
              vec4 p = modelViewMatrix * vec4(position,1.);
              face = abs(dot(normalize(normalMatrix * normal), normalize(p.xyz)));
              gl_Position = projectionMatrix * p;
            }`,
          fragmentShader: `uniform float time; varying vec2 coords; varying float face;
            void main() {
              float thread = sin(coords.x * 96. + coords.y * 64. - time * 8.) * .25 + .75;
              float blend = smoothstep(.02,.39,coords.y) * (1. - smoothstep(.52,1.,coords.y));
              gl_FragColor = vec4(.82,.93,.81, blend * smoothstep(.0,.57,face) * thread * .24);
              #include <colorspace_fragment>
            }`,
        }));
      fan.position.set(x * 1.13, -1.60, -.68);
      fan.rotation.z = x * .15;
      fan.visible = false;
      group.add(fan);
      sprayFans.push(fan);
    }
  } else {
    kit.box(carbon, [.62, .28, .62], [0, -.19, -.07], undefined, .086);
    kit.add(new T.CylinderGeometry(.143, .143, .48, 24), alloy, [0, -.335, 0], [0, 0, Math.PI / 2]);
    kit.add(new T.CylinderGeometry(.162, .162, .20, 25), black, [0, -.447, .024]);
    kit.box(light, [.26, .05, .072], [0, -.266, .278], undefined, .014);
  }

  const blurParts: T.Mesh[] = [];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * 1.24, z = sz * 1.05;
    kit.pole(carbon, .067, [sx * .32, .205, sz * .46], [x, .25, z], 14);
    kit.pole(alloy, .044, [sx * .41, .198, sz * .48], [sx * .6, .214, sz * .59], 16);
    kit.box(shell, [.28, .09, .24], [x, .296, z], undefined, .034);
    kit.add(new T.CylinderGeometry(.123, .128, .31, 26), alloy, [x, .25, z]);
    for (let layer = 0; layer < 2; layer++) {
      const rotor = new Assembly(), holder = new T.Group();
      const height = layer ? .44 : .064;
      rotor.add(new T.CylinderGeometry(.077, .10, .065, 18), black);
      for (const sign of [-1, 1]) {
        rotor.box(carbon, [.76, .022, .104], [sign * .405, 0, 0], [sign * .075, sign * .14, 0], .010);
        rotor.box(accent, [.095, .024, .085], [sign * .752, 0, -sign * .049], [sign * .075, sign * .14, 0], .008);
      }
      const blur = new T.Mesh(new T.RingGeometry(.31, .8, 48).rotateX(-Math.PI / 2),
        new T.MeshBasicMaterial({ color: 0x8aa89f, opacity: .19, transparent: true, depthWrite: false, side: T.DoubleSide }));
      holder.position.set(x, height, z);
      holder.add(rotor.finish(), blur);
      group.add(holder);
      rotors.push(holder);
      blurParts.push(blur);
    }
  }
  group.add(kit.finish());
  group.scale.setScalar(0.62);
  group.userData.platform = 'uav';
  return { group, rotors, animate(vehicle, time) {
    const live = vehicle.phase !== 'complete' && vehicle.phase !== 'abort' && (vehicle.speed > 0.05 || vehicle.phase !== 'wait');
    blurParts.forEach(mesh => { mesh.visible = live; });
    sprayFans.forEach(mesh => {
      mesh.visible = Boolean(vehicle.spraying);
      (mesh.material as T.ShaderMaterial).uniforms.time.value = time;
    });
  } };
}

export function loadB2() {
  return new GLTFLoader().loadAsync(asset('robots/b2.glb')).then(({ scene }) => {
    scene.traverse(part => {
      if (part instanceof T.Mesh) part.castShadow = true;
    });
    return scene;
  });
}

export function buildFieldDog(surface: (point: Point) => number) {
  const group = new T.Group(), body = new T.Group();
  body.quaternion.setFromRotationMatrix(new T.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1));
  group.add(body);
  group.userData.platform = 'dog';
  let joints: { hip: T.Object3D; thigh: T.Object3D; calf: T.Object3D; left: number; fore: number; offset: number }[] = [];
  const foot = new T.Vector3();

  function attach(asset: T.Group) {
    const clone = asset.clone();
    const parts = ['FL', 'FR', 'RL', 'RR'].map((name, i) => ({
      hip: clone.getObjectByName(`${name}_hip`)!, thigh: clone.getObjectByName(`${name}_thigh`)!,
      calf: clone.getObjectByName(`${name}_calf`)!, left: i % 2 ? -1 : 1, fore: i < 2 ? 1 : -1,
      offset: [0, .5, .75, .25][i],
    }));
    if (parts.some(part => !part.hip || !part.thigh || !part.calf)) return;
    const accessories = new Assembly();
    const black = paint(0x252d2b, .81), lens = paint(0x527575, .31, .48);
    const status = new T.MeshStandardMaterial({ color: 0xbac97e, emissive: 0x77983f, emissiveIntensity: .45 });
    accessories.box(black, [.063, .12, .055], [.407, 0, .051,], undefined, .018);
    accessories.box(lens, [.021, .072, .027], [.446, 0, .059], undefined, .009);
    accessories.box(status, [.09, .028, .013], [-.287, .137, .089], undefined, .005);
    accessories.box(status, [.09, .028, .013], [-.287, -.137, .089], undefined, .005);
    body.add(clone, accessories.finish());
    joints = parts;
  }

  const animate = (v: Vehicle, time: number) => {
    const walking = v.speed > .06;
    const pace = walking ? Math.min(.39, v.speed * .19) : 0;
    const yaw = group.rotation.y;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    body.position.y = .56 + (walking ? .013 * Math.cos(time * 10.2) : 0) -
      (v.phase === 'load' || v.phase === 'deliver' ? .10 : 0);
    for (const j of joints) {
      const phase = (walking ? time * 1.65 + j.offset : 0) % 1;
      const duty = .77, swing = clamp((phase - duty) / (1 - duty), 0, 1);
      const forward = pace * (phase < duty ? .5 - phase / duty : -.5 + swing * swing * (3 - 2 * swing));
      const x = j.left * .195, z = j.fore * .3285 + forward;
      foot.set(group.position.x + x * cos + z * sin, 0, group.position.z + z * cos - x * sin);
      const lift = Math.sin(swing * Math.PI) * (walking ? .17 : 0);
      const y = clamp(group.position.y + body.position.y + z * Math.sin(-group.rotation.x) - x * Math.sin(group.rotation.z) -
        surface(foot) - .032 - lift, .32, .645);
      const knee = -Math.acos(clamp((forward * forward + y * y - .245) / .245, -.97, .95));
      j.hip.rotation.x = -.08 * j.left;
      j.thigh.rotation.y = Math.atan2(-forward, y) - Math.atan2(Math.sin(knee), 1 + Math.cos(knee));
      j.calf.rotation.y = knee;
    }
  };
  return { group, rotors: [] as T.Group[], animate, attach };
}
