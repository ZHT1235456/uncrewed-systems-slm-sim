import * as T from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { Environment, Island, Point } from '../../simulation/types';

const waveBands = [
  [.94, .342, .271, 1.63, .24, .8], [.38, .925, .432, 2.06, .16, 2.1],
  [-.56, .828, .573, 2.37, .11, 4.3], [.76, -.650, .709, 2.64, .076, 3.2],
] as const;

export function swellHeight(point: Point, time: number, wave: number, flow?: Point) {
  const x = point.x - (flow?.x ?? 0) * time * .62;
  const z = point.z - (flow?.z ?? 0) * time * .62;
  let height = 0;
  for (const [dx, dz, frequency, speed, amplitude, offset] of waveBands) {
    const ridge = Math.sin((x * dx + z * dz) * frequency - time * speed + offset);
    height += amplitude * (ridge + .18 * (ridge ** 2 - .5));
  }
  return Math.min(wave, 1.5) * height;
}

const atmosphere = /* glsl */ `
  uniform sampler2D skyMap;
  uniform vec3 horizonColor;
  uniform float daylight;
  uniform float mist;

  vec3 skyRadiance(vec3 direction) {
    if (direction.y <= .01) return horizonColor;
    vec2 uv = vec2(atan(direction.z, direction.x) * .15915494 + .5,
      asin(clamp(direction.y, 0., 1.)) * .31830989 + .5);
    vec3 radiance = texture2D(skyMap, uv).rgb * (1.1 + daylight * .35);
    radiance /= 1. + .24 * max(radiance.r, max(radiance.g, radiance.b));
    float elevation = smoothstep(.01, .33 + mist * .29, direction.y);
    return mix(horizonColor, radiance, elevation * (1. - .49 * mist));
  }
`;

const swells = /* glsl */ `
  uniform float simulationTime;
  uniform float waveHeight;
  uniform vec2 surfaceFlow;

  vec3 swell(vec2 p, vec2 direction, float frequency, float speed, float amplitude, float offset) {
    float phase = dot(p, direction) * frequency - simulationTime * speed + offset;
    float ridge = sin(phase);
    float height = ridge + .18 * (ridge * ridge - .5);
    return amplitude * vec3(height, direction * frequency * cos(phase) * (1. + .36 * ridge));
  }

  vec3 swellField(vec2 p) {
    p -= surfaceFlow * simulationTime * .62;
    return min(waveHeight, 1.5) * (${waveBands.map(([dx, dz, ...terms]) =>
      `swell(p, vec2(${dx}, ${dz}), ${terms.join(', ')})`).join(' + ')});
  }
`;

const waterVertex = /* glsl */ `
  ${swells}
  uniform mat4 textureMatrix;
  varying vec3 waterPosition;
  varying vec4 reflectionCoordinate;

  void main() {
    vec4 base = modelMatrix * vec4(position, 1.);
    float distanceToWater = distance(cameraPosition.xz, base.xz);
    float geometryDetail = 1. - smoothstep(180., 315., distanceToWater);
    reflectionCoordinate = textureMatrix * vec4(position, 1.);
    base.y += swellField(base.xz).x * geometryDetail;
    waterPosition = base.xyz;
    gl_Position = projectionMatrix * viewMatrix * base;
  }
`;

const waterFragment = /* glsl */ `
  ${atmosphere}
  ${swells}
  uniform float windStrength;
  uniform sampler2D rippleMap;
  uniform sampler2D seabedMap;
  uniform sampler2D tDiffuse;
  uniform vec3 lightDirection;
  uniform vec3 waterBody;
  uniform vec3 shoreline[12];
  uniform sampler2D shoreMap;
  uniform vec4 shoreBounds;
  varying vec3 waterPosition;
  varying vec4 reflectionCoordinate;

  float coastalDistance(vec2 p) {
    if (shoreBounds.z > 0.) {
      vec2 uv = (p - shoreBounds.xy) / shoreBounds.zw;
      if (any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) return 48.;
      return texture2D(shoreMap, uv).r * 64. - 16.;
    }
    float nearest = 9999.;
    for (int i = 0; i < 12; i++) {
      vec3 island = shoreline[i];
      if (island.z <= .0) continue;
      vec2 delta = p - island.xy;
      float distanceToCenter = length(delta);
      if (distanceToCenter - island.z * 1.024 >= nearest) continue;
      float a = atan(delta.y, delta.x);
      float radius = island.z * (.928 + .044*sin(3.*a + island.y*.12) + .029*sin(6.*a + island.x*.15) + .019*cos(10.*a + island.y*.08));
      nearest = min(nearest, distanceToCenter - radius);
    }
    return nearest;
  }

  void main() {
    vec3 eye = cameraPosition - waterPosition;
    float distanceToEye = length(eye);
    vec3 viewDirection = eye / distanceToEye;
    float haze = 1. - exp(-distanceToEye * (.0005 + .0046 * mist));
    haze = mix(haze, 1., smoothstep(245., 1070., distanceToEye));
    vec3 color = horizonColor;

    if (haze < .9998) {
      vec2 p = waterPosition.xz;
      vec2 travel = surfaceFlow * simulationTime;
      vec2 a = (p - travel * .81 - vec2(.63, .26) * simulationTime) * .088;
      mat2 crossWind = mat2(.71, .71, -.71, .71);
      vec2 b = crossWind * (p - travel * 1.07 + vec2(.22, -.49) * simulationTime) * .192;
      mat2 fineWind = mat2(.38, -.92, .92, .38);
      vec2 c = fineWind * (p - travel * .94 + vec2(-.41, .33) * simulationTime) * .43;
      vec3 rippleA = texture2D(rippleMap, a).rgb * 2. - 1.;
      vec3 rippleB = texture2D(rippleMap, b).rgb * 2. - 1.;
      vec3 rippleC = texture2D(rippleMap, c).rgb * 2. - 1.;
      vec3 swell = swellField(p);
      float wind = clamp(windStrength / 12., 0., 1.);
      float nearDetail = 1. - smoothstep(42., 220., distanceToEye);
      float slopeDetail = (.068 + wind * .135) * (1. - smoothstep(75., 460., distanceToEye));
      vec2 rippleSlope = rippleA.rg + transpose(crossWind) * rippleB.rg * .62 + transpose(fineWind) * rippleC.rg * .34 * nearDetail;
      vec2 slope = swell.yz + rippleSlope * slopeDetail;
      vec3 normal = normalize(vec3(-slope.x, 1., -slope.y));
      float viewCosine = max(dot(viewDirection, normal), 0.);
      float fresnel = .0204 + .9796 * pow(1. - viewCosine, 5.);

      vec3 reflection = skyRadiance(reflect(-viewDirection, normal));
      vec2 mirrorUv = reflectionCoordinate.xy / reflectionCoordinate.w;
      vec3 viewSlope = mat3(viewMatrix) * vec3(slope.x, 0., slope.y);
      mirrorUv += vec2(viewSlope.x, viewSlope.y - viewSlope.z * .18) * (.13 + .08 * wind);
      vec2 border = min(mirrorUv, 1. - mirrorUv);
      float mirrorCoverage = smoothstep(.004, .09, min(border.x, border.y)) * (1. - smoothstep(170., 680., distanceToEye));
      vec3 reflectedScene = texture2D(tDiffuse, clamp(mirrorUv, .001, .999)).rgb;
      reflection = mix(reflection, reflectedScene, mirrorCoverage * .96);

      float coast = coastalDistance(p);
      float depth = .36 + max(coast, 0.) * .21;
      float transmission = exp(-depth * .58 / max(viewCosine, .36));
      float shallowBand = exp(-depth * .24);
      vec2 refracted = (p + slope * min(depth, 3.2) * 1.8) * .096;
      float bottom = texture2D(seabedMap, refracted).g;
      float caustics = pow(clamp(.5 + .5 * (rippleA.b * .6 + rippleC.b * .55), 0., 1.), 3.2) * nearDetail * daylight;
      vec3 deep = waterBody * (.68 + daylight * .36);
      vec3 turquoise = mix(vec3(.04, .31, .32), vec3(.14, .46, .42), shallowBand) * (.72 + daylight * .34);
      vec3 shoal = mix(vec3(.12, .34, .28), vec3(.42, .52, .38), bottom) + vec3(.12, .22, .18) * caustics * .55;
      vec3 body = mix(mix(deep, turquoise, shallowBand * .65), shoal, transmission);

      // Translucent subsurface scattering through sunlit wave crests
      float backLight = pow(max(dot(-viewDirection, lightDirection), 0.), 3.2);
      float crest = smoothstep(-.05, .42, swell.x + rippleA.b * .18);
      body += vec3(.06, .34, .30) * crest * (.26 + .74 * backLight) * daylight * (1. - haze) * .45;
      body *= 1. + .10 * (rippleA.b + .48 * rippleB.b) * (1. - haze);
      vec3 surface = mix(body, reflection, min(fresnel, .96));

      // Dual-lobe solar specular: sharp sparkling glints + broad warm sheen
      vec3 halfway = normalize(lightDirection + viewDirection);
      float ndh = max(dot(halfway, normal), 0.);
      float tightGlint = pow(ndh, mix(460., 180., wind));
      float broadSheen = pow(ndh, mix(72., 34., wind)) * .16;
      float sunFactor = daylight * (1. - .88 * mist);
      surface += vec3(1.08, .96, .78) * (tightGlint * (.22 + .95 * fresnel) + broadSheen * fresnel) * sunFactor;

      // Multi-ring lapping coastal surf + cellular lacy foam + wind whitecaps
      float lapWave = sin(coast * 1.35 - simulationTime * 1.95 + rippleA.b * 2.4) * .5 + .5;
      float shoreEdge = (1. - smoothstep(.0, 2.8, max(coast, 0.))) * smoothstep(-.9, .2, coast);
      float surfRings = (1. - smoothstep(.0, 6.2, max(coast, 0.))) * smoothstep(.58, .95, lapWave) * .55;
      float foamNoise = smoothstep(-.18, .62, rippleA.b * .65 + rippleB.b * .55 + rippleC.b * .45);
      float shoreFoam = (shoreEdge * .92 + surfRings) * (.45 + .55 * foamNoise);
      float whitecap = smoothstep(.32, .72, swell.x + rippleB.b * .38) * smoothstep(.28, .85, wind) * foamNoise * .48;
      float foam = clamp(shoreFoam + whitecap, 0., .82);
      surface = mix(surface, vec3(.88, .94, .95), foam * min(.85, .24 + .72 * max(waveHeight, .28)));
      color = mix(surface, horizonColor, haze);
    }

    gl_FragColor = vec4(color, 1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function ripples() {
  const size = 128;
  // Integer frequencies wrap at the texture edge. Store signed slopes in R/G and crest height in B.
  const bands = [[2, 5], [6, 1], [3, -7], [8, 7], [12, -3], [2, 14], [13, 9], [-6, 15], [18, -7], [7, 22], [16, 18], [-12, 23]];
  const components = bands.map(([x, z], i) => ({ x, z, amplitude: .96 - i * .052,
    size: Math.hypot(x, z), shift: i * 2.399963 + i * i * .17 }));
  const pixels = new Uint8Array(size * size * 4);
  const encode = (v: number) => Math.round(T.MathUtils.clamp(.5 + v, 0, 1) * 255);
  const step = Math.PI * 2 / size;
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      let dx = 0, dz = 0, height = 0;
      for (const c of components) {
        const phase = (c.x * x + c.z * z) * step + c.shift;
        const derivative = Math.cos(phase) * c.amplitude / c.size;
        dx += derivative * c.x;
        dz += derivative * c.z;
        height += Math.sin(phase) * c.amplitude;
      }
      const i = (z * size + x) * 4;
      pixels[i] = encode(dx * .121);
      pixels[i + 1] = encode(dz * .121);
      pixels[i + 2] = encode(height * .091);
      pixels[i + 3] = 255;
    }
  }
  const texture = new T.DataTexture(pixels, size, size);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.minFilter = T.LinearMipmapLinearFilter;
  texture.magFilter = T.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

function waterGrid() {
  // Spend mesh density within the bay. The coarse outer rings reach beyond the fogged horizon.
  const outer = [254, 282, 320, 385, 480, 650, 890, 1210, 1580, 2100];
  const core = Array.from({ length: 145 }, (_, i) => (i - 72) * 3.25);
  const positions = [...outer.slice().reverse().map(v => -v), ...core, ...outer];
  const width = positions.length;
  const vertices = new Float32Array(width * width * 3);
  const indices = [];
  for (let z = 0; z < width; z++) {
    for (let x = 0; x < width; x++) {
      const i = z * width + x;
      vertices[i * 3] = positions[x];
      vertices[i * 3 + 1] = -positions[z];
      if (x + 1 < width && z + 1 < width) indices.push(i, i + width, i + 1, i + 1, i + width, i + width + 1);
    }
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.BufferAttribute(vertices, 3));
  geometry.setIndex(indices);
  return geometry;
}

function wakeGeometry(points: Point[]) {
  const vertices: number[] = [], uv: number[] = [], indices: number[] = [];
  let distance = 0;
  const tailDistance = new Float32Array(points.length);
  for (let i = points.length - 2; i >= 0; i--) {
    distance += Math.hypot(points[i + 1].x - points[i].x, points[i + 1].z - points[i].z);
    tailDistance[i] = distance;
  }
  for (const [i, p] of points.entries()) {
    const prev = points[Math.max(0, i - 1)], next = points[Math.min(points.length - 1, i + 1)];
    const length = Math.max(.001, Math.hypot(next.x - prev.x, next.z - prev.z));
    const dx = (next.x - prev.x) / length, dz = (next.z - prev.z) / length;
    const t = 1 - tailDistance[i] / Math.max(.001, distance);
    const width = 2.05 + tailDistance[i] * .21;
    const x = p.x - dx * 1.48, z = p.z - dz * 1.48;
    vertices.push(x - dz * width, 0, z + dx * width, x + dz * width, 0, z - dx * width);
    uv.push(0, t, 1, t);
    if (i) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  return geometry;
}

interface ShoreField {
  bounds: Point & { width: number; depth: number };
  distance: (p: Point) => number;
}

function makeShoreMap(field: ShoreField) {
  const size = 256;
  const data = new Uint8Array(size * size);
  const { x, z, width, depth } = field.bounds;
  for (let row = 0; row < size; row++) for (let col = 0; col < size; col++) {
    const point = { x: x + (col + .5) * width / size, z: z + (row + .5) * depth / size };
    data[row * size + col] = Math.round(T.MathUtils.clamp((field.distance(point) + 16) / 64, 0, 1) * 255);
  }
  const texture = new T.DataTexture(data, size, size, T.RedFormat);
  texture.minFilter = texture.magFilter = T.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function buildOcean(seabed: T.Texture, coast: Island[], fog: T.FogExp2, lightDirection: T.Vector3,
  field?: ShoreField, waterBody = new T.Vector3(.034, .191, .248)) {
  const placeholder = new T.DataTexture(new Uint8Array([101, 148, 193, 255]), 1, 1);
  placeholder.needsUpdate = true;
  const rippleMap = ripples();
  const shoreMap = field ? makeShoreMap(field) : null;
  const bounds = field?.bounds;
  const air = { skyMap: { value: placeholder as T.Texture }, horizonColor: { value: fog.color },
    daylight: { value: 1 }, mist: { value: 0 } };
  const water = { simulationTime: { value: 0 }, waveHeight: { value: 0 }, surfaceFlow: { value: new T.Vector2() },
    windStrength: { value: 0 }, lightDirection: { value: lightDirection.clone().normalize() }, waterBody: { value: waterBody },
    shoreMap: { value: shoreMap }, shoreBounds: { value: bounds ? new T.Vector4(bounds.x, bounds.z, bounds.width, bounds.depth) : new T.Vector4(0, 0, 0, 0) },
    rippleMap: { value: rippleMap }, seabedMap: { value: seabed }, shoreline: { value: Array.from({ length: 12 }, (_, i) => {
      const island = coast[i];
      const radius = island ? island.radius * (.91 + .048 * T.MathUtils.smoothstep(island.height, 7, 32)) : 0;
      return new T.Vector3(island?.x ?? 0, island?.z ?? 0, radius);
    }) } };
  const sky = new T.Mesh(new T.SphereGeometry(1, 40, 24), new T.ShaderMaterial({ uniforms: air,
    side: T.BackSide, depthWrite: false, depthTest: false,
    vertexShader: /* glsl */ `varying vec3 direction;
      void main() {
        direction = position;
        vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.);
        gl_Position = clip.xyww;
      }`,
    fragmentShader: /* glsl */ `${atmosphere}
      varying vec3 direction;
      void main() {
        gl_FragColor = vec4(skyRadiance(normalize(direction)), 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled = false;
  sky.renderOrder = -1000;
  const ocean = new Reflector(waterGrid(), { textureWidth: 512, textureHeight: 288, multisample: 0, clipBias: .002,
    shader: { name: 'CoastalWater', uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null } },
      vertexShader: waterVertex, fragmentShader: waterFragment } });
  ocean.rotateX(-Math.PI / 2);
  Object.assign((ocean.material as T.ShaderMaterial).uniforms, water, air);
  const wake = new T.Mesh(new T.BufferGeometry(), new T.ShaderMaterial({ uniforms: water,
    transparent: true, depthWrite: false, side: T.DoubleSide,
    vertexShader: /* glsl */ `${swells}
      varying vec2 trailUv;
      varying vec2 waterPoint;
      void main() {
        vec3 p = position;
        trailUv = uv;
        waterPoint = p.xz;
        p.y = swellField(p.xz).x + .074;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D rippleMap;
      uniform float simulationTime;
      uniform vec2 surfaceFlow;
      varying vec2 trailUv;
      varying vec2 waterPoint;
      void main() {
        vec2 drift = waterPoint - surfaceFlow * simulationTime * .71;
        float pockets = texture2D(rippleMap, drift * .173).b;
        float fine = texture2D(rippleMap, mat2(.73,.68,-.68,.73) * drift * .555).b;
        float age = 1. - trailUv.y;
        float side = abs(trailUv.x - .5) * 2.;
        float center = .65 + age * .085 + (pockets - .5) * .19;
        float streaks = 1. - smoothstep(.035, .19 - age * .058, abs(side - center));
        float wash = (1. - smoothstep(.10,.78,side)) * smoothstep(.44,.92,trailUv.y);
        float bubbles = smoothstep(.27,.63,pockets * .58 + fine * .42);
        float opacity = (streaks * .60 + wash * .29) * bubbles * smoothstep(.02,.65,trailUv.y)
          * (1. - smoothstep(.93,1.,trailUv.y));
        gl_FragColor = vec4(.76,.89,.91,opacity);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  wake.visible = false;
  const clearHorizon = new T.Color(0xcbe8fa);
  const mistHorizon = new T.Color(0xd0dfdf);
  const rainHorizon = new T.Color(0xa5bccb);
  const target = ocean.getRenderTarget();
  const group = new T.Group();
  group.add(sky, ocean);

  return {
    group, wake,
    setSky(texture: T.Texture) { air.skyMap.value = texture; },
    setWake(points: Point[]) {
      wake.geometry.dispose();
      wake.geometry = wakeGeometry(points);
    },
    resize(width: number, height: number, highQuality: boolean) {
      const reflectionWidth = highQuality ? 896 : 512;
      const reflectionHeight = T.MathUtils.clamp(Math.round(reflectionWidth * height / width), 128, 768);
      target.setSize(reflectionWidth, reflectionHeight);
    },
    update(time: number, environment: Environment, flow?: Point) {
      const weather = environment.weather;
      air.mist.value = weather === 'fog' ? 1 : weather === 'rain' ? .64 : 0;
      air.daylight.value = environment.light;
      fog.color.copy(weather === 'fog' ? mistHorizon : weather === 'rain' ? rainHorizon : clearHorizon)
        .multiplyScalar(.78 + .22 * environment.light);
      fog.density = weather === 'fog' ? .004 : weather === 'rain' ? .0025 : .00068;
      water.waveHeight.value = environment.wave;
      water.windStrength.value = environment.wind;
      water.simulationTime.value = time;
      water.surfaceFlow.value.set(flow?.x ?? 0, flow?.z ?? 0);
    },
    dispose() {
      target.dispose();
      rippleMap.dispose();
      placeholder.dispose();
      shoreMap?.dispose();
    },
  };
}
