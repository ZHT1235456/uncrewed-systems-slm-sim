import { useEffect, useRef, useState } from 'react';
import { Anchor, Aperture, Compass, Crosshair, Layers3, Map, MousePointer2, MoveUpRight, Scan } from 'lucide-react';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import type { Platform, Point, RunConfig, Site, Snapshot, Vehicle } from '../../simulation/types';
import { asset } from '../lib/assets';
import { buildVehicle } from './craft';
import { buildWorld, routeColors } from './siteWorld';

type Mode = 'orbit' | 'top' | 'follow' | 'device';
const views = [
  { id: 'orbit', title: '自由', icon: Compass }, { id: 'top', title: '俯视', icon: Map },
  { id: 'follow', title: '跟随', icon: Crosshair }, { id: 'device', title: '设备', icon: Aperture },
] as const;
const kinds: Platform[] = ['uav', 'usv'];
const legendInitial = { path: true, trail: true, area: true, sensors: false, flow: false };
const layerNames = { path: '参考航线', trail: '实测轨迹', area: '测区边界', sensors: '传感范围', flow: '表面流场' };

function line(color: number, dashed: boolean) {
  return new Line2(new LineGeometry(), new LineMaterial({ color, linewidth: dashed ? 1.9 : 2.6, dashed,
    dashSize: 3.3, gapSize: 2.05, transparent: true, opacity: .89, alphaToCoverage: true }));
}

function trace(object: Line2, data: Point[], height: number) {
  if (data.length < 2) {
    object.visible = false;
    return;
  }
  object.geometry.dispose();
  object.geometry = new LineGeometry().setPositions(data.flatMap(p => [p.x, height, p.z]));
  object.computeLineDistances();
}

function buildWake() {
  return new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: `varying vec2 foam; void main(){foam=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `varying vec2 foam; void main(){float ribs=pow(abs(sin(foam.y*35.+foam.x*7.)),2.2);float edge=abs(foam.x-.5)*2.;
      float intensity=(.26+.74*ribs)*smoothstep(.04,.92,foam.y)*(1.-smoothstep(.42,1.,edge));gl_FragColor=vec4(.93,.99,.99,intensity*.55);}`,
  }));
}

function updateWake(wake: T.Mesh, points: Point[]) {
  if (points.length < 3) return;
  const vertices: number[] = [], uv: number[] = [], face: number[] = [];
  for (const [i, point] of points.entries()) {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const length = Math.max(.001, Math.hypot(b.x - a.x, b.z - a.z));
    const p = i / (points.length - 1);
    const half = 1.1 + (1 - p) * 1.9;
    const dx = (b.z - a.z) / length * half, dz = (a.x - b.x) / length * half;
    vertices.push(point.x + dx, .26, point.z + dz, point.x - dx, .26, point.z - dz);
    uv.push(0, p, 1, p);
    if (i) face.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  wake.geometry.dispose();
  wake.geometry = new T.BufferGeometry();
  wake.geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  wake.geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  wake.geometry.setIndex(face);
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
  addWaypoint?: (point: Point) => void;
}

export function Viewport({ site, snapshot, config, selected, onSelect, addWaypoint }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const tags = useRef<Record<Platform, HTMLButtonElement | null>>({ uav: null, usv: null });
  const north = useRef<HTMLDivElement>(null);
  const scale = useRef<HTMLSpanElement>(null);
  const coordinates = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<Mode>('orbit');
  const [quality, setQuality] = useState('normal');
  const [layers, setLayers] = useState(legendInitial);
  const [available, setAvailable] = useState(true);
  const [focused, setFocused] = useState(0);
  const current = useRef({ snapshot, config, selected, onSelect, mode, quality, layers, addWaypoint, focused });
  current.current = { snapshot, config, selected, onSelect, mode, quality, layers, addWaypoint, focused };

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
    renderer.domElement.setAttribute('aria-label', '实时三维水域仿真');
    renderer.domElement.dataset.renderer = 'three';
    node.prepend(renderer.domElement);

    const scene = new T.Scene();
    scene.background = new T.Color(0xc2dfec);
    scene.fog = new T.FogExp2(0xc3dfeb, 0.00105);
    const camera = new T.PerspectiveCamera(39, 1, 0.45, 1450);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 22;
    controls.maxDistance = 440;
    const baseline = new T.Vector3(149, 127, 163);
    camera.position.copy(baseline);
    controls.target.set(0, 0, -21);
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
    const world = buildWorld(scene, site, current.current.config.environment);
    const vehicles = {
      uav: buildVehicle('uav'),
      usv: buildVehicle('usv'),
    };
    const reference = { uav: line(routeColors.uav, true), usv: line(routeColors.usv, true) };
    const trails = { uav: line(0x12645c, false), usv: line(0xa64e15, false) };
    const focus = { uav: circle(4.1, routeColors.uav, 0.88), usv: circle(4, routeColors.usv, 0.88) };
    const sensor = { uav: circle(14, routeColors.uav, 0.44), usv: circle(10, routeColors.usv, 0.45) };
    const wake = buildWake();
    let wakeLength = 0;
    const arrows = Array.from({ length: 40 }, (_, i) => new T.ArrowHelper(new T.Vector3(1, 0, 0),
      new T.Vector3(i % 8 * 29 - 109, .45, Math.floor(i / 8) * 36 - 67), 8, 0x326e83, 2.8, 1.1));
    const goals = Array.from({ length: 6 }, () => circle(2.6, 0xf5fff8, 0.83));
    for (const kind of kinds) scene.add(vehicles[kind].group, reference[kind], trails[kind], focus[kind], sensor[kind]);
    scene.add(wake, ...arrows, ...goals);

    let width = 1, height = 1;
    let needsDraw = true;
    const resize = () => {
      width = Math.max(1, node.clientWidth);
      height = Math.max(1, node.clientHeight);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height);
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
      const intersection = raycaster.intersectObjects(kinds.map(k => vehicles[k].group).filter(o => o.visible), true)[0];
      for (let object: T.Object3D | null = intersection?.object ?? null; object; object = object.parent) {
        if (object.userData.platform) { current.current.onSelect(object.userData.platform as Platform); break; }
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
    let snapshotBefore: Snapshot | null = null;
    let frameBefore: typeof current.current | null = null;
    let nextIdleFrame = 0;
    let settleEnds = 0;
    let lastShadowTime = -1;
    const previousLength = { uav: 0, usv: 0 };
    const previousPath = { uav: '', usv: '' };

    const track = (v: Vehicle, ratio: number, time: number) => {
      const { group, rotors } = vehicles[v.platform];
      const y = v.platform === 'usv' ? v.y + 0.12 : v.y;
      group.position.lerp(scratch.set(v.x, y, v.z), ratio);
      const yaw = Math.atan2(Math.sin(v.yaw - group.rotation.y), Math.cos(v.yaw - group.rotation.y));
      group.rotation.set(-v.pitch, group.rotation.y + yaw * ratio, v.roll, 'YXZ');
      rotors.forEach((rotor, i) => { rotor.rotation.y = (i % 2 ? -1 : 1) * time * 13 + i; });
      focus[v.platform].position.set(v.x, .48, v.z);
      sensor[v.platform].position.set(v.x, .47, v.z);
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
      if (viewBefore !== frame.mode || focusBefore !== frame.focused) {
        controls.target.set(0, 0, -21);
        if (frame.mode === 'top') camera.position.set(0, 250, -20.86);
        else camera.position.copy(baseline);
        controls.enabled = frame.mode === 'orbit' || frame.mode === 'top';
        controls.enableRotate = frame.mode === 'orbit';
        controls.update();
        viewBefore = frame.mode;
        focusBefore = frame.focused;
      }
      const t = data?.time ?? 0;
      world.uniforms.uTime.value = t;
      world.uniforms.uWave.value = env.wave;
      world.uniforms.uLight.value = env.light;
      world.uniforms.uMist.value = env.weather === 'fog' ? 1 : env.weather === 'rain' ? .72 : 0;
      world.uniforms.uFlow.value.set(data?.flow.x ?? 0, data?.flow.z ?? 0);
      sky.intensity = .47 + env.light * .72;
      sun.intensity = .46 + env.light * (env.weather === 'clear' ? 1.57 : .81);
      (scene.fog as T.FogExp2).density = env.weather === 'fog' ? .0041 : env.weather === 'rain' ? .0027 : .0010;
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
      for (const kind of kinds) {
        const v = data?.vehicles.find(item => item.platform === kind);
        const tag = tags.current[kind];
        const group = vehicles[kind].group;
        group.visible = Boolean(v);
        reference[kind].visible = Boolean(v) && frame.layers.path;
        trails[kind].visible = Boolean(v && v.trail.length > 1) && frame.layers.trail;
        sensor[kind].visible = Boolean(v) && frame.layers.sensors;
        focus[kind].visible = Boolean(v) && frame.selected === kind;
        if (!v) {
          if (tag) tag.hidden = true;
          continue;
        }
        if (data !== snapshotBefore) {
          const nextPath = v.path.map(p => `${p.x},${p.z}`).join('|');
          if (previousPath[kind] !== nextPath) {
            trace(reference[kind], v.path, kind === 'uav' ? .69 : .61);
            previousPath[kind] = nextPath;
          }
          if (previousLength[kind] !== v.trail.length || data!.step < (snapshotBefore?.step ?? 0)) {
            trace(trails[kind], v.trail, .73);
            previousLength[kind] = v.trail.length;
          }
        }
        track(v, !snapshotBefore || t < snapshotBefore.time ? 1 : ratio, t);
      }
      goals.forEach((object, i) => {
        const p = data?.goals[i];
        object.visible = Boolean(p && frame.layers.path);
        if (p) object.position.set(p.x, .57, p.z);
      });
      const boat = data?.vehicles.find(v => v.platform === 'usv');
      wake.visible = Boolean(boat && boat.trail.length > 3 && boat.speed > 0.47);
      if (boat && (boat.trail.length !== wakeLength || data!.step < (snapshotBefore?.step ?? 0))) {
        updateWake(wake, boat.trail.slice(-18));
        wakeLength = boat.trail.length;
      }
      const subject = data?.vehicles.find(v => v.platform === frame.selected);
      if (subject && (frame.mode === 'follow' || frame.mode === 'device')) {
        const tip = vehicles[subject.platform].group.position;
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
      if (coordinates.current) coordinates.current.textContent = subject ? `E ${subject.x.toFixed(1)}    N ${(-subject.z).toFixed(1)}` : '局部坐标系';
      if (scale.current) {
        const m = 2 * camera.position.distanceTo(controls.target) * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / height;
        scale.current.style.width = `${Math.min(120, Math.max(20, 20 / m))}px`;
      }
      for (const kind of kinds) {
        const tag = tags.current[kind];
        if (!tag || !vehicles[kind].group.visible) continue;
        const p = vehicles[kind].group.position;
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

  return <div className="scene-viewport">
    <div ref={host} className={`webgl-host${addWaypoint ? ' marking' : ''}`} />
    {!available && <div className="viewport-fallback" style={{ backgroundImage: `url(${asset('generated/field-station.webp')})` }}><span>WebGL2 无法初始化 · 仿真计算仍可运行</span></div>}
    <div className="view-shade" />
    <div className="viewport-top">
      <div className="view-modes" aria-label="相机视角">
        {views.map(({ id, title, icon: Icon }) => <button type="button" key={id} title={`${title}视角`} aria-label={`${title}视角`} aria-pressed={mode === id}
          className={mode === id ? 'on' : ''} onClick={() => setMode(id)}><Icon size={15} /><span>{title}</span></button>)}
      </div>
      <div className="viewport-tools">
        <details><summary aria-label="图层" title="图层"><Layers3 size={16} /></summary><div className="layers-menu">
          {Object.entries(layerNames).map(([key, name]) => <label key={key}><input type="checkbox" checked={layers[key as keyof typeof layers]}
            onChange={event => setLayers({ ...layers, [key]: event.target.checked })} />{name}</label>)}
        </div></details>
        <button className="square" title="复位视角" aria-label="复位视角" onClick={() => { setMode('orbit'); setFocused(value => value + 1); }}><Scan size={16} /></button>
      </div>
    </div>
    <div className="view-compass"><div ref={north}><MoveUpRight size={25} /></div><b>N</b></div>
    {kinds.map(kind => <button key={kind} ref={element => { tags.current[kind] = element; }} type="button" hidden disabled={!available}
      onClick={() => onSelect(kind)} className={`world-tag ${kind}${selected === kind ? ' chosen' : ''}`}>
      {kind === 'uav' ? <MousePointer2 size={12} /> : <Anchor size={12} />}{kind.toUpperCase()}-01</button>)}
    <footer className="viewport-bottom">
      <div className="map-scale"><span ref={scale} /><b>20 m</b></div>
      <span ref={coordinates} className="world-coord">局部坐标系</span>
      <label className="quality"><span>画质</span><select value={quality} onChange={event => setQuality(event.target.value)} aria-label="渲染质量"><option value="normal">标准</option><option value="high">高</option></select></label>
    </footer>
  </div>;
}
