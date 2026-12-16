// Battle effects for the 3D Studio: the game's skill timelines (tools/build_vfx.py -> assets/vfx/<id>.json) played
// against the model's animation. Each cue spawns a particle-system prefab on an attach point (a model bone or one of
// the battle prefab's VFX_Dummy points, some of them moved by the timeline) for its stretch of the timeline.
// Particles follow Unity's modules (start values, emission and bursts, shape, velocity, limit velocity, colour, size
// and rotation over lifetime, texture sheet, custom data); the material is a port of the game's VFX_Unlit shaders.
// Simulation runs in Unity's left-handed emitter space and is mirrored on X when drawn, as the model was converted.
import * as THREE from 'three';

// Effects draw on their own layer, so the Studio can render them into a high-range buffer for the game's bloom
// (fx-post.js). Multiply-blended materials darken what is behind them, so they stay in the main pass.
export const FX_LAYER = 1;
// ?fx=classic: the earlier look (gamma blending, no bloom), for comparison
export const CLASSIC = new URLSearchParams(location.search).get('fx') === 'classic';

const files = new Map();
const fetchEffects = id => fetch('assets/vfx/' + encodeURIComponent(id) + '.json?v=10').then(r => r.ok ? r.json() : null).catch(() => null);
// Other costumes (CH10001_03 ...) have few or none of their battle timelines in the capture: their own come first, the
// base costume's (_01: the same skeleton and skills) fill the rest; EffectsPlayer.timeline() maps clip names across.
const MERGE = ['dummies', 'cues', 'cameras', 'clips', 'motion', 'extra', 'fx', 'mats', 'meshes'];
export async function loadEffects(id) {
  if (!files.has(id)) files.set(id, (async () => {
    await loadPorts();
    const own = await fetchEffects(id), base = id.replace(/_\d{2}$/, '_01');
    const b = base !== id ? await fetchEffects(base) : null;
    if (!b) return own;
    if (!own) return b;
    const d = {...b, id: own.id, root: own.root, base: b.id, baseRoot: b.root};
    for (const k of MERGE) d[k] = {...(b[k] || {}), ...(own[k] || {})};
    return d;
  })());
  return files.get(id);
}

/* ---------- random numbers, curves, gradients ---------- */
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296 } }
function hermite(keys, t) {
  if (!keys || !keys.length) return 0;
  if (t <= keys[0][0]) return keys[0][1];
  const last = keys[keys.length - 1]; if (t >= last[0]) return last[1];
  let i = 0; while (i < keys.length - 2 && t > keys[i + 1][0]) i++;
  const [t0, v0, , o0] = keys[i], [t1, v1, i1] = keys[i + 1], dt = t1 - t0;
  if (!isFinite(o0) || !isFinite(i1) || Math.abs(o0) > 1e30 || Math.abs(i1) > 1e30) return v0;
  const s = (t - t0) / dt, s2 = s * s, s3 = s2 * s;
  return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * o0 * dt + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * i1 * dt;
}
// MinMaxCurve: a number (constant) or {m, s, n, c, d}; t is the normalised time, r the particle's random
function curve(c, t, r = 0) {
  if (typeof c === 'number') return c;
  if (!c) return 0;
  switch (c.m) {
    case 1: return hermite(c.c, t) * c.s;
    case 2: { const a = hermite(c.d, t), b = hermite(c.c, t); return (a + (b - a) * r) * c.s }
    case 3: return c.n + (c.s - c.n) * r;
    default: return c.s;
  }
}
function gradAt(g, t) {
  const cs = g.c, as = g.a, out = [1, 1, 1, 1];
  const pick = (keys, n, set) => {
    if (!keys.length) return;
    if (t <= keys[0][0]) return set(keys[0]);
    for (let i = 0; i < keys.length - 1; i++) {
      const a = keys[i], b = keys[i + 1];
      if (t <= b[0]) { if (g.f === 1) return set(b); const k = (t - a[0]) / Math.max(1e-6, b[0] - a[0]); return set(a.map((v, j) => j === 0 ? 0 : v + (b[j] - v) * k)) }
    }
    set(keys[keys.length - 1]);
  };
  pick(cs, 3, k => { out[0] = k[1]; out[1] = k[2]; out[2] = k[3] });
  pick(as, 1, k => { out[3] = k[1] });
  return out;
}
const lerp4 = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k);
function color(g, t, r) {
  if (!g) return [1, 1, 1, 1];
  switch (g.m) {
    case 0: return g.a;
    case 1: return gradAt(g.a, t);
    case 2: return lerp4(g.b, g.a, r);
    case 3: return lerp4(gradAt(g.b, t), gradAt(g.a, t), r);
    default: return gradAt(g.a, r);
  }
}

/* ---------- the game's VFX_Unlit shader family (main / mask / distort textures, dissolve, custom data) ---------- */
const VERT = `
attribute vec4 color; attribute vec4 cd1; attribute vec4 cd2;
uniform vec3 uPivot; uniform vec4 cScreen;
varying vec2 vUv; varying vec4 vColor; varying vec4 vCd1; varying vec4 vCd2; varying vec4 vClip; varying vec4 vScr; varying vec3 vWorld;
vec2 toScreen(vec3 p) { vec4 c = projectionMatrix * viewMatrix * vec4(p, 1.0); return c.xy / c.w * 0.5 + 0.5; }
void main() {
  vUv = uv; vColor = color; vCd1 = cd1; vCd2 = cd2; vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); vClip = gl_Position;
  // VFX_Unlit_Pivot_Explosion's screen space around its pivot (the particle system): the pivot at 0.5, and the camera's
  // right + up times (1 + _CD1_Screen_Scale) world units at 0 and 1
  float k = dot(cScreen, cd1) + 1.0;
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec2 s0 = toScreen(uPivot), s1 = toScreen(uPivot + k * (right + up));
  vScr = vec4(2.0 * s0 - s1, 2.0 * (s1 - s0));
}`;
const LAYER = `
// the game is a linear-space project: sRGB textures (all of the effect textures) and colours are decoded before use;
// uLinear is 0 for the few multiply-blended materials, which draw straight into the gamma frame
float toLin(float v) { return v <= 0.04045 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4); }
vec3 toLin3(vec3 c) { return vec3(toLin(c.r), toLin(c.g), toLin(c.b)); }
vec4 lin4(vec4 c) { return vec4(mix(c.rgb, toLin3(max(c.rgb, vec3(0.0))), uLinear), c.a); }
float feather(float r, float f) { float q = clamp((r - f * 0.5) / max(1e-4, 1.0 - f), 0.0, 1.0); return clamp(mix(r, q * q * (3.0 - 2.0 * q), min(f * 20.0, 1.0)), 0.0, 1.0); }
float pick3(vec4 c, float ch) { return clamp(mix(c.r + ch * (c.g - c.r), c.b, clamp(ch - 1.0, 0.0, 1.0)), 0.0, 1.0); }
float pickCh(vec4 c, float ch) { float i = mod(floor(ch + 0.01), 4.0); float v = i < 0.5 ? c.r : i < 1.5 ? c.g : i < 2.5 ? c.b : c.a; return i < 2.5 ? mix(v, toLin(v), uLinear) : v; }
// one texture layer as the shader evaluates it: picked channel, invert, gradient, value, dissolve with feather.
// The VFX_Unlit_Polar_* shaders map polar by default (their _Polar_Use = 1 switches back to plain UVs): pr is
// (angle / 2pi from +Y, 2 x radius) around the polar centre; _Tex_Angle swaps which axis carries the angle; the
// gradient then runs along radius and angle. Other shaders have no polar path (polarOn = 0).
float layer(sampler2D tex, vec2 uv, vec4 st, vec2 speed, vec4 tilCd, vec4 offCd, float ch, float inv, vec4 gra, vec2 graCd,
            float value, float diss, float feather, float polarOn, float texAngle, vec2 pr, vec2 distort) {
  vec2 cart = (uv * st.xy + st.zw) * (1.0 + tilCd.xy) + offCd.xy;
  vec2 til = st.xy + tilCd.xy;
  vec2 pol = mix(vec2(pr.y * til.x, pr.x * til.y + 0.5), vec2(pr.x * til.x + 0.5, pr.y * til.y), texAngle) + st.zw + offCd.xy;
  vec2 u = mix(cart, pol, polarOn) + uTime * speed + distort;
  float v = pickCh(texture2D(tex, u), ch);
  v = mix(v, 1.0 - v, inv);
  float gc = 1.0 - clamp(dot(uv, gra.xy) + gra.z + gra.w + graCd.x + graCd.y, 0.0, 1.0);
  float gp = clamp(1.0 - (pr.x * gra.y + gra.w + graCd.y), 0.0, 1.0) * clamp(1.0 - (pr.y * gra.x + gra.z + graCd.x), 0.0, 1.0);
  float g = mix(gc, gp, polarOn);
  float a = clamp(g * v * value, 0.0, 1.0);
  float b = g * v + 1.0 - diss * 2.0;
  float r = clamp(b + clamp(value, 0.0, 1.0) * (max(min(a, b), 0.0) - b), 0.0, 1.0);
  float f = clamp(feather, 0.0, 1.0);
  float s = clamp((r - f * 0.5) / max(1e-4, 1.0 - f), 0.0, 1.0);
  return clamp(mix(r, s * s * (3.0 - 2.0 * s), min(f * 20.0, 1.0)), 0.0, 1.0);
}`;
const FRAG = `
uniform float uTime;
uniform sampler2D tMain, tMask, tDist; uniform float hasMask, hasDist;
uniform vec4 stMain, stMask, stDist; uniform vec2 spMain, spMask, spDist;
uniform vec4 chs; uniform vec4 inv; uniform vec4 graMain, graMask; uniform vec4 val; uniform vec4 diss; uniform vec4 fea; uniform vec4 pol;
uniform vec4 polC; uniform vec4 cPolX, cPolY;
// VFX_Unlit_Pivot_Explosion: per layer (1-3 colour layers, 4 the shadow / final dissolve) xP[L*4 + 0..3] = (channel,
// invert, dissolve, feather), (area, area value, area invert, -), area offset, colour (layer 4: shadow x, y, dissolve,
// feather); xC[L*6 + 0..5] = custom-data selectors: area, area value, dissolve, feather, area offset x, y
uniform vec4 xP[16]; uniform vec4 xC[24];
varying vec4 vClip; varying vec4 vScr; varying vec3 vWorld;
// VFX_Unlit_Pivot_Stone: light direction (Unity world, mirrored), threshold / softness, shadow and environment colours
uniform vec4 sL, sP, sShadow, sEnv;   // polar centre x, y, centre mask on, mask value; custom-data centre offsets
uniform vec4 mainColor, subColor; uniform vec4 mix1; uniform vec2 distAmt;
// custom-data selectors (dot with the particle's custom1 / custom2)
uniform vec4 cTilX, cTilY, cOffX, cOffY, cGraX, cGraY, cMTilX, cMTilY, cMOffX, cMOffY;
uniform vec4 cCh, cVal, cDis, cFea, cInt, cOpa, cMCh, cMVal, cMDis, cMFea, cMGraX, cMGraY;
// path: mode (1 = VFX_Unlit_Pivot_Explosion's grid, 2 = VFX_Unlit_Flipbook_*'s channel strip, 3 = VFX_Unlit(_Basic)'s full colour), rows, columns, speed;
// start frame, channel, dissolve, feather; custom data drives speed / start
uniform vec4 flipA; uniform vec4 flipB; uniform vec4 cFlipSpeed, cFlipStart, cFlipDis, cFlipFea;
varying vec2 vUv; varying vec4 vColor; varying vec4 vCd1; varying vec4 vCd2;
${LAYER}
void main() {
  vec4 VC = lin4(vColor), MC = lin4(mainColor), SC = lin4(subColor);
  vec2 pd = vUv - (polC.xy + vec2(dot(cPolX, vCd1), dot(cPolY, vCd1)));
  vec2 pr = vec2(atan(pd.x, pd.y) / 6.2831853, length(pd) * 2.0);
  float cm = clamp(1.0 + polC.z * (max(1.0 - pr.y, 0.0) * polC.w - 1.0), 0.0, 1.0);   // _Polar_Center_Mask
  vec2 dist = vec2(0.0);
  if (hasDist > 0.5) { float d = pickCh(texture2D(tDist, vUv * stDist.xy + stDist.zw + uTime * spDist), chs.z); d = mix(d, 1.0 - d, inv.z); dist = (d - 0.5) * distAmt; }
  if (flipA.x > 2.5 && flipA.x < 3.5) {
    // VFX_Unlit / VFX_Unlit_Basic: the texture's own colour times vertex and material colour (not a picked channel);
    // alpha is its red or (flipB.x = _TexMain_rgba) its alpha channel
    vec2 t = (vUv * stMain.xy + stMain.zw) * (1.0 + vec2(dot(cTilX, vCd1), dot(cTilY, vCd1))) + vec2(dot(cOffX, vCd1), dot(cOffY, vCd1)) + uTime * spMain;
    vec4 tx = texture2D(tMain, t);
    vec3 rgb = mix(tx.rgb, toLin3(tx.rgb), uLinear);
    float al = mix(rgb.r, tx.a, flipB.x);
    vec4 c = VC * MC;
    float opa = val.w + dot(cOpa, vCd2), it = val.z + dot(cInt, vCd2);
    gl_FragColor = vec4(rgb * c.rgb * c.a * it * clamp(opa, 0.0, 1.0), clamp(al * opa * c.a, 0.0, 1.0));
    return;
  }
  if (flipA.x > 1.5 && flipA.x < 2.5) {
    // VFX_Unlit_Flipbook_* : a vertical strip of flipA.y rows, each row repeated across the R, G, B, A channels, so
    // 4 x rows frames; then the same value / dissolve / feather as a texture layer, coloured by _TexMain_Color
    float n = flipA.y, sp = uTime * flipA.w + dot(cFlipSpeed, vCd2);
    float s = (flipB.x + dot(cFlipStart, vCd2)) / (n * 4.0) + sp;
    float cell = floor(fract(s * 4.0) * n), chn = mod(floor(sp * 4.0), 4.0);
    vec2 t = (vUv * stMain.xy + stMain.zw) * (1.0 + vec2(dot(cTilX, vCd1), dot(cTilY, vCd1))) + vec2(dot(cOffX, vCd1), dot(cOffY, vCd1));
    vec4 tx = texture2D(tMain, vec2(t.x, (n - cell - 1.0 + t.y) / n));
    float v = chn < 0.5 ? tx.r : chn < 1.5 ? tx.g : chn < 2.5 ? tx.b : tx.a;
    v = chn < 2.5 ? mix(v, toLin(v), uLinear) : v;
    v = mix(v, 1.0 - v, inv.x);
    float g = 1.0 - clamp(dot(vUv, graMain.xy) + graMain.z + graMain.w + dot(cGraX, vCd1) + dot(cGraY, vCd1), 0.0, 1.0);
    float value = val.x + dot(cVal, vCd2), d = flipB.z + dot(cFlipDis, vCd2), fe = clamp(flipB.w + dot(cFlipFea, vCd2), 0.0, 1.0);
    float a0 = clamp(g * v * value, 0.0, 1.0), b0 = g * v + 1.0 - d * 2.0;
    float r = clamp(b0 + clamp(value, 0.0, 1.0) * (max(min(a0, b0), 0.0) - b0), 0.0, 1.0);
    float q = clamp((r - fe * 0.5) / max(1e-4, 1.0 - fe), 0.0, 1.0);
    r = clamp(mix(r, q * q * (3.0 - 2.0 * q), min(fe * 20.0, 1.0)), 0.0, 1.0);
    vec4 c = VC * MC;
    float opa = val.w + dot(cOpa, vCd2), it = val.z + dot(cInt, vCd2);
    gl_FragColor = vec4(c.rgb * r * it * clamp(opa, 0.0, 1.0), clamp(r * opa * c.a, 0.0, 1.0));
    return;
  }
  if (flipA.x > 4.5) {
    // VFX_Unlit_Pivot_Stone, as compiled: an opaque toon-lit rock. The colour steps from _ShadowColor to _MainColor (both
    // times _ENVColor) where the normal turns to _Light_Direction, smoothed over threshold +- softness. The meshes carry
    // no normals here, so the facet normal comes from the screen-space derivatives of the position (low-poly rocks).
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (dot(n, cameraPosition - vWorld) < 0.0) n = -n;
    float lit = smoothstep(sP.x - sP.y, sP.x + sP.y + 1e-4, dot(normalize(sL.xyz), n));
    vec3 env = lin4(sEnv).rgb;
    vec3 c = mix(lin4(sShadow).rgb * env, MC.rgb * env, lit);
    gl_FragColor = vec4(clamp(c, 0.0, 1.0) * VC.a, VC.a);
    return;
  }
  if (flipA.x > 3.5 && flipA.x < 4.5) {
    // VFX_Unlit_Pivot_Explosion, as compiled: a flipbook (_TexMain_ST grid, 8 x 1) stepped by custom data; a shadow from
    // the frame shifted by _TexMask4_Shadow_Pos; three colour layers blended over the base colour, each a channel with
    // its own dissolve, feather and screen-space area around the pivot; the alpha a fourth dissolve times texture alpha
    vec2 grid = max(flipA.yz, vec2(1.0));
    float fr = floor((fract(uTime * flipA.w) + dot(cFlipSpeed, vCd2)) * grid.x * grid.y), row = floor(fr / grid.x);
    vec2 uv0 = vUv * grid + stMain.zw;
    vec2 uv = vec2(fract((fr + uv0.x) / grid.x), (grid.y - (row - uv0.y + 1.0)) / grid.y);
    vec4 tx = texture2D(tMain, uv), sh = texture2D(tMain, uv + xP[15].xy);
    tx.rgb = mix(tx.rgb, toLin3(tx.rgb), uLinear); sh.rgb = mix(sh.rgb, toLin3(sh.rgb), uLinear);
    vec2 rel = ((vClip.xy / vClip.w * 0.5 + 0.5) - vScr.xy) / vScr.zw;
    float A[4]; float L[4];
    for (int l = 0; l < 4; l++) {
      vec4 P0 = xP[l * 4], P1 = xP[l * 4 + 1], O = xP[l * 4 + 2] + vec4(0.0, 0.0, dot(xC[l * 6 + 4], vCd1), dot(xC[l * 6 + 5], vCd1));
      float d = length(rel * O.xy + O.zw - 0.5 * O.xy);
      float a = clamp((dot(xC[l * 6], vCd2) + P1.x) * d, 0.0, 1.0) + dot(xC[l * 6 + 1], vCd2) + P1.y;
      if (l < 3) a = mix(a, 1.0 - a, P1.z);
      A[l] = a + dot(xC[l * 6 + 2], vCd2) + P0.z;
      // layers 3 and 4 add their area-value custom data to the channel picker, as the compiled shader does
      float ch = P0.x + (l >= 2 ? dot(xC[l * 6 + 1], vCd2) : 0.0);
      float v = pick3(tx, ch);
      v = mix(v, 1.0 - v, P0.y);
      L[l] = feather(clamp(v + 1.0 - 2.0 * A[l], 0.0, 1.0), clamp(dot(xC[l * 6 + 3], vCd2) + P0.w, 0.0, 1.0));
    }
    // the shadow: the shifted frame through layer 4's channel and area, with its own dissolve and feather
    float sv = pick3(sh, xP[12].x + dot(xC[19], vCd2));
    sv = mix(sv, 1.0 - sv, xP[12].y);
    float shade = 1.0 - feather(clamp(sv - 2.0 * xP[15].z + 2.0 - 2.0 * A[3], 0.0, 1.0), clamp(dot(xC[21], vCd2) + xP[15].w, 0.0, 1.0));
    vec4 base = VC * MC;
    vec3 c = mix(base.rgb, VC.rgb * lin4(xP[3]).rgb, min(shade + L[0], 1.0));
    c = mix(c, VC.rgb * lin4(xP[7]).rgb, L[1]);
    c = mix(c, VC.rgb * lin4(xP[11]).rgb, L[2]);
    float opa = val.w + dot(cOpa, vCd2), it = val.z + dot(cInt, vCd2);
    c *= it * clamp(opa, 0.0, 1.0) * base.a;
    float M = clamp(L[3] * tx.a, 0.0, 1.0);
    gl_FragColor = vec4(c * M, clamp(M * base.a * opa, 0.0, 1.0));
    return;
  }
  if (flipA.x > 0.5 && flipA.x < 1.5) {
    float cells = flipA.y * flipA.z;
    float s = fract(uTime * flipA.w + dot(cFlipSpeed, vCd2)) + (flipB.x + dot(cFlipStart, vCd2)) / cells;
    float f = floor(fract(s) * cells), cx = mod(f, flipA.y), cy = flipA.z - 1.0 - floor(f / flipA.y);
    float v = pickCh(texture2D(tMain, (vec2(cx, cy) + fract(vUv)) / flipA.yz), flipB.y);
    float d = flipB.z + dot(cFlipDis, vCd2), fe = clamp(flipB.w + dot(cFlipFea, vCd2), 0.0, 1.0);
    float r = clamp(v + 1.0 - 2.0 * d, 0.0, 1.0);
    float q = clamp((r - fe * 0.5) / max(1e-4, 1.0 - fe), 0.0, 1.0);
    r = mix(r, q * q * (3.0 - 2.0 * q), min(fe * 20.0, 1.0));
    vec4 c = VC * MC;
    float opa = val.w + dot(cOpa, vCd2), it = val.z + dot(cInt, vCd2);
    gl_FragColor = vec4(c.rgb * r * it * clamp(opa, 0.0, 1.0) * c.a, clamp(r * opa * c.a, 0.0, 1.0));
    return;
  }
  float m = layer(tMain, vUv, stMain, spMain, vec4(dot(cTilX, vCd1), dot(cTilY, vCd1), 0.0, 0.0), vec4(dot(cOffX, vCd1), dot(cOffY, vCd1), 0.0, 0.0),
                  chs.x + dot(cCh, vCd2), inv.x, graMain, vec2(dot(cGraX, vCd1), dot(cGraY, vCd1)),
                  val.x + dot(cVal, vCd2), diss.x + dot(cDis, vCd2), fea.x + dot(cFea, vCd2), pol.x, pol.z, pr, dist * mix1.w);
  vec4 col = VC * MC;
  float alpha = m; vec3 rgb = col.rgb;
  if (hasMask > 0.5) {
    float k = layer(tMask, vUv, stMask, spMask, vec4(dot(cMTilX, vCd1), dot(cMTilY, vCd1), 0.0, 0.0), vec4(dot(cMOffX, vCd1), dot(cMOffY, vCd1), 0.0, 0.0),
                    chs.y + dot(cMCh, vCd2), inv.y, graMask, vec2(dot(cMGraX, vCd1), dot(cMGraY, vCd1)), val.y + dot(cMVal, vCd2), diss.y + dot(cMDis, vCd2), fea.y + dot(cMFea, vCd2), pol.y, pol.w, pr, dist * mix1.z);
    float M = mix1.x;                              // _TexMask_invert: 0 multiplies, 1 colours by the sub colour
    float t6 = clamp(SC.w * k * M + m, 0.0, 1.0);
    float sub = clamp(M * k - min(m * 1000.0, 1.0) + 1.0, 0.0, 1.0) * SC.w;
    t6 += mix1.y * (m - t6);                      // _TexMask_Main_A_Use
    alpha = t6 * (M * (1.0 - (1.0 - M) * k) + k * (1.0 - M));
    rgb = col.rgb + M * sub * uInvColor * (VC.rgb * SC.rgb - col.rgb);   // the mask's sub colour (_invert_color)
  }
  float opa = val.w + dot(cOpa, vCd2), it = val.z + dot(cInt, vCd2);
  float a = clamp(alpha * opa * col.a * cm, 0.0, 1.0);
  gl_FragColor = vec4(rgb * alpha * it * clamp(opa, 0.0, 1.0) * col.a * cm, a);
}`.replace('uniform float uTime;', 'uniform float uTime; uniform float uInvColor; uniform float uLinear;');

// the flipbook shaders' frame grid and controls, by shader
function flipbook(shader, f, c, st, v4) {
  const zero = new THREE.Vector4(0, 0, 0, 0);
  if (shader === 'VFX_Unlit_Pivot_Stone') {
    const d = c._Light_Direction || [0, 1, 0, 0];
    return {flipA: {value: new THREE.Vector4(5, 0, 0, 0)}, flipB: {value: zero}, cFlipSpeed: {value: zero}, cFlipStart: {value: zero}, cFlipDis: {value: zero}, cFlipFea: {value: zero},
      sL: {value: new THREE.Vector4(-d[0], d[1], d[2], 0)}, sP: {value: new THREE.Vector4(f._Light_Threshold ?? 0, f._Light_Sofness ?? f._Light_Softness ?? .05, 0, 0)},
      sShadow: {value: new THREE.Vector4(...(c._ShadowColor || [.34, .34, .34, 1]))}, sEnv: {value: new THREE.Vector4(...(c._ENVColor || [1, 1, 1, 1]))}};
  }
  if (/Pivot_Explosion/.test(shader)) {
    const one = k => c[k] || [1, 1, 1, 1], P = [], C = [];
    for (const l of [1, 2, 3, 4]) {
      const T = l === 4 ? '_TexMain4_Dissolve' : `_TexMain${l}`;
      P.push(new THREE.Vector4(f[`${T}_Chpicker`] || 0, f[`${T}_Tex_Invert`] || 0, f[l === 4 ? '_TexMain4_Dissolve_Value' : `_TexMain${l}_Dissolve_Value`] || 0,
        f[l === 4 ? '_TexMain4_Dissolve_Feather' : `_TexMain${l}_Dissolve_Feather`] || 0));
      P.push(new THREE.Vector4(f[`${T}_Area`] || 0, f[`${T}_Area_Value`] || 0, l === 4 ? 0 : f[`_TexMain${l}_Area_Invert`] || 0, 0));
      P.push(new THREE.Vector4(...one(`${T}_Area_offset`)));
      P.push(l === 4 ? new THREE.Vector4(f._TexMask4_Shadow_Pos_X || 0, f._TexMask4_Shadow_Pos_Y || 0, f._TexMask4_Shadow_Dissolve_Value || 0, f._TexMask4_Shadow_Dissolve_Feather || 0)
        : new THREE.Vector4(...one(`_TexMain${l}_Color`)));
      for (const k of [`_CD2_TexMain${l}_Area`, `_CD2_TexMain${l}_Area_Value`, `_CD2_Main${l}_dissolve_value`, `_CD2_Main${l}_dissolve_feather`,
                       `_CD1_Texmain${l}_Area_Offset_X`, `_CD1_Texmain${l}_Area_Offset_Y`]) C.push(v4(k));
    }
    return {flipA: {value: new THREE.Vector4(4, Math.max(1, st[0]), Math.max(1, st[1]), f._Flipbook_Speed || 0)}, flipB: {value: zero},
      cFlipSpeed: {value: v4('_CD2_Flipbook_Speed')}, cFlipStart: {value: zero}, cFlipDis: {value: zero}, cFlipFea: {value: zero},
      xP: {value: P}, xC: {value: C}, cScreen: {value: v4('_CD1_Screen_Scale')}};
  }
  if (shader === 'VFX_Unlit_Basic' || shader === 'VFX_Unlit') return {
    flipA: {value: new THREE.Vector4(3, 0, 0, 0)}, flipB: {value: new THREE.Vector4(shader === 'VFX_Unlit' ? f._TexMain_rgba1 || 0 : f._TexMain_rgba || 0, 0, 0, 0)},
    cFlipSpeed: {value: zero}, cFlipStart: {value: zero}, cFlipDis: {value: zero}, cFlipFea: {value: zero}};
  if (/Flipbook/.test(shader) && f._TexMain_Sq_Count) return {
    flipA: {value: new THREE.Vector4(2, f._TexMain_Sq_Count, 0, f._TexMain_Sq_Speed || 0)},
    flipB: {value: new THREE.Vector4(f._TexMain_Sq_StartFrame || 0, f._TexMain_Chpicker || 0, f._TexMain_Dissolve_Value || 0, f._TexMain_Dissolve_Feather || 0)},
    cFlipSpeed: {value: v4('_CD2_TexMain_Sq_Speed')}, cFlipStart: {value: v4('_CD2_TexMain_Sq_StartFrame')}, cFlipDis: {value: v4('_CD2_Main_dissolve_value')}, cFlipFea: {value: v4('_CD2_Main_dissolve_feather')}};
  return {flipA: {value: zero}, flipB: {value: zero}, cFlipSpeed: {value: zero}, cFlipStart: {value: zero}, cFlipDis: {value: zero}, cFlipFea: {value: zero}};
}
const BLEND = [THREE.ZeroFactor, THREE.OneFactor, THREE.DstColorFactor, THREE.SrcColorFactor, THREE.OneMinusDstColorFactor, THREE.SrcAlphaFactor,
  THREE.OneMinusSrcColorFactor, THREE.DstAlphaFactor, THREE.OneMinusDstAlphaFactor, THREE.SrcAlphaSaturateFactor, THREE.OneMinusSrcAlphaFactor];
const blank = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); blank.needsUpdate = true;
const textures = new Map();
// where effect textures are fetched from: the Studio's page (viewer/) or another page (the story player)
let assetBase = 'assets/vfx/';
export function setAssetBase(base) { assetBase = base }
function texture(path, wrap) {
  const key = path + wrap.join('');
  if (!textures.has(key)) {
    const t = new THREE.TextureLoader().load(assetBase + path.split('/').map(encodeURIComponent).join('/'));
    t.wrapS = wrap[0] ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.wrapT = wrap[1] ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    // the exported PNGs are upright (UnityPy flips Unity's bottom-up rows), so the usual flip puts v 0 at the image's
    // bottom, Unity's UV origin (Erin's blade texture: guard at the bottom, at the hilt end of its quad)
    t.colorSpace = THREE.NoColorSpace; t.flipY = true;
    textures.set(key, t);
  }
  return textures.get(key);
}
// The game's own effect shaders, translated from their compiled programs (tools/port_vfx_shaders.py ->
// assets/vfx/shaders.json). A material with its full properties (def.raw: floats, colours, textures, keywords) runs the
// variant for its keywords; the renderer's vertex streams are packed into TEXCOORDn as Unity packs them.
let ports = null, portsLoading = null;
export function loadPorts() {
  return portsLoading ||= fetch(assetBase + 'shaders.json?v=2').then(r => r.ok ? r.json() : {}).catch(() => ({})).then(p => (ports = p));
}
// Unity's globals the translated shaders read (the page sets the screen size and projection each frame)
export const effectGlobals = {uScreen: {value: new THREE.Vector4(1920, 1080, 1 + 1 / 1920, 1 + 1 / 1080)}, uProj: {value: new THREE.Vector4(1, .1, 1000, .001)},
  uZBuffer: {value: new THREE.Vector4(-9999, 10000, -9.999, 10)}, uOrtho: {value: new THREE.Vector4(1, 1, 0, 1)},
  // the scene's depth (stage and characters), rendered by the Studio's effect pass (fx-post.js); white (far) elsewhere
  uCameraDepth: {value: null}};
const STREAM = {4: ['uv.x', 'uv.y'], 5: ['uv.x', 'uv.y'], 34: ['cd1.x', 'cd1.y', 'cd1.z', 'cd1.w'], 38: ['cd2.x', 'cd2.y', 'cd2.z', 'cd2.w']};
const defaultTex = {};
function defTex(name) {
  const v = {white: 255, black: 0, gray: 128, grey: 128, bump: 128}[name] ?? 255;
  if (!defaultTex[name]) { const t = new THREE.DataTexture(new Uint8Array(name === 'bump' ? [128, 128, 255, 255] : [v, v, v, name === 'black' ? 0 : 255]), 1, 1); t.needsUpdate = true; defaultTex[name] = t }
  return defaultTex[name];
}
function portedMaterial(def, streams) {
  const port = ports?.[def.shader], raw = def.raw;
  if (!port?.variants?.length || !raw) return null;
  const kw = new Set(raw.kw || []);
  const variant = port.variants.filter(v => v.kw.every(k => kw.has(k))).sort((a, b) => b.kw.length - a.kw.length)[0] || port.variants[0];
  const f = raw.f || {}, c = raw.c || {}, t = raw.t || {};
  const src = f._SrcBlend ?? 1, dst = f._DstBlend ?? 1, linear = CLASSIC || (src === 2 && dst === 0) ? 0 : 1;
  const lin = x => x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4);
  const u = {uTime: {value: 0}, uLinear: {value: linear}, ...effectGlobals};
  for (const [name, [type, size]] of Object.entries(variant.uni)) {
    if (size) continue;
    const prop = port.props[name];
    if (type === 'float') { u[name] = {value: f[name] ?? (prop && !Array.isArray(prop[1]) ? Number(prop[1]) || 0 : 0)}; continue }
    let v = c[name];
    const st = name.match(/^(.*)_ST$/);
    if (!v && st) v = t[st[1]]?.st || [1, 1, 0, 0];
    if (!v) v = prop && Array.isArray(prop[1]) ? prop[1] : [0, 0, 0, 0];
    if (prop?.[0] === 0 && linear) v = [lin(v[0]), lin(v[1]), lin(v[2]), v[3]];       // Color properties upload in linear
    u[name] = {value: type === 'vec2' ? new THREE.Vector2(v[0], v[1]) : type === 'vec3' ? new THREE.Vector3(v[0], v[1], v[2]) : new THREE.Vector4(...v)};
  }
  for (const name of variant.tex) {
    if (name === '_CameraDepthTexture') { effectGlobals.uCameraDepth.value ||= defTex('white'); u[name] = effectGlobals.uCameraDepth; continue }
    if (name === '_HalfTonePatternTex' || name === '_DefaultNoiseTex' || name === '_CameraOpaqueTexture') { u[name] = {value: defTex('black')}; continue }
    const img = t[name]?.img, w = variant.wrap[name] ?? 1;
    u[name] = {value: img ? texture(img, [w === 0 ? 0 : 1, w === 0 ? 0 : 1]) : defTex(port.props[name]?.[1] || 'white')};
  }
  // the renderer's vertex streams, packed tightly into TEXCOORDn
  const floats = (streams || [0, 1, 3, 4]).flatMap(s => STREAM[s] || []);
  let inputs = 'vec4 in_POSITION0 = vec4(position, 1.0);\n  vec4 in_COLOR0 = vec4(mix(color.rgb, vec3(toLin(color.r), toLin(color.g), toLin(color.b)), uLinear), color.a);\n';
  for (const [name, type] of Object.entries(variant.vin)) {
    const m = name.match(/^TEXCOORD(\d+)$/); if (!m) continue;
    const k = Number(m[1]) * 4, n = {vec4: 4, vec3: 3, vec2: 2, float: 1}[type] || 4, parts = [];
    for (let i = 0; i < n; i++) parts.push(floats[k + i] || '0.0');
    inputs += `  ${type} in_${name} = ${type}(${parts.join(', ')});\n`;
  }
  // Depth reads: the Metal programs compare the depth texture with the fragment's clip z / w, both 0..1 there. WebGL's
  // clip z / w runs -1..1 while its depth texture holds 0..1, so the fragment's value is moved to 0..1 (uZBuffer is
  // WebGL's, set by the page).
  let frag = variant.frag;
  if (variant.tex.includes('_CameraDepthTexture') && !/^VFX_Unlit_UI_/.test(def.shader || '')) frag = frag.replace(/(\w+)\.xyz = vs_(TEXCOORD\d+)\.xyz \/ vs_\2\.www;/g, '$& $1.z = $1.z * 0.5 + 0.5;');
  const m = new THREE.RawShaderMaterial({glslVersion: THREE.GLSL3, uniforms: u, vertexShader: variant.vert.replace('@INPUTS@', inputs), fragmentShader: frag,
    transparent: true, side: THREE.DoubleSide, depthWrite: false, depthTest: (f._Ztest ?? f._ZTest ?? 4) !== 8});
  const adds = dst === 1, opaque = dst === 0;
  Object.assign(m, {blending: THREE.CustomBlending, blendSrc: BLEND[src] ?? THREE.OneFactor, blendDst: BLEND[dst] ?? THREE.OneFactor,
    blendSrcAlpha: adds ? THREE.ZeroFactor : THREE.OneFactor, blendDstAlpha: adds ? THREE.OneFactor : opaque ? THREE.ZeroFactor : THREE.OneMinusSrcAlphaFactor});
  m.userData.mainPass = src === 2 && dst === 0;
  m.userData.ported = def.shader;
  return m;
}
// the UI builds of the effect shaders (VFX_Unlit_UI_*, story screen effects): the translated game shader when it is
// loaded and the material carries its properties, else the hand port of the scene shader
export function effectMaterial(def, streams) { return portedMaterial(def, streams) || material(def) }
function material(def) {
  if (/^VFX_Unlit_UI_/.test(def.shader || '')) def = {...def, shader: def.shader.replace(/^VFX_Unlit_UI_/, 'VFX_Unlit_')};
  const f = def.f || {}, c = def.c || {}, tex = def.tex || {};
  const v4 = k => new THREE.Vector4(...(c[k] || [0, 0, 0, 0]));
  const st = s => new THREE.Vector4(...(s?.st || [1, 1, 0, 0]));
  const polar = /Polar/.test(def.shader || '');
  const u = {
    uPivot: {value: new THREE.Vector3()}, cScreen: {value: new THREE.Vector4()},
    uTime: {value: 0}, uInvColor: {value: f._invert_color || 0}, uLinear: {value: CLASSIC || ((f._SrcBlend ?? 1) === 2 && (f._DstBlend ?? 1) === 0) ? 0 : 1},
    tMain: {value: tex.main ? texture(tex.main.img, tex.main.wrap) : blank}, tMask: {value: tex.mask ? texture(tex.mask.img, tex.mask.wrap) : blank},
    tDist: {value: tex.dist ? texture(tex.dist.img, tex.dist.wrap) : blank},
    hasMask: {value: tex.mask ? 1 : 0}, hasDist: {value: tex.dist ? 1 : 0},
    stMain: {value: st(tex.main)}, stMask: {value: st(tex.mask)}, stDist: {value: st(tex.dist)},
    spMain: {value: new THREE.Vector2(f._TexMain_Speed_X || 0, f._TexMain_Speed_Y || 0)}, spMask: {value: new THREE.Vector2(f._TexMask_Speed_X || 0, f._TexMask_Speed_Y || 0)},
    spDist: {value: new THREE.Vector2(f._TexDis_Speed_X || 0, f._TexDis_Speed_Y || 0)},
    chs: {value: new THREE.Vector4(f._TexMain_Chpicker || 0, f._TexMask_Chpicker || 0, f._TexDistort_Chpicker || 0, 0)},
    inv: {value: new THREE.Vector4(f._TexMain_Tex_Invert || 0, f._TexMask_Tex_Invert || 0, f._TexDis_Tex_Invert || 0, 0)},
    graMain: {value: v4('_TexMain_Gra_Dir')}, graMask: {value: v4('_TexMask_Gra_Dir')},
    val: {value: new THREE.Vector4(f._TexMain_Value ?? 1, f._TexMask_Value ?? 1, f._Mat_Intensity ?? 1, f._Mat_Opacity ?? 1)},
    diss: {value: new THREE.Vector4(f._TexMain_Dissolve_Value || 0, f._TexMask_Dissolve_Value || 0, 0, 0)},
    fea: {value: new THREE.Vector4(f._TexMain_Dissolve_Feather || 0, f._TexMask_Dissolve_Feather || 0, 0, 0)},
    pol: {value: new THREE.Vector4(polar ? 1 - (f._TexMain_Polar_Use || 0) : 0, polar ? 1 - (f._TexMask_Polar_Use || 0) : 0, f._TexMain_Tex_Angle || 0, f._TexMask_Tex_Angle || 0)},
    polC: {value: new THREE.Vector4(f._Polar_Center_X_Axis ?? .5, f._Polar_Center_Y_Axis ?? .5, polar ? f._Polar_Center_Mask || 0 : 0, f._Polar_Center_Mask_Value ?? 1)},
    cPolX: {value: v4('_CD1_Polar_Center_X_Axis')}, cPolY: {value: v4('_CD1_Polar_Center_Y_Axis')},
    cMGraX: {value: v4('_CD1_TexMask_Gra_Offset_X')}, cMGraY: {value: v4('_CD1_TexMask_Gra_Offset_Y')},
    mainColor: {value: new THREE.Vector4(...((/Flipbook_(Single|Dual)/.test(def.shader || '') && c._TexMain_Color) || c._MainColor || c._BaseColor || c._Color || [1, 1, 1, 1]))}, subColor: {value: new THREE.Vector4(...(c._SubColor || [1, 1, 1, 0]))},
    mix1: {value: new THREE.Vector4(f._TexMask_invert || 0, f._TexMask_Main_A_Use || 0, f._Mask_Distort_Use || 0, f._Main_Distort_Use ?? 1)},
    distAmt: {value: new THREE.Vector2(f._TexDis_Value_X || 0, f._TexDis_Value_Y || 0)},
    cTilX: {value: v4('_CD1_Texmain_Tiling_X')}, cTilY: {value: v4('_CD1_Texmain_Tiling_Y')}, cOffX: {value: v4('_CD1_Texmain_Offset_X')}, cOffY: {value: v4('_CD1_Texmain_Offset_Y')},
    cGraX: {value: v4('_CD1_TexMain_Gra_Offset_X')}, cGraY: {value: v4('_CD1_TexMain_Gra_Offset_Y')},
    cMTilX: {value: v4('_CD1_Texmask_Tiling_X')}, cMTilY: {value: v4('_CD1_Texmask_Tiling_Y')}, cMOffX: {value: v4('_CD1_Texmask_Offset_X')}, cMOffY: {value: v4('_CD1_Texmask_Offset_Y')},
    cCh: {value: v4('_CD2_TexMain_Chpicker')}, cVal: {value: v4('_CD2_Main_Value')}, cDis: {value: v4('_CD2_Main_dissolve_value')}, cFea: {value: v4('_CD2_Main_dissolve_feather')},
    cInt: {value: v4('_CD2_mat_int')}, cOpa: {value: v4('_CD2_mat_opacity')},
    ...flipbook(def.shader || '', f, c, tex.main?.st || [1, 1, 0, 0], v4),
    cMCh: {value: v4('_CD2_TexMask_Chpicker')}, cMVal: {value: v4('_CD2_Mask_Value')}, cMDis: {value: v4('_CD2_Mask_dissolve_value')}, cMFea: {value: v4('_CD2_Mask_dissolve_feather')},
  };
  const src = f._SrcBlend ?? 1, dst = f._DstBlend ?? 1;
  // alpha is the coverage the effects layer is composited with: additive light (dst One) covers nothing
  const adds = dst === 1, opaque = dst === 0;
  const m = new THREE.ShaderMaterial({uniforms: u, vertexShader: VERT, fragmentShader: FRAG, transparent: true, side: THREE.DoubleSide,
    depthWrite: false, depthTest: (f._Ztest ?? f._ZTest ?? 4) !== 8,
    blending: THREE.CustomBlending, blendSrc: BLEND[src] ?? THREE.OneFactor, blendDst: BLEND[dst] ?? THREE.OneFactor,
    blendSrcAlpha: adds ? THREE.ZeroFactor : THREE.OneFactor, blendDstAlpha: adds ? THREE.OneFactor : opaque ? THREE.ZeroFactor : THREE.OneMinusSrcAlphaFactor});
  m.userData.mainPass = src === 2 && dst === 0;      // DstColor x Zero: multiplies the scene
  if (def.shader === 'VFX_Unlit_Pivot_Stone') { m.blending = THREE.NormalBlending; m.depthWrite = true; m.transparent = false; m.premultipliedAlpha = true }
  return m;
}

/* ---------- emitters ---------- */
const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _m = new THREE.Matrix4();
const MIRROR = new THREE.Matrix4().makeScale(-1, 1, 1);
function unityEuler(v) {        // Unity applies Z, then X, then Y (degrees), in its left-handed space
  _e.set(THREE.MathUtils.degToRad(v[0]), THREE.MathUtils.degToRad(v[1]), THREE.MathUtils.degToRad(v[2]), 'YXZ');
  return new THREE.Quaternion().setFromEuler(_e);
}
function shapeEmit(sh, rand) {
  // position and direction in Unity's emitter space (+Z forward)
  const p = new THREE.Vector3(), d = new THREE.Vector3(0, 0, 1);
  if (!sh) return [p, d];
  const arc = THREE.MathUtils.degToRad(sh.arc || 360), r = sh.r, thick = sh.rt ?? 1;
  const radial = () => r * (1 - thick * rand());
  switch (sh.type) {
    case 0: case 1: case 2: case 3: {      // sphere / hemisphere (+Z half)
      const u = rand() * 2 - 1, a = rand() * arc, s = Math.sqrt(1 - u * u);
      d.set(s * Math.cos(a), s * Math.sin(a), sh.type >= 2 ? Math.abs(u) : u);
      p.copy(d).multiplyScalar(radial());
      break;
    }
    case 4: case 7: case 8: case 9: {      // cone (base circle, opening by angle), volume along its length
      const a = rand() * arc, k = 1 - (sh.type === 7 || sh.type === 9 ? 0 : thick) * rand();
      const kk = Math.sqrt(1 - (1 - k)), rr = r * kk, ang = THREE.MathUtils.degToRad(sh.angle || 0) * kk;
      p.set(rr * Math.cos(a), rr * Math.sin(a), 0);
      d.set(Math.sin(ang) * Math.cos(a), Math.sin(ang) * Math.sin(a), Math.cos(ang));
      if (sh.type >= 8) { const l = rand() * (sh.len || 0); p.addScaledVector(d, l) }
      break;
    }
    case 5: case 15: case 16: {            // box (scale is the box size); shell: on a face
      const s = sh.s || [1, 1, 1];
      p.set((rand() - .5) * s[0], (rand() - .5) * s[1], (rand() - .5) * s[2]);
      if (sh.type !== 5) { const ax = Math.floor(rand() * 3), side = rand() < .5 ? -.5 : .5; p.setComponent(ax, side * s[ax]) }
      break;
    }
    case 10: case 11: {                    // circle in XY, emitting outward
      const a = rand() * arc;
      d.set(Math.cos(a), Math.sin(a), 0);
      p.copy(d).multiplyScalar(sh.type === 11 ? r : radial());
      break;
    }
    case 12: {                             // edge along X, emitting +Y
      p.set((rand() * 2 - 1) * r, 0, 0); d.set(0, 1, 0);
      break;
    }
    default: break;
  }
  if (sh.rpos) p.add(new THREE.Vector3(rand() - .5, rand() - .5, rand() - .5).multiplyScalar(sh.rpos * 2));
  if (sh.sdir) d.lerp(p.clone().normalize(), sh.sdir).normalize();
  if (sh.rdir) d.lerp(new THREE.Vector3(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize(), sh.rdir).normalize();
  // the shape's own transform (scale does not apply to a box, whose scale is its size)
  const q = unityEuler(sh.rot || [0, 0, 0]);
  if (![5, 15, 16].includes(sh.type) && sh.s) p.multiply(new THREE.Vector3(...sh.s));
  p.applyQuaternion(q).add(new THREE.Vector3(...(sh.p || [0, 0, 0])));
  d.applyQuaternion(q);
  return [p, d];
}

class Emitter {
  constructor(node, def, owner, seed) {
    this.def = node.ps; this.rd = node.rd; this.owner = owner; this.node = node; this.seed = seed;
    this.rand = rng(seed ^ (node.ps.seed || 1));
    this.parts = []; this.time = 0; this.emitAcc = 0; this.stopped = false; this.burstDone = [];
    this.delay = curve(this.def.delay, 0, this.rand());
    const mesh = this.rd.mode === 4 && def.meshes[this.rd.mesh];
    this.meshData = mesh || null;
    const per = mesh ? mesh.p.length / 3 : 4, max = Math.min(this.def.max || 1000, mesh ? Math.max(1, Math.floor(60000 / per)) : 4000);
    this.cap = max;
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * per * 3); this.uv = new Float32Array(max * per * 2); this.col = new Float32Array(max * per * 4);
    this.cd1 = new Float32Array(max * per * 4); this.cd2 = new Float32Array(max * per * 4);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('cd1', new THREE.BufferAttribute(this.cd1, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('cd2', new THREE.BufferAttribute(this.cd2, 4).setUsage(THREE.DynamicDrawUsage));
    const tri = mesh ? mesh.i : [0, 1, 2, 0, 2, 3], idx = new Uint32Array(max * tri.length);
    for (let p = 0; p < max; p++) for (let i = 0; i < tri.length; i++) idx[p * tri.length + i] = p * per + tri[i];
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.setDrawRange(0, 0);
    this.per = per; this.tri = tri.length;
    this.mat = owner.material(this.rd.mat, this.rd.streams);
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false;
    if (!this.mat.userData.mainPass && !CLASSIC) this.mesh.layers.set(FX_LAYER);
    // VFX_Unlit_Pivot_Explosion measures its area around the particle system's position (_PivotPosWS); the material is
    // shared between emitters, so each draw sets it
    if (this.mat.uniforms._PivotPosWS) { const pivot = new THREE.Vector3(); this.mesh.onBeforeRender = () => { this.obj?.getWorldPosition(pivot); this.mat.uniforms._PivotPosWS.value.set(pivot.x, pivot.y, pivot.z, 1); this.mat.uniformsNeedUpdate = true } }
    else if (this.mat.uniforms.xP) { const pivot = new THREE.Vector3(); this.mesh.onBeforeRender = () => { this.obj?.getWorldPosition(pivot); this.mat.uniforms.uPivot.value.copy(pivot); this.mat.uniformsNeedUpdate = true } }
    this.mesh.renderOrder = 20 - (this.rd.fudge || 0) / 100 + (this.rd.order || 0);
    owner.group.add(this.mesh);
  }
  dispose() { this.mesh.removeFromParent(); this.mesh.geometry.dispose() }
  get alive() { return !this.stopped || this.parts.length }
  // the emitter's frame in three space: object world matrix (the prefab node), mirrored back into Unity's handedness
  frame() { return this.obj.matrixWorld }
  emit(n, frameM, scale) {
    const d = this.def, nt = d.dur > 0 ? (this.time % d.dur) / d.dur : 0;
    for (let k = 0; k < n && this.parts.length < this.cap; k++) {
      const R = this.rand, [p, dir] = shapeEmit(d.shape, R);
      const speed = curve(d.v0, nt, R()), life = Math.max(.01, curve(d.life, nt, R()));
      const s0 = Array.isArray(d.size0) ? d.size0.map(c => curve(c, nt, R())) : (v => [v, v, v])(curve(d.size0, nt, R()));
      const r0 = Array.isArray(d.rot0) ? d.rot0.map(c => curve(c, nt, R())) : [0, 0, curve(d.rot0, nt, R())];
      const part = {p, v: dir.multiplyScalar(speed), age: 0, life, s0, r0: r0.slice(), rot: r0.slice(), c0: color(d.col0, nt, R()),
        rr: [R(), R(), R(), R(), R(), R(), R(), R(), R(), R(), R(), R()], world: d.space === 1};
      if (d.flipRot && R() < d.flipRot) part.rot = part.rot.map(x => -x), part.flip = -1;
      if (d.sheet) part.f0 = curve(d.sheet.start, 0, R());
      if (part.world) {             // world simulation: carry the particle into three space now (mirrored Unity point)
        const wp = new THREE.Vector3(-p.x, p.y, p.z).applyMatrix4(frameM), wv = new THREE.Vector3(-part.v.x, part.v.y, part.v.z).transformDirection(frameM).multiplyScalar(part.v.length() * scale);
        part.p = wp; part.v = wv; part.scale = scale;
      }
      this.parts.push(part);
    }
  }
  update(dt, frameM, scale) {
    const d = this.def;
    if (dt > 0) {
      this.time += dt;
      const t = this.time - this.delay;
      if (!this.stopped && t >= 0) {
        if (!d.loop && t > d.dur) this.stopped = true;
        else {
          const nt = d.dur > 0 ? (t % d.dur) / d.dur : 0;
          this.emitAcc += curve(d.rate, nt, this.rand()) * dt;
          const n = Math.floor(this.emitAcc); this.emitAcc -= n; if (n > 0) this.emit(n, frameM, scale);
          // bursts: at their time in each loop of the system, repeated `cycles` times (0: forever) every `int` seconds
          const loopIndex = d.loop && d.dur > 0 ? Math.floor(t / d.dur) : 0, lt = t - loopIndex * (d.dur || 0);
          if (loopIndex !== this.loopIndex) { this.loopIndex = loopIndex; this.burstDone = [] }
          (d.bursts || []).forEach((b, i) => {
            const cycles = b.cyc || Infinity, done = this.burstDone[i] || 0;
            if (done < cycles && lt >= b.t + done * (b.int || 0)) {
              this.burstDone[i] = done + 1;
              if (this.rand() <= (b.p ?? 1)) this.emit(Math.round(curve(b.n, nt, this.rand())), frameM, scale);
            }
          });
        }
      }
    }
    // integrate
    const grav = 9.81;
    this.parts = this.parts.filter(p => (p.age += dt) < p.life);
    for (const p of this.parts) {
      const t = p.age / p.life, r = p.rr;
      if (d.grav) { const g = curve(d.grav, t, r[0]) * grav * dt; if (p.world) p.v.y -= g * p.scale; else p.v.y -= g }
      if (d.limit) {
        const lim = curve(d.limit.v, t, r[1]), sp = p.v.length();
        if (sp > lim && sp > 0) p.v.multiplyScalar(1 - (1 - lim / sp) * (d.limit.damp || 0));
        const drag = curve(d.limit.drag, t, r[2]); if (drag) p.v.multiplyScalar(Math.max(0, 1 - drag * dt));
      }
      let vx = p.v.x, vy = p.v.y, vz = p.v.z;
      if (d.vel) {
        const m = d.vel, k = (p.world ? p.scale : 1);
        let ax = curve(m.x, t, r[3]), ay = curve(m.y, t, r[4]), az = curve(m.z, t, r[5]);
        if (p.world) { const w = new THREE.Vector3(-ax, ay, az).transformDirection(frameM).multiplyScalar(Math.hypot(ax, ay, az) * k); ax = w.x; ay = w.y; az = w.z }
        vx += ax; vy += ay; vz += az;
        const rad = curve(m.radial, t, r[6]);
        if (rad && !p.world) { const n = p.p.clone().normalize(); vx += n.x * rad; vy += n.y * rad; vz += n.z * rad }
        const mod = m.mod != null ? curve(m.mod, t, r[7]) : 1; vx *= mod; vy *= mod; vz *= mod;
      }
      p.p.x += vx * dt; p.p.y += vy * dt; p.p.z += vz * dt; p.vel = [vx, vy, vz];
      if (d.spin) {
        const s = Array.isArray(d.spin) ? d.spin.map((c, i) => curve(c, t, r[8 + i])) : [0, 0, curve(d.spin, t, r[8])];
        for (let i = 0; i < 3; i++) p.rot[i] += s[i] * dt * (p.flip || 1);
      }
    }
  }
  draw(frameM, scale, camera) {
    const d = this.def, rd = this.rd, per = this.per, mesh = this.meshData;
    const camQ = camera.quaternion, right = new THREE.Vector3(1, 0, 0).applyQuaternion(camQ), up = new THREE.Vector3(0, 1, 0).applyQuaternion(camQ);
    const frameQ = new THREE.Quaternion(), frameS = new THREE.Vector3(), frameP = new THREE.Vector3(); frameM.decompose(frameP, frameQ, frameS);
    let n = 0;
    const tmp = new THREE.Vector3(), tm = new THREE.Matrix4(), q = new THREE.Quaternion();
    for (const p of this.parts) {
      if (n >= this.cap) break;
      const t = p.age / p.life, r = p.rr;
      const sz = Array.isArray(d.size) ? d.size.map((c, i) => curve(c, t, r[9 + i])) : (v => [v, v, v])(d.size != null ? curve(d.size, t, r[9]) : 1);
      const sx = p.s0[0] * sz[0], sy = p.s0[1] * sz[1], sz3 = p.s0[2] * sz[2];
      const c = color(d.col, t, r[10]), col = [p.c0[0] * c[0], p.c0[1] * c[1], p.c0[2] * c[2], p.c0[3] * c[3]];
      const cd = [0, 1].map(i => { const m = d.custom?.[i]; if (!m) return [0, 0, 0, 0]; if (m.v) return [0, 1, 2, 3].map(k => m.v[k] != null ? curve(m.v[k], t, r[11]) : 0); return color(m.c, t, r[11]) });
      // texture sheet: which tile, as a UV rectangle
      let u0 = 0, v0 = 0, us = 1, vs = 1;
      if (d.sheet) {
        const sh = d.sheet, tiles = sh.x * sh.y, rows = sh.type === 1 ? sh.x : tiles;
        let f = (curve(sh.frame, (t * (sh.cycles || 1)) % 1, r[11]) + (p.f0 || 0)) * rows;
        f = Math.min(rows - 1, Math.max(0, Math.floor(f % rows)));
        const row = sh.type === 1 ? (sh.rowMode === 1 ? Math.floor(r[11] * sh.y) : sh.row) : Math.floor(f / sh.x), colI = sh.type === 1 ? f : f % sh.x;
        us = 1 / sh.x; vs = 1 / sh.y; u0 = colI * us; v0 = 1 - (row + 1) * vs;
      }
      // the particle's centre in three space
      const center = p.world ? p.p.clone() : new THREE.Vector3(-p.p.x, p.p.y, p.p.z).applyMatrix4(frameM);
      const k = p.world ? p.scale : scale;
      const base = n * per;
      const put = (i, x, y, z, uu, vv) => {
        const o = (base + i) * 3; this.pos[o] = x; this.pos[o + 1] = y; this.pos[o + 2] = z;
        const o2 = (base + i) * 2; this.uv[o2] = u0 + uu * us; this.uv[o2 + 1] = v0 + vv * vs;
        const o4 = (base + i) * 4; this.col.set(col, o4); this.cd1.set(cd[0], o4); this.cd2.set(cd[1], o4);
      };
      if (mesh) {
        // mesh particle: rotation (Unity degrees, mirrored), 3D size, aligned to the emitter (local) or to the view
        _e.set(THREE.MathUtils.degToRad(p.rot[0]), THREE.MathUtils.degToRad(-p.rot[1]), THREE.MathUtils.degToRad(-p.rot[2]), 'YXZ');
        q.setFromEuler(_e);
        if (rd.align === 0) q.premultiply(camQ); else q.premultiply(frameQ);
        // the renderer's pivot, in mesh units times the particle's size, turned with the particle (x mirrored like the mesh)
        if (rd.pivot && rd.pivot.some(Boolean)) center.add(tmp.set(-rd.pivot[0] * sx * k, rd.pivot[1] * sy * k, rd.pivot[2] * sz3 * k).applyQuaternion(q));
        tm.compose(center, q, tmp.set(sx * k, sy * k, sz3 * k));
        const mp = mesh.p, muv = mesh.uv;
        for (let i = 0; i < per; i++) {
          _v.set(mp[i * 3], mp[i * 3 + 1], mp[i * 3 + 2]).applyMatrix4(tm);
          put(i, _v.x, _v.y, _v.z, muv[i * 2] ?? 0, muv[i * 2 + 1] ?? 0);
        }
      } else {
        let ax = right.clone(), ay = up.clone();
        if (rd.mode === 1) {                // stretched along the velocity seen on screen
          const vel = p.world ? new THREE.Vector3(...p.vel) : new THREE.Vector3(-p.vel[0], p.vel[1], p.vel[2]).transformDirection(frameM).multiplyScalar(Math.hypot(...p.vel) * k);
          const view = vel.clone().projectOnPlane(new THREE.Vector3(0, 0, 1).applyQuaternion(camQ));
          if (view.lengthSq() > 1e-10) {
            const dir = view.normalize(), side = new THREE.Vector3().crossVectors(dir, new THREE.Vector3(0, 0, 1).applyQuaternion(camQ)).normalize();
            const len = sx * k * (rd.len || 1) + vel.length() * (rd.vs || 0);
            ay = dir.multiplyScalar(len); ax = side.multiplyScalar(sy * k);
            // the stretched quad trails behind its head
            const hx = ax.clone().multiplyScalar(.5), hy = ay.clone();
            put(0, center.x - hx.x - hy.x, center.y - hx.y - hy.y, center.z - hx.z - hy.z, 0, 0);
            put(1, center.x + hx.x - hy.x, center.y + hx.y - hy.y, center.z + hx.z - hy.z, 1, 0);
            put(2, center.x + hx.x, center.y + hx.y, center.z + hx.z, 1, 1);
            put(3, center.x - hx.x, center.y - hx.y, center.z - hx.z, 0, 1);
            n++; continue;
          }
        } else if (rd.mode === 2) { ax = new THREE.Vector3(1, 0, 0); ay = new THREE.Vector3(0, 0, -1) }
        else if (rd.mode === 3) { ay = new THREE.Vector3(0, 1, 0); ax = new THREE.Vector3().crossVectors(ay, new THREE.Vector3(0, 0, 1).applyQuaternion(camQ)).normalize().negate() }
        else if (rd.align === 2 || rd.align === 1) { ax = new THREE.Vector3(1, 0, 0).applyQuaternion(frameQ); ay = new THREE.Vector3(0, 1, 0).applyQuaternion(frameQ) }
        const a = -THREE.MathUtils.degToRad(p.rot[2]), ca = Math.cos(a), sa = Math.sin(a);
        const hx = ax.clone().multiplyScalar(ca * sx * k * .5).addScaledVector(ay, sa * sx * k * .5);
        const hy = ay.clone().multiplyScalar(ca * sy * k * .5).addScaledVector(ax, -sa * sy * k * .5);
        // the renderer's pivot, in particle sizes along the quad's own axes (a blade quad starts at the hilt: pivot y 0.3);
        // a quad in the emitter's space mirrors Unity's x
        if (rd.pivot && (rd.pivot[0] || rd.pivot[1])) center.addScaledVector(hx, 2 * rd.pivot[0] * (rd.align === 1 || rd.align === 2 ? -1 : 1)).addScaledVector(hy, 2 * rd.pivot[1]);
        put(0, center.x - hx.x - hy.x, center.y - hx.y - hy.y, center.z - hx.z - hy.z, 0, 0);
        put(1, center.x + hx.x - hy.x, center.y + hx.y - hy.y, center.z + hx.z - hy.z, 1, 0);
        put(2, center.x + hx.x + hy.x, center.y + hx.y + hy.y, center.z + hx.z + hy.z, 1, 1);
        put(3, center.x - hx.x + hy.x, center.y - hx.y + hy.y, center.z - hx.z + hy.z, 0, 1);
      }
      n++;
    }
    const g = this.mesh.geometry;
    for (const k of ['position', 'uv', 'color', 'cd1', 'cd2']) g.attributes[k].needsUpdate = true;
    g.setDrawRange(0, n * this.tri);
  }
}

/* ---------- one cue: a prefab instance on an attach point ---------- */
export class Instance {
  constructor(cue, def, player, target) {
    this.cue = cue; this.player = player; this.target = target; this.ending = false;
    this.root = new THREE.Object3D(); this.root.name = cue.fx;
    const nodes = def.fx[cue.fx] || [], objs = [];
    nodes.forEach((n, i) => {
      const o = new THREE.Object3D(); o.position.fromArray(n.p); o.quaternion.fromArray(n.r); o.scale.fromArray(n.s);
      (n.up >= 0 ? objs[n.up] : this.root).add(o); objs.push(o);
    });
    // the timeline's offset, rotation and scale on the attach point
    this.root.position.fromArray(cue.off || [0, 0, 0]);
    if (cue.rot) { const q = unityEuler(cue.rot); this.root.quaternion.set(q.x, -q.y, -q.z, q.w) }
    this.root.scale.fromArray(cue.scl || [1, 1, 1]);
    target.add(this.root);
    // VFXControlClip: worldOffset is in the character's space, not the attach point's; SnapTo (mode 1) spawns at the point
    // and then stays where it was (Follow, mode 0, keeps moving with it)
    if (cue.mode === 1 || cue.woff?.some(Boolean)) {
      this.root.updateWorldMatrix(true, false);
      if (cue.woff?.some(Boolean)) {
        const w = new THREE.Vector3().fromArray(cue.woff).applyMatrix3(new THREE.Matrix3().setFromMatrix4(player.model.matrixWorld));
        this.root.position.copy(target.worldToLocal(new THREE.Vector3().setFromMatrixPosition(this.root.matrixWorld).add(w)));
      }
      if (cue.mode === 1) player.group.attach(this.root);
    }
    this.emitters = [];
    nodes.forEach((n, i) => { if (n.ps) { const e = new Emitter(n, def, player, (cue.seed || 1) + i * 7919); e.obj = objs[i]; this.emitters.push(e) } });
  }
  stop() { this.ending = true; for (const e of this.emitters) e.stopped = true }
  get alive() { return this.emitters.some(e => e.alive) }
  update(dt) {
    this.root.updateWorldMatrix(true, true);
    for (const e of this.emitters) {
      const m = e.obj.matrixWorld, s = new THREE.Vector3().setFromMatrixScale(m), scale = (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3;
      e.update(dt, m, scale);
    }
  }
  draw(camera) {
    for (const e of this.emitters) {
      const m = e.obj.matrixWorld, s = new THREE.Vector3().setFromMatrixScale(m), scale = (Math.abs(s.x) + Math.abs(s.y) + Math.abs(s.z)) / 3;
      // the emitter frame without its scale: particle positions are Unity units scaled once by `scale`
      const frame = new THREE.Matrix4().compose(new THREE.Vector3().setFromMatrixPosition(m), new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().extractRotation(m)), new THREE.Vector3(scale, scale, scale));
      e.draw(frame, scale, camera);
    }
  }
  dispose() { for (const e of this.emitters) e.dispose(); this.root.removeFromParent() }
}

/* ---------- a character's effects, following its animation ---------- */
// A bone or node by its Unity name. The glTF loader renames nodes for animation bindings (spaces and some
// punctuation to _: "Bip001 Head" is Bip001_Head), so the game's names are tried as they are, then as loaded.
function byName(root, name) {
  if (!root || !name) return null;
  return root.getObjectByName(name) || root.getObjectByName(THREE.PropertyBinding.sanitizeNodeName(name));
}

export class EffectsPlayer {
  constructor(def, model, scene) {
    this.def = def; this.model = model; this.group = new THREE.Group(); this.group.name = 'Effects'; scene.add(this.group);
    this.mats = new Map(); this.instances = []; this.clip = ''; this.last = 0; this.enabled = true; this.points = new Map();
    // attach points the model lacks: the battle prefab's VFX_* dummies under their bones
    const root = byName(model, def.root) || model;
    const add = (nodes, into) => {
      const pending = Object.entries(nodes);
      for (let guard = 0; pending.length && guard < 50; guard++) {
        for (let i = pending.length - 1; i >= 0; i--) {
          const [key, n] = pending[i];
          const parent = n.bone ? (n.up === def.root || n.up === def.baseRoot ? root : byName(model, n.up)) : into.get(n.up);
          if (!parent) continue;
          const o = new THREE.Object3D(); o.name = n.n; o.userData.vfxKey = key;
          o.position.fromArray(n.p); o.quaternion.fromArray(n.r); o.scale.fromArray(n.s);
          o.userData.rest = {p: o.position.clone(), r: o.quaternion.clone()};
          parent.add(o); into.set(key, o); pending.splice(i, 1);
        }
      }
    };
    add(def.dummies || {}, this.points);
    this.extras = {};
    for (const [clip, nodes] of Object.entries(def.extra || {})) { const m = new Map(); add(nodes, m); for (const o of m.values()) o.visible = false; this.extras[clip] = m }
  }
  material(id, streams) {
    if (!this.mats.has(id)) { const d = this.def.mats[id] || {}; this.mats.set(id, (d.raw && portedMaterial(d, streams)) || material(d)) }
    return this.mats.get(id);
  }
  setEnabled(on) { this.enabled = on; if (!on) { this.clear(); this.endDominion() } this.group.visible = on }
  get live() { return this.enabled && this.group.visible && (this.instances.length > 0 || !!this.dominionEye) }
  clear() { for (const i of this.instances) i.dispose(); this.instances = [] }
  // where a cue attaches: the named point under the track's object when one is named, else anywhere on the character
  target(cue) {
    const extras = this.extras[this.clip], within = node => {
      if (!node) return null;
      if (node.name === cue.at || node.name === THREE.PropertyBinding.sanitizeNodeName(cue.at)) return node;
      return byName(node, cue.at);
    };
    let t = null;
    if (cue.track && cue.track !== 'Caster' && cue.track !== 'Cam') {
      const scope = extras && [...extras.values()].find(o => o.name === cue.track) || this.findPoint(cue.track) || byName(this.model, cue.track);
      t = within(scope);
    }
    if (!t && extras) t = [...extras.values()].find(o => o.name === cue.at);
    return t || this.findPoint(cue.at) || byName(this.model, cue.at);
  }
  findPoint(name) { for (const o of this.points.values()) if (o.name === name) return o; return null }
  // move the timeline-driven points (dummies flying out, projectiles) to time t
  pose(t) {
    const m = this.def.motion?.[this.clip];
    for (const o of this.points.values()) { o.position.copy(o.userData.rest.p); o.quaternion.copy(o.userData.rest.r) }
    for (const [clip, map] of Object.entries(this.extras)) for (const o of map.values()) o.visible = clip === this.clip;
    if (!m) return;
    const f = Math.min(m.n - 1, Math.max(0, t * m.fps)), i = Math.floor(f), k = f - i, j = Math.min(m.n - 1, i + 1);
    for (const [key, tr] of Object.entries(m.tracks)) {
      const o = this.points.get(key) || this.extras[this.clip]?.get(key); if (!o) continue;
      if (tr.p) o.position.set(tr.p[i * 3] + (tr.p[j * 3] - tr.p[i * 3]) * k, tr.p[i * 3 + 1] + (tr.p[j * 3 + 1] - tr.p[i * 3 + 1]) * k, tr.p[i * 3 + 2] + (tr.p[j * 3 + 2] - tr.p[i * 3 + 2]) * k);
      if (tr.r) { _q.fromArray(tr.r, i * 4); o.quaternion.fromArray(tr.r, j * 4); o.quaternion.slerp(_q, 1 - k) }
    }
  }
  // the timeline an animation belongs to and where it starts in it (clips named unlike their timeline, or a timeline
  // that plays several clips: tools/build_vfx.py caster_clips)
  timeline(clip, t = 0) {
    const d = this.def, look = c => { const l = d.clips?.[c]; return l ? [l[0], t + l[1]] : d.cues?.[c] || d.cameras?.[c] ? [c, t] : null };
    let r = clip ? look(clip) : null;
    const m = clip?.match(/^CH\d{5}_\d{2}_/);
    for (const id of [d.id, d.base]) if (!r && id && m && m[0] !== id + '_') r = look(id + '_' + clip.slice(m[0].length));      // another costume's clip name
    return r || [clip, t];
  }
  // follow the animation: clip name and time (seconds); dt is the elapsed animation time this frame
  update(clip, t, dt, camera) {
    if (!this.enabled) return;
    [clip, t] = this.timeline(clip, t);
    for (const m of this.mats.values()) m.uniforms.uTime.value += dt;
    const cues = this.def.cues?.[clip] || [];
    const jumped = clip !== this.clip || t < this.last - 1e-4 || t - this.last > .25;
    if (jumped) { this.clear(); this.clip = clip }
    this.pose(t);
    this.model.updateWorldMatrix(true, true);
    const from = jumped ? -1 : this.last;
    for (const c of cues) {
      if (c.t > from && c.t <= t && t < c.t + c.d + .001) {
        const target = this.target(c); if (!target) continue;
        const inst = new Instance(c, this.def, this, target); this.instances.push(inst);
        // catching up (a seek, or a cue that started between frames): run it to the current time
        let late = t - c.t; inst.update(0);
        while (late > 1e-4) { const s = Math.min(1 / 30, late); inst.update(s); late -= s }
      }
    }
    for (const inst of this.instances) {
      if (!inst.ending && t >= inst.cue.t + inst.cue.d) { if (inst.cue.keep) inst.stop(); else { inst.stop(); for (const e of inst.emitters) e.parts.length = 0 } }
      inst.update(dt);
    }
    this.instances = this.instances.filter(i => { if (i.alive) return true; i.dispose(); return false });
    for (const inst of this.instances) inst.draw(camera);
    this.dominion(clip, t, dt, camera);
    this.last = t;
  }
  // The Dominion state (def.dominion, tools/build_vfx.py dominion_state). The battle code starts it where the
  // Dominion_Start timeline hands over: the eye loop on the head and the outer-glow aura (aura.js, by the Studio). It
  // lasts while the action does: it goes when the clip has played out (`ended`, set by the Studio) or another animation
  // starts. dominionWeight eases 0..1 over 0.4 s both ways.
  dominion(clip, t, dt, camera) {
    const dom = this.def.dominion;
    if (!dom) return;
    const at = dom.at?.[clip];
    this.dominionOn = at != null && t >= at && !this.ended;
    // the eye loop's systems play once (2 s); the battle keeps it going, so it starts again when it has played out
    if (this.dominionEye && (!this.dominionOn || !this.dominionEye.alive)) { this.dominionEye.dispose(); this.dominionEye = null }
    if (this.dominionOn && dom.eye && !this.dominionEye) {
      const target = this.target(dom.eye);
      if (target) { this.dominionEye = new Instance(dom.eye, this.def, this, target); this.dominionEye.update(0) }
    }
    // eased on the clock: at the clip's end the Studio stops (dt 0) and the aura still has to fade out
    const now = performance.now(), real = Math.min(.1, (now - (this.dominionClock || now)) / 1000); this.dominionClock = now;
    this.dominionWeight = Math.max(0, Math.min(1, (this.dominionWeight || 0) + (this.dominionOn ? 1 : -1) * real / .4));
    if (this.dominionEye) { this.dominionEye.update(dt); this.dominionEye.draw(camera) }
  }
  endDominion() { this.dominionEye?.dispose(); this.dominionEye = null; this.dominionOn = false; this.dominionWeight = 0 }
  dispose() { this.endDominion(); this.clear(); for (const m of this.mats.values()) m.dispose(); this.group.removeFromParent(); for (const o of this.points.values()) o.removeFromParent() }
}
