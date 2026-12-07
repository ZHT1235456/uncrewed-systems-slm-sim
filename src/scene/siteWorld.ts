import * as T from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import { asset } from '../lib/assets';
import { X_LIMIT, Z_LIMIT } from '../../simulation/sites';
import type { Environment, Point, Site } from '../../simulation/types';
import { Assembly, paint } from './geometry';
import { buildLand, shorelineRadius } from './land';
import { buildStation } from './station';

export const routeColors = { uav: 0x06766d, usv: 0xb85e15 };

const waterVertex = `
  uniform float uTime;
  uniform float uWave;
  varying vec3 water;
  void main() {
    vec3 p = position;
    p.y += uWave * .20 * (sin(p.x * .116 + p.z * .093 - uTime * 1.16) + .54*sin(-p.x * .16 + p.z*.12 - uTime * .87));
    water = (modelMatrix * vec4(p, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(water, 1.0);
  }
`;

const waterFragment = `
  uniform float uTime; uniform float uWave; uniform float uLight; uniform float uMist;
  uniform vec2 uFlow;
  uniform sampler2D uTexture;
  uniform sampler2D uSky;
  uniform vec3 uShore[12];
  varying vec3 water;

  float pattern(vec2 uv) {
    return dot(texture2D(uTexture, uv).rgb, vec3(.23,.51,.26));
  }
  vec2 skyUV(vec3 v) {
    return vec2(atan(v.z, v.x) * .15915494 + .5, asin(clamp(v.y,-1.,1.)) * .31830989 + .5);
  }
  void main() {
    vec2 uv = water.xz * .054;
    vec2 offset = uFlow * uTime * .015 + vec2(.004,.002)*uTime;
    float wave = pattern(uv + offset);
    float fine = pattern(mat2(.72,.70,-.70,.72)*uv*2.48 - offset*.43);
    float ripple = sin(water.x*.41 + water.z*.16 + wave*13.0 - uTime*.77) * .5 + .5;
    float nearShore = 9999.;
    for (int i=0; i<12; i++) {
      vec3 island = uShore[i];
      vec2 delta = water.xz - island.xy;
      float a = atan(delta.y, delta.x);
      float bank = island.z * (.928 + .044*sin(3.*a + island.y*.12) + .029*sin(6.*a + island.x*.15) + .019*cos(10.*a + island.y*.08));
      if(island.z>0.) nearShore = min(nearShore, length(delta) - bank);
    }
    vec3 viewDir = normalize(cameraPosition-water);
    vec3 normal = normalize(vec3((wave-.20)*(.24+uWave*.24), 1., (fine-.20)*.42 + (ripple-.5)*.035));
    float glazing = (.06 + .59*pow(1.-max(.0,dot(viewDir,normal)),2.8));
    vec3 reflectDir = reflect(-viewDir, normal);
    reflectDir.y = abs(reflectDir.y);
    vec3 rawSky = texture2D(uSky, skyUV(reflectDir)).rgb;
    vec3 sky = rawSky / (vec3(.85) + rawSky);
    float shoal = exp(-max(nearShore,0.)*.079);
    vec3 pelagic = vec3(.069,.318,.456);
    vec3 shallows = vec3(.197,.583,.503);
    vec3 color = mix(pelagic, shallows, shoal*.97);
    color += vec3(.104,.205,.222)*((wave-.18)*.74+(fine-.18)*.47);
    color = mix(color, sky*vec3(.64,.82,.91)+vec3(.11,.20,.21), glazing*.78);
    float foam = exp(-abs(nearShore + .55 + .8*sin(water.x*.73 + water.z*.60 - uTime*.53))*.7);
    color = mix(color, vec3(.79,.87,.83), foam*(.15+.32*smoothstep(.43,.81,ripple)));
    float sun = pow(max(dot(reflectDir, normalize(vec3(-.48,.66,.51))),0.),40.);
    color += (sun*.15 + (ripple-.5)*.019) * vec3(1.,.94,.83);
    vec2 cart = abs(fract(water.xz / 20.0 - .5) - .5) / max(fwidth(water.xz / 20.),vec2(.0001));
    float extent = 1.-smoothstep(0.,38.,max(abs(water.x)-112.,abs(water.z)-88.));
    color = mix(color, vec3(.65,.84,.85), (1.-min(min(cart.x,cart.y),1.))*extent*.12);
    float haze = smoothstep(180.,740.,length(water-cameraPosition)) * (.44+uMist*.31);
    color = mix(color,vec3(.45,.64,.72),haze);
    color *= .69+uLight*.31;
    gl_FragColor = vec4(color,1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function buoys(points: Point[]) {
  const body = paint(0xeabd55, .44), poles = paint(0xe8efe8, .52), collar = paint(0x547783, .53);
  const beacon = new T.MeshStandardMaterial({ color: 0xffe294, emissive: 0xab6b11, emissiveIntensity: .26, roughness: .34 });
  return points.map(p => {
    const d = new Assembly();
    d.add(new T.CylinderGeometry(.49, .78, .49, 15), body, [0, .24, 0]);
    d.add(new T.CylinderGeometry(.78, .76, .081, 18), collar, [0, .12, 0]);
    d.pole(poles, .059, [0, .41, 0], [0, 1.77, 0]);
    for (const x of [-.29, .29]) d.pole(collar, .038, [x, .46, .24], [0, 1.31, 0]);
    d.add(new T.CylinderGeometry(.13, .136, .15, 12), beacon, [0, 1.76, 0]);
    d.add(new T.SphereGeometry(.057, 10, 6), poles, [0, 1.89, 0]);
    const mark = d.finish(false);
    mark.position.set(p.x, 0, p.z);
    return mark;
  });
}

function charts(site: Site) {
  const group = new T.Group();
  const shoreline = new T.LineBasicMaterial({ color: 0xe1f0e7, transparent: true, opacity: .32 });
  for (const island of site.islands) {
    for (const offset of [2.5, 5.2]) {
      const edge = Array.from({ length: 113 }, (_, i) => {
        const angle = i * Math.PI * 2 / 112;
        const r = shorelineRadius(angle, island) + offset;
        return new T.Vector3(island.x + r * Math.cos(angle), .21, island.z + r * Math.sin(angle));
      });
      group.add(new T.Line(new T.BufferGeometry().setFromPoints(edge), shoreline));
    }
  }
  const line = new T.Line(new T.BufferGeometry().setFromPoints([new T.Vector3(-X_LIMIT, .37, -Z_LIMIT),
    new T.Vector3(X_LIMIT, .37, -Z_LIMIT), new T.Vector3(X_LIMIT, .37, Z_LIMIT), new T.Vector3(-X_LIMIT, .37, Z_LIMIT),
    new T.Vector3(-X_LIMIT, .37, -Z_LIMIT)]), new T.LineDashedMaterial({ color: 0x286d7e, dashSize: 2.0, gapSize: 1.8, transparent: true, opacity: .57 }));
  line.computeLineDistances();
  group.add(line);
  return group;
}

export function buildWorld(scene: T.Scene, site: Site, environment: Environment) {
  const world = new T.Group();
  scene.add(world);
  const loader = new T.TextureLoader();
  const surface = loader.load(asset('textures/water.webp'));
  const shore = loader.load(asset('textures/shore.webp'));
  shore.colorSpace = T.SRGBColorSpace;
  surface.wrapS = surface.wrapT = shore.wrapS = shore.wrapT = T.RepeatWrapping;
  surface.anisotropy = shore.anisotropy = 8;
  const fallback = new T.DataTexture(new Uint8Array([110, 169, 201, 255]), 1, 1);
  fallback.needsUpdate = true;
  const uniforms = { uTime: { value: 0 }, uWave: { value: environment.wave }, uLight: { value: environment.light },
    uMist: { value: 0 }, uFlow: { value: new T.Vector2() }, uTexture: { value: surface }, uSky: { value: fallback as T.Texture },
    uShore: { value: Array.from({ length: 12 }, (_, i) => {
      const island = site.islands[i];
      return island ? new T.Vector3(island.x, island.z, island.radius) : new T.Vector3(9999, 9999, 0);
    }) } };
  let alive = true;
  let panorama: T.Texture | null = null;
  new HDRLoader().load(asset('textures/daylight.hdr'), texture => {
    if (!alive) { texture.dispose(); return; }
    panorama = texture;
    texture.mapping = T.EquirectangularReflectionMapping;
    scene.environment = texture;
    scene.environmentIntensity = .36;
    scene.background = texture;
    scene.backgroundIntensity = .73;
    scene.backgroundBlurriness = .027;
    uniforms.uSky.value = texture;
  }, undefined, () => {});
  const plane = new T.PlaneGeometry(1770, 1770, 192, 192).rotateX(-Math.PI / 2);
  world.add(new T.Mesh(plane, new T.ShaderMaterial({ uniforms, vertexShader: waterVertex, fragmentShader: waterFragment })));
  const limits = charts(site);
  const markers = buoys(site.anchors);
  world.add(buildLand(site, shore), limits, ...markers);
  site.islands.filter(island => island.built).forEach(island => world.add(buildStation(island)));
  return { uniforms, markers, limits, disposeTextures: () => {
    alive = false;
    [surface, shore, fallback, panorama].forEach(texture => texture?.dispose());
  } };
}
