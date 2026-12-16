import * as THREE from 'three';
import {QUAD_VERT} from './stage-post.js?v=2';

/*
  The Dominion state's look in the Studio (three-composition.js), after the scene and around the effects pass.

  Aura: the battle's outer glow (URP pass OuterGlowFunctions). VFX_Common_Dominion_MC sets _outerGlowStrength 1 on the
  magician's materials; the toon shaders then write a mask (MRT 1), which the pass expands, blurs, and blends outside the
  body toward the group's colour: frame * (1 - g) + colour * g. Here the character is drawn flat white into a
  half-size mask, expanded and blurred at quarter size, and the part outside the mask laid over the frame. The colour
  is set by the battle code at run time; the Studio uses the magician's own eye-loop colour (build_vfx dominion_state).
  Spread: the game's volume ExpandTapScale 6 and BlurTapScale ~1.5-3.7 at its glow buffer size; matched by eye to a
  capture of the game (about 4% of the frame height around the body).

  Vignette: PPV_Common_Dominion_Loop (URP Vignette: colour 0.307 0.317 0.528 linear, centre 0.5 0.71, intensity 0.221,
  smoothness 1), URP's formula: frame * mix(colour, 1, pow(saturate(1 - |dist * intensity * 3|^2), smoothness * 5)).

  Both fade with the state's weight (0..1 over 0.4 s), never at once.
*/
const EXPAND = `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uStep;
void main() {
  float m = 0.0;
  for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) m = max(m, texture2D(tSrc, vUv + vec2(float(x), float(y)) * uStep).r);
  gl_FragColor = vec4(m, 0.0, 0.0, 1.0);
}`;
const BLUR = `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uStep;
void main() {
  float w[5]; w[0] = 0.2270270; w[1] = 0.1945946; w[2] = 0.1216216; w[3] = 0.0540541; w[4] = 0.0162162;
  float s = texture2D(tSrc, vUv).r * w[0];
  for (int i = 1; i < 5; i++) s += (texture2D(tSrc, vUv + uStep * float(i)).r + texture2D(tSrc, vUv - uStep * float(i)).r) * w[i];
  gl_FragColor = vec4(s, 0.0, 0.0, 1.0);
}`;
const GLOW = `varying vec2 vUv; uniform sampler2D tGlow, tMask; uniform vec3 uColor; uniform float uWeight;
void main() {
  float g = clamp(min(texture2D(tGlow, vUv).r * 1.6, 1.0) - texture2D(tMask, vUv).r, 0.0, 1.0);      // outside the body only
  gl_FragColor = vec4(uColor, g * 0.7 * uWeight);
}`;
const VIGNETTE = `varying vec2 vUv; uniform vec3 uColor; uniform vec2 uCenter; uniform float uIntensity, uSmooth, uWeight;
void main() {
  vec2 d = abs(vUv - uCenter) * uIntensity;
  float f = pow(clamp(1.0 - dot(d, d), 0.0, 1.0), uSmooth);
  gl_FragColor = vec4(mix(vec3(1.0), mix(uColor, vec3(1.0), f), uWeight), 1.0);
}`;
// sRGB of the volume's linear colour, since the frame here is sRGB
const srgb = v => v <= .0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - .055;
export const DOMINION_VIGNETTE = {color: [.3065, .3171, .5283].map(srgb), center: [.5, .71], intensity: .221 * 3, smoothness: 1 * 5};

export function createAura(renderer) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene(); scene.add(quad); quad.frustumCulled = false;
  const mat = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({vertexShader: QUAD_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra});
  const expand = mat(EXPAND, {tSrc: {value: null}, uStep: {value: new THREE.Vector2()}});
  const blur = mat(BLUR, {tSrc: {value: null}, uStep: {value: new THREE.Vector2()}});
  const glow = mat(GLOW, {tGlow: {value: null}, tMask: {value: null}, uColor: {value: new THREE.Color()}, uWeight: {value: 0}},
    {transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
     blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor});
  const vignette = mat(VIGNETTE, {uColor: {value: new THREE.Color()}, uCenter: {value: new THREE.Vector2()}, uIntensity: {value: 1}, uSmooth: {value: 1}, uWeight: {value: 0}},
    {transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.DstColorFactor, blendDst: THREE.ZeroFactor,
     blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor});
  const white = new THREE.MeshBasicMaterial({color: 0xffffff});
  const opts = {depthBuffer: true};
  let mask = null, a = null, b = null, width = 0, height = 0;
  function setSize(w, h) {
    if (w === width && h === height) return;
    width = w; height = h;
    for (const t of [mask, a, b]) t?.dispose();
    mask = new THREE.WebGLRenderTarget(Math.max(1, w >> 1), Math.max(1, h >> 1), opts);
    a = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), {depthBuffer: false});
    b = new THREE.WebGLRenderTarget(Math.max(1, w >> 2), Math.max(1, h >> 2), {depthBuffer: false});
  }
  const size = new THREE.Vector2(), clear = new THREE.Color();
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(scene, camera) };
  // world: the Studio's scene, already on the canvas. glows: [{root, color [r, g, b] linear, weight}]; hooks hide what
  // must not count as body (outline shells)
  function render(world, cam, glows, {before, after} = {}) {
    if (!glows.length) return;
    renderer.getDrawingBufferSize(size); setSize(size.x, size.y);
    const autoClear = renderer.autoClear, clearAlpha = renderer.getClearAlpha(), background = world.background;
    renderer.getClearColor(clear);
    // the glow's spread follows the frame height (quarter-size pixels at 1080 lines: expand 3, blur 2 x 9 taps)
    const k = Math.max(.15, a.height / 270);
    for (const gl of glows) {
      const shown = world.children.map(o => o.visible);
      world.children.forEach(o => { o.visible = o === gl.root });
      world.background = null; world.overrideMaterial = white; before?.();
      renderer.setRenderTarget(mask); renderer.setClearColor(0, 0); renderer.clear(); renderer.render(world, cam);
      after?.(); world.overrideMaterial = null; world.background = background;
      world.children.forEach((o, i) => { o.visible = shown[i] });
      expand.uniforms.tSrc.value = mask.texture; expand.uniforms.uStep.value.set(k / a.width, k / a.height); pass(expand, a);
      for (let i = 0; i < 2; i++) {
        blur.uniforms.tSrc.value = a.texture; blur.uniforms.uStep.value.set(2 * k / a.width, 0); pass(blur, b);
        blur.uniforms.tSrc.value = b.texture; blur.uniforms.uStep.value.set(0, 2 * k / a.height); pass(blur, a);
      }
      const u = glow.uniforms;
      u.tGlow.value = a.texture; u.tMask.value = mask.texture; u.uWeight.value = gl.weight;
      u.uColor.value.setRGB(...gl.color.map(srgb));
      renderer.autoClear = false; pass(glow, null); renderer.autoClear = autoClear;
    }
    renderer.setClearColor(clear, clearAlpha);
  }
  function drawVignette(weight, v = DOMINION_VIGNETTE) {
    if (!(weight > 0)) return;
    const u = vignette.uniforms, autoClear = renderer.autoClear;
    u.uColor.value.setRGB(...v.color); u.uCenter.value.set(...v.center); u.uIntensity.value = v.intensity; u.uSmooth.value = v.smoothness; u.uWeight.value = weight;
    renderer.autoClear = false; pass(vignette, null); renderer.autoClear = autoClear;
  }
  return {render, drawVignette, dispose() { for (const t of [mask, a, b]) t?.dispose(); white.dispose() }};
}
