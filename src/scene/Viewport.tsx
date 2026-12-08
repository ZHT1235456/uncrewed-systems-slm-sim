import { useEffect, useRef, useState } from 'react';
import { Anchor, Aperture, Compass, Crosshair, Layers3, Map as MapIcon, MousePointer2, PawPrint, Scan, Truck } from 'lucide-react';
import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { airmailDeck, airmailGround } from '../../simulation/airmail';
import { isLandTask, landMap, terrainHeight } from '../../simulation/land';
import { ecoWind, ecoWindHeading, isEcoTask } from '../../simulation/ecology';
import { fleetOf } from '../../simulation/fleet';
import type { EcoTask, Platform, Point, RunConfig, Site, Snapshot, Vehicle } from '../../simulation/types';
import { asset } from '../lib/assets';
import { GlassSelect } from '../components/GlassSelect';
import { buildVehicle } from './craft';
import { buildAgriculturalAircraft, buildFieldDog, loadB2 } from './fieldCraft';
import { buildFieldEffects } from './fieldEffects';
import { buildFieldRover } from './groundCraft';
import { buildLandWorld, landSurface } from './landWorld';
import { buildCargoBox } from './locations';
import { buildMissionObjects, buildWaterSampler, floatingNames } from './missionObjects';
import { buildWorld, routeColors } from './siteWorld';
import { buildMotionTrails, FlowPath } from './trails';

type Mode = 'orbit' | 'top' | 'follow' | 'device' | 'object';
const views = [
  { id: 'orbit', title: '自由', icon: Compass }, { id: 'top', title: '俯视', icon: MapIcon },
  { id: 'follow', title: '跟随', icon: Crosshair }, { id: 'device', title: '设备', icon: Aperture },
] as const;
const legendInitial = { path: true, trail: false, area: true, sensors: false, flow: false };
const layerNames = { path: '参考航线', trail: '实测轨迹', area: '测区边界', sensors: '传感范围', flow: '表面流场' };
const deviceIcons = { uav: MousePointer2, usv: Anchor, ugv: Truck, dog: PawPrint };
const habitats: Record<EcoTask, { camera: [number, number, number]; focus: [number, number, number] }> = {
  orchard: { camera: [146, 97, 163], focus: [-20, 4, -34] },
  grazing: { camera: [-194, 105, 127], focus: [-91, 31, -47] },
  woodland: { camera: [159, 127, 173], focus: [-37, 46, -49] },
  ricefish: { camera: [116, 94, 184], focus: [-21, 9, -25] },
  mulberry: { camera: [-176, 124, 227], focus: [0, 3, -20] },
};
const lobbyCameras: Partial<Record<Site['id'], { camera: [number, number, number]; focus: [number, number, number] }>> = {
  orchard: { camera: [113, 54, 133], focus: [-44, 3, -32] },
  grazing: { camera: [-220, 92, 131], focus: [-68, 28, -37] },
  woodland: { camera: [159, 110, 161], focus: [-38, 44, -35] },
  ricefish: { camera: [102, 58, 126], focus: [-43, 7, -36] },
  mulberry: { camera: [-144, 76, 168], focus: [19, 3, -25] },
  farm: { camera: [53, 177, 480], focus: [-151, 9, -46] },
  mountain: { camera: [177, 188, 301], focus: [-67, 41, 143] },
  windfarm: { camera: [471, 108, 330], focus: [301, 49, 89] },
  airmail: { camera: [95, 66, 115], focus: [-25, 0, -18] },
  freight: { camera: [79, 63, 105], focus: [-15, 0, -14] },
};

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
  const shape = new T.RingGeometry(radius * 0.90, radius, 48);
  shape.rotateX(-Math.PI / 2);
  return new T.Mesh(shape, new T.MeshBasicMaterial({ color, transparent: true, opacity: alpha, depthWrite: false, side: T.DoubleSide }));
}

function goalBeacon(radius: number, color: number) {
  const group = new T.Group();
  const outer = new T.Mesh(new T.RingGeometry(radius * 0.84, radius, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false, side: T.DoubleSide }));
  const pulse = new T.Mesh(new T.RingGeometry(radius * 0.56, radius * 0.72, 48).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.52, depthWrite: false, side: T.DoubleSide }));
  const beamHeight = Math.max(4.5, radius * 2.1);
  const beam = new T.Mesh(new T.CylinderGeometry(radius * 0.14, radius * 0.34, beamHeight, 16, 1, true),
    new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.18, depthWrite: false, side: T.DoubleSide }));
  beam.position.y = beamHeight * 0.5;
  const gem = new T.Mesh(new T.OctahedronGeometry(Math.max(0.55, radius * 0.24), 0),
    new T.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.25 }));
  gem.position.y = beamHeight * 0.62;
  group.add(outer, pulse, beam, gem);
  group.userData = { pulse, gem, baseY: beamHeight * 0.62 };
  return group;
}

function disposeObjects(...roots: (T.Object3D | null)[]) {
  const geometries = new Set<T.BufferGeometry>();
  const materials = new Set<T.Material>();
  for (const root of roots) root?.traverse(object => {
    if (!(object instanceof T.Mesh || object instanceof T.Line)) return;
    geometries.add(object.geometry);
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) materials.add(material);
  });
  geometries.forEach(geometry => geometry.dispose());
  materials.forEach(material => material.dispose());
}

function lobbyAircraft(site: Site, baseline: T.Vector3, center: T.Vector3) {
  const craft = isLandTask(site.id) ? buildAgriculturalAircraft(site.id === 'orchard' || site.id === 'farm') : buildVehicle('uav');
  const forward = center.clone().sub(baseline).normalize();
  const right = forward.clone().cross(new T.Vector3(0, 1, 0)).normalize();
  const at = baseline.clone().addScaledVector(forward, 30).addScaledVector(right, 7.3);
  at.y += 3.0;
  craft.group.traverse(part => { part.castShadow = false; });
  return { group: craft.group, update(t: number, visible: boolean) {
    craft.group.visible = visible;
    craft.group.position.copy(at).addScaledVector(right, 2.2 * Math.sin(t * .34)).addScaledVector(forward, 2.4 * Math.sin(t * .29));
    craft.group.position.y += Math.sin(t * 1.4) * .23;
    craft.group.rotation.set(.035 * Math.sin(t * .72), Math.atan2(forward.x, forward.z) + .54, .048 * Math.cos(t * .34), 'YXZ');
    craft.rotors.forEach((rotor, i) => { rotor.rotation.y = (i % 2 ? -1 : 1) * t * 33 + i; });
  } };
}

interface Props {
  site: Site;
  snapshot: Snapshot | null;
  config: RunConfig;
  selected: Platform | null;
  onSelect?: (kind: Platform) => void;
  selectedDevice?: string;
  onSelectDevice?: (id: string) => void;
  fullscreen?: boolean;
  addWaypoint?: (point: Point) => void;
  showPlan?: boolean;
  preview?: { point: Point | null; revision: number; poster?: string };
}

export function Viewport({ site, snapshot, config, selected, onSelect, selectedDevice, onSelectDevice, addWaypoint, showPlan = true, fullscreen = false, preview }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const tags = useRef(new Map<string, HTMLButtonElement>());
  const objectTags = useRef(new Map<number, HTMLButtonElement>());
  const scale = useRef<HTMLSpanElement>(null);
  const scaleLabel = useRef<HTMLElement>(null);
  const coordinates = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<Mode>('orbit');
  const quality = 'high';
  const [layers, setLayers] = useState(() => preview || isLandTask(site.id) ? { ...legendInitial, area: false } : legendInitial);
  const [available, setAvailable] = useState(true);
  const [focused, setFocused] = useState(0);
  const [object, setObject] = useState<number | null>(null);
  const objectId = snapshot?.floating.some(item => item.id === object) ? object : null;
  const view = mode === 'object' && objectId === null ? 'orbit' : mode;
  const selectedId = snapshot?.vehicles.find(v => v.id === selectedDevice || (!selectedDevice && v.platform === selected))?.id ?? snapshot?.vehicles[0]?.id;
  const previewMode = Boolean(preview);
  const current = useRef({ snapshot, config, selectedId, onSelect, onSelectDevice, mode: view, quality, layers, addWaypoint, focused, showPlan, objectId, fullscreen, preview });
  current.current = { snapshot, config, selectedId, onSelect, onSelectDevice, mode: view, quality, layers, addWaypoint, focused, showPlan, objectId, fullscreen, preview };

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
    const land = isLandTask(site.id) ? landMap(site.id) : null;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.outputColorSpace = T.SRGBColorSpace;
    renderer.toneMapping = T.ACESFilmicToneMapping;
    renderer.toneMappingExposure = land ? 1.13 : 1.16;
    renderer.shadowMap.type = T.PCFSoftShadowMap;
    renderer.domElement.setAttribute('aria-label', previewMode ? '三维场景预览' : '三维场景');
    renderer.domElement.dataset.renderer = 'three';
    node.prepend(renderer.domElement);

    const scene = new T.Scene();
    scene.background = new T.Color(0xcbe8fa);
    const fog = new T.FogExp2(0xcbe8fa, 0.00068);
    scene.fog = fog;
    const camera = new T.PerspectiveCamera(land ? 43 : 39, 1, land ? .5 : .45, land ? 11000 : 1450);
    const chartLayer = 1;
    camera.layers.enable(chartLayer);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.maxPolarAngle = Math.PI * 0.47;
    controls.minDistance = 22;
    controls.maxDistance = land ? 5800 : 440;
    const islandFlight = site.id === 'airmail';
    const preset = (previewMode ? lobbyCameras[site.id] : undefined) ?? (isEcoTask(site.id) ? habitats[site.id] : null);
    const baseline = preset ? new T.Vector3(...preset.camera) : site.id === 'farm' ? new T.Vector3(600, 465, 1045) :
      site.id === 'mountain' ? new T.Vector3(388, 778, 1030) :
      site.id === 'pasture' ? new T.Vector3(-546, 111, -38) :
      site.id === 'windfarm' ? new T.Vector3(820, 421, 1120) :
      islandFlight ? new T.Vector3(108, 126, 159) : site.id === 'freight' ? new T.Vector3(108, 109, 150) : new T.Vector3(149, 127, 163);
    const center = preset ? new T.Vector3(...preset.focus) : site.id === 'pasture' ? new T.Vector3(-335, 65, -237) : land ?
      new T.Vector3(-94, site.id === 'mountain' ? 76 : 24, site.id === 'mountain' ? -65 : 12) :
      new T.Vector3(site.id === 'airmail' || site.id === 'freight' ? -15 : 0, 0, -15);
    camera.position.copy(baseline);
    controls.target.copy(center);
    controls.update();

    const sky = new T.HemisphereLight(0xbfe4ff, 0x8d896d, 1.08);
    const sun = new T.DirectionalLight(0xfff5dd, 2.75);
    const bounce = new T.DirectionalLight(0xaad9ff, 0.45);
    const landSun = new T.Vector3(-720, 1350, 480);
    if (land) {
      sun.position.copy(landSun);
      bounce.position.set(620, 440, -520);
    } else {
      sun.position.set(-89, 138, 89);
      bounce.position.set(90, 62, -90);
    }
    sun.castShadow = true;
    sun.shadow.mapSize.set(land ? 2048 : 1536, land ? 2048 : 1536);
    Object.assign(sun.shadow.camera, land ? { left: -1200, right: 1200, top: 1200, bottom: -1200, far: 3200 } :
      { left: -140, right: 140, top: 120, bottom: -120, far: 350 });
    sun.shadow.normalBias = land ? .61 : .13;
    sun.shadow.autoUpdate = false;
    scene.add(sky, sun, sun.target, bounce);
    if (previewMode) {
      const fill = new T.DirectionalLight(0xe5f2ef, .57);
      fill.position.copy(baseline).add(new T.Vector3(-30, 44, 12));
      scene.add(fill);
    }
    const terrestrial = land ? buildLandWorld(scene, land, fog) : null;
    const world = terrestrial ? null : buildWorld(scene, site, fog, sun.position);
    const terrain = (p: Point) => land ? terrainHeight(land.id, p) : 0;
    const groundSurface = (p: Point) => land ? landSurface(land, p) : terrain(p);
    const effects = land && !previewMode ? buildFieldEffects(scene, groundSurface) : null;
    const trails = !previewMode ? buildMotionTrails(scene, groundSurface, chartLayer) : null;
    const unitPositions = new Map<string, T.Vector3>();
    let modelActive = true;
    let dogTemplate: T.Group | null = null;
    const b2 = land?.dogBase && !previewMode ? loadB2().then(model => {
      if (!modelActive) { disposeObjects(model); return null; }
      dogTemplate = model;
      return model;
    }, () => null) : null;
    const chartHeight = (p: Point) => land ? terrain(p) + 2.6 : Math.max(.58, airmailDeck(p) + .09);
    const area = land && !previewMode ? new T.Line(new T.BufferGeometry().setFromPoints([
      [-1,-1], [1,-1], [1,1], [-1,1], [-1,-1],
    ].map(([x, z]) => {
      const point = { x: x * land.width / 2, z: z * land.depth / 2 };
      return new T.Vector3(point.x, chartHeight(point), point.z);
    })), new T.LineDashedMaterial({ color: 0x496b55, dashSize: 15, gapSize: 12, opacity: .54, transparent: true })) : null;
    if (area) { area.computeLineDistances(); scene.add(area); }
    const missionObjects = buildMissionObjects(scene, site.id, chartLayer);
    function buildUnit(v: Vehicle) {
      const dog = v.platform === 'dog' ? buildFieldDog(groundSurface) : null;
      const craft = dog ?? (v.platform === 'ugv' ? buildFieldRover(['farm', 'orchard', 'grazing'].includes(site.id)) :
        land && v.platform === 'uav' ? buildAgriculturalAircraft(site.id === 'farm' || site.id === 'orchard') :
        { ...buildVehicle(v.platform === 'usv' ? 'usv' : 'uav', site.id === 'freight'), animate: undefined });
      if (dog && b2) void b2.then(model => {
        if (model && modelActive) { dog.attach(model); needsDraw = true; sun.shadow.needsUpdate = true; }
      });
      craft.group.userData.vehicleId = v.id;
      const direction = routeColors[v.platform];
      const reference = new FlowPath(direction, land ? (v.platform === 'dog' ? 1.15 : 1.7) : 1.15), trail = line(direction, false);
      const focus = circle(v.platform === 'dog' ? 1.8 : v.platform === 'uav' ? 2.6 : 3.4, direction, .87), sensor = circle(v.platform === 'uav' ? 14 : 10, direction, .43);
      const sampler = v.platform === 'usv' && site.id === 'sample' ? buildWaterSampler() : null;
      if (sampler) craft.group.add(sampler.group);
      [reference.mesh, trail, focus, sensor].forEach(item => item.layers.set(chartLayer));
      scene.add(craft.group, reference.mesh, trail, focus, sensor);
      return { ...craft, reference, trail, focus, sensor, sampler, samplerDrop: 0, rotorAngle: 0, rotorSpin: 0, pathKey: '', trailLength: 0 };
    }
    const vehicles = new Map<string, ReturnType<typeof buildUnit>>();
    const cargoModels = new Map<number, { parcel: T.Group; cord: T.Line<T.BufferGeometry, T.LineBasicMaterial> }>();
    const wake = world?.ocean.wake;
    let wakeLength = 0;
    let wakeBoat = '';
    const arrows = Array.from({ length: land || previewMode ? 0 : 40 }, (_, i) => new T.ArrowHelper(new T.Vector3(1, 0, 0),
      new T.Vector3(i % 8 * 29 - 109, .45, Math.floor(i / 8) * 36 - 67), 8, 0x326e83, 2.8, 1.1));
    const goals = Array.from({ length: previewMode ? 0 : 6 }, () => goalBeacon(land ? 8.2 : 2.6, 0x3ef0c0));
    if (wake) scene.add(wake);
    if (arrows.length || goals.length) scene.add(...arrows, ...goals);
    // Keep navigation annotations and the water's wake out of the reflected scene.
    const overlays = [world?.limits, area, wake, ...arrows, ...goals];
    overlays.forEach(object => object?.traverse(part => part.layers.set(chartLayer)));

    const pin = previewMode ? goalBeacon(land ? 5.6 : 2.2, 0xffcc33) : null;
    const flyover = previewMode && fleetOf(current.current.config).uav ? lobbyAircraft(site, baseline, center) : null;
    if (flyover) scene.add(flyover.group);
    const reduceMotion = previewMode ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
    const displacement = baseline.clone().sub(center);
    const flyFrom = { camera: new T.Vector3(), target: new T.Vector3() };
    const flyTo = { camera: new T.Vector3(), target: new T.Vector3() };
    let flightStart = 0;
    let previewRevision = -1;
    let nextPreviewFrame = 0;
    if (pin) { pin.traverse(part => part.layers.set(chartLayer)); pin.visible = false; scene.add(pin); }
    if (previewMode) {
      controls.autoRotateSpeed = .16;
      controls.addEventListener('start', () => { flightStart = 0; controls.autoRotate = false; });
    }

    let width = 1, height = 1;
    let needsDraw = true;
    const resize = () => {
      width = Math.max(1, node.clientWidth);
      height = Math.max(1, node.clientHeight);
      camera.aspect = width / height;
      if (previewMode) camera.setViewOffset(width, height, -Math.min(width * .041, 70), 0, width, height);
      else camera.updateProjectionMatrix();
      renderer.setSize(width, height);
      world?.ocean.resize(width, height, current.current.quality === 'high');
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
          current.current.onSelect?.(object.userData.platform as Platform);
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
    const previewStarted = previous;
    let qualityBefore = '';
    let viewBefore: Mode | '' = '';
    let focusBefore = -1;
    let objectBefore: number | null = null;
    let snapshotBefore: Snapshot | null = null;
    let frameBefore: typeof current.current | null = null;
    let nextIdleFrame = 0;
    let settleEnds = 0;
    let lastShadowTime = -1;
    let closeShadow = false;
    let followed = '';
    let followYaw = 0;
    const followAim = new T.Vector3();
    const desiredCam = new T.Vector3();
    const desiredAim = new T.Vector3();
    const track = (v: Vehicle, unit: ReturnType<typeof buildUnit>, ratio: number, dt: number, time: number, visualTime: number) => {
      const { group, rotors } = unit;
      const isGround = Boolean(land && (v.platform === 'dog' || v.platform === 'ugv'));
      const groundY = land ? landSurface(land, v) : islandFlight ? airmailGround(v) : 0;
      if (isGround && land) {
        // Lerp X/Z first, then sample rendered ground height across the wheel footprint so tires never sink
        const nx = T.MathUtils.lerp(group.position.x, v.x, ratio);
        const nz = T.MathUtils.lerp(group.position.z, v.z, ratio);
        let gy = landSurface(land, { x: nx, z: nz });
        if (v.platform === 'ugv') {
          const s = Math.sin(group.rotation.y), c = Math.cos(group.rotation.y);
          const front = landSurface(land, { x: nx + s * 0.58, z: nz + c * 0.58 });
          const rear = landSurface(land, { x: nx - s * 0.58, z: nz - c * 0.58 });
          gy = Math.max(gy, (front + rear) * 0.5) + 0.04;
        }
        group.position.set(nx, gy, nz);
      } else {
        const y = islandFlight ? Math.max(v.y, groundY + 1.95) : v.platform === 'usv' ? v.y + 0.12 : v.y;
        group.position.lerp(scratch.set(v.x, y, v.z), ratio);
      }
      const yaw = Math.atan2(Math.sin(v.yaw - group.rotation.y), Math.cos(v.yaw - group.rotation.y));
      group.rotation.set(-v.pitch, group.rotation.y + yaw * ratio, v.roll, 'YXZ');
      if (rotors.length) {
        const airborne = group.position.y > groundY + 1.45;
        const active = v.phase !== 'wait' && v.phase !== 'complete' && v.phase !== 'abort';
        const targetSpin = airborne || active ? 1 : 0;
        unit.rotorSpin += (targetSpin - unit.rotorSpin) * (1 - Math.exp(-dt * 6));
        unit.rotorAngle += dt * 43.7 * unit.rotorSpin;
        rotors.forEach((rotor, i) => { rotor.rotation.y = (i % 2 ? -1 : 1) * unit.rotorAngle + i * 1.1; });
      }
      unit.animate?.(v, land ? visualTime : time);
      unit.focus.position.set(v.x, land ? terrain(v) + .31 : islandFlight ? chartHeight(v) : .48, v.z);
      unit.sensor.position.set(v.x, land ? terrain(v) + .31 : islandFlight ? chartHeight(v) : .47, v.z);
    };

    const render = (now: number) => {
      if (node.clientWidth <= 1) {
        previous = now;
        raf = requestAnimationFrame(render);
        return;
      }
      if (previewMode && now < nextPreviewFrame) {
        raf = requestAnimationFrame(render);
        return;
      }
      if (previewMode) nextPreviewFrame = now + 34;
      const frame = current.current;
      const data = frame.snapshot;
      if (frameBefore !== frame) {
        settleEnds = now + 250;
        frameBefore = frame;
      }
      const env = frame.config.environment;
      const dt = Math.min((now - previous) / 1000, 0.06);
      previous = now;
      const ratio = 1 - Math.exp(-dt * 10);
      if (qualityBefore !== frame.quality) {
        renderer.shadowMap.enabled = true;
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, previewMode ? 1 : frame.quality === 'high' ? 2 : 1.25));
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
          if (frame.mode === 'top') camera.position.set(center.x, land ? land.depth * 1.02 : 245, center.z + .13);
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
      const previewTime = previewMode && !reduceMotion?.matches ? (now - previewStarted) / 1000 : t;
      if (frame.preview && previewRevision !== frame.preview.revision) {
        const point = frame.preview.point;
        previewRevision = frame.preview.revision;
        controls.autoRotate = !point && !reduceMotion?.matches;
        if (point) {
          const altitude = land ? groundSurface(point) : islandFlight ? airmailDeck(point) : .44;
          flyTo.target.set(point.x, altitude, point.z);
          flyTo.camera.copy(flyTo.target).addScaledVector(displacement, Math.min(.74, (land ? 92 : 38) / displacement.length()));
          if (land) flyTo.camera.y = Math.max(flyTo.camera.y, groundSurface(flyTo.camera) + 9);
          pin?.position.set(point.x, altitude + (land ? 1.7 : .46), point.z);
        } else {
          flyTo.target.copy(center);
          flyTo.camera.copy(baseline);
        }
        if (pin) pin.visible = Boolean(point);
        flyFrom.target.copy(controls.target);
        flyFrom.camera.copy(camera.position);
        flightStart = now;
      }
      if (flightStart) {
        const progress = reduceMotion?.matches ? 1 : Math.min(1, (now - flightStart) / 740);
        const ease = progress * progress * (3 - 2 * progress);
        controls.target.lerpVectors(flyFrom.target, flyTo.target, ease);
        camera.position.lerpVectors(flyFrom.camera, flyTo.camera, ease);
        if (land) camera.position.y = Math.max(camera.position.y, groundSurface(camera.position) + 5);
        if (progress === 1) flightStart = 0;
        needsDraw = true;
      }
      if (reduceMotion?.matches) controls.autoRotate = false;
      flyover?.update(previewTime, !frame.preview?.point && !flightStart);
      terrestrial?.update(previewTime, env, data);
      world?.ocean.update(previewTime, env, data?.flow);
      world?.people?.update(previewTime, data);
      sky.intensity = .46 + env.light * .66;
      sun.intensity = .55 + env.light * (env.weather === 'clear' ? 2.18 : .95);
      if (area) area.visible = frame.layers.area;
      if (world) world.limits.visible = frame.layers.area;
      world?.markers.forEach((marker, i) => { marker.position.y = env.wave * .12 * Math.sin(t * 1.42 + i * 1.22); });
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
        unit.reference.mesh.visible = v.path.length > 1 && v.phase !== 'complete' && frame.showPlan && frame.layers.path;
        if (unit.reference.mesh.visible) {
          const lookahead = frame.selectedId === v.id ? (land ? 240 : 160) : (land ? 130 : 85);
          unit.reference.tick(now * 0.001, v.distance, lookahead);
        }
        unit.trail.visible = v.trail.length > 1 && frame.showPlan && frame.layers.trail;
        unit.sensor.visible = frame.layers.sensors;
        unit.focus.visible = frame.selectedId === v.id && (frame.showPlan || !frame.fullscreen);
        if (data !== snapshotBefore) {
          const nextPath = v.path.map(p => `${p.x},${p.z}`).join('|');
          if (unit.pathKey !== nextPath) {
            unit.reference.setPath(v.path, land || islandFlight ? chartHeight : v.platform === 'uav' ? .78 : .61);
            unit.pathKey = nextPath;
          }
          if (unit.trailLength !== v.trail.length || data!.step <= (snapshotBefore?.step ?? -1)) {
            trace(unit.trail, v.trail, land || islandFlight ? chartHeight : .73);
            unit.trailLength = v.trail.length;
          }
        }
        track(v, unit, fresh || !snapshotBefore || t < snapshotBefore.time ? 1 : ratio, dt, t, now / 1000);
        if (unit.sampler) {
          unit.samplerDrop = T.MathUtils.lerp(unit.samplerDrop, v.phase === 'observe' && v.speed < 1.25 ? 1 : 0, ratio * .65);
          unit.sampler.lower(unit.samplerDrop);
        }
      }
      for (const [id, unit] of vehicles) if (!visibleUnits.has(id)) {
        unit.group.visible = unit.reference.mesh.visible = unit.trail.visible = unit.focus.visible = unit.sensor.visible = false;
      }
      if (trails && data) {
        unitPositions.clear();
        for (const v of data.vehicles) {
          const u = vehicles.get(v.id);
          if (u?.group.visible) unitPositions.set(v.id, u.group.position);
        }
        trails.update(data.vehicles, unitPositions, t, now / 1000);
      }
      const presentCargo = new Set<number>();
      for (const item of data?.cargo ?? []) {
        let model = cargoModels.get(item.id);
        if (!model) {
          const parcel = buildCargoBox(Boolean(land) || site.id === 'airmail');
          const segment = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(6), 3));
          const cord = new T.Line(segment, new T.LineBasicMaterial({ color: 0x504637 }));
          cord.frustumCulled = false;
          model = { parcel, cord };
          cargoModels.set(item.id, model);
          scene.add(parcel, cord);
        }
        const { parcel: mesh, cord } = model;
        presentCargo.add(item.id);
        mesh.visible = true;
        cord.visible = false;
        const carrier = item.carrier ? vehicles.get(item.carrier) : undefined;
        const unit = item.carrier ? data?.vehicles.find(v => v.id === item.carrier) : undefined;
        if (carrier?.group.visible) {
          mesh.position.copy(carrier.group.position);
          if (land && unit?.platform === 'uav') {
            mesh.scale.setScalar(.44);
            const lowering = unit.phase === 'deliver';
            const drop = groundSurface(unit) + .16;
            mesh.position.y = lowering ? Math.max(drop, mesh.position.y - 7) : Math.max(drop, mesh.position.y - 1.15);
            mesh.position.x += lowering ? .035 * Math.sin(now / 690) : .11 * Math.sin(now / 380);
            const verts = cord.geometry.attributes.position;
            const p = carrier.group.position;
            verts.setXYZ(0, p.x, p.y - .28, p.z);
            verts.setXYZ(1, mesh.position.x, mesh.position.y + .36, mesh.position.z);
            verts.needsUpdate = true;
            cord.visible = p.y > mesh.position.y + .8;
          } else if (land && unit?.platform === 'dog') {
            mesh.scale.setScalar(.31);
            mesh.position.y += .70;
          } else if (!land && site.id === 'freight') {
            // Lock cargo box squarely inside the freighter's railed aft cargo cradle, rotated with the hull
            const yaw = carrier.group.rotation.y;
            const aft = -0.65;
            mesh.scale.setScalar(.84);
            mesh.position.x += Math.sin(yaw) * aft;
            mesh.position.z += Math.cos(yaw) * aft;
            mesh.position.y += 0.96;
            mesh.rotation.set(carrier.group.rotation.x, yaw, carrier.group.rotation.z, 'YXZ');
          } else {
            mesh.scale.setScalar(land ? .50 : site.id === 'airmail' ? .52 : .85);
            mesh.position.y += land ? .86 : site.id === 'airmail' ? -.64 : .86;
            mesh.position.z += land ? -.11 : site.id === 'airmail' ? 0 : -0.32;
            mesh.rotation.y = carrier.group.rotation.y;
          }
        } else {
          if (land) mesh.scale.setScalar(.48);
          else if (site.id === 'airmail') mesh.scale.setScalar(.54);
          else mesh.scale.setScalar(.84);
          const at = item.status === 'delivered' ? item.destination : item.pickup;
          if (!land && site.id === 'freight') {
            // Keep waiting/delivered freight boxes on the solid concrete wharf/berth deck instead of floating in water
            if (item.status === 'waiting') {
              mesh.position.set(site.home.usv.x - 18 + (item.id - 1) * 3.1, 1.44, site.home.usv.z + 18.2);
            } else {
              mesh.position.set(at.x + ((item.id % 3) - 1) * 2.2, 0.96, at.z - 7.8);
            }
            mesh.rotation.set(0, 0, 0);
          } else {
            const shift = item.status === 'delivered' ? land ? 0 : site.id === 'airmail' ? -2.2 : -6 : (item.id % 3 - 1) * 1.62;
            mesh.position.set(at.x + (item.status === 'waiting' && islandFlight ? 2.2 : 0),
              land ? landSurface(land, { x: at.x, z: at.z + shift }) : islandFlight ? airmailDeck(at) : .56, at.z + shift);
            mesh.rotation.set(0, 0, 0);
          }
        }
      }
      for (const [id, { parcel, cord }] of cargoModels) if (!presentCargo.has(id)) parcel.visible = cord.visible = false;
      const localAir = site.id === 'orchard' ? { ...env, wind: ecoWind(env, t), direction: ecoWindHeading(env, t) } : env;
      effects?.update(data, vehicles, localAir, dt, now, height * renderer.getPixelRatio() * 1.25);
      goals.forEach((object, i) => {
        const p = data?.goals[i];
        object.visible = Boolean(p && (land || ['sample', 'energy', 'recovery'].includes(frame.config.mission.task)) && frame.showPlan && frame.layers.path);
        if (p) {
          object.position.set(p.x, land ? terrain(p) + .55 : .45, p.z);
          const { pulse, gem, baseY } = object.userData as { pulse: T.Mesh; gem: T.Mesh; baseY: number };
          const phase = (now * 0.002 + i * 0.7) % 1;
          pulse.scale.setScalar(0.85 + phase * 0.65);
          (pulse.material as T.MeshBasicMaterial).opacity = (1 - phase) * 0.65;
          gem.position.y = baseY + Math.sin(now * 0.003 + i) * 0.45;
          gem.rotation.y = now * 0.0018 + i;
        }
      });
      if (pin?.visible) {
        const { pulse, gem, baseY } = pin.userData as { pulse: T.Mesh; gem: T.Mesh; baseY: number };
        const phase = (now * 0.0018) % 1;
        pulse.scale.setScalar(0.85 + phase * 0.65);
        (pulse.material as T.MeshBasicMaterial).opacity = (1 - phase) * 0.72;
        gem.position.y = baseY + Math.sin(now * 0.0032) * 0.42;
        gem.rotation.y = now * 0.002;
      }
      const subject = data?.vehicles.find(v => v.id === frame.selectedId);
      if (land) {
        const close = Boolean(subject && (frame.mode === 'follow' || frame.mode === 'device'));
        const target = subject ? vehicles.get(subject.id)?.group.position : undefined;
        if (close !== closeShadow) {
          const extent = close ? 38 : 1200;
          Object.assign(sun.shadow.camera, { left: -extent, right: extent, top: extent, bottom: -extent, far: close ? 190 : 3200 });
          sun.shadow.camera.updateProjectionMatrix();
          sun.shadow.normalBias = close ? .046 : .61;
          sun.shadow.needsUpdate = true;
          closeShadow = close;
          if (!close) { sun.target.position.set(0, 0, 0); sun.position.copy(landSun); }
        }
        if (close && target && sun.target.position.distanceToSquared(target) > .6) {
          sun.target.position.copy(target);
          sun.position.copy(target).addScaledVector(landSun, .049);
          sun.shadow.needsUpdate = true;
        }
      }
      const boat = subject?.platform === 'usv' ? subject : data?.vehicles.find(v => v.platform === 'usv' && v.speed > .47);
      if (wake) wake.visible = Boolean(boat && boat.trail.length > 3 && boat.speed > 0.47);
      if (world && boat && (boat.id !== wakeBoat || boat.trail.length !== wakeLength || data!.step < (snapshotBefore?.step ?? 0))) {
        world.ocean.setWake(boat.trail.slice(-18));
        wakeLength = boat.trail.length;
        wakeBoat = boat.id;
      }
      if (objectPosition) {
        camera.position.add(scratch.copy(objectPosition).sub(controls.target));
        controls.target.copy(objectPosition);
        needsDraw = controls.update(dt) || needsDraw;
      } else if (subject && (frame.mode === 'follow' || frame.mode === 'device')) {
        const tip = vehicles.get(subject.id)!.group.position;
        const next = frame.mode + subject.id;
        const freshFollow = next !== followed;
        followed = next;

        // Gimbal-stabilized yaw, position, and lookAt damping to absorb 10 Hz snapshots and sharp turns
        if (freshFollow) {
          followYaw = subject.yaw;
        } else {
          const yawDiff = Math.atan2(Math.sin(subject.yaw - followYaw), Math.cos(subject.yaw - followYaw));
          followYaw += yawDiff * (1 - Math.exp(-dt * 2.8));
        }
        const direction = { x: Math.sin(followYaw), z: Math.cos(followYaw) };
        const posEase = freshFollow ? 1 : 1 - Math.exp(-dt * 4.2);
        const aimEase = freshFollow ? 1 : 1 - Math.exp(-dt * 6.5);

        if (frame.mode === 'follow') {
          const dog = subject.platform === 'dog', car = subject.platform === 'ugv';
          const back = dog ? 2.8 : car ? 4.4 : land ? 7.5 : 22;
          const up = dog ? 1.8 : car ? 2.7 : land ? 3.9 : 14.5;
          const lateral = dog ? 1.3 : car ? 2.4 : subject.platform === 'uav' ? (land ? 3.5 : 7) : 10;
          desiredCam.set(tip.x - direction.x * back + direction.z * lateral, tip.y + up,
            tip.z - direction.z * back - direction.x * lateral);
          desiredAim.set(tip.x + direction.x * (land ? .45 : 3.5), tip.y + (dog ? .54 : car ? .65 : land ? -.55 : -1.5),
            tip.z + direction.z * (land ? .45 : 3.5));
        } else {
          desiredCam.set(tip.x + direction.x * 3.2, tip.y + 2.1, tip.z + direction.z * 3.2);
          desiredAim.set(tip.x + direction.x * 48, .4, tip.z + direction.z * 48);
          if (land) desiredAim.y = terrain(desiredAim) + (subject.platform === 'uav' ? 18 : 2);
        }
        if (land) desiredCam.y = Math.max(desiredCam.y, groundSurface(desiredCam) + 1.45);
        camera.position.lerp(desiredCam, posEase);
        if (land) camera.position.y = Math.max(camera.position.y, groundSurface(camera.position) + 1.15);
        followAim.lerp(desiredAim, aimEase);
        aim.copy(followAim);
        camera.lookAt(aim);
        needsDraw = true;
      } else {
        followed = '';
        needsDraw = controls.update(dt) || needsDraw;
        if (land && frame.mode === 'orbit') {
          const minCamY = groundSurface(camera.position) + 2.2;
          if (camera.position.y < minCamY) camera.position.y = minCamY;
        }
      }
      camera.updateMatrixWorld();
      if (land) {
        const referenceTarget = subject && (frame.mode === 'follow' || frame.mode === 'device') ? aim : controls.target;
        const camDist = camera.position.distanceTo(referenceTarget);
        const desiredNear = T.MathUtils.clamp(camDist * 0.012, 0.22, 55);
        if (Math.abs(camera.near - desiredNear) / camera.near > 0.12) {
          camera.near = desiredNear;
          camera.updateProjectionMatrix();
        }
      }
      const coordinate = objectPosition ?? subject;
      if (coordinates.current) coordinates.current.textContent = coordinate ? `E ${coordinate.x.toFixed(1)}    N ${(-coordinate.z).toFixed(1)}` : '局部坐标系';
      if (scale.current && scaleLabel.current) {
        const reference = subject && (frame.mode === 'follow' || frame.mode === 'device') ? aim : controls.target;
        const m = 2 * camera.position.distanceTo(reference) * Math.tan(T.MathUtils.degToRad(camera.fov / 2)) / height;
        const unit = [500, 200, 100, 50, 20, 10, 5, 2, 1, .5, .2].find(size => size / m <= 116) ?? .2;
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
        const farGroup = Boolean(land && camera.position.distanceTo(controls.target) > 470 && frame.mode === 'orbit');
        tag.hidden = Math.abs(scratch.x) >= .92 || Math.abs(scratch.y) >= .94 || scratch.z >= 1 || frame.mode === 'device' ||
          (farGroup && id !== frame.selectedId);
        if (!tag.hidden) tag.style.transform = `translate(${(scratch.x + 1) * width / 2}px, ${(1 - scratch.y) * height / 2}px)`;
      }
      snapshotBefore = data;
      const hasFlowingRoute = frame.showPlan && frame.layers.path && (data?.vehicles.length ?? 0) > 0;
      if (needsDraw || hasFlowingRoute || previewTime !== t || data?.status === 'running' || now < settleEnds || now >= nextIdleFrame) {
        renderer.render(scene, camera);
        if (!renderer.domElement.dataset.drawn) renderer.domElement.dataset.drawn = 'true';
        needsDraw = false;
        nextIdleFrame = now + 500;
      }
      raf = requestAnimationFrame(render);
    };
    raf = requestAnimationFrame(render);
    return () => {
      cancelAnimationFrame(raf);
      modelActive = false;
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', press);
      renderer.domElement.removeEventListener('pointerup', click);
      controls.dispose();
      disposeObjects(scene, dogTemplate);
      effects?.dispose();
      trails?.dispose();
      terrestrial?.dispose();
      world?.disposeTextures();
      sun.shadow.dispose();
      renderer.dispose();
      if (previewMode) renderer.forceContextLoss();
      renderer.domElement.remove();
    };
  }, [site, previewMode]);

  return <div className={`scene-viewport${fullscreen ? ' stage-canvas' : ''}${previewMode ? ' scene-preview' : ''}`}>
    {preview?.poster && <div className="preview-poster" style={{ backgroundImage: `url("${preview.poster}")` }} aria-hidden="true" />}
    <div ref={host} className={`webgl-host${addWaypoint ? ' marking' : ''}`} />
    {!available && !previewMode && <div className="viewport-fallback" style={{ backgroundImage: `url(${asset('generated/field-station.webp')})` }}><span>三维画面未启动</span></div>}
    {!available && previewMode && <span className="preview-offline" role="status">{preview?.poster ? '场景静态预览' : '三维预览不可用'}</span>}
    {previewMode ? null : <>
    <div className="view-shade" />
    <div className="viewport-top">
      <div className="view-modes" aria-label="相机视角">
        {views.map(({ id, title, icon: Icon }) => <button type="button" key={id} title={`${title}视角`} aria-label={`${title}视角`} aria-pressed={view === id}
          className={view === id ? 'on' : ''} onClick={() => { setObject(null); setMode(id); }}><Icon size={15} /><span>{title}</span></button>)}
      </div>
      <div className="viewport-tools">
        <details><summary aria-label="图层" title="图层"><Layers3 size={16} /></summary><div className="layers-menu">
          {Object.entries(layerNames).filter(([key]) => key !== 'flow' || !isLandTask(site.id)).map(([key, name]) => <label key={key}>
            <input type="checkbox" checked={layers[key as keyof typeof layers]}
              onChange={event => setLayers({ ...layers, [key]: event.target.checked })} />{name}</label>)}
        </div></details>
        <button className="square" title="复位视角" aria-label="复位视角" onClick={() => { focusObject(null); setFocused(value => value + 1); }}><Scan size={16} /></button>
      </div>
    </div>
    {snapshot?.vehicles.map(v => {
      const Icon = deviceIcons[v.platform];
      return <button key={v.id} ref={element => { if (element) tags.current.set(v.id, element); else tags.current.delete(v.id); }} type="button" hidden disabled={!available}
      onClick={() => { onSelectDevice?.(v.id); onSelect?.(v.platform); if (fullscreen) { setObject(null); setMode('follow'); } }} className={`world-tag ${v.platform}${selectedId === v.id ? ' chosen' : ''}`}>
        <Icon size={12} />{v.id}</button>;
    })}
    {snapshot?.floating.map(item => <button key={item.id} type="button" hidden disabled={!available}
      ref={element => { if (element) objectTags.current.set(item.id, element); else objectTags.current.delete(item.id); }}
      className={`world-tag float-tag ${item.status}`} aria-label={`观察 ${floatingNames[item.kind]} D-${String(item.id).padStart(2, '0')}`}
      onClick={() => focusObject(item.id)}>D-{String(item.id).padStart(2, '0')}</button>)}
    <footer className="viewport-bottom">
      <div className="map-scale"><span ref={scale} /><b ref={scaleLabel}>20 m</b></div>
      <span ref={coordinates} className="world-coord">局部坐标系</span>
      {Boolean(snapshot?.floating.length) && <div className="object-focus-wrap">
        <GlassSelect ariaLabel="观察漂浮物" value={objectId ?? 0}
          options={[{ value: 0, label: '观察漂浮物' }, ...snapshot!.floating.map(item => ({
            value: item.id, label: `D-${String(item.id).padStart(2, '0')} · ${floatingNames[item.kind]}`,
          }))]}
          onChange={id => focusObject(id || null)} direction="up" align="right" mono={false} />
      </div>}
    </footer></>}
  </div>;
}
