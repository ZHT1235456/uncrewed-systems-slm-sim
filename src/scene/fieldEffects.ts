import * as T from 'three';
import type { Environment, Point, Snapshot, Vehicle } from '../../simulation/types';

interface Particle {
  x: number; y: number; z: number; vx: number; vy: number; vz: number;
  age: number; life: number; width: number; type: 'mist' | 'dust' | 'chaff';
}

const mist = new T.Color(0xe5f6e2), dust = new T.Color(0xb3915a), chaff = new T.Color(0xe4c675);

export function buildFieldEffects(scene: T.Scene, surface: (point: Point) => number) {
  const size = 920, particles: Particle[] = [];
  const positions = new Float32Array(size * 3), colors = new Float32Array(size * 3), shapes = new Float32Array(size * 2);
  const shape = new T.BufferAttribute(shapes, 2).setUsage(T.DynamicDrawUsage);
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(positions, 3).setUsage(T.DynamicDrawUsage));
  geometry.setAttribute('puffColor', new T.BufferAttribute(colors, 3).setUsage(T.DynamicDrawUsage));
  geometry.setAttribute('shape', shape);
  const material = new T.ShaderMaterial({
    uniforms: { screenScale: { value: 720 } },
    transparent: true, depthWrite: false,
    vertexShader: `uniform float screenScale;
      attribute vec3 puffColor; attribute vec2 shape; varying vec4 tint;
      void main() {
        vec4 p = modelViewMatrix * vec4(position, 1.);
        tint = vec4(puffColor, shape.y);
        gl_Position = projectionMatrix * p;
        gl_PointSize = clamp(shape.x * screenScale / max(1.0, -p.z), 1., 86.);
      }`,
    fragmentShader: `varying vec4 tint;
      void main() {
        vec2 p = gl_PointCoord - .5;
        float r = length(p);
        float soft = 1.-smoothstep(.05,.49,r);
        gl_FragColor = vec4(tint.rgb, tint.a * soft * soft);
        #include <colorspace_fragment>
      }`,
  });
  const clouds = new T.Points(geometry, material);
  clouds.frustumCulled = false;
  clouds.renderOrder = 4;
  scene.add(clouds);
  const signals = new Map<number, { mesh: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>; start: number }>();
  let lastStep = -1;
  let lastObserved = 0;

  function emit(unit: Vehicle, body: T.Object3D, dt: number, air: Environment) {
    if (unit.platform !== 'ugv' && !unit.spraying) return;
    if (unit.platform === 'ugv' && unit.speed < .35) return;
    const spray = unit.platform === 'uav', seeds = !spray && unit.phase === 'work';
    const rate = (spray ? 116 : seeds ? 43 : 30) * dt;
    const count = Math.floor(rate) + Number(Math.random() < rate % 1);
    const yaw = body.rotation.y, frontX = Math.sin(yaw), frontZ = Math.cos(yaw);
    const windX = Math.sin(air.direction * Math.PI / 180) * air.wind * .17;
    const windZ = Math.cos(air.direction * Math.PI / 180) * air.wind * .17;
    for (let i = 0; i < count && particles.length < size; i++) {
      const spread = (Math.random() - .5) * (spray ? 6.8 : seeds ? 1.9 : .95), side = i % 2 ? 1 : -1;
      const x = body.position.x + frontZ * side * (spray ? 1.13 : .50) - frontX * (spray ? .68 : .76);
      const z = body.position.z - frontX * side * (spray ? 1.13 : .50) - frontZ * (spray ? .68 : .76);
      const y = spray ? body.position.y - .37 : surface({ x, z }) + (seeds ? .42 : .08);
      particles.push({ x, y, z, vx: frontZ * spread + windX - frontX * .75, vz: -frontX * spread + windZ - frontZ * .75,
        vy: spray ? -4.3 - Math.random() * 1.2 : seeds ? .9 + Math.random() * .83 : .36 + Math.random() * .62,
        life: spray ? .79 + Math.random() * .73 : seeds ? .26 + Math.random() * .28 : .56 + Math.random() * .66,
        age: 0, width: spray ? .32 + Math.random() * .37 : seeds ? .055 : .23 + Math.random() * .26,
        type: spray ? 'mist' : seeds ? 'chaff' : 'dust' });
    }
  }

  function pulses(data: Snapshot, now: number) {
    if (data.step < lastStep || data.observations.length < lastObserved) {
      particles.length = 0;
      lastObserved = 0;
      for (const pulse of signals.values()) pulse.start = -Infinity;
    }
    for (const item of data.observations.slice(lastObserved)) {
      if (!['forest-delivery', 'feed-delivery', 'forage-delivery', 'ridge-carry', 'land-delivery',
        'orchard-cargo', 'pasture-feed', 'woodland-cargo', 'tree-plant', 'fish-feed', 'open-sluice',
        'carry-leaves', 'return-silt', 'pond-supply'].includes(item.kind)) continue;
      let pulse = signals.get(item.target);
      if (!pulse) {
        const ring = new T.RingGeometry(.91, 1, 42).rotateX(-Math.PI / 2);
        const light = new T.MeshBasicMaterial({ color: item.platform === 'uav' ? 0xffd983 : 0xa8e0ae, depthWrite: false,
          transparent: true, opacity: 0, side: T.DoubleSide });
        const mesh = new T.Mesh(ring, light);
        mesh.position.set(item.x, surface(item) + .29, item.z);
        scene.add(mesh);
        signals.set(item.target, pulse = { mesh, start: now });
      }
      pulse.mesh.position.set(item.x, surface(item) + .29, item.z);
      pulse.mesh.visible = true;
      pulse.start = now;
    }
    lastStep = data.step;
    lastObserved = data.observations.length;
    for (const { mesh, start } of signals.values()) {
      const t = Math.min(1, (now - start) / 1750);
      mesh.visible = t < 1;
      mesh.scale.setScalar(1.8 + 5.2 * t);
      mesh.material.opacity = (1 - t) * .9;
    }
  }

  return {
    update(data: Snapshot | null, bodies: Map<string, { group: T.Object3D }>, air: Environment, dt: number, now: number, screenScale: number) {
      if (data) {
        pulses(data, now);
        if (data.status === 'running') for (const unit of data.vehicles) {
          const body = bodies.get(unit.id)?.group;
          if (body?.visible) emit(unit, body, dt, air);
        }
      }
      let drawn = 0;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.age += dt;
        if (p.age >= p.life) { particles[i] = particles[particles.length - 1]; particles.pop(); continue; }
        p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
        const ground = surface(p) + .05;
        if (p.y <= ground) { p.y = ground; p.vy = .10; p.life = Math.min(p.life, p.age + .24); }
        if (p.type !== 'dust') p.vy -= dt * (p.type === 'chaff' ? 6 : .85);
        const age = p.age / p.life;
        positions.set([p.x, p.y, p.z], drawn * 3);
        const tone = p.type === 'mist' ? mist : p.type === 'dust' ? dust : chaff;
        tone.toArray(colors, drawn * 3);
        shapes.set([p.width * (p.type === 'chaff' ? 1 : .62 + age * 2.25),
          (1 - age) * (p.type === 'mist' ? .50 : p.type === 'dust' ? .42 : .85)], drawn * 2);
        drawn++;
      }
      clouds.visible = drawn > 0;
      material.uniforms.screenScale.value = screenScale;
      geometry.setDrawRange(0, drawn);
      for (const item of Object.values(geometry.attributes)) item.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}
