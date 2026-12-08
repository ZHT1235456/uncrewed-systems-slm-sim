import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../../simulation/sites';

function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d')! };
}

function finalizeTexture(canvas: HTMLCanvasElement, repeat = false) {
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  tex.wrapS = tex.wrapT = repeat ? T.RepeatWrapping : T.ClampToEdgeWrapping;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

/** Painterly-crisp alpha-cutout broadleaf foliage cluster with natural veins & self-shadowing */
export function createBroadleafTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rand = seeded(40911);
  ctx.clearRect(0, 0, 256, 256);

  // Subtle dark interior twigs
  ctx.strokeStyle = 'rgba(72, 56, 40, 0.85)';
  ctx.lineCap = 'round';
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + 0.3;
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(128, 128);
    ctx.quadraticCurveTo(128 + Math.cos(a + 0.25) * 42, 128 + Math.sin(a + 0.25) * 42,
      128 + Math.cos(a) * 86, 128 + Math.sin(a) * 86);
    ctx.stroke();
  }

  // Draw 42 overlapping organic leaves from dark back layer to bright sunlit front layer
  for (let i = 0; i < 42; i++) {
    const layer = i / 42;
    const angle = i * 2.39996 + (rand() - 0.5) * 0.35;
    const radius = Math.sqrt(rand()) * 84 + 10;
    const cx = 128 + Math.cos(angle) * radius;
    const cy = 128 + Math.sin(angle) * radius;
    const rot = angle + (rand() - 0.5) * 1.1;
    const len = 24 + rand() * 19;
    const wid = len * (0.46 + rand() * 0.18);

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot);

    // Leaf body gradient (neutral-bright grayscale-tinted white so vertex/instance color tints cleanly)
    const shade = Math.round(145 + layer * 98 + (rand() - 0.5) * 20);
    const tip = Math.min(255, shade + 24);
    const base = Math.max(90, shade - 32);
    const grad = ctx.createLinearGradient(-len * 0.5, 0, len * 0.55, 0);
    grad.addColorStop(0, `rgb(${Math.round(base * 0.92)}, ${base}, ${Math.round(base * 0.84)})`);
    grad.addColorStop(0.55, `rgb(${Math.round(shade * 0.96)}, ${shade}, ${Math.round(shade * 0.88)})`);
    grad.addColorStop(1, `rgb(${Math.round(tip * 0.98)}, ${tip}, ${Math.round(tip * 0.90)})`);

    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-len * 0.52, 0);
    ctx.bezierCurveTo(-len * 0.22, -wid, len * 0.28, -wid * 0.85, len * 0.56, 0);
    ctx.bezierCurveTo(len * 0.28, wid * 0.85, -len * 0.22, wid, -len * 0.52, 0);
    ctx.closePath();
    ctx.fill();

    // Subtle midrib vein
    ctx.strokeStyle = `rgba(255, 255, 235, ${0.14 + layer * 0.12})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(-len * 0.42, 0);
    ctx.lineTo(len * 0.44, 0);
    ctx.stroke();

    ctx.restore();
  }

  return finalizeTexture(canvas);
}

/** Crisp alpha-cutout conifer/pine needle bough texture */
export function createConiferTexture() {
  const { canvas, ctx } = makeCanvas(256, 256);
  const rand = seeded(77123);
  ctx.clearRect(0, 0, 256, 256);

  // Main woody shoot
  ctx.strokeStyle = 'rgba(84, 62, 44, 0.92)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(128, 242);
  ctx.lineTo(128, 24);
  ctx.stroke();

  const branches: { x0: number; y0: number; x1: number; y1: number; depth: number }[] = [
    { x0: 128, y0: 235, x1: 128, y1: 20, depth: 1.0 },
  ];
  for (let row = 0; row < 7; row++) {
    const t = row / 6;
    const y0 = 216 - t * 165;
    const span = (1 - t * 0.68) * 92;
    for (const side of [-1, 1]) {
      branches.push({
        x0: 128,
        y0,
        x1: 128 + side * span,
        y1: y0 - 24 - (1 - t) * 18,
        depth: 0.72 + t * 0.28,
      });
    }
  }

  // Dense fine pine needles radiating along every bough shoot
  for (const b of branches) {
    const dx = b.x1 - b.x0, dy = b.y1 - b.y0;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const count = Math.floor(len * 0.85);
    for (let i = 0; i < count; i++) {
      const f = i / count;
      const px = b.x0 + dx * f;
      const py = b.y0 + dy * f;
      for (const side of [-1, 1]) {
        const spread = side * (0.42 + rand() * 0.55);
        const nLen = (16 + rand() * 14) * (1 - f * 0.35);
        const lum = Math.round((130 + f * 75 + b.depth * 32 + (rand() - 0.5) * 26));
        ctx.strokeStyle = `rgb(${Math.round(lum * 0.88)}, ${Math.min(255, lum)}, ${Math.round(lum * 0.84)})`;
        ctx.lineWidth = 2.0 + rand() * 1.1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(angle + spread) * nLen, py + Math.sin(angle + spread) * nLen);
        ctx.stroke();
      }
    }
  }

  return finalizeTexture(canvas);
}

/** Delicate 5-petal fruit orchard blossom cluster */
export function createBlossomTexture() {
  const { canvas, ctx } = makeCanvas(128, 128);
  const rand = seeded(91823);
  ctx.clearRect(0, 0, 128, 128);
  for (let i = 0; i < 14; i++) {
    const a = i * 2.39996;
    const r = Math.sqrt(rand()) * 42 + 6;
    const cx = 64 + Math.cos(a) * r;
    const cy = 64 + Math.sin(a) * r;
    const size = 9 + rand() * 6;
    for (let p = 0; p < 5; p++) {
      const pa = p * (Math.PI * 2 / 5) + i;
      ctx.fillStyle = p % 2 ? 'rgba(255, 242, 246, 0.96)' : 'rgba(255, 224, 234, 0.94)';
      ctx.beginPath();
      ctx.ellipse(cx + Math.cos(pa) * size * 0.58, cy + Math.sin(pa) * size * 0.58, size * 0.54, size * 0.38, pa, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(242, 198, 92, 0.95)';
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.24, 0, Math.PI * 2);
    ctx.fill();
  }
  return finalizeTexture(canvas);
}

/** Seamless furrowed tree bark texture */
export function createBarkTexture() {
  const { canvas, ctx } = makeCanvas(128, 256);
  const rand = seeded(30317);
  ctx.fillStyle = '#5c4938';
  ctx.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 160; i++) {
    const x = rand() * 128;
    const y = rand() * 256;
    const w = 2 + rand() * 5;
    const h = 24 + rand() * 75;
    const dark = rand() > 0.45;
    ctx.fillStyle = dark ? `rgba(42, 31, 22, ${0.22 + rand() * 0.32})` : `rgba(138, 118, 95, ${0.15 + rand() * 0.22})`;
    ctx.fillRect(x, y, w, h);
    if (y + h > 256) ctx.fillRect(x, y - 256, w, h);
  }
  return finalizeTexture(canvas, true);
}

function makeCurvedCard(width: number, height: number, bend: number) {
  const g = new T.PlaneGeometry(width, height, 2, 2);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const distSq = (x / (width * 0.5)) ** 2 + (y / (height * 0.5)) ** 2;
    pos.setZ(i, -bend * distSq);
  }
  g.computeVertexNormals();
  return g.toNonIndexed();
}

function colorizeAO(geometry: T.BufferGeometry, minY: number, maxY: number, radius: number, darkFloor = 0.48) {
  const pos = geometry.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const range = Math.max(0.01, maxY - minY);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const vertical = T.MathUtils.clamp((y - minY) / range, 0, 1);
    const radial = T.MathUtils.clamp(Math.hypot(x, z) / Math.max(0.1, radius), 0, 1);
    const ao = T.MathUtils.clamp(darkFloor + vertical * 0.46 + radial * 0.22, darkFloor, 1.12);
    colors[i * 3] = ao;
    colors[i * 3 + 1] = ao * 1.02;
    colors[i * 3 + 2] = ao * 0.94;
  }
  geometry.setAttribute('color', new T.BufferAttribute(colors, 3));
  return geometry;
}

/** Volumetric broadleaf canopy built from 24 organically oriented curved leaf-cluster cards */
export function broadleafCanopyGeometry(radius = 2.65, height = 3.1) {
  const rand = seeded(55109);
  const parts: T.BufferGeometry[] = [];
  const cardCount = 24;
  const dummy = new T.Object3D();

  for (let i = 0; i < cardCount; i++) {
    const t = i / cardCount;
    const phi = Math.acos(1 - 1.65 * t); // focus cards on upper & side dome
    const theta = i * 2.39996 + (rand() - 0.5) * 0.35;
    const r = radius * (0.48 + 0.44 * Math.sin(phi) + (rand() - 0.5) * 0.18);
    const x = Math.cos(theta) * Math.sin(phi) * r;
    const y = Math.cos(phi) * height * 0.48 + (rand() - 0.5) * 0.45;
    const z = Math.sin(theta) * Math.sin(phi) * r;

    const cardSize = radius * (0.86 + rand() * 0.42);
    const card = makeCurvedCard(cardSize, cardSize * (0.88 + rand() * 0.22), cardSize * 0.14);

    dummy.position.set(x, y, z);
    dummy.lookAt(x * 2.1, y * 1.7 + 0.5, z * 2.1);
    dummy.rotateZ(rand() * Math.PI * 2);
    dummy.rotateX((rand() - 0.5) * 0.65);
    dummy.updateMatrix();
    card.applyMatrix4(dummy.matrix);
    parts.push(card);
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach(p => p.dispose());
  return colorizeAO(merged, -height * 0.6, height * 0.65, radius, 0.46);
}

/** Realistic conifer/pine canopy built from 6 tiered whorls of drooping needle-bough cards */
export function coniferCanopyGeometry(baseRadius = 2.95, totalHeight = 7.4) {
  const rand = seeded(66201);
  const parts: T.BufferGeometry[] = [];
  const dummy = new T.Object3D();
  const tiers = 6;

  for (let tier = 0; tier < tiers; tier++) {
    const f = tier / (tiers - 1);
    const y = -totalHeight * 0.34 + f * totalHeight * 0.86;
    const ringRadius = baseRadius * (1.0 - f * 0.78);
    const boughs = tier === tiers - 1 ? 3 : 5 - Math.floor(f * 2);

    for (let b = 0; b < boughs; b++) {
      const angle = (b / boughs) * Math.PI * 2 + tier * 0.78 + (rand() - 0.5) * 0.22;
      const w = ringRadius * (1.15 + rand() * 0.22);
      const h = ringRadius * (1.28 + rand() * 0.22);
      const card = makeCurvedCard(w, h, h * 0.16);
      // Shift pivot to base of bough so it droops outward from trunk
      card.translate(0, h * 0.42, 0);

      dummy.position.set(Math.cos(angle) * ringRadius * 0.12, y, Math.sin(angle) * ringRadius * 0.12);
      dummy.rotation.set(0, -angle + Math.PI / 2, 0);
      dummy.rotateX(0.78 + (1 - f) * 0.44 + (rand() - 0.5) * 0.12);
      dummy.updateMatrix();
      card.applyMatrix4(dummy.matrix);
      parts.push(card);
    }
  }
  // Vertical crown leader spire cards
  for (let s = 0; s < 2; s++) {
    const spire = makeCurvedCard(baseRadius * 0.55, totalHeight * 0.28, 0.08);
    dummy.position.set(0, totalHeight * 0.52, 0);
    dummy.rotation.set(0, s * Math.PI * 0.5, 0);
    dummy.updateMatrix();
    spire.applyMatrix4(dummy.matrix);
    parts.push(spire);
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach(p => p.dispose());
  return colorizeAO(merged, -totalHeight * 0.45, totalHeight * 0.62, baseRadius, 0.42);
}

/** Tapered branching tree trunk with root flare and primary limbs */
export function branchingTrunkGeometry(height = 5.2, baseRadius = 0.42, topRadius = 0.16) {
  const parts: T.BufferGeometry[] = [];
  // Main trunk with flared root
  const main = new T.CylinderGeometry(topRadius, baseRadius, height, 8, 3).toNonIndexed();
  const pos = main.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const t = (y + height * 0.5) / height;
    const flare = t < 0.22 ? 1 + (0.22 - t) * 1.9 : 1;
    const bend = Math.sin(t * Math.PI) * 0.14;
    pos.setXYZ(i, pos.getX(i) * flare + bend, y + height * 0.5, pos.getZ(i) * flare);
  }
  main.computeVertexNormals();
  parts.push(main);

  // 4 diverging upper limbs reaching into the foliage crown
  const dummy = new T.Object3D();
  for (let i = 0; i < 4; i++) {
    const a = i * (Math.PI * 0.5) + 0.45;
    const limbLen = height * (0.38 + (i % 2) * 0.09);
    const limb = new T.CylinderGeometry(topRadius * 0.36, topRadius * 0.78, limbLen, 6).toNonIndexed();
    limb.translate(0, limbLen * 0.5, 0);
    dummy.position.set(0.08, height * (0.64 + (i % 2) * 0.1), 0);
    dummy.rotation.set(0, a, 0.58 + (i % 2) * 0.14);
    dummy.updateMatrix();
    limb.applyMatrix4(dummy.matrix);
    parts.push(limb);
  }

  const merged = mergeGeometries(parts)!;
  parts.forEach(p => p.dispose());
  return merged;
}

/** Graceful 11-blade arching grass tuft with baked root-to-tip AO vertex colors */
export function grassClumpGeometry(blades = 11) {
  const rand = seeded(88421);
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const rootColor = new T.Color(0x4a5e2f);
  const midColor = new T.Color(0x88aa4c);
  const tipColor = new T.Color(0xdbe895);
  const temp = new T.Color();

  for (let b = 0; b < blades; b++) {
    const angle = (b / blades) * Math.PI * 2 + (rand() - 0.5) * 0.48;
    const offsetR = (0.08 + rand() * 0.28);
    const ox = Math.cos(angle) * offsetR;
    const oz = Math.sin(angle) * offsetR;
    const height = 0.62 + rand() * 0.58;
    const lean = 0.22 + rand() * 0.38;
    const halfW = 0.048 + rand() * 0.028;
    const dx = Math.cos(angle), dz = Math.sin(angle);
    const sx = -dz, sz = dx; // sideways normal

    const baseIndex = positions.length / 3;
    const segs = 3;
    for (let s = 0; s <= segs; s++) {
      const t = s / segs;
      const arch = t * t * lean;
      const w = halfW * (1 - t * 0.92);
      const cx = ox + dx * arch;
      const cy = height * (t - 0.12 * t * t * t);
      const cz = oz + dz * arch;

      temp.copy(rootColor).lerp(midColor, Math.min(1, t * 1.5)).lerp(tipColor, Math.max(0, (t - 0.45) / 0.55));
      if (s < segs) {
        positions.push(cx - sx * w, cy, cz - sz * w, cx + sx * w, cy, cz + sz * w);
        colors.push(temp.r, temp.g, temp.b, temp.r, temp.g, temp.b);
      } else {
        positions.push(cx, cy, cz);
        colors.push(temp.r, temp.g, temp.b);
      }
    }
    // 2 quads + 1 tip triangle
    indices.push(
      baseIndex + 0, baseIndex + 1, baseIndex + 2, baseIndex + 1, baseIndex + 3, baseIndex + 2,
      baseIndex + 2, baseIndex + 3, baseIndex + 4, baseIndex + 3, baseIndex + 5, baseIndex + 4,
      baseIndex + 4, baseIndex + 5, baseIndex + 6,
    );
  }

  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Adds subtle real-time wind sway to any foliage or grass material */
export function attachWindSway(
  material: T.MeshStandardMaterial,
  uniforms: { uTime: { value: number } },
  amplitude: number,
  frequency: number,
  cacheKey: string,
) {
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;`)
      .replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vec4 swayWorld = vec4(transformed, 1.0);
        #ifdef USE_INSTANCING
          swayWorld = instanceMatrix * swayWorld;
        #endif
        swayWorld = modelMatrix * swayWorld;
        float swayFactor = clamp(position.y * 0.9, 0.0, 1.4);
        float gust = sin(uTime * ${frequency.toFixed(2)} + swayWorld.x * 0.14 + swayWorld.z * 0.11)
                   + 0.45 * cos(uTime * ${(frequency * 1.65).toFixed(2)} - swayWorld.z * 0.21);
        transformed.x += gust * ${amplitude.toFixed(3)} * swayFactor;
        transformed.z += gust * ${(amplitude * 0.65).toFixed(3)} * swayFactor;
      `);
  };
  material.customProgramCacheKey = () => cacheKey;
  return material;
}

export function createFoliageMaterial(map: T.Texture, uniforms: { uTime: { value: number } }, kind: 'broadleaf' | 'conifer' | 'blossom') {
  const mat = new T.MeshStandardMaterial({
    map,
    vertexColors: true,
    alphaTest: kind === 'blossom' ? 0.34 : 0.38,
    side: T.DoubleSide,
    roughness: kind === 'blossom' ? 0.72 : 0.84,
    metalness: 0.0,
  });
  return attachWindSway(mat, uniforms, kind === 'conifer' ? 0.055 : 0.085, 1.55, `foliage-wind-${kind}`);
}

export function createGrassMaterial(uniforms: { uTime: { value: number } }, baseColor = 0xffffff) {
  const mat = new T.MeshStandardMaterial({
    color: baseColor,
    vertexColors: true,
    side: T.DoubleSide,
    roughness: 0.78,
    metalness: 0.0,
  });
  return attachWindSway(mat, uniforms, 0.11, 2.25, `grass-wind-${baseColor}`);
}
