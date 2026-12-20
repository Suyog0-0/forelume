/**
 * Light, sky and cloud for the valley, and the passes that put them together.
 * The scene is drawn with its depth kept, in the same 8 bits a screen shows: sixteen took half of every frame to fill and copy; cloud is then marched through as a volume
 * at a lower resolution, stopping at whatever the land or the instrument puts in its way.
 * Each surface applies `film` itself, so the data colours, which must stay exact, never pass through it.
 */
import {
  Data3DTexture, DataTexture, DepthTexture, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, Mesh, NoBlending, OrthographicCamera,
  PlaneGeometry, RedFormat, RepeatWrapping, RGBAFormat, Scene, ShaderMaterial, SRGBColorSpace, UnsignedByteType, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type PerspectiveCamera, type WebGLRenderer,
} from "three";
import { coverFraction, type CloudLayer } from "../../../metarSky";
import { FT_TO_KM, seeded } from "../kit";

// ---- Noise, made once ------------------------------------------------------------------------

const smooth = (t: number) => t * t * (3 - 2 * t);
/** Value noise that repeats every `period` cells, so the textures tile. */
function lattice(period: number, seed: number) {
  const rand = seeded(seed);
  const grid = Float32Array.from({ length: period * period }, rand);
  return (u: number, v: number) => {
    const x = u * period, y = v * period, i = Math.floor(x), j = Math.floor(y), fx = smooth(x - i), fy = smooth(y - j);
    const at = (a: number, b: number) => grid[(b % period) * period + (a % period)];
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * fx;
    return top + (at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * fx - top) * fy;
  };
}
const octaves = (from: number, count: number, seed: number) => {
  const parts = Array.from({ length: count }, (_, k) => lattice(from * 2 ** k, seed + k));
  const total = parts.reduce((s, _, k) => s + 0.55 ** k, 0);
  return (u: number, v: number) => parts.reduce((s, n, k) => s + n(u, v) * 0.55 ** k, 0) / total;
};

/** Distance to the nearest of `cells`³ scattered points, tiling: the round lobes cloud is made of. */
function lobes(cells: number, seed: number) {
  const rand = seeded(seed);
  const pts = Float32Array.from({ length: cells ** 3 * 3 }, rand);
  return (x: number, y: number, z: number) => {
    const px = x * cells, py = y * cells, pz = z * cells, ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
    let best = 9;
    for (let a = -1; a <= 1; a += 1) for (let b = -1; b <= 1; b += 1) for (let c = -1; c <= 1; c += 1) {
      const k = ((((iz + c + cells) % cells) * cells + ((iy + b + cells) % cells)) * cells + ((ix + a + cells) % cells)) * 3;
      const dx = ix + a + pts[k] - px, dy = iy + b + pts[k + 1] - py, dz = iz + c + pts[k + 2] - pz;
      const d = dx * dx + dy * dy + dz * dz;
      if (d < best) best = d;
    }
    return 1 - Math.min(1, Math.sqrt(best));
  };
}

const TILE = 256;
let noiseCache: { flat: DataTexture; bumps: DataTexture; volume: Data3DTexture; weather: number[] } | null = null;
/** `flat`: R broad, G fine, A where cloud gathers. `bumps`: the slopes of the first two, kept as slopes because differences of 8-bit heights would show as steps. `weather` is that last channel sorted, so a share of sky can be turned into a threshold. */
export function noiseMaps() {
  if (noiseCache) return noiseCache;
  const broad = octaves(4, 5, 11), fine = octaves(24, 3, 41), gather = octaves(5, 4, 71);
  const data = new Uint8Array(TILE * TILE * 4);
  const weather: number[] = [];
  const slopes = new Uint8Array(TILE * TILE * 4);
  for (let y = 0; y < TILE; y += 1) for (let x = 0; x < TILE; x += 1) {
    const u = x / TILE, v = y / TILE, i = (y * TILE + x) * 4;
    const w = Math.round(gather(u, v) * 255);
    data.set([broad(u, v) * 255, fine(u, v) * 255, 0, w], i);
    weather.push(w / 255);
    const e = 0.5 / TILE, slope = (n: (a: number, b: number) => number, du: number, dv: number, k: number) => 127.5 + 127.5 * Math.max(-1, Math.min(1, (n((u + du + 1) % 1, (v + dv + 1) % 1) - n((u - du + 1) % 1, (v - dv + 1) % 1)) * k));
    slopes.set([slope(broad, e, 0, 22), slope(broad, 0, e, 22), slope(fine, e, 0, 7), slope(fine, 0, e, 7)], i);
  }
  const flat = new DataTexture(data, TILE, TILE, RGBAFormat, UnsignedByteType), bumps = new DataTexture(slopes, TILE, TILE, RGBAFormat, UnsignedByteType);
  for (const t of [flat, bumps]) Object.assign(t, { wrapS: RepeatWrapping, wrapT: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8, needsUpdate: true });
  const n = 48, a = lobes(4, 5), b = lobes(8, 6), c = lobes(16, 7);
  const vol = new Uint8Array(n ** 3);
  for (let z = 0; z < n; z += 1) for (let y = 0; y < n; y += 1) for (let x = 0; x < n; x += 1) {
    const p: [number, number, number] = [x / n, y / n, z / n];
    vol[(z * n + y) * n + x] = (a(...p) * 0.6 + b(...p) * 0.27 + c(...p) * 0.13) * 255;
  }
  const volume = new Data3DTexture(vol, n, n, n);
  Object.assign(volume, { format: RedFormat, type: UnsignedByteType, wrapS: RepeatWrapping, wrapT: RepeatWrapping, wrapR: RepeatWrapping, magFilter: LinearFilter, minFilter: LinearFilter, unpackAlignment: 1, needsUpdate: true });
  noiseCache = { flat, bumps, volume, weather: weather.sort((p, q) => p - q) };
  return noiseCache;
}

// ---- Shared shading --------------------------------------------------------------------------

export const SKY = /* glsl */ `
  uniform vec3 uSunAt; uniform float uExposure, uHold, uLift; uniform vec3 uGrade;
  vec3 film(vec3 c, float lift) { c *= uExposure * uGrade; c = clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0); c = pow(c, vec3(1.22)) * 1.02; c = clamp(mix(vec3(dot(c, vec3(0.3, 0.59, 0.11))), c, 1.04), 0.0, 1.0);
    if (lift > 0.0) { float l = dot(c, vec3(0.2126, 0.7152, 0.0722)), up = lift * exp(-l / lift); c += mix(c * (up / max(l, 0.02)), vec3(0.94, 1.0, 1.06) * up, 0.6); }
    float top = max(c.r, max(c.g, c.b)); return top > 0.18 ? c * mix(1.0, (0.18 + 0.09 * (1.0 - exp((0.18 - top) / 0.09))) / top, uHold) : c; }
  vec3 film(vec3 c) { return film(c, uLift); }
  /** The picture is kept in 8 bits, spaced as a screen spaces them, so a smooth tone is broken up by half a step before it is stored. */
  vec3 kept(vec3 c) { return c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0 * 2.27 * pow(max(c, 1e-4), vec3(0.583)); }
  vec3 skyAt(vec3 d) {
    float e = uSunAt.y;
    float day = smoothstep(-0.14, 0.2, e);
    float dusk = smoothstep(-0.24, 0.0, e) * (1.0 - smoothstep(0.06, 0.4, e));
    float near = 0.72 * exp(-max(d.y, 0.0) * 9.0) + 0.28 * exp(-max(d.y, 0.0) * 2.2);
    vec3 zenith = mix(vec3(0.005, 0.009, 0.022), vec3(0.12, 0.29, 0.56), day);
    vec3 horizon = mix(vec3(0.020, 0.030, 0.056), vec3(0.74, 0.86, 0.95), day);
    float toward = max(dot(normalize(d.xz + 1e-4), normalize(uSunAt.xz + 1e-4)), 0.0);
    horizon = mix(horizon, vec3(0.98, 0.47, 0.23), dusk * (0.18 + 0.6 * toward * toward));
    zenith = mix(zenith, vec3(0.15, 0.17, 0.31), dusk * 0.55);
    float m = max(dot(d, uSunAt), 0.0);
    return mix(zenith, horizon, near) + vec3(1.0, 0.82, 0.58) * (0.16 * pow(m, 10.0) + 0.5 * pow(m, 220.0)) * smoothstep(-0.1, 0.1, e);
  }
`;

/** What lights the valley now. One object, shared by every material, so nothing can disagree about the time of day. */
export function createLight(dark: boolean) {
  const light = {
    uSunAt: { value: new Vector3(0, 1, 0) }, uKey: { value: new Vector3(0, 1, 0) }, uKeyColor: { value: new Vector3(1, 1, 1) }, uAmbient: { value: new Vector3(1, 1, 1) },
    uExposure: { value: 1 }, uGrade: { value: new Vector3() }, uNight: { value: 0 },
    // Pale text stands straight on the dark theme's day, so there snow and cloud stop short of white.
    uHold: { value: 0 }, hold: { value: 0 },
    // Dark text does on the light theme's, so there shade and the deep of the sky stop short of black. The cabin has its own hold: on a phone the text lies over it.
    uLift: { value: 0 }, uCabinHold: { value: 0 }, uCabinDay: { value: 1 },
    day: { value: 0 }, dayGrade: { value: new Vector3() },
  };
  holdDay(light, dark);
  return light;
}
/** The dark theme holds the day back and cools it. Moonlight is already both, so at night the two themes meet. */
export function holdDay(light: Pick<Light, "hold" | "day" | "dayGrade">, held: boolean) {
  light.hold.value = held ? 1 : 0; light.day.value = held ? 0.3 : 0.52;
  if (held) light.dayGrade.value.set(0.82, 0.94, 1.14); else light.dayGrade.value.set(1.03, 1, 0.96);
}
export type Light = ReturnType<typeof createLight>;
const MOON = new Vector3(-0.55, 0.62, 0.5).normalize();
const NIGHT_EXPOSURE = 0.6, NIGHT_GRADE = new Vector3(0.96, 0.98, 1.05);
const step01 = (a: number, b: number, v: number) => smooth(Math.min(1, Math.max(0, (v - a) / (b - a))));
/** Sets the light for a sun standing at `sun` (unit vector; below the horizon is night). */
export function setLight(light: Light, sun: Vector3) {
  const day = step01(-0.1, 0.12, sun.y), high = step01(0, 0.42, sun.y);
  light.uSunAt.value.copy(sun);
  light.uNight.value = 1 - day;
  light.uExposure.value = light.day.value + (NIGHT_EXPOSURE - light.day.value) * (1 - day);
  light.uHold.value = light.hold.value * day;
  light.uGrade.value.lerpVectors(light.dayGrade.value, NIGHT_GRADE, 1 - day);
  // A very low sun would leave the land black, so the key light keeps a little height.
  const key = light.uKey.value.set(sun.x, Math.max(sun.y, 0.13), sun.z).normalize().multiplyScalar(day).addScaledVector(MOON, 1 - day);
  if (key.lengthSq() < 1e-4) key.copy(MOON);
  key.normalize();
  light.uKeyColor.value.set(0.30, 0.36, 0.50).multiplyScalar(1 - day).addScaledVector(new Vector3(3.5, 1.75 + 1.55 * high, 0.8 + 2.05 * high), day);
  light.uAmbient.value.set(0.115, 0.145, 0.215).multiplyScalar(1 - day).addScaledVector(new Vector3(0.36 + 0.06 * (1 - high), 0.46, 0.62), day * (0.6 + 0.4 * high));
}

const SCREEN = "varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }";
const RAY = /* glsl */ `
  uniform mat4 uInvView, uInvProj; varying vec2 vUv;
  vec3 rayDir(vec2 uv) { vec4 v = uInvProj * vec4(uv * 2.0 - 1.0, 1.0, 1.0); return normalize((uInvView * vec4(normalize(v.xyz / v.w), 0.0)).xyz); }
`;

const SKY_FRAG = /* glsl */ `
  ${RAY} ${SKY}
  uniform float uNight, uTime;
  float spark(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  void main() {
    vec3 d = rayDir(vUv);
    vec3 c = skyAt(d);
    c += vec3(9.0, 8.2, 6.8) * smoothstep(0.99990, 0.99996, dot(d, uSunAt)) * step(0.0, d.y);
    if (uNight > 0.02 && d.y > 0.0) {
      vec2 q = vec2(atan(d.x, d.z) * 190.0, d.y * 230.0); vec2 id = floor(q);
      float r = spark(id); vec2 at = vec2(spark(id + 3.1), spark(id + 7.7)) * 0.7 + 0.15;
      c += vec3(0.8, 0.88, 1.0) * step(0.965, r) * smoothstep(0.16, 0.0, length(fract(q) - at)) * (0.5 + 0.5 * sin(uTime * 0.7 + r * 900.0) * 0.5) * uNight * smoothstep(0.0, 0.12, d.y);
    }
    gl_FragColor = vec4(kept(film(c)), 1.0);
  }
`;

const CLOUD_FRAG = /* glsl */ `
  precision highp sampler3D;
  ${RAY} ${SKY}
  uniform sampler2D uDepth, uNoise; uniform sampler3D uVolume;
  uniform vec3 uEye, uKey, uKeyColor, uAmbient; uniform vec2 uDrift;
  uniform vec4 uDecks[3]; // base, thickness, threshold, opacity
  uniform int uCount; uniform float uTime, uSpeed, uReach, uFade, uNight, uParted;
  const float PERIOD = 46.0;
  // The level is named in every read here: neighbouring rays step differently, so the GPU's own choice breaks up along ridges.
  float density(vec3 p, vec4 deck, bool fine) {
    float h = (p.y - deck.x) / deck.y;
    if (h < 0.0 || h > 1.0) return 0.0;
    vec2 q = p.xz - uDrift * uTime * uSpeed;
    float gather = textureLod(uNoise, q / PERIOD, 0.0).a;
    float body = smoothstep(deck.z, deck.z + 0.2, gather);
    if (body <= 0.0) return 0.0;
    // Each cloud is a cluster of heads that reach different heights.
    float heads = textureLod(uVolume, vec3(q.x, 3.0, q.y) / 6.5, 0.0).r;
    float top = (0.18 + 0.82 * body) * mix(0.35, 1.15, smoothstep(0.25, 0.75, heads));
    float d = (0.35 + 0.65 * body) * smoothstep(0.0, 0.12, body) * smoothstep(0.0, 0.09, h) * smoothstep(top, top * 0.35, h) * (1.0 - smoothstep(uReach * 0.7, uReach, length(p.xz))) * (1.0 - uParted * (1.0 - smoothstep(3.5, 8.0, length(p.xz))));
    if (d <= 0.0) return 0.0;
    float bumps = textureLod(uVolume, vec3(q.x, p.y - uTime * 0.02, q.y) / 3.4, 0.0).r;
    d = clamp((d - (1.0 - bumps) * 0.9 * (0.45 + 0.75 * h)) / 0.34, 0.0, 1.0);
    if (fine && d > 0.0) d = clamp(d - (1.0 - textureLod(uVolume, vec3(q.x, p.y - uTime * 0.05, q.y) / 0.95, 0.0).r) * 0.62 * (1.0 - d * 0.7), 0.0, 1.0);
    return d;
  }
  float phase(float c, float g) { float k = 1.0 + g * g - 2.0 * g * c; return (1.0 - g * g) / (k * sqrt(k)); }
  void main() {
    vec3 d = rayDir(vUv);
    float z = texture2D(uDepth, vUv).r;
    vec4 v = uInvProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0);
    float stop = z >= 1.0 ? 1e5 : length(v.xyz / v.w);
    float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    float c = dot(d, uKey);
    float glow = mix(phase(c, 0.55), phase(c, -0.2), 0.45) * 0.62 + 0.22;
    vec3 sum = vec3(0.0); float through = 1.0, seen = 0.0, weight = 0.0;
    for (int i = 0; i < 3; i++) {
      if (i >= uCount) break;
      vec4 deck = uDecks[i];
      float t0 = (deck.x - uEye.y) / d.y, t1 = (deck.x + deck.y - uEye.y) / d.y;
      float from = max(0.0, min(t0, t1)), to = min(stop, max(t0, t1));
      // Only the disc over the valley is known, so only that is marched.
      float b = dot(uEye.xz, d.xz), a = dot(d.xz, d.xz), k = b * b - a * (dot(uEye.xz, uEye.xz) - uReach * uReach);
      if (k <= 0.0) continue;
      from = max(from, (-b - sqrt(k)) / a); to = min(to, (-b + sqrt(k)) / a);
      if (to <= from) continue;
      float pace = max(0.1, (to - from) / float(STEPS));
      float t = from + pace * grain;
      for (int s = 0; s < STEPS; s++) {
        if (t > to || through < 0.02) break;
        vec3 p = uEye + d * t;
        float n = density(p, deck, true);
        if (n > 0.01) {
          float shade = density(p + uKey * 0.22, deck, false) * 0.22 + density(p + uKey * 0.62, deck, false) * 0.42 + density(p + uKey * 1.3, deck, false) * 0.7;
          float h = clamp((p.y - deck.x) / deck.y, 0.0, 1.0);
          float lit = max(exp(-shade * 4.2), 0.24 * exp(-shade * 1.0)) * (1.0 - 0.5 * exp(-n * 6.0));
          vec3 light = uKeyColor * lit * glow * 1.0 + uAmbient * (0.22 + 0.8 * h);
          float stopHere = 1.0 - exp(-n * 5.5 * pace);
          sum += through * stopHere * light * deck.w; seen += through * stopHere * t; weight += through * stopHere;
          through *= 1.0 - stopHere * deck.w;
        }
        t += pace;
      }
    }
    float alpha = (1.0 - through) * uFade;
    if (alpha < 0.002) { gl_FragColor = vec4(0.0); return; }
    vec3 col = sum / max(1e-4, 1.0 - through);
    float away = 1.0 - exp(-pow(seen / max(weight, 1e-4) / 150.0, 1.3));
    col = mix(col, skyAt(normalize(vec3(d.x, 0.02, d.z))), away * 0.8);
    gl_FragColor = vec4(film(col) * alpha, alpha);
  }
`;

const FINAL_FRAG = /* glsl */ `
  uniform sampler2D uScene, uCloud, uDepth; uniform vec2 uTexel, uNearFar; uniform float uHasCloud; varying vec2 vUv;
  float away(vec2 uv) { float z = texture2D(uDepth, uv).r; return uNearFar.x * uNearFar.y / (uNearFar.y - z * (uNearFar.y - uNearFar.x)); }
  void main() {
    vec3 c = texture2D(uScene, vUv).rgb;
    // Five reads find the open sky and clear ground, which is most of the picture; only where cloud is near is it worked out.
    vec2 rim = uTexel * 0.9;
    if (uHasCloud > 0.5 && texture2D(uCloud, vUv).a + texture2D(uCloud, vUv + rim).a + texture2D(uCloud, vUv - rim).a + texture2D(uCloud, vUv + vec2(rim.x, -rim.y)).a + texture2D(uCloud, vUv + vec2(-rim.x, rim.y)).a > 0.0) {
      // Nine taps settle the march's grain. A tap that stopped at another distance belongs to another surface and hardly counts.
      vec4 k = vec4(0.0); float total = 0.0, here = away(vUv);
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) {
        vec2 uv = vUv + uTexel * vec2(x, y) * 0.9;
        float w = (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0) / (0.02 + abs(away(uv) - here) / here);
        k += texture2D(uCloud, uv) * w; total += w;
      }
      k /= total;
      c = c * (1.0 - k.a) + k.rgb;
    }
    float dither = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
    gl_FragColor = vec4(c, 1.0);
    #include <colorspace_fragment>
    gl_FragColor.rgb += dither / 255.0;
  }
`;

export interface Deck { base: number; thick: number; threshold: number }
/** Cloud decks for the reported layers. The share of sky each one fills is the reported cover. */
export function decksFor(layers: CloudLayer[], stretch: number): Deck[] {
  const { weather } = noiseMaps();
  return layers.slice(0, 3).map((l) => {
    const share = coverFraction(l.cover);
    // The wisps at a cloud's rim are thinner than the gathering they come from, so it starts a little wider.
    const at = Math.max(0, Math.min(weather.length - 1, Math.floor(weather.length * (1 - Math.min(1, share * 1.5 + 0.06)))));
    return { base: l.baseFt * FT_TO_KM * stretch, thick: l.baseFt > 15_000 ? 1.1 : 1.5 + share * 0.9, threshold: share > 0.95 ? -0.1 : weather[at] };
  });
}

export function createAir(o: { light: Light; decks: Deck[]; drift: Vector2; speed: number; reach: number; small: boolean }) {
  const maps = noiseMaps();
  const inverse = { uInvView: { value: null as unknown }, uInvProj: { value: null as unknown } };
  const flat = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new PlaneGeometry(2, 2);
  const pass = (material: ShaderMaterial) => { const s = new Scene(); const m = new Mesh(quad, material); m.frustumCulled = false; s.add(m); return s; };

  const skyMat = new ShaderMaterial({ vertexShader: SCREEN, fragmentShader: SKY_FRAG, depthWrite: false, uniforms: { ...inverse, ...o.light, uTime: { value: 0 } } });
  const sky = new Mesh(quad, skyMat);
  sky.frustumCulled = false;
  // Last of the solid things, at the far plane: only what nothing else covers is worked out.
  sky.renderOrder = 1;

  const cloudMat = new ShaderMaterial({
    vertexShader: SCREEN, fragmentShader: CLOUD_FRAG, depthTest: false, depthWrite: false, blending: NoBlending, defines: { STEPS: o.small ? 26 : 36 },
    uniforms: {
      ...inverse, ...o.light, uDepth: { value: null }, uNoise: { value: maps.flat }, uVolume: { value: maps.volume }, uEye: { value: new Vector3() },
      uDrift: { value: o.drift }, uSpeed: { value: o.speed }, uTime: { value: 0 }, uReach: { value: o.reach }, uFade: { value: 1 }, uParted: { value: 0 }, uCount: { value: o.decks.length },
      uDecks: { value: Array.from({ length: 3 }, () => new Vector4(0, 1, 1, 0)) },
    },
  });
  const finalMat = new ShaderMaterial({ vertexShader: SCREEN, fragmentShader: FINAL_FRAG, depthTest: false, depthWrite: false, blending: NoBlending, uniforms: { uScene: { value: null }, uCloud: { value: null }, uDepth: { value: null }, uNearFar: { value: new Vector2() }, uTexel: { value: new Vector2() }, uHasCloud: { value: 0 } } });
  const cloudScene = pass(cloudMat), finalScene = pass(finalMat);

  const main = new WebGLRenderTarget(4, 4, { colorSpace: SRGBColorSpace, samples: 4, depthTexture: new DepthTexture(4, 4) });
  const cloud = new WebGLRenderTarget(4, 4, { type: HalfFloatType, depthBuffer: false });
  const size = new Vector2();
  return {
    sky,
    /** `fade` 0–1 thins the cloud away from its edges inward, the way real cloud goes. `parted` opens it over the airport, so the eye can come down through it. */
    set(t: number, fade: number, parted = 0) {
      cloudMat.uniforms.uParted.value = parted;
      skyMat.uniforms.uTime.value = cloudMat.uniforms.uTime.value = t;
      cloudMat.uniforms.uFade.value = Math.min(1, fade * 1.6);
      o.decks.forEach((d, i) => (cloudMat.uniforms.uDecks.value as Vector4[])[i].set(d.base, d.thick, d.threshold + (1 - fade) * 0.22, 1));
    },
    /** Compiles each pass against the target it draws to: the same material is another program for another target. */
    warm(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera): Promise<unknown> {
      const jobs: Array<Promise<unknown>> = [];
      renderer.setRenderTarget(main); jobs.push(renderer.compileAsync(scene, camera));
      renderer.setRenderTarget(cloud); if (o.decks.length) jobs.push(renderer.compileAsync(cloudScene, flat));
      renderer.setRenderTarget(null); jobs.push(renderer.compileAsync(finalScene, flat));
      return Promise.all(jobs);
    },
    render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
      renderer.getDrawingBufferSize(size);
      if (main.width !== size.x || main.height !== size.y) {
        main.setSize(size.x, size.y);
        const k = 0.4;
        cloud.setSize(Math.max(2, Math.round(size.x * k)), Math.max(2, Math.round(size.y * k)));
      }
      inverse.uInvView.value = camera.matrixWorld;
      inverse.uInvProj.value = camera.projectionMatrixInverse;
      const show = o.decks.length > 0 && (cloudMat.uniforms.uFade.value as number) > 0.01;
      // Distance is only read where there is cloud to set into it.
      main.resolveDepthBuffer = show;
      renderer.setRenderTarget(main);
      renderer.clear();
      renderer.render(scene, camera);
      if (show) {
        (cloudMat.uniforms.uEye.value as Vector3).copy(camera.position);
        cloudMat.uniforms.uDepth.value = main.depthTexture;
        renderer.setRenderTarget(cloud);
        renderer.render(cloudScene, flat);
      }
      renderer.setRenderTarget(null);
      finalMat.uniforms.uScene.value = main.texture;
      finalMat.uniforms.uCloud.value = cloud.texture;
      finalMat.uniforms.uDepth.value = main.depthTexture;
      (finalMat.uniforms.uNearFar.value as Vector2).set(camera.near, camera.far);
      finalMat.uniforms.uHasCloud.value = show ? 1 : 0;
      (finalMat.uniforms.uTexel.value as Vector2).set(1 / cloud.width, 1 / cloud.height);
      renderer.render(finalScene, flat);
    },
    dispose() { main.depthTexture?.dispose(); main.dispose(); cloud.dispose(); quad.dispose(); skyMat.dispose(); cloudMat.dispose(); finalMat.dispose(); },
  };
}
