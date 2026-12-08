import { useEffect, useRef, useState } from 'react';
import { Anchor, Aperture, Compass, Crosshair, Layers3, Map as MapIcon, MousePointer2, MoveUpRight, Scan } from 'lucide-react';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { airmailDeck, airmailGround } from '../../simulation/airmail';
import type { Platform, Point, RunConfig, Site, Snapshot, Vehicle } from '../../simulation/types';
import { asset } from '../lib/assets';
import { buildVehicle } from './craft';
import { buildCargoBox } from './locations';
import { buildMissionObjects, buildWaterSampler, floatingNames } from './missionObjects';
import { buildWorld, routeColors } from './siteWorld';

type Mode = 'orbit' | 'top' | 'follow' | 'device' | 'object';
const views = [
  { id: 'orbit', title: '自由', icon: Compass }, { id: 'top', title: '俯视', icon: MapIcon },
  { id: 'follow', title: '跟随', icon: Crosshair }, { id: 'device', title: '设备', icon: Aperture },
] as const;
const legendInitial = { path: true, trail: true, area: true, sensors: false, flow: false };
const layerNames = { path: '参考航线', trail: '实测轨迹', area: '测区边界', sensors: '传感范围', flow: '表面流场' };

function line(color: number, dashed: boolean) {
  return new Line2(new LineGeometry(), new LineMaterial({ color, linewidth: dashed ? 1.9 : 2.6, dashed,
    dashSize: 3.3, gapSize: 2.05, transparent: true, opacity: .89, alphaToCoverage: true }));
}

function trace(object: Line2, data: Point[], height: number | ((point: Point) => number)) {
  if (data.length < 2) {
    object.visible = false;
    return;
  }
  const positions: number[] = [];
  if (typeof height === 'number') {
    for (const p of data) positions.push(p.x, height, p.z);
  } else {
    const first = data[0];
    positions.push(first.x, height(first), first.z);
    for (let i = 1; i < data.length; i++) {
      const from = data[i - 1], to = data[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(from.x - to.x, from.z - to.z) / 4));
      for (let step = 1; step <= steps; step++) {
        const point = { x: T.MathUtils.lerp(from.x, to.x, step / steps), z: T.MathUtils.lerp(from.z, to.z, step / steps) };
        positions.push(point.x, height(point), point.z);
      }
    }
  }
  object.geometry.dispose();
  object.geometry = new LineGeometry().setPositions(positions);
  object.computeLineDistances();
}

function circle(radius: number, color: number, alpha: number) {
  const shape = new T.RingGeometry(radius * 0.93, radius, 48);
  shape.rotateX(-Math.PI / 2);
  return new T.Mesh(shape, new T.MeshBasicMaterial({ color, transparent: true, opacity: alpha, depthWrite: false, side: T.DoubleSide }));
}

interface Props {
  site: Site;
  snapshot: Snapshot | null;
  config: RunConfig;
  selected: Platform;
  onSelect: (kind: Platform) => void;
  selectedDevice?: string;
  onSelectDevice?: (id: string) => void;
  fullscreen?: boolean;
  addWaypoint?: (point: Point) => void;
  showPlan?: boolean;
}

export function Viewport({ site, snapshot, config, selected, onSelect, selectedDevice, onSelectDevice, addWaypoint, showPlan = true, fullscreen = false }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const tags = useRef(new Map<string, HTMLButtonElement>());
  const objectTags = useRef(new Map<number, HTMLButtonElement>());
  const north = useRef<HTMLDivElement>(null);
  const scale = useRef<HTMLSpanElement>(null);
  const scaleLabel = useRef<HTMLElement>(null);
  const coordinates = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<Mode>('orbit');
  const [quality, setQuality] = useState('normal');
  const [layers, setLayers] = useState(legendInitial);
  const [available, setAvailable] = useState(true);
  const [focused, setFocused] = useState(0);
  const [object, setObject] = useState<number | null>(null);
  const objectId = snapshot?.floating.some(item => item.id === object) ? object : null;
  const view = mode === 'object' && objectId === null ? 'orbit' : mode;
  const selectedId = snapshot?.vehicles.find(v => v.id === selectedDevice || (!selectedDevice && v.platform === selected))?.id ?? snapshot?.vehicles[0]?.id;
  const current = useRef({ snapshot, config, selectedId, onSelect, onSelectDevice, mode: view, quality, layers, addWaypoint, focused, showPlan, objectId, fullscreen });
  current.current = { snapshot, config, selectedId, onSelect, onSelectDevice, mode: view, quality, layers, addWaypoint, focused, showPlan, objectId, fullscreen };

  function focusObject(id: number | null) {
    setObject(id);
    setMode(id === null ? 'orbit' : 'object');
  }

  useEffect(() => {
    const node = host.current;
    if (!node) return;
    let renderer: T.WebGLRenderer;
    try {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'high-performance' });
    } catch {
      setAvailable(false);
      return;
    }
    setAvailable(true);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.NeutralToneMapping;
    renderer.toneMappingExposure = 1.07;
    renderer.shadowMap.type = T.PCFShadowMap;
    renderer.domElement.setAttribute('aria-label', '三维场景');
    renderer.domElement.dataset.renderer = 'three';
    node.prepend(renderer.domElement);

    const scene = new T.Scene();
    scene.background = new T.Color(0xc2dfec);
    const fog = new T.FogExp2(0xc5dce7, 0.00125);
    scene.fog = fog;
    const camera = new T.PerspectiveCamera(39, 1, 0.45, 1450);
    const chartLayer = 1;
    camera.layers.enable(chartLayer);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 22;
    controls.maxDistance = 440;
    const islandFlight = site.id === 'airmail';
    const baseline = islandFlight ? new T.Vector3(108, 126, 159) : site.id === 'freight' ? new T.Vector3(108, 109, 150) : new T.Vector3(149, 127, 163);
    const center = new T.Vector3(site.id === 'airmail' || site.id === 'freight' ? -15 : 0, 0, -15);
    camera.position.copy(baseline);
    controls.target.copy(center);
    controls.update();

    const sky = new T.HemisphereLight(0xeef7ff, 0xd4b994, 1.18);
    const sun = new T.DirectionalLight(0xfff2de, 2.08);
    sun.position.set(-89, 138, 89);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1536, 1536);
    Object.assign(sun.shadow.camera, { left: -140, right: 140, top: 120, bottom: -120, far: 350 });
    sun.shadow.normalBias = 0.13;
    sun.shadow.autoUpdate = false;
    scene.add(sky, sun);
    const world = buildWorld(scene, site, fog, sun.position);
    const chartHeight = (p: Point) => Math.max(.58, airmailDeck(p) + .09);
    const missionObjects = buildMissionObjects(scene, site.id, chartLayer);
    function buildUnit(v: Vehicle) {
      const craft = buildVehicle(v.platform, site.id === 'freight');
      craft.group.userData.vehicleId = v.id;
      const direction = routeColors[v.platform];
      const reference = line(direction, true), trail = line(direction, false);
      const focus = circle(4.1, direction, .87), sensor = circle(v.platform === 'uav' ? 14 : 10, direction, .43);
      const sampler = v.platform === 'usv' && site.id === 'sample' ? buildWaterSampler() : null;
      if (sampler) craft.group.add(sampler.group);
      [reference, trail, focus, sensor].forEach(item => item.layers.set(chartLayer));
      scene.add(craft.group, reference, trail, focus, sensor);
      return { ...craft, reference, trail, focus, sensor, sampler, samplerDrop: 0, pathKey: '', trailLength: 0 };
    }
    const vehicles = new Map<string, ReturnType<typeof buildUnit>>();
    const cargoModels = new Map<number, T.Group>();
    const wake = world.ocean.wake;
    let wakeLength = 0;
    let wakeBoat = '';
    const arrows = Array.from({ length: 40 }, (_, i) => new T.ArrowHelper(new T.Vector3(1, 0, 0),
      new T.Vector3(i % 8 * 29 - 109, .45, Math.floor(i / 8) * 36 - 67), 8, 0x326e83, 2.8, 1.1));
    const goals = Array.from({ length: 6 }, () => circle(2.6, 0xf5fff8, 0.83));
    scene.add(wake, ...arrows, ...goals);
    // Keep navigation annotations and the water's wake out of the reflected scene.
    const overlays = [world.limits, wake, ...arrows, ...goals];
    overlays.forEach(object => object.traverse(part => part.layers.set(chartLayer)));

    let width = 1, height = 1;
    let needsDraw = true;
    const resize = () => {
      width = Math.max(1, node.clientWidth);
      height = Math.max(1, node.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      world.ocean.resize(width, height, current.current.quality === 'high');
      needsDraw = true;
    };
    const observer = new ResizeObserver(resize);
    observer.observe(node);
    resize();
    const raycaster = new T.Raycaster();
    const plane = new T.Plane(new T.Vector3(0, 1, 0), 0);
    const hit = new T.Vector3();
    let down = { x: 0, y: 0 };
    const press = (event: PointerEvent) => { down = { x: event.clientX, y: event.clientY }; };
    const click = (event: PointerEvent) => {
      if (event.button !== 0 || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 5) return;
      const rect = node.getBoundingClientRect();
      raycaster.setFromCamera(new T.Vector2((event.clientX - rect.left) / width * 2 - 1, 1 - (event.clientY - rect.top) / height * 2), camera);
      if (current.current.addWaypoint && raycaster.ray.intersectPlane(plane, hit)) {
        current.current.addWaypoint({ x: Math.round(hit.x), z: Math.round(hit.z) });
        return;
      }
      const intersection = raycaster.intersectObjects([...vehicles.values()].map(unit => unit.group).filter(o => o.visible), true)[0];
      for (let object: T.Object3D | null = intersection?.object ?? null; object; object = object.parent) {
        if (object.userData.vehicleId) {
          current.current.onSelectDevice?.(object.userData.vehicleId as string);
          current.current.onSelect(object.userData.platform as Platform);
          break;
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', press);
    renderer.domElement.addEventListener('pointerup', click);

    const scratch = new T.Vector3();
    const aim = new T.Vector3();
    const flow = new T.Vector3();
    let raf = 0;
    let previous = performance.now();
    let qualityBefore = '';
    let viewBefore: Mode | '' = '';
    let focusBefore = -1;
    let objectBefore: number | null = null;
    let snapshotBefore: Snapshot | null = null;
    let frameBefore: typeof current.current | null = null;
    let nextIdleFrame = 0;
    let settleEnds = 0;
    let lastShadowTime = -1;
    const track = (v: Vehicle, unit: ReturnType<typeof buildUnit>, ratio: number, time: number) => {
      const { group, rotors } = unit;
      const y = islandFlight ? Math.max(v.y, airmailGround(v) + 1.95) : v.platform === 'usv' ? v.y + 0.12 : v.y;
      group.position.lerp(scratch.set(v.x, y, v.z), ratio);
      const yaw = Math.atan2(Math.sin(v.yaw - group.rotation.y), Math.cos(v.yaw - group.rotation.y));
      group.rotation.set(-v.pitch, group.rotation.y + yaw * ratio, v.roll, 'YXZ');
      rotors.forEach((rotor, i) => { rotor.rotation.y = (i % 2 ? -1 : 1) * time * 13 + i; });
      unit.focus.position.set(v.x, islandFlight ? chartHeight(v) : .48, v.z);
      unit.sensor.position.set(v.x, islandFlight ? chartHeight(v) : .47, v.z);
    };

    const render = (now: number) => {
      if (node.clientWidth <= 1) {
        previous = now;
        raf = requestAnimationFrame(render);
        return;
      }
      const frame = current.current;
      const data = frame.snapshot;
      if (frameBefore !== frame) {
        settleEnds = now + 250;
        frameBefore = frame;
      }
      const env = frame.config.environment;
      const dt = Math.min((now - previous) / 1000, 0.06);
      previous = now;
      const ratio = 1 - Math.exp(-dt * 18);
      if (qualityBefore !== frame.quality) {
        renderer.shadowMap.enabled = true;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, frame.quality === 'high' ? 2 : 1.25));
        sun.shadow.needsUpdate = true;
        resize();
        qualityBefore = frame.quality;
      }
      const t = data?.time ?? 0;
      if (data && data !== snapshotBefore) missionObjects.stage(data, frame.config.mission.task);
      missionObjects.update(data, !snapshotBefore || t < snapshotBefore.time ? 1 : ratio, env.wave,
        frame.showPlan && frame.layers.path, frame.mode === 'object' ? frame.objectId : null);
      const objectPosition = frame.mode === 'object' && frame.objectId !== null ? missionObjects.focus(frame.objectId) : null;
      if (viewBefore !== frame.mode || focusBefore !== frame.focused || objectBefore !== frame.objectId) {
        if (objectPosition) {
          controls.target.copy(objectPosition);
          camera.position.copy(objectPosition).add(scratch.set(3.1, 2.15, 4.0));
        } else {
          controls.target.copy(center);
          if (frame.mode === 'top') camera.position.set(center.x, 245, center.z + .13);
          else camera.position.copy(baseline);
        }
        controls.enabled = frame.mode === 'orbit' || frame.mode === 'top' || frame.mode === 'object';
        controls.enableRotate = frame.mode === 'orbit' || frame.mode === 'object';
        controls.enablePan = frame.mode !== 'object';
        controls.minDistance = objectPosition ? 1.8 : 22;
        controls.update();
        viewBefore = frame.mode;
        focusBefore = frame.focused;
        objectBefore = frame.objectId;
      }
      world.ocean.update(t, env, data?.flow);
      sky.intensity = .47 + env.light * .72;
      sun.intensity = .46 + env.light * (env.weather === 'clear' ? 1.57 : .81);
      world.limits.visible = frame.layers.area;
      world.markers.forEach((marker, i) => { marker.position.y = env.wave * .12 * Math.sin(t * 1.42 + i * 1.22); });
      if (Math.abs(t - lastShadowTime) >= (frame.quality === 'high' ? .12 : .50)) {
        sun.shadow.needsUpdate = true;
        lastShadowTime = t;
      }
      for (const a of arrows) {
        a.visible = frame.layers.flow && env.current > 0;
        if (!a.visible || !data) continue;
        flow.set(data.flow.x, 0, data.flow.z).normalize();
        a.setDirection(flow);
        a.setLength(4 + env.current * 6, 2.4, 1.1);
      }
      const visibleUnits = new Set<string>();
      for (const v of data?.vehicles ?? []) {
        const fresh = !vehicles.has(v.id);
        if (fresh) vehicles.set(v.id, buildUnit(v));
        const unit = vehicles.get(v.id)!;
        visibleUnits.add(v.id);
        unit.group.visible = true;
        unit.reference.visible = v.path.length > 1 && frame.showPlan && frame.layers.path;
        unit.trail.visible = v.trail.length > 1 && frame.showPlan && frame.layers.trail;
        unit.sensor.visible = frame.layers.sensors;
        unit.focus.visible = frame.selectedId === v.id && (frame.showPlan || !frame.fullscreen);
        if (data !== snapshotBefore) {
          const nextPath = v.path.map(p => `${p.x},${p.z}`).join('|');
          if (unit.pathKey !== nextPath) {
            trace(unit.reference, v.path, islandFlight ? chartHeight : v.platform === 'uav' ? .78 : .61);
            unit.pathKey = nextPath;
          }
          if (unit.trailLength !== v.trail.length || data!.step <= (snapshotBefore?.step ?? -1)) {
            trace(unit.trail, v.trail, islandFlight ? chartHeight : .73);
            unit.trailLength = v.trail.length;
          }
        }
        track(v, unit, fresh || !snapshotBefore || t < snapshotBefore.time ? 1 : ratio, t);
        if (unit.sampler) {
          unit.samplerDrop = T.MathUtils.lerp(unit.samplerDrop, v.phase === 'observe' && v.speed < 1.25 ? 1 : 0, ratio * .65);
          unit.sampler.lower(unit.samplerDrop);
        }
      }
      for (const [id, unit] of vehicles) if (!visibleUnits.has(id)) {
        unit.group.visible = unit.reference.visible = unit.trail.visible = unit.focus.visible = unit.sensor.visible = false;
      }
      const presentCargo = new Set<number>();
      for (const item of data?.cargo ?? []) {
        let mesh = cargoModels.get(item.id);
        if (!mesh) { mesh = buildCargoBox(site.id === 'airmail'); cargoModels.set(item.id, mesh); scene.add(mesh); }
        presentCargo.add(item.id);
        mesh.visible = true;
        const carrier = item.carrier ? vehicles.get(item.carrier) : undefined;
        if (carrier?.group.visible) {
          mesh.position.copy(carrier.group.position);
          mesh.position.y += site.id === 'airmail' ? -1.37 : 1.09;
          mesh.position.z += site.id === 'airmail' ? 0 : -0.43;
          mesh.rotation.y = carrier.group.rotation.y;
        } else {
          const at = item.status === 'delivered' ? item.destination : item.pickup;
          const shift = item.status === 'delivered' ? site.id === 'airmail' ? -2.2 : -6 : (item.id % 3 - 1) * 1.62;
          mesh.position.set(at.x + (item.status === 'waiting' && islandFlight ? 2.2 : 0), islandFlight ? airmailDeck(at) : .56, at.z + shift);
          mesh.rotation.y = 0;
        }
      }
      for (const [id, mesh] of cargoModels) if (!presentCargo.has(id)) mesh.visible = false;
      goals.forEach((object, i) => {
        const p = data?.goals[i];
        object.visible = Boolean(p && ['sample', 'energy', 'recovery'].includes(frame.config.mission.task) && frame.showPlan && frame.layers.path);
        if (p) object.position.set(p.x, .57, p.z);
      });
      const subject = data?.vehicles.find(v => v.id === frame.selectedId);
      const boat = subject?.platform === 'usv' ? subject : data?.vehicles.find(v => v.platform === 'usv' && v.speed > .47);
      wake.visible = Boolean(boat && boat.trail.length > 3 && boat.speed > 0.47);
      if (boat && (boat.id !== wakeBoat || boat.trail.length !== wakeLength || data!.step < (snapshotBefore?.step ?? 0))) {
        world.ocean.setWake(boat.trail.slice(-18));
        wakeLength = boat.trail.length;
        wakeBoat = boat.id;
      }
      if (objectPosition) {
        camera.position.add(scratch.copy(objectPosition).sub(controls.target));
        controls.target.copy(objectPosition);
        needsDraw = controls.update() || needsDraw;
      } else if (subject && (frame.mode === 'follow' || frame.mode === 'device')) {
        const tip = vehicles.get(subject.id)!.group.position;
        const direction = { x: Math.sin(subject.yaw), z: Math.cos(subject.yaw) };
        if (frame.mode === 'follow') {
          const lateral = subject.platform === 'uav' ? 8 : 12;
          camera.position.lerp(scratch.set(tip.x - direction.x * 24 + direction.z * lateral, tip.y + 15.5,
            tip.z - direction.z * 24 - direction.x * lateral), ratio);
          aim.set(tip.x + direction.x * 5, tip.y - 1.8, tip.z + direction.z * 5);
        } else {
          camera.position.lerp(scratch.set(tip.x + direction.x * 3.7, tip.y + 2.3, tip.z + direction.z * 3.7), ratio);
          aim.set(tip.x + direction.x * 48, .4, tip.z + direction.z * 48);
        }
        camera.lookAt(aim);
      } else {
        needsDraw = controls.update() || needsDraw;
      }
      camera.updateMatrixWorld();
      const angle = Math.atan2(camera.position.x - controls.target.x, camera.position.z - controls.target.z);
      if (north.current) north.current.style.transform = `rotate(${angle}rad)`;
      const coordinate = objectPosition ?? subject;
      if (coordinates.current) coordinates.current.textContent = coordinate ? `E ${coordinate.x.toFixed(1)}    N ${(-coordinate.z).toFixed(1)}` : '局部坐标系';
      if (scale.current && scaleLabel.current) {
        const m = 2 * camera.position.distanceTo(controls.target) * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / height;
        const unit = [100, 50, 20, 10, 5, 2, 1, .5, .2].find(size => size / m <= 116) ?? .2;
        scale.current.style.width = `${unit / m}px`;
        scaleLabel.current.textContent = `${unit} m`;
      }
      for (const [id, tag] of objectTags.current) {
        const p = missionObjects.focus(id);
        if (!p || frame.mode === 'object' || frame.mode === 'device') { tag.hidden = true; continue; }
        scratch.set(p.x, p.y + 1.1, p.z).project(camera);
        tag.hidden = Math.abs(scratch.x) >= .92 || Math.abs(scratch.y) >= .94 || scratch.z >= 1;
        if (!tag.hidden) tag.style.transform = `translate(${(scratch.x + 1) * width / 2}px, ${(1 - scratch.y) * height / 2}px)`;
      }
      for (const [id, tag] of tags.current) {
        const unit = vehicles.get(id);
        if (!unit?.group.visible) { tag.hidden = true; continue; }
        const p = unit.group.position;
        scratch.set(p.x, p.y + 3.4, p.z).project(camera);
        tag.hidden = Math.abs(scratch.x) >= .92 || Math.abs(scratch.y) >= .94 || scratch.z >= 1 || frame.mode === 'device';
        if (!tag.hidden) tag.style.transform = `translate(${(scratch.x + 1) * width / 2}px, ${(1 - scratch.y) * height / 2}px)`;
      }
      snapshotBefore = data;
      if (needsDraw || data?.status === 'running' || now < settleEnds || now >= nextIdleFrame) {
        renderer.render(scene, camera);
        needsDraw = false;
        nextIdleFrame = now + 500;
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', press);
      renderer.domElement.removeEventListener('pointerup', click);
      controls.dispose();
      const geometries = new Set<T.BufferGeometry>();
      const materials = new Set<T.Material>();
      scene.traverse(object => {
        if (!(object instanceof T.Mesh || object instanceof T.Line)) return;
        geometries.add(object.geometry);
        for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
      });
      geometries.forEach(geometry => geometry.dispose());
      materials.forEach(material => material.dispose());
      world.disposeTextures();
      sun.shadow.dispose();
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [site]);

  return <div className={`scene-viewport${fullscreen ? ' stage-canvas' : ''}`}>
    <div ref={host} className={`webgl-host${addWaypoint ? ' marking' : ''}`} />
    {!available && <div className="viewport-fallback" style={{ backgroundImage: `url(${asset('generated/field-station.webp')})` }}><span>三维画面未启动</span></div>}
    <div className="view-shade" />
    <div className="viewport-top">
      <div className="view-modes" aria-label="相机视角">
        {views.map(({ id, title, icon: Icon }) => <button type="button" key={id} title={`${title}视角`} aria-label={`${title}视角`} aria-pressed={view === id}
          className={view === id ? 'on' : ''} onClick={() => { setObject(null); setMode(id); }}><Icon size={15} /><span>{title}</span></button>)}
      </div>
      <div className="viewport-tools">
        <details><summary aria-label="图层" title="图层"><Layers3 size={16} /></summary><div className="layers-menu">
          {Object.entries(layerNames).map(([key, name]) => <label key={key}><input type="checkbox" checked={layers[key as keyof typeof layers]}
            onChange={event => setLayers({ ...layers, [key]: event.target.checked })} />{name}</label>)}
        </div></details>
        <button className="square" title="复位视角" aria-label="复位视角" onClick={() => { focusObject(null); setFocused(value => value + 1); }}><Scan size={16} /></button>
      </div>
    </div>
    <div className="view-compass"><div ref={north}><MoveUpRight size={25} /></div><b>N</b></div>
    {snapshot?.vehicles.map(v => <button key={v.id} ref={element => { if (element) tags.current.set(v.id, element); else tags.current.delete(v.id); }} type="button" hidden disabled={!available}
      onClick={() => { onSelectDevice?.(v.id); onSelect(v.platform); if (fullscreen) { setObject(null); setMode('follow'); } }} className={`world-tag ${v.platform}${selectedId === v.id ? ' chosen' : ''}`}>
      {v.platform === 'uav' ? <MousePointer2 size={12} /> : <Anchor size={12} />}{v.id}</button>)}
    {snapshot?.floating.map(item => <button key={item.id} type="button" hidden disabled={!available}
      ref={element => { if (element) objectTags.current.set(item.id, element); else objectTags.current.delete(item.id); }}
      className={`world-tag float-tag ${item.status}`} aria-label={`观察 ${floatingNames[item.kind]} D-${String(item.id).padStart(2, '0')}`}
      onClick={() => focusObject(item.id)}>D-{String(item.id).padStart(2, '0')}</button>)}
    <footer className="viewport-bottom">
      <div className="map-scale"><span ref={scale} /><b ref={scaleLabel}>20 m</b></div>
      <span ref={coordinates} className="world-coord">局部坐标系</span>
      {Boolean(snapshot?.floating.length) && <select className="object-focus" aria-label="观察漂浮物" value={objectId ?? ''} onChange={event => focusObject(Number(event.target.value) || null)}>
        <option value="">观察漂浮物</option>{snapshot!.floating.map(item => <option value={item.id} key={item.id}>
          D-{String(item.id).padStart(2, '0')} · {floatingNames[item.kind]}</option>)}</select>}
      <label className="quality"><span>画质</span><select value={quality} onChange={event => setQuality(event.target.value)} aria-label="渲染质量"><option value="normal">标准</option><option value="high">高</option></select></label>
    </footer>
  </div>;
}
