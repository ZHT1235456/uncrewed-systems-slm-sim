import * as T from 'three';
import { seeded } from '../../simulation/sites';
import type { Point, Snapshot } from '../../simulation/types';
import { Assembly, paint } from './geometry';

export interface WalkerRoute {
  from: Point;
  to: Point;
  speed?: number;
  hat?: 'straw' | 'cap' | 'none';
}

interface ArmRig {
  upper: T.Group;
  forearm: T.Group;
}

interface Walker {
  root: T.Group;
  upperBody: T.Group;
  head: T.Group;
  leftLeg: T.Group;
  rightLeg: T.Group;
  leftArm: ArmRig;
  rightArm: ArmRig;
  heldParcel: T.Group;
  tieLine: T.Line<T.BufferGeometry, T.LineBasicMaterial>;
  from: Point;
  to: Point;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  phase: number;
  length: number;
  lastStepX: number;
  lastStepZ: number;
  stepCount: number;
  lastTime: number;
  carryUntil: number;
}

interface Footprint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  born: number;
}

const shirtPalette = [0x3d6787, 0xb86646, 0x4e7a5a, 0xd4a456, 0x73638a, 0xdcd7c8, 0x3b5263, 0x9c5548];
const pantPalette = [0x2f3b44, 0x3d4742, 0x4b4239, 0x344454];
const skinPalette = [0xe4b996, 0xdba983, 0xd49f78];

function makeHeldParcel() {
  const kit = new Assembly();
  const boxMat = paint(0xc9965c, .76);
  const strapMat = paint(0x5a463a, .82);
  const tagMat = paint(0xf2ece0, .86);
  kit.box(boxMat, [.42, .28, .32], [0, 0, 0], undefined, .025);
  for (const x of [-.14, .14]) kit.box(strapMat, [.032, .295, .335], [x, 0, 0]);
  kit.box(tagMat, [.14, .012, .10], [.03, .145, .04]);
  return kit.finish();
}

function buildVillager(seed: number, hat: 'straw' | 'cap' | 'none') {
  const rand = seeded(seed);
  const shirt = paint(shirtPalette[Math.floor(rand() * shirtPalette.length)], .82);
  const pants = paint(pantPalette[Math.floor(rand() * pantPalette.length)], .88);
  const skin = paint(skinPalette[Math.floor(rand() * skinPalette.length)], .76);
  const hair = paint(0x282420, .86);
  const shoe = paint(0x2b2926, .84);
  const straw = paint(0xd9b86c, .88);
  const capMat = paint(0x2e4c5e, .78);

  const root = new T.Group();

  // Pelvis base
  const pelvis = new Assembly();
  pelvis.box(pants, [.32, .18, .20], [0, .84, 0], undefined, .04);
  root.add(pelvis.finish());

  // Articulated upper body pivoting at waist (y = 0.88) for natural lean/crouch
  const upperBody = new T.Group();
  upperBody.position.set(0, .88, 0);
  const torso = new Assembly();
  torso.box(shirt, [.36, .48, .22], [0, .28, 0], undefined, .06);
  torso.add(new T.CylinderGeometry(.055, .06, .10, 10), skin, [0, .54, 0]);
  upperBody.add(torso.finish());

  // Articulated head pivoting at neck
  const head = new T.Group();
  head.position.set(0, .60, 0);
  const headKit = new Assembly();
  headKit.add(new T.SphereGeometry(.125, 14, 10), skin, [0, .08, .01]);
  headKit.add(new T.SphereGeometry(.13, 12, 8, 0, Math.PI * 2, 0, Math.PI * .58), hair, [0, .09, -.01]);
  if (hat === 'straw') {
    headKit.add(new T.ConeGeometry(.29, .13, 16), straw, [0, .19, 0]);
    headKit.add(new T.CylinderGeometry(.12, .14, .05, 12), straw, [0, .16, 0]);
  } else if (hat === 'cap') {
    headKit.add(new T.SphereGeometry(.135, 12, 8, 0, Math.PI * 2, 0, Math.PI * .5), capMat, [0, .11, .01]);
    headKit.box(capMat, [.18, .025, .14], [0, .13, .11], [.12, 0, 0], .01);
  }
  head.add(headKit.finish());
  upperBody.add(head);

  // Two-segment articulated arms (upper arm + elbow forearm) so arms bend naturally instead of sticking out stiffly
  function makeArm(side: -1 | 1): ArmRig {
    const upper = new T.Group();
    upper.position.set(side * .235, .47, 0);
    const upperKit = new Assembly();
    upperKit.box(shirt, [.095, .25, .095], [0, -.12, 0], undefined, .03);
    upper.add(upperKit.finish());

    const forearm = new T.Group();
    forearm.position.set(0, -.24, 0);
    const foreKit = new Assembly();
    foreKit.box(shirt, [.082, .19, .082], [0, -.09, 0], undefined, .026);
    foreKit.box(skin, [.075, .095, .075], [0, -.22, .01], undefined, .024);
    forearm.add(foreKit.finish());
    upper.add(forearm);
    return { upper, forearm };
  }

  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  upperBody.add(leftArm.upper, rightArm.upper);

  // Held parcel box cradled in front of chest/arms during handoff & carry
  const heldParcel = makeHeldParcel();
  heldParcel.position.set(0, .20, .30);
  heldParcel.visible = false;
  upperBody.add(heldParcel);

  root.add(upperBody);

  function makeLeg(side: -1 | 1) {
    const pivot = new T.Group();
    pivot.position.set(side * .095, .82, 0);
    const kit = new Assembly();
    kit.box(pants, [.125, .74, .125], [0, -.37, 0], undefined, .04);
    kit.box(shoe, [.132, .09, .21], [0, -.775, .036], undefined, .03);
    pivot.add(kit.finish());
    return pivot;
  }

  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  root.add(leftLeg, rightLeg);

  // Dynamic orange lashing strap line shown while tying/unhooking parcel on drone
  const tieGeo = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
  const tieLine = new T.Line(tieGeo, new T.LineBasicMaterial({ color: 0xe68a2e }));
  tieLine.frustumCulled = false;
  tieLine.visible = false;

  const scale = 0.94 + rand() * 0.12;
  root.scale.setScalar(scale);
  return { root, upperBody, head, leftLeg, rightLeg, leftArm, rightArm, heldParcel, tieLine };
}

interface HandoffSpot {
  x: number;
  y: number;
  z: number;
  kind: 'load' | 'deliver';
  active: boolean;
  standoff: number;
  isUav: boolean;
}

export function buildWalkers(
  routes: WalkerRoute[],
  surface: (point: Point) => number,
  seedBase = 7102,
  canWalk?: (point: Point) => boolean,
) {
  const group = new T.Group();
  const walkers: Walker[] = [];
  const rand = seeded(seedBase);

  routes.forEach((route, i) => {
    const length = Math.hypot(route.to.x - route.from.x, route.to.z - route.from.z);
    if (length < 2) return;
    const hat = route.hat ?? (i % 3 === 0 ? 'straw' : i % 3 === 1 ? 'cap' : 'none');
    const person = buildVillager(seedBase + i * 97, hat);
    group.add(person.root, person.tieLine);
    walkers.push({
      ...person,
      from: route.from,
      to: route.to,
      x: route.from.x,
      z: route.from.z,
      yaw: Math.atan2(route.to.x - route.from.x, route.to.z - route.from.z),
      speed: route.speed ?? (1.05 + rand() * 0.42),
      phase: rand() * 100,
      length,
      lastStepX: route.from.x,
      lastStepZ: route.from.z,
      stepCount: 0,
      lastTime: 0,
      carryUntil: 0,
    });
  });

  // Subtle fading footprints pool behind walking villagers
  const maxPrints = 180;
  const printGeo = new T.PlaneGeometry(0.14, 0.28).rotateX(-Math.PI / 2);
  const printMat = new T.MeshBasicMaterial({
    color: 0xffffff,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
  });
  const printMesh = new T.InstancedMesh(printGeo, printMat, maxPrints);
  printMesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
  printMesh.frustumCulled = false;
  printMesh.count = 0;
  group.add(printMesh);
  const prints: Footprint[] = [];
  let printCursor = 0;
  const dummy = new T.Object3D();
  const basePrintColor = new T.Color(0x4b4032);
  const fadePrintColor = new T.Color();

  function update(time: number, data?: Snapshot | null) {
    const handoffs: HandoffSpot[] = [];
    if (data) {
      for (const v of data.vehicles) {
        const isUav = v.platform === 'uav';
        const standoff = v.platform === 'usv' ? 3.8 : v.platform === 'ugv' ? 1.8 : v.platform === 'dog' ? 1.25 : 1.28;
        if (v.phase === 'load' || v.phase === 'deliver') {
          handoffs.push({ x: v.x, y: v.y, z: v.z, kind: v.phase, active: true, standoff, isUav });
        } else if (data.cargo.length) {
          for (const c of data.cargo) {
            if (c.carrier === v.id && Math.hypot(v.x - c.destination.x, v.z - c.destination.z) < 22) {
              handoffs.push({ x: c.destination.x, y: v.y, z: c.destination.z, kind: 'deliver', active: false, standoff, isUav });
            } else if (c.status === 'waiting' && Math.hypot(v.x - c.pickup.x, v.z - c.pickup.z) < 16) {
              handoffs.push({ x: c.pickup.x, y: v.y, z: c.pickup.z, kind: 'load', active: false, standoff, isUav });
            }
          }
        }
      }
    }

    const claimed = new Map<Walker, HandoffSpot>();
    for (const spot of handoffs) {
      let best: Walker | null = null;
      let bestDist = 42;
      for (const w of walkers) {
        if (claimed.has(w)) continue;
        const homeDist = Math.hypot((w.from.x + w.to.x) * 0.5 - spot.x, (w.from.z + w.to.z) * 0.5 - spot.z);
        if (homeDist < bestDist) { bestDist = homeDist; best = w; }
      }
      if (best) claimed.set(best, spot);
    }

    for (const w of walkers) {
      const dt = w.lastTime > 0 && time > w.lastTime ? Math.min(0.12, time - w.lastTime) : 0;
      w.lastTime = time;
      const assist = claimed.get(w);
      let walking = false;
      let tying = false;
      let carrying = time < w.carryUntil;
      let targetYaw = w.yaw;

      if (assist) {
        const dx = assist.x - w.x, dz = assist.z - w.z;
        const dist = Math.hypot(dx, dz);
        targetYaw = Math.atan2(dx, dz);
        if (dist > assist.standoff + 0.14 && dt > 0) {
          const step = Math.min(dist - assist.standoff, w.speed * 1.55 * dt);
          const nx = w.x + (dx / dist) * step;
          const nz = w.z + (dz / dist) * step;
          if (!canWalk || canWalk({ x: nx, z: nz })) {
            w.x = nx;
            w.z = nz;
            walking = true;
            if (assist.kind === 'load') carrying = true;
          } else {
            // Reached the edge of the concrete pier / shoreline — assist from dry land!
            tying = true;
            if (assist.kind === 'deliver' && assist.active) w.carryUntil = time + 4.2;
          }
        } else {
          tying = true;
          if (assist.kind === 'deliver' && assist.active) w.carryUntil = time + 4.2;
        }
      } else {
        const legTime = w.length / w.speed;
        const pause = 1.6;
        const halfCycle = legTime + pause;
        const cycle = (time + w.phase) % (halfCycle * 2);
        let t = 0;
        let dir = 1;
        let patrolWalking = false;

        if (cycle < legTime) {
          t = cycle / legTime; dir = 1; patrolWalking = true;
        } else if (cycle < halfCycle) {
          t = 1; dir = 1;
        } else if (cycle < halfCycle + legTime) {
          t = 1 - (cycle - halfCycle) / legTime; dir = -1; patrolWalking = true;
        } else {
          t = 0; dir = -1;
        }

        const patrolX = T.MathUtils.lerp(w.from.x, w.to.x, t);
        const patrolZ = T.MathUtils.lerp(w.from.z, w.to.z, t);
        const backDx = patrolX - w.x, backDz = patrolZ - w.z;
        const backDist = Math.hypot(backDx, backDz);
        if (dt > 0 && backDist > 0.35) {
          const step = Math.min(backDist, w.speed * 1.35 * dt);
          w.x += (backDx / backDist) * step;
          w.z += (backDz / backDist) * step;
          targetYaw = Math.atan2(backDx, backDz);
          walking = true;
        } else {
          w.x = patrolX;
          w.z = patrolZ;
          targetYaw = Math.atan2((w.to.x - w.from.x) * dir, (w.to.z - w.from.z) * dir);
          walking = patrolWalking;
        }
      }

      const yawDiff = Math.atan2(Math.sin(targetYaw - w.yaw), Math.cos(targetYaw - w.yaw));
      w.yaw = dt > 0 ? w.yaw + yawDiff * (1 - Math.exp(-dt * 8)) : targetYaw;

      const stride = walking ? Math.sin((time + w.phase) * w.speed * 5.2) : 0;
      const bob = walking ? Math.abs(stride) * 0.042 : 0;
      const groundY = surface({ x: w.x, z: w.z });

      w.root.position.set(w.x, groundY + bob, w.z);
      w.root.rotation.y = w.yaw;
      w.leftLeg.rotation.x = stride * 0.52;
      w.rightLeg.rotation.x = -stride * 0.52;

      // Natural upper-body, head, and bent-elbow arm kinematics (zero stiff zombie posture!)
      w.heldParcel.visible = carrying && !tying;
      w.tieLine.visible = false;

      if (tying && assist) {
        const workPhase = time * 5.4 + w.phase;
        // Lean forward naturally at waist while securing or unhooking the parcel strap
        w.upperBody.rotation.x = 0.24 + Math.sin(workPhase * 0.5) * 0.04;
        const lookUp = assist.isUav && assist.y > groundY + 1.6;
        w.head.rotation.x = lookUp ? -0.26 : 0.14;

        // Left arm steadies the parcel/hook (bent elbow inward), right arm ties the strap around it
        w.leftArm.upper.rotation.set(-0.48 + Math.sin(workPhase * 0.7) * 0.06, 0, 0.24);
        w.leftArm.forearm.rotation.set(-1.18 + Math.cos(workPhase * 0.7) * 0.08, 0, 0);

        w.rightArm.upper.rotation.set(-0.56 + Math.sin(workPhase) * 0.16, 0, -0.28 + Math.cos(workPhase) * 0.08);
        w.rightArm.forearm.rotation.set(-1.05 + Math.cos(workPhase) * 0.26, 0, 0);

        // Draw taut orange lashing strap from villager's working hands to the drone/parcel hook
        if (assist.active) {
          const handX = w.x + Math.sin(w.yaw) * 0.42;
          const handY = groundY + 1.12;
          const handZ = w.z + Math.cos(w.yaw) * 0.42;
          const hookY = assist.isUav ? Math.min(groundY + 2.8, Math.max(groundY + 0.55, assist.y - 0.35)) : groundY + 0.75;
          const attr = w.tieLine.geometry.attributes.position as T.BufferAttribute;
          attr.setXYZ(0, handX, handY, handZ);
          attr.setXYZ(1, assist.x, hookY, assist.z);
          attr.needsUpdate = true;
          w.tieLine.visible = true;
        }
      } else if (carrying) {
        // Cradling a parcel naturally in both bent forearms against chest
        w.upperBody.rotation.x = 0.06;
        w.head.rotation.x = 0.05;
        w.leftArm.upper.rotation.set(-0.28, 0, 0.16);
        w.leftArm.forearm.rotation.set(-1.26, 0, 0);
        w.rightArm.upper.rotation.set(-0.28, 0, -0.16);
        w.rightArm.forearm.rotation.set(-1.26, 0, 0);
      } else {
        // Relaxed natural walking or standing idle posture with slight elbow bend
        w.upperBody.rotation.x = walking ? 0.04 : 0;
        w.head.rotation.x = 0;
        w.leftArm.upper.rotation.set(-stride * 0.38, 0, 0.06);
        w.leftArm.forearm.rotation.set(walking ? -0.26 - Math.max(0, stride) * 0.22 : -0.12, 0, 0);
        w.rightArm.upper.rotation.set(stride * 0.38, 0, -0.06);
        w.rightArm.forearm.rotation.set(walking ? -0.26 - Math.max(0, -stride) * 0.22 : -0.12, 0, 0);
      }

      if (walking && time > 0.1 && Math.hypot(w.x - w.lastStepX, w.z - w.lastStepZ) >= 0.72) {
        w.lastStepX = w.x;
        w.lastStepZ = w.z;
        w.stepCount++;
        const side = (w.stepCount % 2 ? 1 : -1) * 0.11;
        const px = w.x + Math.cos(w.yaw) * side;
        const pz = w.z - Math.sin(w.yaw) * side;
        const entry: Footprint = { x: px, y: surface({ x: px, z: pz }) + 0.04, z: pz, yaw: w.yaw, born: time };
        if (prints.length < maxPrints) prints.push(entry);
        else { prints[printCursor] = entry; printCursor = (printCursor + 1) % maxPrints; }
      }
    }

    let active = 0;
    for (let i = 0; i < prints.length; i++) {
      const p = prints[i];
      const age = (time - p.born) / 6.5;
      if (age < 0 || age >= 1) continue;
      const fade = (1 - age) * (1 - age);
      dummy.position.set(p.x, p.y, p.z);
      dummy.rotation.set(0, p.yaw, 0);
      dummy.scale.setScalar(0.75 + 0.25 * fade);
      dummy.updateMatrix();
      printMesh.setMatrixAt(active, dummy.matrix);
      fadePrintColor.copy(basePrintColor).multiplyScalar(0.55 + 0.45 * fade);
      printMesh.setColorAt(active, fadePrintColor);
      active++;
    }
    printMesh.count = active;
    printMesh.instanceMatrix.needsUpdate = true;
    if (printMesh.instanceColor) printMesh.instanceColor.needsUpdate = true;
  }

  update(0);
  return { group, update };
}
