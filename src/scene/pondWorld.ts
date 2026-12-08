import * as T from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { seeded } from '../../simulation/sites';
import type { LandMap, Pool } from '../../simulation/land';
import type { Point, Snapshot } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import { broadleafCanopyGeometry, createBroadleafTexture, createFoliageMaterial } from './foliage';

type Surface = (point: Point) => number;

function water(pool: Pool, rice: boolean) {
  const material = new T.ShaderMaterial({
    uniforms: { tick: { value: 0 }, health: { value: .69 }, reedbed: { value: rice ? 1 : 0 },
      scale: { value: new T.Vector2(pool.width, pool.depth) } },
    vertexShader: `varying vec3 world; varying vec2 coords;
      void main() {
        coords = uv;
        world = (modelMatrix * vec4(position,1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(world,1.0);
      }`,
    fragmentShader: `uniform float tick, health, reedbed;
      uniform vec2 scale;
      varying vec3 world;
      varying vec2 coords;
      float waveNoise(vec2 p) {
        return sin(p.x) * cos(p.y);
      }
      void main() {
        vec2 p = world.xz;
        float w1 = sin(dot(p, vec2(.42, .74)) + tick * .92);
        float w2 = sin(dot(p, vec2(-.24, .95)) - tick * .68 + .58 * w1);
        float w3 = sin(dot(p, vec2(1.45, 2.35)) + .45 * w2 + tick * 1.45);
        float w4 = sin(dot(p, vec2(-2.6, 1.85)) - tick * 1.85 + .35 * w1);
        float fine = sin(dot(p, vec2(4.1, 3.7)) + tick * 2.4) * .5 + .5;
        vec2 slope = vec2(
          .014 * w1 + .012 * w2 + .009 * w3 - .006 * w4,
          .016 * w2 + .010 * w3 + .007 * w4 + .005 * (fine - .5)
        );
        vec3 normal = normalize(vec3(slope.x, 1.0, slope.y));
        vec3 view = normalize(cameraPosition - world);
        float ndv = max(dot(normal, view), 0.0);
        float fresnel = .03 + .97 * pow(1.0 - ndv, 4.2);

        // Reflected sunlit sky dome + drifting soft clouds
        vec3 refl = reflect(-view, normal);
        float rY = clamp(refl.y, 0.0, 1.0);
        vec2 cloudUv = refl.xz / (rY + .35) + vec2(tick * .012, tick * .005);
        float cloud = smoothstep(.18, .72, .5 + .32 * waveNoise(cloudUv * 2.2) + .22 * waveNoise(cloudUv * 4.7 + 1.4));
        vec3 skyColor = mix(vec3(.78, .89, .92), vec3(.34, .62, .82), pow(rY, .72));
        skyColor = mix(skyColor, vec3(.98, .98, .95), cloud * .46 * smoothstep(.04, .32, rY));

        vec2 bed = coords * (scale - 2.2) + 1.1;
        vec2 nearBank = min(bed, scale - bed);
        float shore = min(nearBank.x, nearBank.y);
        float shallow = 1.0 - smoothstep(.6, 6.4, shore);
        float meniscus = 1.0 - smoothstep(.0, 1.15, shore);

        // Translucent pond depth gradient + animated underwater sun caustics
        vec3 deep = mix(vec3(.07, .14, .06), vec3(.02, .16, .17), health);
        vec3 midWater = mix(vec3(.11, .21, .09), vec3(.06, .27, .25), health);
        vec3 bankBed = vec3(.30, .27, .14);
        float cA = abs(sin(p.x * .95 + tick * .75 + w1 * .6) * cos(p.y * .88 - tick * .62 + w2 * .5));
        float cB = abs(sin(p.x * 1.65 - tick * .58) * cos(p.y * 1.42 + tick * .84));
        float caustic = pow(clamp(1.0 - min(cA, cB), 0.0, 1.0), 4.0) * (.35 + .65 * shallow) * (1.0 - fresnel);

        vec3 body = mix(deep, midWater, .35 + .55 * shallow);
        body = mix(body, bankBed, shallow * shallow * .46);
        body += vec3(.09, .15, .11) * caustic * .55;

        vec3 color = mix(body, skyColor, clamp(.14 + fresnel * .82, 0.0, .92));
        // Soft bright shoreline meniscus
        color = mix(color, vec3(.78, .88, .84), meniscus * (.22 + .18 * fine));

        // Dual-lobe sun sparkle on pond ripples
        vec3 sun = normalize(vec3(-.36, .77, .45));
        vec3 halfVec = normalize(sun + view);
        float ndh = max(dot(normal, halfVec), 0.0);
        float sparkle = pow(ndh, 320.0) * .85 + pow(ndh, 46.0) * .12 * fresnel;
        color += vec3(1.0, .94, .80) * sparkle + vec3(.012, .024, .026) * (w1 * .32 + w2 * .35 + w3 * .24);

        float field = smoothstep(2.8, 5.8, bed.x) * smoothstep(15.5, 18.5, scale.x - bed.x) * smoothstep(2.0, 4.8, nearBank.y);
        float row = smoothstep(-.58, .96, cos((bed.x - 4.35) * 2.85 + .13 * sin(p.y * .25)));
        float shoots = .5 + .5 * sin(p.y * .62 + sin(p.x * .28)) * cos(p.x * .17);
        float lush = clamp(.32 + health * .47 + .20 * shoots, 0., 1.);
        vec3 leaves = mix(vec3(.082, .19, .021), vec3(.28, .46, .057), lush);
        color = mix(color, leaves, reedbed * field * (.62 + row * .28));
        gl_FragColor = vec4(color, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const surface = new T.Mesh(new T.PlaneGeometry(pool.width - 2.2, pool.depth - 2.2).rotateX(-Math.PI / 2), material);
  surface.position.set(pool.x, pool.level, pool.z);
  return surface;
}

function riceTuft() {
  const points: number[] = [];
  const indices: number[] = [];
  for (let blade = 0; blade < 7; blade++) {
    const angle = blade * 2.39996, x = Math.cos(angle), z = Math.sin(angle);
    const start = points.length / 3;
    points.push(-z * .054, 0, x * .054, z * .054, 0, -x * .054,
      x * .26 + z * .065, .52, z * .26 - x * .065, x * .26 - z * .065, .56, z * .26 + x * .065,
      x * .69, .82 + blade % 3 * .16, z * .69);
    indices.push(start, start + 1, start + 3, start + 1, start + 2, start + 3, start + 2, start + 4, start + 3);
  }
  const result = new T.BufferGeometry();
  result.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  result.setIndex(indices);
  result.computeVertexNormals();
  return result;
}

function addPaddy(pool: Pool, random: () => number) {
  const plants: { x: number; z: number; tilt: number; height: number }[] = [];
  for (let z = -pool.depth / 2 + 4; z < pool.depth / 2 - 4; z += 2.09) {
    for (let x = -pool.width / 2 + 4.4; x < pool.width / 2 - 17; x += 2.204) {
      plants.push({ x: pool.x + x + (random() - .5) * .25, z: pool.z + z + (random() - .5) * .23,
        tilt: random() * Math.PI * 2, height: .78 + random() * .43 });
    }
  }
  const mat = paint(0xd0e899, .89);
  mat.side = T.DoubleSide;
  const mesh = new T.InstancedMesh(riceTuft(), mat, plants.length);
  const up = new T.Object3D();
  const tint = new T.Color();
  plants.forEach(({ x, z, tilt, height }, i) => {
    up.position.set(x, pool.level - .10, z);
    up.rotation.y = tilt;
    up.scale.set(.74 + height * .5, height, .74 + height * .5);
    up.updateMatrix();
    mesh.setMatrixAt(i, up.matrix);
    mesh.setColorAt(i, tint.setHSL(.192 + random() * .045, .47 + random() * .18, .35 + random() * .24));
  });
  mesh.receiveShadow = true;
  return mesh;
}

function fishShape() {
  const body = new T.SphereGeometry(1, 10, 7).scale(.12, .081, .43).toNonIndexed();
  const tail = new T.ConeGeometry(.155, .22, 4).rotateX(-Math.PI / 2).scale(1, .54, 1).translate(0, -.003, -.43).toNonIndexed();
  const result = mergeGeometries([body, tail])!;
  body.dispose();
  tail.dispose();
  return result;
}

function buildSluice(kit: Assembly, surface: Surface, pool: Pool, hardware: T.Material, stone: T.Material) {
  const x = pool.x + pool.width / 2 - 5.5, z = pool.z + pool.depth / 2 - 3.3;
  const y = Math.max(pool.level + .19, surface({ x, z }));
  kit.box(stone, [5.81, .27, 3.7], [x, y + .08, z], undefined, .09);
  for (const dx of [-2.35, 2.35]) {
    kit.box(stone, [.53, 1.85, 2.68], [x + dx, y + .88, z], undefined, .06);
    kit.pole(hardware, .072, [x + dx, y + .24, z + .93], [x + dx, y + 2.54, z + .93], 8);
  }
  kit.box(hardware, [5.1, .18, .18], [x, y + 2.54, z + .93]);
  kit.add(new T.TorusGeometry(.31, .043, 7, 22), hardware, [x, y + 2.74, z + .82], [Math.PI / 2, 0, 0]);
  const panel = new Assembly();
  panel.box(paint(0xa5793e, .55, .35), [4.12, 1.36, .16], [0, .62, 0], undefined, .048);
  for (const dx of [-1.53, -.76, 0, .76, 1.53]) panel.box(hardware, [.08, 1.26, .085], [dx, .62, .08]);
  const group = panel.finish();
  group.position.set(x, y, z + .9);
  return { group, y };
}

function terraceRim(kit: Assembly, pool: Pool, surface: Surface, materials: T.Material[], random: () => number) {
  const z = pool.z + pool.depth / 2 + .62;
  const first = pool.x - pool.width / 2, last = pool.x + pool.width / 2 - 9.5;
  for (let x = first + .9; x < last; x += 1.83) {
    const y = surface({ x, z });
    const top = pool.level + .59;
    const height = Math.max(.46, top - y + .30);
    kit.box(materials[Math.floor(random() * materials.length)], [1.83, height, .92 + random() * .23],
      [x, top - height / 2, z + (random() - .5) * .13], undefined, .09);
  }
  const grass = materials[0];
  kit.box(grass, [2.1, .14, pool.depth - 2], [pool.x - pool.width / 2 + .13, pool.level + .57, pool.z], undefined, .063);
}

function silkShed(kit: Assembly, at: Point, surface: Surface) {
  const { x, z } = at, y = surface(at);
  const plaster = paint(0xeae9df, .86), stone = paint(0x7e7d75, .93), dark = paint(0x30423f, .74, .12);
  const rafters = paint(0x7c5d41, .84);
  const warmGlass = new T.MeshPhysicalMaterial({ color: 0x3a5f6b, emissive: 0x6b532b, emissiveIntensity: .26, roughness: .14, metalness: .3, clearcoat: .75 });
  const width = 11.4, depth = 7.8, height = 3.55, pitch = .30;
  const rise = Math.tan(pitch) * (depth * .5);

  // Stone plinth + white-walled Jiangnan cottage + sealed gable walls
  kit.box(stone, [width + .65, .62, depth + .65], [x, y + .24, z], undefined, .06);
  kit.box(plaster, [width, height, depth], [x, y + .52 + height * .5, z], undefined, .06);
  kit.gable(plaster, width - .06, depth - .06, rise, [x, y + .50 + height, z]);

  // Dark tiled pitched roof with generous eaves & ridge beam
  const slopeLen = (depth * .5) / Math.cos(pitch) + .95;
  for (const side of [-1, 1]) {
    kit.box(dark, [width + 1.5, .20, slopeLen], [x, y + .54 + height + rise * .52, z + side * (depth * .25 + .22)], [side * pitch, 0, 0], .04);
    for (let line = -9; line <= 9; line++) kit.box(dark, [.065, .065, slopeLen - .18],
      [x + .62 * line, y + .64 + height + rise * .52, z + side * (depth * .25 + .22)], [side * pitch, 0, 0]);
  }
  kit.box(dark, [width + 1.65, .24, .36], [x, y + .58 + height + rise + .08, z], undefined, .04);

  // Wooden double entrance door + porch overhang + timber columns
  kit.box(rafters, [2.35, 2.55, .18], [x, y + 1.78, z + depth * .5 + .04], undefined, .03);
  kit.box(dark, [4.2, .14, 1.55], [x, y + 3.25, z + depth * .5 + .72], [.16, 0, 0]);
  for (const dx of [-1.85, 1.85]) kit.pole(rafters, .09, [x + dx, y + .48, z + depth * .5 + 1.32], [x + dx, y + 3.16, z + depth * .5 + 1.32], 8);

  // Wooden lattice windows with warm lit glass
  for (const dx of [-3.65, 3.65]) {
    kit.box(rafters, [1.85, 1.15, .16], [x + dx, y + 2.28, z + depth * .5 + .04], undefined, .02);
    kit.box(warmGlass, [1.58, .92, .09], [x + dx, y + 2.28, z + depth * .5 + .09]);
    for (const s of [-.42, 0, .42]) kit.box(rafters, [.055, .94, .03], [x + dx + s, y + 2.28, z + depth * .5 + .14]);
    kit.box(rafters, [1.62, .055, .03], [x + dx, y + 2.28, z + depth * .5 + .14]);
  }
  // Bamboo silkworm trays outside the cottage
  for (let i = 0; i < 5; i++) {
    const offset = 6.9 + i % 2 * 1.30;
    const dz = 3.11 + Math.floor(i / 2) * .92;
    kit.box(rafters, [.97, .33, .72], [x + offset, surface({ x: x + offset, z: z + dz }) + .17, z + dz], undefined, .044);
  }
}

export function buildEcologyPonds(map: LandMap, surface: Surface) {
  if (!map.pools?.length) return null;
  const group = new T.Group(), kit = new Assembly(), random = seeded(182035 + map.width);
  const rice = map.id === 'ricefish';
  const pools = map.pools, waters = pools.map(pool => water(pool, rice));
  const posts = paint(0xa79c82, .84), rail = paint(0x667368, .6, .33), leaf = paint(0xa1c27e, .93);
  const bank = paint(0x91856c, .95), twigs = paint(0x665833, .91);
  const gates = rice ? pools.map(pool => buildSluice(kit, surface, pool, rail, posts)) : [];
  const greenish = new T.Color(), stand = new T.Object3D();

  const wind = { uTime: { value: 0 } };
  if (rice) {
    const stone = [0x839566, 0xa19968, 0x8a896d, 0x988665].map(color => paint(color, .96));
    for (const pool of pools) {
      group.add(addPaddy(pool, random));
      terraceRim(kit, pool, surface, stone, random);
    }
  }
  else {
    const mulberryMat = createFoliageMaterial(createBroadleafTexture(), wind, 'broadleaf');
    const trees = new T.InstancedMesh(broadleafCanopyGeometry(1.12, 1.05), mulberryMat, pools.length * 34 * 2);
    let index = 0;
    for (const [i, pool] of pools.entries()) {
      const at = map.targets[i];
      silkShed(kit, { x: at.x + 2, z: at.z + 17.8 }, surface);
      for (let j = 0; j < 34; j++) {
        const z = pool.z - pool.depth / 2 + (j % 17) * 5.4, x = pool.x - pool.width / 2 - 5.5 - (j > 16 ? 3.2 : 0);
        const y = surface({ x, z });
        kit.pole(twigs, .091, [x, y - .01, z], [x, y + 1.72, z], 8);
        for (let branch = 0; branch < 2; branch++) {
          const a = branch * 3.14 + j;
          stand.position.set(x + Math.sin(a) * .42, y + 1.85 + branch * .35 + random() * .25, z + Math.cos(a) * .42);
          stand.rotation.y = a;
          stand.scale.set(1.12 + random() * .42, .92 + random() * .35, 1.02 + random() * .38);
          stand.updateMatrix();
          trees.setMatrixAt(index, stand.matrix);
          trees.setColorAt(index++, greenish.setHSL(.24 + random() * .045, .44 + random() * .18, .38 + random() * .16));
        }
      }
      const x = at.x - 8, z = at.z - 3, y = surface({ x, z });
      kit.box(bank, [3.0, .22, 4.4], [x, y + .07, z], undefined, .041);
      for (const side of [-1, 1]) kit.pole(rail, .028, [x + side * 1.35, y + .84, z - 1.42], [x + side * 1.35, y + .84, z + 1.95], 6);
    }
    trees.castShadow = true;
    trees.receiveShadow = true;
    group.add(trees);
  }

  const fish = new T.InstancedMesh(fishShape(), paint(0x385b4d, .69), pools.length * 34);
  fish.frustumCulled = false;
  const wake = new T.InstancedMesh(new T.RingGeometry(.946, 1, 22).rotateX(-Math.PI / 2),
    new T.MeshBasicMaterial({ color: 0xc5ede2, transparent: true, opacity: .34, depthWrite: false, side: T.DoubleSide }),
    pools.length * 5);
  wake.frustumCulled = false;
  group.add(kit.finish(), ...waters, ...gates.map(gate => gate.group), fish, wake);
  return { group, update(t: number, data: Snapshot | null) {
    wind.uTime.value = t;
    const frame = data?.ecology;
    pools.forEach((pool, index) => {
      const condition = frame?.habitats[index] ?? .67;
      const mat = waters[index].material;
      mat.uniforms.health.value = condition;
      mat.uniforms.tick.value = t;
      const gate = gates[index];
      if (gate) {
        const target = map.targets[index];
        const open = data?.observations.some(item => item.kind === 'open-sluice' && item.x === target.x && item.z === target.z);
        gate.group.position.y = T.MathUtils.lerp(gate.group.position.y, gate.y + (open ? 1.48 : 0), .13);
      }
      for (let n = 0; n < 34; n++) {
        const phase = t * (.27 + .0098 * (n % 7)) + n * 1.671;
        const base = rice ? pool.x + pool.width / 2 - 8.9 : pool.x + (n % 5 - 2) * 8;
        const x = base + Math.sin(phase) * (rice ? 4.9 : 12.5);
        const z = pool.z + Math.cos(phase * .92) * (pool.depth / 2 - 7) * (.38 + .55 * (n % 5) / 4);
        stand.position.set(x, pool.level + .006, z);
        stand.rotation.set(0, Math.atan2(Math.cos(phase), -Math.sin(phase * .92)), 0);
        stand.scale.setScalar(n / 34 <= condition ? 1.08 + (n % 6) * .09 : 0);
        stand.updateMatrix();
        fish.setMatrixAt(index * 34 + n, stand.matrix);
      }
      for (let n = 0; n < 5; n++) {
        const age = (t * .21 + n * .218 + index * .23) % 1;
        const x = rice ? pool.x + pool.width / 2 - 8.8 : pool.x + (n - 1.9) * 10;
        stand.position.set(x, pool.level + .035, pool.z + (n - 2) * pool.depth * .15);
        stand.rotation.set(0, 0, 0);
        stand.scale.setScalar(.28 + age * (condition + .18));
        stand.updateMatrix();
        wake.setMatrixAt(index * 5 + n, stand.matrix);
      }
    });
    fish.instanceMatrix.needsUpdate = true;
    wake.instanceMatrix.needsUpdate = true;
  } };
}
