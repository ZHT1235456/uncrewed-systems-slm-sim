import * as T from 'three';
import type { Point, Vehicle } from '../../simulation/types';

interface Stamp {
  x: number;
  y: number;
  z: number;
  yaw: number;
  born: number;
  life: number;
  scaleX: number;
  scaleZ: number;
}

class DecalPool {
  readonly mesh: T.InstancedMesh;
  private readonly items: Stamp[] = [];
  private cursor = 0;
  private readonly dummy = new T.Object3D();
  private readonly baseColor: T.Color;
  private readonly fadeColor = new T.Color();

  constructor(geometry: T.BufferGeometry, color: number, maxCount: number, opacity: number) {
    this.baseColor = new T.Color(color);
    const mat = new T.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    this.mesh = new T.InstancedMesh(geometry, mat, maxCount);
    this.mesh.instanceMatrix.setUsage(T.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  add(stamp: Stamp) {
    if (this.items.length < this.mesh.instanceMatrix.count) {
      this.items.push(stamp);
    } else {
      this.items[this.cursor] = stamp;
      this.cursor = (this.cursor + 1) % this.mesh.instanceMatrix.count;
    }
  }

  update(now: number) {
    let active = 0;
    for (let i = 0; i < this.items.length; i++) {
      const s = this.items[i];
      const age = (now - s.born) / s.life;
      if (age < 0 || age >= 1) continue;
      const fade = (1 - age) * (1 - age);
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.rotation.set(0, s.yaw, 0);
      this.dummy.scale.set(s.scaleX * (0.65 + 0.35 * fade), 1, s.scaleZ * (0.65 + 0.35 * fade));
      this.dummy.updateMatrix();
      this.mesh.setMatrixAt(active, this.dummy.matrix);
      this.fadeColor.copy(this.baseColor).multiplyScalar(0.55 + 0.45 * fade);
      this.mesh.setColorAt(active, this.fadeColor);
      active++;
    }
    this.mesh.count = active;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }

  clear() {
    this.items.length = 0;
    this.cursor = 0;
    this.mesh.count = 0;
  }

  dispose() {
    this.mesh.geometry.dispose();
    (this.mesh.material as T.Material).dispose();
  }
}

interface RibbonSample {
  x: number;
  y: number;
  z: number;
  t: number;
}

class FadingRibbon {
  readonly mesh: T.Mesh;
  private readonly samples: RibbonSample[] = [];
  private readonly maxSamples: number;
  private readonly positions: Float32Array;
  private readonly alphas: Float32Array;
  private readonly geometry: T.BufferGeometry;
  private readonly material: T.ShaderMaterial;
  private readonly life: number;
  private readonly width: number;
  private readonly widen: number;

  constructor(color: number, width: number, life: number, widen = 0, maxSamples = 64) {
    this.maxSamples = maxSamples;
    this.life = life;
    this.width = width;
    this.widen = widen;
    this.positions = new Float32Array(maxSamples * 2 * 3);
    this.alphas = new Float32Array(maxSamples * 2);
    const indices: number[] = [];
    for (let i = 0; i < maxSamples - 1; i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.geometry = new T.BufferGeometry();
    this.geometry.setAttribute('position', new T.BufferAttribute(this.positions, 3));
    this.geometry.setAttribute('aAlpha', new T.BufferAttribute(this.alphas, 1));
    this.geometry.setIndex(indices);
    this.geometry.setDrawRange(0, 0);

    this.material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      uniforms: { uColor: { value: new T.Color(color) } },
      vertexShader: `
        attribute float aAlpha;
        varying float vAlpha;
        void main() {
          vAlpha = aAlpha;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.004) discard;
          gl_FragColor = vec4(uColor, vAlpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
  }

  push(x: number, y: number, z: number, now: number) {
    const last = this.samples[this.samples.length - 1];
    if (!last || Math.hypot(x - last.x, z - last.z, y - last.y) >= 0.65) {
      this.samples.push({ x, y, z, t: now });
      if (this.samples.length > this.maxSamples) this.samples.shift();
    } else {
      last.x = x; last.y = y; last.z = z; last.t = now;
    }
  }

  update(now: number) {
    while (this.samples.length > 0 && now - this.samples[0].t > this.life) this.samples.shift();
    const n = this.samples.length;
    if (n < 2) {
      this.geometry.setDrawRange(0, 0);
      return;
    }
    for (let i = 0; i < n; i++) {
      const s = this.samples[i];
      const prev = this.samples[Math.max(0, i - 1)];
      const next = this.samples[Math.min(n - 1, i + 1)];
      let dx = next.x - prev.x, dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const age = T.MathUtils.clamp((now - s.t) / this.life, 0, 1);
      const fade = (1 - age) * (1 - age) * Math.min(1, i / 2);
      const halfW = (this.width * (0.28 + 0.72 * (1 - age)) + this.widen * age) * 0.5;
      const sx = -dz * halfW, sz = dx * halfW;
      const vIdx = i * 2;
      this.positions[vIdx * 3 + 0] = s.x - sx;
      this.positions[vIdx * 3 + 1] = s.y;
      this.positions[vIdx * 3 + 2] = s.z - sz;
      this.positions[(vIdx + 1) * 3 + 0] = s.x + sx;
      this.positions[(vIdx + 1) * 3 + 1] = s.y;
      this.positions[(vIdx + 1) * 3 + 2] = s.z + sz;
      this.alphas[vIdx] = fade * 0.56;
      this.alphas[vIdx + 1] = fade * 0.56;
    }
    (this.geometry.attributes.position as T.BufferAttribute).needsUpdate = true;
    (this.geometry.attributes.aAlpha as T.BufferAttribute).needsUpdate = true;
    this.geometry.setDrawRange(0, (n - 1) * 6);
  }

  clear() {
    this.samples.length = 0;
    this.geometry.setDrawRange(0, 0);
  }

  dispose() {
    this.geometry.dispose();
    this.material.dispose();
  }
}

export function buildMotionTrails(scene: T.Scene, groundSurface: (p: Point) => number, chartLayer: number) {
  const group = new T.Group();
  const tireGeo = new T.PlaneGeometry(0.32, 0.72).rotateX(-Math.PI / 2);
  const pawGeo = new T.CircleGeometry(0.16, 10).rotateX(-Math.PI / 2);
  const tires = new DecalPool(tireGeo, 0x4b3f2e, 600, 0.42);
  const paws = new DecalPool(pawGeo, 0x3f372c, 420, 0.48);
  tires.mesh.layers.set(chartLayer);
  paws.mesh.layers.set(chartLayer);
  group.add(tires.mesh, paws.mesh);
  scene.add(group);

  const ribbons = new Map<string, FadingRibbon>();
  const lastStamp = new Map<string, { x: number; z: number; step: number }>();
  let lastClock = 0;

  function update(vehicles: Vehicle[], positions: Map<string, T.Vector3>, simTime: number, visualNow: number) {
    // Reset cleanly when simulation resets or rewinds
    if (simTime < lastClock - 0.1) {
      tires.clear();
      paws.clear();
      ribbons.forEach(r => r.clear());
      lastStamp.clear();
    }
    lastClock = simTime;

    for (const v of vehicles) {
      const pos = positions.get(v.id);
      if (!pos) continue;
      const moving = v.speed > 0.15 && v.phase !== 'wait' && v.phase !== 'complete';

      if (v.platform === 'uav' || v.platform === 'usv') {
        let ribbon = ribbons.get(v.id);
        if (!ribbon) {
          ribbon = v.platform === 'uav'
            ? new FadingRibbon(0x28e2bc, 0.58, 4.2, 0.25, 64)
            : new FadingRibbon(0xdff5f7, 1.35, 6.5, 2.4, 64);
          ribbon.mesh.layers.set(chartLayer);
          group.add(ribbon.mesh);
          ribbons.set(v.id, ribbon);
        }
        if (moving) {
          const y = v.platform === 'usv' ? 0.14 : pos.y - 0.08;
          ribbon.push(pos.x, y, pos.z, visualNow);
        }
      } else if (moving) {
        const prev = lastStamp.get(v.id);
        const strideLen = v.platform === 'ugv' ? 1.15 : 0.62;
        if (!prev || Math.hypot(pos.x - prev.x, pos.z - prev.z) >= strideLen) {
          const step = (prev?.step ?? 0) + 1;
          lastStamp.set(v.id, { x: pos.x, z: pos.z, step });
          const sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
          if (v.platform === 'ugv') {
            for (const side of [-0.52, 0.52]) {
              const sx = pos.x + cos * side, sz = pos.z - sin * side;
              tires.add({ x: sx, y: groundSurface({ x: sx, z: sz }) + 0.06, z: sz, yaw: v.yaw, born: visualNow, life: 11, scaleX: 1, scaleZ: 1 });
            }
          } else {
            const side = (step % 2 ? 1 : -1) * 0.21;
            const sx = pos.x + cos * side, sz = pos.z - sin * side;
            paws.add({ x: sx, y: groundSurface({ x: sx, z: sz }) + 0.05, z: sz, yaw: v.yaw, born: visualNow, life: 9.5, scaleX: 0.9, scaleZ: 1.25 });
          }
        }
      }
    }

    tires.update(visualNow);
    paws.update(visualNow);
    ribbons.forEach(r => r.update(visualNow));
  }

  function dispose() {
    tires.dispose();
    paws.dispose();
    ribbons.forEach(r => r.dispose());
    scene.remove(group);
  }

  return { update, dispose };
}

/** Animated directional chevron ribbon for planned reference routes */
export class FlowPath {
  readonly mesh: T.Mesh;
  private readonly material: T.ShaderMaterial;

  constructor(color: number, private readonly width: number) {
    this.material = new T.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: T.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
      uniforms: {
        uColor: { value: new T.Color(color) },
        uTime: { value: 0 },
        uTraveled: { value: 0 },
        uLookahead: { value: 180 },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uTime;
        uniform float uTraveled;
        uniform float uLookahead;
        varying vec2 vUv;
        void main() {
          // Hide already-traveled portion behind the vehicle and softly taper distant future legs
          float aheadMask = smoothstep(uTraveled - 0.5, uTraveled + 3.5, vUv.y);
          float farFade = 1.0 - smoothstep(uTraveled + uLookahead * 0.55, uTraveled + uLookahead, vUv.y);
          float spanMask = aheadMask * farFade;
          if (spanMask <= 0.01) discard;

          // vUv.x in [0,1] across ribbon width, vUv.y in meters along path
          float across = abs(vUv.x - 0.5) * 2.0;
          float edgeGlow = smoothstep(0.74, 0.96, across) * (1.0 - smoothstep(0.96, 1.0, across));
          // Forward-pointing chevron: +across puts center tip AHEAD of edges (>>>) while scrolling forward (-uTime)
          float phase = fract(vUv.y * 0.16 - uTime * 1.15 + across * 0.44);
          float chevron = smoothstep(0.24, 0.44, phase) * (1.0 - smoothstep(0.54, 0.72, phase)) * (1.0 - smoothstep(0.72, 0.96, across));
          float baseFill = (1.0 - smoothstep(0.78, 1.0, across)) * 0.13;
          float alpha = clamp(baseFill + edgeGlow * 0.34 + chevron * 0.74, 0.0, 0.88) * spanMask;
          vec3 col = mix(uColor, vec3(0.97, 1.0, 0.99), chevron * 0.62 + edgeGlow * 0.22);
          gl_FragColor = vec4(col, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new T.Mesh(new T.BufferGeometry(), this.material);
    this.mesh.frustumCulled = false;
  }

  setPath(data: Point[], height: number | ((point: Point) => number)) {
    if (data.length < 2) {
      this.mesh.visible = false;
      return;
    }
    // Densify long segments so the ribbon hugs undulating terrain smoothly
    const pts: { x: number; y: number; z: number }[] = [];
    const evalY = typeof height === 'number' ? () => height : height;
    pts.push({ x: data[0].x, y: evalY(data[0]), z: data[0].z });
    for (let i = 1; i < data.length; i++) {
      const from = data[i - 1], to = data[i];
      const steps = Math.max(1, Math.ceil(Math.hypot(from.x - to.x, from.z - to.z) / 5));
      for (let s = 1; s <= steps; s++) {
        const p = { x: T.MathUtils.lerp(from.x, to.x, s / steps), z: T.MathUtils.lerp(from.z, to.z, s / steps) };
        pts.push({ x: p.x, y: evalY(p), z: p.z });
      }
    }

    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const halfW = this.width * 0.5;
    let dist = 0;

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0) dist += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(pts.length - 1, i + 1)];
      let dx = next.x - prev.x, dz = next.z - prev.z;
      const len = Math.hypot(dx, dz) || 1;
      dx /= len; dz /= len;
      const sx = -dz * halfW, sz = dx * halfW;
      positions.push(p.x - sx, p.y, p.z - sz, p.x + sx, p.y, p.z + sz);
      uvs.push(0, dist, 1, dist);
      if (i > 0) {
        const j = i * 2;
        indices.push(j - 2, j - 1, j, j - 1, j + 1, j);
      }
    }

    this.mesh.geometry.dispose();
    const g = new T.BufferGeometry();
    g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new T.Float32BufferAttribute(uvs, 2));
    g.setIndex(indices);
    this.mesh.geometry = g;
  }

  tick(time: number, traveled: number, lookahead: number) {
    this.material.uniforms.uTime.value = time;
    this.material.uniforms.uTraveled.value = traveled;
    this.material.uniforms.uLookahead.value = lookahead;
  }

  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}
