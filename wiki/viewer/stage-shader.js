import * as THREE from 'three';

/*
  Browser port of the game's environment shaders, for the battle stages (tools/build_stages.py).
  Read from the compiled Metal programs (tools/dump_shader_source.py -> inbuild/shaders/):

    ENV_ToonLit (and Foliage / Crystal / Orb, drawn the same way)
      albedo   = BaseMap * BaseColor, saturation-adjusted
      band     = saturate((N·L + 0.77·N·V - ShadeThreshold - curve(Mask.g)) * ShadeSharpness)
      toon     = mix(ShadeMap * ShadeColor * (0.25 + 0.75·(1-refl)), albedo·(1-refl), band)
      colour   = toon * lightColour + (ambient·albedo·(1-refl) + fresnel/probe reflection) * EnvLightStrength
                 + point lights (URP attenuation) ; then linear fog
      where the light is the game's "virtual light" the material indexes (_VirtualLightIndex):
      0 = the scene's main light, 1+ = its Vlight_* objects.
    ENV_ToonUnlit      the toon band only: mix(ShadeMap * ShadeColor, albedo, band)
    ENV_SplatLit       four layers weighted by the control map (own tiling each), metallic/smoothness blended,
                       lit as URP Lit with the same virtual light
    ENV_SkyBox(3Color) mix(mix(bottom, middle, smoothstep(B±s)), top, smoothstep(T±s)) of the view height
    UberStylizedWatergraph (a shader graph, not ported): shallow/deep colours with a fresnel and a
                       moving highlight, an approximation.

  Unity material colours are gamma values in a linear project: they are converted to linear here.
  Ambient light: the scene's baked probe volume (Unity Adaptive Probe Volumes, resampled by tools/stage_probes.py)
  decoded as the ENV shaders do, L0 + ((L1 - 0.5) · 4 · L0)·n; outside it, or in scenes without one, the ambient trilight.
  Left out: shadows,
  specular/inverse-specular highlights on ToonLit, wind on foliage, particles, post-processing.
*/

const lin = (c, k = 1) => c ? new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace).multiplyScalar(k) : new THREE.Color(0, 0, 0);
export const MAX_POINTS = 32;

const VERT = `
varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormal; varying float vDepth;
void main() {
  mat4 m = modelMatrix;
  #ifdef USE_INSTANCING
    m = modelMatrix * instanceMatrix;
  #endif
  vec4 wp = m * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(m) * normal);
  vUv = uv;
  vec4 vp = viewMatrix * wp;
  vDepth = -vp.z;
  gl_Position = projectionMatrix * vp;
}`;

const COMMON = `
varying vec2 vUv; varying vec3 vWorld; varying vec3 vNormal; varying float vDepth;
uniform vec3 uLightDir, uLightColor, uAmbSky, uAmbEquator, uAmbGround, uGlossyEnv, uFogColor;
uniform float uFogStart, uFogEnd, uFogOn, uAlphaMode, uCutoff, uOpacity;
uniform vec4 uPointPos[${MAX_POINTS}]; uniform vec4 uPointColor[${MAX_POINTS}]; uniform vec4 uPointSpot[${MAX_POINTS}]; uniform int uPointCount;
uniform float uHasApv; uniform highp sampler3D tApv0, tApv1, tApv2; uniform vec3 uApvMin, uApvSize, uApvDims; uniform vec2 uApvBias;
vec3 ambient(vec3 n) {
  vec3 tri = n.y > 0.0 ? mix(uAmbEquator, uAmbSky, n.y) : mix(uAmbEquator, uAmbGround, -n.y);
  if (uHasApv < 0.5) return tri;
  // Like the game, sample a little off the surface (along the normal and toward the camera) so probes behind it don't leak in.
  vec3 u = (vWorld + n * uApvBias.x + normalize(cameraPosition - vWorld) * uApvBias.y - uApvMin) / uApvSize;
  if (any(lessThan(u, vec3(0.0))) || any(greaterThan(u, vec3(1.0)))) return tri;
  u = (u * (uApvDims - 1.0) + 0.5) / uApvDims;
  vec4 a = texture(tApv0, u), b = texture(tApv1, u), c = texture(tApv2, u);
  vec3 l0 = a.rgb;
  vec3 r = (vec3(a.a, b.a, c.a) - 0.5) * 4.0 * l0.r, g = (b.rgb - 0.5) * 4.0 * l0.g, bl = (c.rgb - 0.5) * 4.0 * l0.b;
  return max(l0 + vec3(dot(r, n), dot(g, n), dot(bl, n)), 0.0);
}
vec3 saturation(vec3 c, float s) { return c * (1.0 + s * 0.01) - dot(c, vec3(0.2126729, 0.7151522, 0.0721750)) * s * 0.01; }
vec3 pointLights(vec3 n, vec3 diffuse) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${MAX_POINTS}; i++) {
    if (i >= uPointCount) break;
    vec3 d = uPointPos[i].xyz - vWorld; float d2 = max(dot(d, d), 6.1e-5); vec3 l = d * inversesqrt(d2);
    float f = d2 * uPointPos[i].w; float a = max(1.0 - f * f, 0.0); a = a * a / d2;
    if (uPointSpot[i].w > 0.0) { float s = clamp(dot(uPointSpot[i].xyz, l) * uPointSpot[i].w + uPointColor[i].w, 0.0, 1.0); a *= s * s; }
    sum += diffuse * uPointColor[i].rgb * a * clamp(dot(n, l), 0.0, 1.0);
  }
  return sum;
}
vec4 finish(vec3 col, float alpha, float fogOn) {
  if (uAlphaMode > 0.5 && uAlphaMode < 1.5 && alpha < uCutoff) discard;
  if (fogOn > 0.5 && uFogOn > 0.5) col = mix(uFogColor, col, clamp((uFogEnd - vDepth) / max(uFogEnd - uFogStart, 1e-3), 0.0, 1.0));
  return linearToOutputTexel(vec4(col, uAlphaMode > 1.5 ? alpha * uOpacity : 1.0));
}`;

const TOON = `
uniform sampler2D tBase, tMask, tShade, tEmission; uniform mat3 mBase, mMask, mShade, mEmission;
uniform float hasBase, hasMask, hasShade, hasEmission, uUnlit;
uniform vec4 uBaseColor; uniform vec3 uShadeColor, uEmissionColor;
uniform float uSaturation, uMetallic, uSmoothness, uShadeThreshold, uShadeSharpness, uEnvLight, uDirFresnel, uFresnelT, uFresnelS, uFresnelI, uRefl, uMetalRefl, uEmissionStrength, uFogEnable;
void main() {
  vec4 base = (hasBase > 0.5 ? texture2D(tBase, (mBase * vec3(vUv, 1.0)).xy) : vec4(1.0)) * uBaseColor;
  vec3 col = saturation(base.rgb, uSaturation);
  vec3 n = normalize(vNormal) * (gl_FrontFacing ? 1.0 : -1.0);
  vec3 v = normalize(cameraPosition - vWorld);
  float nl = dot(n, uLightDir), nv = clamp(dot(n, v), 0.0, 1.0);
  float m = hasMask > 0.5 ? texture2D(tMask, (mMask * vec3(vUv, 1.0)).xy).g * 1.5454545 - 0.5151515 : 0.0;
  float m2 = m * m, curve = min(abs(m), 1.0) * (m - m2 * m) + m2 * m;
  float band = clamp((min(nl + 0.77 * nv - uShadeThreshold, 1.0) - curve) * uShadeSharpness, 0.0, 1.0);
  vec3 shadeTex = hasShade > 0.5 ? texture2D(tShade, (mShade * vec3(vUv, 1.0)).xy).rgb : col;
  if (uUnlit > 0.5) { gl_FragColor = finish(mix(shadeTex * uShadeColor, col, band), base.a, uFogEnable); return; }
  float omr = 0.96 - 0.96 * uMetallic;
  vec3 diffuse = col * omr;
  vec3 toon = mix(shadeTex * uShadeColor * (0.25 + 0.75 * omr), diffuse, band);
  float rough = max((1.0 - uSmoothness) * (1.0 - uSmoothness), 0.0078125);
  vec3 spec = mix(vec3(0.04), col, uMetallic);
  float grazing = clamp(uSmoothness + 1.0 - omr, 0.0, 1.0);
  float fr = clamp(((1.0 - nv) - (uFresnelT - uFresnelS)) / max(2.0 * uFresnelS, 1e-4), 0.0, 1.0) * max(uFresnelI, 0.0) * (1.0 + uDirFresnel * (nl - 1.0));
  vec3 lit = nl * uLightColor * spec;
  vec3 refl = max(mix(uRefl, uMetalRefl, uMetallic), 0.0) * uGlossyEnv / (rough * rough + 1.0) * mix(lit, vec3(grazing), fr);
  vec3 gi = ambient(n) * diffuse + refl;
  vec3 c = toon * uLightColor + gi * uEnvLight + pointLights(n, diffuse);
  if (hasEmission > 0.5) c += texture2D(tEmission, (mEmission * vec3(vUv, 1.0)).xy).rgb * uEmissionColor * uEmissionStrength;
  gl_FragColor = finish(c, base.a, uFogEnable);
}`;

const SPLAT = `
uniform sampler2D tControl, tSplat0, tSplat1, tSplat2, tSplat3; uniform mat3 mControl, mSplat0, mSplat1, mSplat2, mSplat3;
uniform float hasControl, hasSplat[4]; uniform vec4 uSplatST[4]; uniform vec3 uSplatColor[4]; uniform vec4 uSplatSat, uSplatMetal, uSplatSmooth;
uniform float uFogEnable; uniform vec3 uSpecDir;
vec3 layer(sampler2D t, int i, float has) {
  vec2 uv = vUv * uSplatST[i].xy + uSplatST[i].zw;
  vec3 c = (has > 0.5 ? texture2D(t, vec2(uv.x, uv.y)).rgb : vec3(1.0)) * uSplatColor[i];
  return saturation(c, uSplatSat[i]);
}
void main() {
  vec4 w = hasControl > 0.5 ? texture2D(tControl, (mControl * vec3(vUv, 1.0)).xy) : vec4(1.0, 0.0, 0.0, 0.0);
  w /= (w.x + w.y + w.z + w.w + 6.1e-5);
  vec3 col = layer(tSplat0, 0, hasSplat[0]) * w.x + layer(tSplat1, 1, hasSplat[1]) * w.y + layer(tSplat2, 2, hasSplat[2]) * w.z + layer(tSplat3, 3, hasSplat[3]) * w.w;
  float metal = dot(uSplatMetal, w), smooth_ = dot(uSplatSmooth, w);
  vec3 n = normalize(vNormal), v = normalize(cameraPosition - vWorld);
  float omr = 0.96 - 0.96 * metal; vec3 diffuse = col * omr, spec = mix(vec3(0.04), col, metal);
  float rough = max((1.0 - smooth_) * (1.0 - smooth_), 0.0078125), r2 = rough * rough;
  vec3 h = normalize(uLightDir + v); float nh = clamp(dot(n, h), 0.0, 1.0), lh = clamp(dot(uLightDir, h), 0.0, 1.0);
  float d = nh * nh * (r2 - 1.0) + 1.00001; float specTerm = r2 / ((d * d) * max(0.1, lh * lh) * (rough * 4.0 + 2.0));
  float nl = clamp(dot(n, uLightDir), 0.0, 1.0), nv = clamp(dot(n, v), 0.0, 1.0);
  float fresnel = pow(1.0 - nv, 4.0), grazing = clamp(smooth_ + 1.0 - omr, 0.0, 1.0);
  vec3 env = uGlossyEnv / (r2 + 1.0) * mix(spec, vec3(grazing), fresnel);
  vec3 c = (diffuse + spec * specTerm) * uLightColor * nl + ambient(n) * diffuse + env + pointLights(n, diffuse);
  gl_FragColor = finish(c, 1.0, uFogEnable);
}`;

const WATER = `
uniform vec3 uShallow, uDeep, uFresnelColor; uniform float uTime, uFogEnable;
void main() {
  vec3 n = normalize(vNormal), v = normalize(cameraPosition - vWorld);
  vec2 p = vWorld.xz;
  vec3 wn = normalize(n + 0.06 * vec3(sin(p.x * 3.1 + uTime * 0.9) + sin(p.y * 2.3 - uTime * 0.7), 0.0, cos(p.y * 2.7 + uTime * 0.8) + cos(p.x * 1.9 - uTime * 0.6)));
  float nv = clamp(dot(wn, v), 0.0, 1.0), fres = pow(1.0 - nv, 3.0);
  vec3 col = mix(uShallow, uDeep, 0.2 * fres) + uFresnelColor * fres * 0.2;   // the game's pool stays bright cyan even at grazing angles
  vec3 h = normalize(uLightDir + v);
  col += uLightColor * pow(clamp(dot(wn, h), 0.0, 1.0), 120.0) * 0.6;
  col += pointLights(wn, uShallow) * 0.5;
  gl_FragColor = finish(col, 1.0, uFogEnable);
}`;

const SKY_VERT = `varying vec3 vDir; void main() { vDir = position; vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0); gl_Position = p.xyww; }`;
const SKY_FRAG = `
varying vec3 vDir; uniform vec3 uTop, uMiddle, uBottom; uniform float uTopPos, uBottomPos, uSmooth, uExposure;
void main() {
  float t = normalize(vDir).y * 0.5 + 0.5;
  float a = smoothstep(uBottomPos - uSmooth, uBottomPos + uSmooth, t), b = smoothstep(uTopPos - uSmooth, uTopPos + uSmooth, t);
  gl_FragColor = linearToOutputTexel(vec4(mix(mix(uBottom, uMiddle, a), uTop, b) * uExposure, 1.0));
}`;

let NO_APV = null;
function emptyApv() {
  if (!NO_APV) { const t = new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1); t.needsUpdate = true; NO_APV = t }
  return NO_APV;
}
/** The probe grid file as three 3D textures (half-float L0 + L1R.x, bytes L1G + L1R.y, bytes L1B + L1R.z). */
function apvTextures(buffer, dims) {
  const [nx, ny, nz] = dims, n = nx * ny * nz;
  const make = (data, type) => { const t = new THREE.Data3DTexture(data, nx, ny, nz); t.type = type; t.format = THREE.RGBAFormat;
    t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t };
  return [make(new Uint16Array(buffer, 0, n * 4), THREE.HalfFloatType), make(new Uint8Array(buffer, n * 8, n * 4), THREE.UnsignedByteType),
    make(new Uint8Array(buffer, n * 12, n * 4), THREE.UnsignedByteType)];
}

/** Shared, per-scene uniforms (lights, ambient, fog) every stage material links to. */
export function sceneUniforms(info, apv = null) {
  const main = info.main || {dir: [0.3, 0.8, 0.5], color: [1, 1, 1], intensity: 1};
  const amb = info.ambient || {sky: [.5, .5, .5], equator: [.4, .4, .4], ground: [.3, .3, .3], intensity: 1};
  const fog = info.fog || {};
  const points = (info.points || []).slice(0, MAX_POINTS);
  const pos = [], col = [], spot = [];
  for (const p of points) {
    pos.push(new THREE.Vector4(p.pos[0], p.pos[1], p.pos[2], 1 / Math.max(p.range * p.range, 1e-4)));
    let w = 1, sa = 0;   // URP spot attenuation: saturate(dot(spotDir, L) * a + b)^2
    if (p.spot) {
      const outer = Math.cos(p.spot[0] * Math.PI / 360), inner = Math.cos((p.spot[1] || p.spot[0] * .8) * Math.PI / 360);
      sa = 1 / Math.max(inner - outer, 1e-3); w = -outer * sa;
    }
    col.push(new THREE.Vector4(...lin(p.color, p.intensity).toArray(), w));
    spot.push(new THREE.Vector4(...(p.dir ? p.dir.map(x => -x) : [0, 0, 0]), sa));
  }
  while (pos.length < MAX_POINTS) { pos.push(new THREE.Vector4()); col.push(new THREE.Vector4()); spot.push(new THREE.Vector4()) }
  const k = amb.intensity ?? 1;
  return {
    uAmbSky: {value: lin(amb.sky, k)}, uAmbEquator: {value: lin(amb.equator, k)}, uAmbGround: {value: lin(amb.ground, k)},
    uGlossyEnv: {value: lin(amb.equator, k * .5)},
    uFogColor: {value: lin(fog.color)}, uFogStart: {value: fog.start ?? 0}, uFogEnd: {value: fog.end ?? 1e6}, uFogOn: {value: fog.on && fog.mode === 1 ? 1 : 0},
    uPointPos: {value: pos}, uPointColor: {value: col}, uPointSpot: {value: spot}, uPointCount: {value: points.length},
    uTime: {value: 0},
    uHasApv: {value: apv ? 1 : 0}, tApv0: {value: apv?.[0] || emptyApv()}, tApv1: {value: apv?.[1] || emptyApv()}, tApv2: {value: apv?.[2] || emptyApv()},
    uApvMin: {value: new THREE.Vector3(...(info.apv?.min || [0, 0, 0]))}, uApvSize: {value: new THREE.Vector3(...(info.apv?.size || [1, 1, 1]))},
    uApvDims: {value: new THREE.Vector3(...(info.apv?.dims || [1, 1, 1]))}, uApvBias: {value: new THREE.Vector2(.3, .1)},
    lights: [{dir: new THREE.Vector3(...main.dir).normalize(), color: lin(main.color, main.intensity)},
      ...Object.entries(info.vlights || {}).sort((a, b) => a[0] - b[0]).map(([, l]) => ({dir: new THREE.Vector3(...l.dir).normalize(), color: l.useMain ? lin(main.color, main.intensity * l.intensity) : lin(l.color, l.intensity)}))],
  };
}

function tex(map, colour = false) {
  if (!map) return {t: null, m: new THREE.Matrix3()};
  if (colour) map.colorSpace = THREE.SRGBColorSpace;   // colour maps carried in glTF's data slots (shade map, splat layers)
  map.updateMatrix();
  return {t: map, m: map.matrix.clone()};
}

/** Replace a glTF material (with the game's values in extras) by the matching stage shader. */
export function stageMaterial(src, shared) {
  const x = src.userData || {}, f = x.f || {}, c = x.c || {}, shader = x.shader || '';
  const vIndex = Math.round(f._VirtualLightIndex || 0);
  const light = shared.lights[vIndex] || shared.lights[0];
  const ignore = f._ToggleIgnoreLightColor || 0;
  const alphaMode = src.transparent ? 2 : src.alphaTest > 0 ? 1 : 0;
  const common = {
    ...shared, uLightDir: {value: light.dir}, uLightColor: {value: ignore ? new THREE.Color(1, 1, 1).lerp(light.color, 1 - ignore) : light.color},
    uAlphaMode: {value: alphaMode}, uCutoff: {value: src.alphaTest || .5}, uOpacity: {value: 1}, uFogEnable: {value: f._FogEnable ?? 1},
  };
  let fragment, uniforms;
  if (/Splat/.test(shader)) {
    const ctl = tex(src.metalnessMap || src.roughnessMap), s = [tex(src.map, true), tex(src.aoMap, true), tex(src.emissiveMap, true), tex(src.normalMap, true)];
    const st = x.splatST || [[1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0], [1, 1, 0, 0]];
    uniforms = {
      ...common, tControl: {value: ctl.t}, mControl: {value: ctl.m}, hasControl: {value: ctl.t ? 1 : 0},
      tSplat0: {value: s[0].t}, tSplat1: {value: s[1].t}, tSplat2: {value: s[2].t}, tSplat3: {value: s[3].t},
      mSplat0: {value: s[0].m}, mSplat1: {value: s[1].m}, mSplat2: {value: s[2].m}, mSplat3: {value: s[3].m},
      hasSplat: {value: s.map(v => v.t ? 1 : 0)},
      // Unity tiles uv*s+o with v up; the glTF uv is flipped, so the V offset becomes 1 - s - o.
      uSplatST: {value: st.map(([sx, sy, ox, oy]) => new THREE.Vector4(sx, sy, ox, 1 - sy - oy))},
      uSplatColor: {value: [0, 1, 2, 3].map(i => lin(c['_SplatColor' + i] || [1, 1, 1]))},
      uSplatSat: {value: new THREE.Vector4(...[0, 1, 2, 3].map(i => f['_Saturation' + i] || 0))},
      uSplatMetal: {value: new THREE.Vector4(...[0, 1, 2, 3].map(i => f['_Metallic' + i] || 0))},
      uSplatSmooth: {value: new THREE.Vector4(...[0, 1, 2, 3].map(i => f['_Smoothness' + i] || 0))},
      uSpecDir: {value: new THREE.Vector3(...(c._SpecDirAdj || [0, 0, 0]).slice(0, 3))},
    };
    for (const v of s) if (v.t) v.t.matrix.identity();   // the splat layers use their own tiling (uSplatST)
    fragment = SPLAT;
  } else if (/Water/i.test(shader)) {
    // The graph's water colours are HDR values as authored; scaled to the brightness of the game's frame (bloom picks up the rest).
    const hdr = (v, k) => new THREE.Color(...(v || [.2, .5, 1]).slice(0, 3)).multiplyScalar(k);
    uniforms = {...common, uShallow: {value: hdr(c._Color_Shallow, .16)}, uDeep: {value: hdr(c._Color_Deep, .16)}, uFresnelColor: {value: lin(c._FresnelColor || [.3, .2, .8])}};
    fragment = WATER;
  } else {
    const base = tex(src.map), mask = tex(src.metalnessMap || src.roughnessMap), shade = tex(src.aoMap, true), emi = tex(src.emissiveMap);
    const bc = c._BaseColor || [1, 1, 1, 1];
    uniforms = {
      ...common, tBase: {value: base.t}, mBase: {value: base.m}, hasBase: {value: base.t ? 1 : 0},
      tMask: {value: mask.t}, mMask: {value: mask.m}, hasMask: {value: mask.t ? 1 : 0},
      tShade: {value: shade.t}, mShade: {value: shade.m}, hasShade: {value: shade.t ? 1 : 0},
      tEmission: {value: emi.t}, mEmission: {value: emi.m}, hasEmission: {value: emi.t && (f._ToggleEmission ?? 1) ? 1 : 0},
      uBaseColor: {value: new THREE.Vector4(...lin(bc).toArray(), bc[3] ?? 1)}, uShadeColor: {value: lin(c._ShadeColor || [1, 1, 1])},
      uEmissionColor: {value: lin(c._EmissionColor || [1, 1, 1])}, uEmissionStrength: {value: f._EmissionStrength ?? 1},
      uSaturation: {value: f._Saturation || 0}, uMetallic: {value: f._Metallic || 0}, uSmoothness: {value: f._Smoothness ?? .5},
      uShadeThreshold: {value: f._ShadeThreshold ?? .5}, uShadeSharpness: {value: f._ShadeSharpness ?? 20}, uEnvLight: {value: f._EnvLightStrength ?? 1},
      uDirFresnel: {value: f._DirectionalFresnel || 0}, uFresnelT: {value: f._FresnelThreshold ?? .5}, uFresnelS: {value: f._FresnelSmooth ?? .1}, uFresnelI: {value: f._FresnelIntensity || 0},
      uRefl: {value: f._ReflProbeIntensity ?? 1}, uMetalRefl: {value: f._MetalReflProbeIntensity ?? 1},
      uUnlit: {value: /Unlit/.test(shader) ? 1 : 0},
    };
    fragment = TOON;
  }
  const m = new THREE.ShaderMaterial({
    name: src.name, uniforms, vertexShader: VERT, fragmentShader: COMMON + fragment,
    transparent: alphaMode === 2, depthWrite: alphaMode !== 2, side: src.side,
  });
  m.userData = x;
  return m;
}

/** The scene's 3-colour sky as a large sphere drawn behind everything (or null when it has none). */
export function stageSky(info) {
  const s = info.sky;
  if (!s || !s.top) return null;
  const m = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT, fragmentShader: SKY_FRAG, side: THREE.BackSide, depthWrite: false,
    uniforms: {uTop: {value: lin(s.top)}, uMiddle: {value: lin(s.middle)}, uBottom: {value: lin(s.bottom)},
      uTopPos: {value: s.topPos ?? .6}, uBottomPos: {value: s.bottomPos ?? .5}, uSmooth: {value: s.smooth ?? .1}, uExposure: {value: s.exposure ?? 1}},
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m);
  sky.frustumCulled = false; sky.renderOrder = -1; sky.name = 'Sky';
  return sky;
}

/** Load a stage: glTF from tools/build_stages.py plus its settings JSON; materials swapped for the stage shaders. */
export async function loadStage(loader, base, scene) {
  // The settings are revalidated on every load; their recorded size versions the model and probe files,
  // so a rebuilt stage is never hidden by the browser cache.
  const info = await fetch(`${base}/${encodeURIComponent(scene)}.json`, {cache: 'no-cache'}).then(r => { if (!r.ok) throw Error('Stage settings could not be loaded'); return r.json() });
  const v = '?v=' + (info.bytes || 1);
  const gltf = await loader.loadAsync(`${base}/${encodeURIComponent(scene)}.glb${v}`);
  let apv = null;
  if (info.apv) {
    try { const r = await fetch(`${base}/${encodeURIComponent(info.apv.file)}?v=${info.apv.crc || info.bytes || 1}`); if (r.ok) apv = apvTextures(await r.arrayBuffer(), info.apv.dims) } catch {}
  }
  const shared = sceneUniforms(info, apv), cache = new Map();
  gltf.scene.traverse(o => {
    if (!o.isMesh) return;
    const src = o.material;
    if (!cache.has(src)) cache.set(src, stageMaterial(src, shared));
    o.material = cache.get(src);
    o.userData.group = o.userData.group || o.parent?.userData?.group;
  });
  const sky = stageSky(info);
  return {root: gltf.scene, info, shared, sky, materials: [...cache.values()], textures: apv || []};
}

/** Show a loaded stage at another scale (the Studio draws characters one unit tall): the root is scaled and the
    distance-based values (fog, point-light positions and ranges) follow, so lighting and fog look the same. */
export function setStageScale(stage, k) {
  stage.root.scale.setScalar(k);
  const u = stage.shared, info = stage.info, fog = info.fog || {};
  u.uFogStart.value = (fog.start ?? 0) * k; u.uFogEnd.value = (fog.end ?? 1e6) * k;
  if (info.apv) { u.uApvMin.value.set(...info.apv.min).multiplyScalar(k); u.uApvSize.value.set(...info.apv.size).multiplyScalar(k); u.uApvBias.value.set(.3 * k, .1 * k) }
  (info.points || []).slice(0, MAX_POINTS).forEach((p, i) => {
    u.uPointPos.value[i].set(p.pos[0] * k, p.pos[1] * k, p.pos[2] * k, 1 / Math.max(p.range * p.range * k * k, 1e-6));
  });
}
