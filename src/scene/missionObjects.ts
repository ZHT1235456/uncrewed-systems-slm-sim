import * as T from 'three';
import type { FloatingObject, FloatKind, Point, Snapshot, SurveyLine, TaskId } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import { swellHeight } from './ocean';

export const floatingNames: Record<FloatKind, string> = { bottle: '塑料瓶', float: '浮球', crate: '周转箱', timber: '漂木' };

function floatingModel(kind: FloatKind) {
  const model = new Assembly();
  if (kind === 'bottle') {
    const body = paint(0x349d96, .28), label = paint(0xe9e7cb, .59), cap = paint(0xdd7145, .42);
    const outline = [[0, -.46], [.13, -.46], [.19, -.4], [.183, -.31], [.19, -.23], [.174, -.15], [.19, -.08],
      [.185, .22], [.15, .28], [.069, .36], [.062, .42], [0, .42]];
    model.add(new T.LatheGeometry(outline.map(([x, y]) => new T.Vector2(x, y)), 28), body, [0, .02, 0], [0, 0, -Math.PI / 2]);
    model.add(new T.CylinderGeometry(.185, .185, .21, 28, 1, true), label, [.044, .02, 0], [0, 0, -Math.PI / 2]);
    model.add(new T.CylinderGeometry(.079, .079, .083, 20), cap, [.43, .02, 0], [0, 0, -Math.PI / 2]);
    model.box(cap, [.12, .015, .083], [.06, .201, 0]);
  } else if (kind === 'float') {
    const resin = paint(0xf3a825, .52), lower = paint(0x8a552d, .68), rope = paint(0x575244, .83);
    model.add(new T.SphereGeometry(.43, 28, 16, 0, Math.PI * 2, 0, Math.PI * .54), resin, [0, -.07, 0], [0, 0, 0], [1, 1.06, .96]);
    model.add(new T.SphereGeometry(.427, 28, 12, 0, Math.PI * 2, Math.PI * .54, Math.PI * .46), lower, [0, -.07, 0], undefined, [1, 1.06, .96]);
    model.add(new T.TorusGeometry(.065, .022, 9, 20), rope, [.05, .397, 0], [0, Math.PI / 2, .42]);
    model.pole(rope, .032, [.08, .416, .01], [.36, .17, .19], 10);
  } else if (kind === 'crate') {
    const plastic = paint(0xc86838, .62), base = paint(0x794130, .67), interior = paint(0x6b4e39, .86);
    model.box(base, [1.55, .10, .98], [0, -.13, 0], undefined, .04);
    model.box(interior, [1.36, .022, .84], [0, -.071, 0]);
    for (const z of [-.455, .455]) {
      model.box(plastic, [1.58, .075, .13], [0, .18, z], undefined, .025);
      model.box(plastic, [1.58, .062, .105], [0, .005, z]);
      for (let x = -.7; x <= .71; x += .2) model.box(plastic, [.084, .24, .065], [x, .08, z]);
    }
    for (const x of [-.74, .74]) {
      model.box(plastic, [.12, .075, .94], [x, .18, 0], undefined, .025);
      model.box(plastic, [.09, .062, .94], [x, .005, 0]);
      for (const z of [-.37, -.2, .2, .37]) model.box(plastic, [.07, .24, .082], [x, .08, z]);
    }
  } else {
    const bark = paint(0x6e5540, .94), exposed = paint(0xb79c6e, .87), groove = paint(0x403728, .94);
    const turn: [number, number, number] = [0, 0, Math.PI / 2];
    model.add(new T.CylinderGeometry(.19, .24, 2.05, 12), bark, [0, -.065, 0], turn);
    model.add(new T.CylinderGeometry(.183, .183, .012, 18), exposed, [-1.028, -.065, 0], turn);
    model.add(new T.CylinderGeometry(.224, .224, .015, 18), exposed, [1.028, -.065, 0], turn);
    for (const radius of [.073, .131, .174]) model.add(new T.TorusGeometry(radius, .006, 5, 24), groove, [1.038, -.065, .009], [0, Math.PI / 2, 0]);
    for (const z of [-.145, -.06, .07, .153]) model.pole(groove, .016, [-.91, .091, z], [.94, .128 - Math.abs(z) * .25, z * 1.1], 5);
    model.pole(bark, .048, [.24, .08, -.11], [.42, .28, -.32], 8);
  }
  return model.finish();
}

function marker(task: TaskId) {
  const kit = new Assembly();
  const metal = paint(0x56676e, .6, .26), white = paint(0xf2ede3, .5), teal = paint(0x118584, .47), orange = paint(0xee9741, .5);
  if (task === 'inspect') {
    kit.add(new T.CylinderGeometry(.76, .84, 4.45, 22), metal, [0, 1.79, 0]);
    for (const height of [.23, .85]) kit.add(new T.CylinderGeometry(.83, .83, .31, 20), teal, [0, height, 0]);
    kit.add(new T.CylinderGeometry(1.25, .92, .25, 20), white, [0, 4.01, 0]);
    kit.add(new T.CylinderGeometry(.44, .57, .64, 14), orange, [0, 4.36, 0]);
    kit.pole(metal, .047, [0, 4.45, 0], [0, 5.05, 0]);
    for (const x of [-.31, .31]) kit.pole(orange, .037, [x, .28, .8], [x, 3.7, .8]);
    for (let y = .48; y < 3.75; y += .29) kit.pole(orange, .029, [-.31, y, .8], [.31, y, .8]);
  } else if (task === 'ecology') {
    const mud = paint(0x3d7262, .91), sedge = paint(0x677b3d, .88), leaves = paint(0x9a9c58, .85);
    kit.add(new T.CylinderGeometry(3.76, 4, .21, 20), mud, [0, -.04, 0]);
    for (let i = 0; i < 65; i++) {
      const radius = Math.sqrt(i / 65) * 3.65, angle = i * 2.39996;
      const x = Math.cos(angle) * radius, z = Math.sin(angle) * radius;
      const height = .34 + (i % 9) * .078;
      kit.pole(i % 3 ? sedge : leaves, .019, [x, .07, z], [x + .16, height, z + .12], 5);
      if (i % 4 === 0) kit.pole(leaves, .034, [x + .12, height * .78, z + .09], [x + .18, height + .1, z + .12], 6);
    }
  } else {
    const color = task === 'sample' ? teal : orange;
    kit.add(new T.CylinderGeometry(.6, .85, .42, 22), color, [0, .16, 0]);
    kit.add(new T.CylinderGeometry(.75, .75, .105, 22), white, [0, .23, 0]);
    kit.pole(metal, .065, [0, .31, 0], [0, 1.65, 0]);
    kit.add(new T.CylinderGeometry(.15, .15, .18, 16), color, [0, 1.65, 0]);
    for (const x of [-.31, .31]) kit.pole(white, .028, [x, .32, .11], [0, 1.55, 0]);
  }
  return kit.finish();
}

const roleColors: Record<SurveyLine['kind'], number> = { 'air-survey': 0x83dfce, sounding: 0xffc681, current: 0x98e1ec };

export function buildWaterSampler() {
  const kit = new Assembly();
  const steel = paint(0xb2c3cb, .42, .42), casing = paint(0x197c7a, .56), hose = paint(0x6c5040, .78);
  kit.box(casing, [.37, .28, .35], [-.85, .93, .67], undefined, .048);
  kit.pole(steel, .049, [-.96, .98, .67], [-1.53, 1.22, .67]);
  kit.add(new T.CylinderGeometry(.11, .11, .12, 14), steel, [-1.5, 1.19, .67], [Math.PI / 2, 0, 0]);
  const group = kit.finish();
  const cable = new T.Mesh(new T.CylinderGeometry(.014, .014, 1, 8), hose);
  const probe = new T.Mesh(new T.CylinderGeometry(.083, .065, .26, 15), casing);
  group.add(cable, probe);
  return { group, lower(amount: number) {
    const drop = .22 + 1.13 * amount;
    cable.scale.y = drop;
    cable.position.set(-1.53, 1.18 - drop * .5, .67);
    probe.position.set(-1.53, 1.10 - drop, .67);
  } };
}

export function buildMissionObjects(scene: T.Scene, task: TaskId, chartLayer: number) {
  const floating = new Map<number, { mesh: T.Group; mark: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>; kind: FloatKind }>();
  const landmarks: T.Group[] = [];
  const lanes: T.Mesh<T.PlaneGeometry, T.MeshBasicMaterial>[] = [];
  const point = new T.Vector3();
  const pool = new T.Group();
  pool.visible = false;
  scene.add(pool);
  let lineKey = '';
  let stageTask = task;

  function stage(data: Snapshot, nextTask: TaskId) {
    if (nextTask !== stageTask) {
      for (const model of landmarks.splice(0)) { model.visible = false; pool.add(model); }
      stageTask = nextTask;
      lineKey = '';
    }
    const firstLine = data.lines[0];
    const points = nextTask === 'flow' && firstLine ? [firstLine.start, firstLine.end] :
      ['inspect', 'sample', 'ecology'].includes(nextTask) ? data.goals : [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const model = landmarks[i] ?? marker(nextTask);
      if (!landmarks[i]) { landmarks.push(model); scene.add(model); }
      model.position.set(p.x + (nextTask === 'sample' ? 3.1 : 0), 0, p.z);
    }
    landmarks.forEach((model, index) => { model.visible = index < points.length; });

    const nextKey = data.lines.map(line => [line.kind, line.start.x, line.start.z, line.end.x, line.end.z].join(',')).join('|');
    if (lineKey !== nextKey) {
      const display = nextTask === 'flow' ? data.lines.slice(0, 1) : data.lines;
      display.forEach((line, i) => {
        let lane = lanes[i];
        if (!lane) {
          lane = new T.Mesh(new T.PlaneGeometry(1, 1), new T.MeshBasicMaterial({ transparent: true, opacity: .24, depthWrite: false, side: T.DoubleSide }));
          lane.layers.set(chartLayer);
          lanes.push(lane);
          scene.add(lane);
        }
        const dx = line.end.x - line.start.x, dz = line.end.z - line.start.z;
        lane.position.set((line.start.x + line.end.x) * .5, .35, (line.start.z + line.end.z) * .5);
        lane.rotation.set(-Math.PI / 2, 0, -Math.atan2(dz, dx), 'XYZ');
        lane.scale.set(Math.hypot(dx, dz), line.kind === 'air-survey' ? 7.4 : 2.4, 1);
        lane.material.color.set(roleColors[line.kind]);
      });
      lineKey = nextKey;
    }
    for (const item of data.floating) {
      const old = floating.get(item.id);
      if (old?.kind === item.kind) continue;
      if (old) { old.mesh.visible = old.mark.visible = false; }
      const mesh = floatingModel(item.kind);
      const geometry = new T.RingGeometry(1.42, 1.6, 40).rotateX(-Math.PI / 2);
      const mark = new T.Mesh(geometry, new T.MeshBasicMaterial({ color: 0xf4bc55, transparent: true, opacity: .74, side: T.DoubleSide, depthWrite: false }));
      mark.layers.set(chartLayer);
      floating.set(item.id, { mesh, mark, kind: item.kind });
      scene.add(mesh, mark);
    }
  }

  return {
    stage, focus(id: number) { return floating.get(id)?.mesh.position; },
    update(data: Snapshot | null, ratio: number, wave: number, showLanes: boolean, focus: number | null) {
      const t = data?.time ?? 0, flow = data?.flow;
      const laneCount = stageTask === 'flow' ? Math.min(1, data?.lines.length ?? 0) : data?.lines.length ?? 0;
      lanes.forEach((lane, i) => { lane.visible = Boolean(showLanes && i < laneCount); });
      for (const [id, { mesh, mark }] of floating) {
        const item: FloatingObject | undefined = data?.floating.find(target => target.id === id);
        if (!item) { mesh.visible = mark.visible = false; continue; }
        const y = swellHeight(item, t, wave, flow);
        const nextX = swellHeight({ x: item.x + .45, z: item.z }, t, wave, flow);
        const nextZ = swellHeight({ x: item.x, z: item.z + .45 }, t, wave, flow);
        mesh.position.lerp(point.set(item.x, y + .035, item.z), mesh.visible ? ratio : 1);
        mesh.visible = true;
        mesh.rotation.set((nextZ - y) * -1.4, item.yaw, (nextX - y) * 1.4 + .035 * Math.sin(t * 1.75 + id), 'YXZ');
        mark.visible = item.status !== 'unseen' && focus !== id;
        mark.position.set(mesh.position.x, y + .10, mesh.position.z);
        mark.material.color.set(item.status === 'verified' ? 0x5ae0cc : 0xffc665);
      }
      if (stageTask === 'flow' || stageTask === 'sample') for (const mesh of landmarks) {
        mesh.position.y = swellHeight({ x: mesh.position.x, z: mesh.position.z }, t, wave, flow);
      }
    },
  };
}
