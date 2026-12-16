import * as THREE from 'three';
import {QUAD_VERT, PREFILTER, BLUR, UPSAMPLE} from './stage-post.js?v=2';
import {FX_LAYER, effectGlobals} from './vfx.js?v=19';

/*
  The Studio's battle-effects pass. The game draws its effects into an HDR frame and blooms it (URP), so effect
  materials with _Mat_Intensity or HDR colours above 1 glow instead of clipping. Here, after the scene is drawn:
    1. the scene's depth (characters, stage) is laid into a half-float target, so effects stay behind what covers them;
    2. the effects (vfx.js, layer FX_LAYER) are drawn into it in linear light, keeping values above 1;
    3. bloom: the same prefilter / blur / scatter chain as the stages (stage-post.js), threshold and intensity from
       the battle stage's volume, or the values most battle stages use (threshold 0.9, intensity 1, scatter 0.9, clamp 10);
    4. the layer plus the bloom, encoded to sRGB, is laid over the frame premultiplied (one, one minus alpha).
*/
// the layer and its bloom are linear light (vfx.js decodes as the game's linear-space project does); the frame is sRGB
// Reduced flashes (the default; ?flash=full turns it off): the effects layer's mean brightness over the whole frame is
// measured each frame (AVERAGE, 16 x 9 samples into one pixel, eased over time), and the layer and its glow are scaled
// down so that large areas never go brighter than LIMIT. Small sparks keep their full brightness.
export const SAFE_FLASH = new URLSearchParams(location.search).get('flash') !== 'full';
const LIMIT = .12;
const AVERAGE = `varying vec2 vUv; uniform sampler2D tFx, tPrev; uniform float uEase;
void main() {
  float sum = 0.0;
  for (int y = 0; y < 9; y++) for (int x = 0; x < 16; x++) {
    vec4 f = texture2D(tFx, (vec2(float(x), float(y)) + 0.5) / vec2(16.0, 9.0));
    sum += dot(clamp(f.rgb, 0.0, 4.0), vec3(0.2126, 0.7152, 0.0722));
  }
  float now = sum / 144.0, before = texture2D(tPrev, vec2(0.5)).r;
  // brighter at once (no flash slips through), back down slowly
  gl_FragColor = vec4(now > before ? now : mix(before, now, uEase), 0.0, 0.0, 1.0);
}`;
const COMPOSITE = `varying vec2 vUv; uniform sampler2D tFx, tBloom, tAvg; uniform float uBloom, uSafe; uniform vec3 uTint;
float toSrgb(float v) { return v <= 0.0031308 ? v * 12.92 : 1.055 * pow(v, 1.0 / 2.4) - 0.055; }
void main() {
  vec4 f = texture2D(tFx, vUv);
  float k = uSafe > 0.5 ? min(1.0, ${LIMIT} / max(texture2D(tAvg, vec2(0.5)).r, 1e-4)) : 1.0;
  vec3 c = max(f.rgb, vec3(0.0)) * k;
  if (uBloom > 0.0) c += texture2D(tBloom, vUv).rgb * uBloom * uTint * k;
  c = clamp(c, 0.0, 1.0);
  gl_FragColor = vec4(toSrgb(c.r), toSrgb(c.g), toSrgb(c.b), clamp(f.a, 0.0, 1.0));
}`;
export const BATTLE_BLOOM = {threshold: .9, intensity: 1, scatter: .9, clamp: 10, softKnee: .5};

export function createFxPost(renderer) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene(); scene.add(quad); quad.frustumCulled = false;
  const mat = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({vertexShader: QUAD_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra});
  const prefilter = mat(PREFILTER, {tSrc: {value: null}, uTexel: {value: new THREE.Vector2()}, uThreshold: {value: 1}, uKnee: {value: .5}, uClamp: {value: 10}});
  const blur = mat(BLUR, {tSrc: {value: null}, uDir: {value: new THREE.Vector2()}});
  const upsample = mat(UPSAMPLE, {tHigh: {value: null}, tLow: {value: null}, uScatter: {value: .9}});
  const average = mat(AVERAGE, {tFx: {value: null}, tPrev: {value: null}, uEase: {value: .15}});
  const avg = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, {type: THREE.HalfFloatType, depthBuffer: false}));
  const composite = mat(COMPOSITE, {tFx: {value: null}, tBloom: {value: null}, tAvg: {value: null}, uBloom: {value: 0}, uSafe: {value: SAFE_FLASH ? 1 : 0}, uTint: {value: new THREE.Color(1, 1, 1)}},
    {transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
     blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor});
  const depthOnly = new THREE.MeshBasicMaterial({colorWrite: false});
  // the scene's depth as a texture, for effect shaders that read _CameraDepthTexture (the Dominion start rings)
  const sceneDepth = new THREE.WebGLRenderTarget(1, 1, {depthTexture: new THREE.DepthTexture(1, 1), depthBuffer: true});
  const opts = {type: THREE.HalfFloatType, depthBuffer: false};
  const LEVELS = 6;
  let fx = null, mips = [], width = 0, height = 0;
  function setSize(w, h) {
    if (w === width && h === height) return;
    width = w; height = h;
    fx?.dispose(); for (const m of mips) { m.a.dispose(); m.b.dispose() }
    fx = new THREE.WebGLRenderTarget(w, h, {type: THREE.HalfFloatType, samples: 4});
    mips = [];
    let mw = Math.max(1, w >> 1), mh = Math.max(1, h >> 1);
    for (let i = 0; i < LEVELS && mw > 2 && mh > 2; i++, mw = Math.max(1, mw >> 1), mh = Math.max(1, mh >> 1))
      mips.push({a: new THREE.WebGLRenderTarget(mw, mh, opts), b: new THREE.WebGLRenderTarget(mw, mh, opts), w: mw, h: mh});
  }
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(scene, camera) };
  const size = new THREE.Vector2(), clear = new THREE.Color();
  // world: the Studio's scene, already drawn to the canvas without the effects layer; hooks hide what must not lay depth
  function render(world, cam, bloom = BATTLE_BLOOM, {beforeDepth, afterDepth} = {}) {
    renderer.getDrawingBufferSize(size);
    setSize(size.x, size.y);
    const autoClear = renderer.autoClear, clearAlpha = renderer.getClearAlpha(), background = world.background, layers = cam.layers.mask;
    renderer.getClearColor(clear);
    world.background = null;
    // Unity's camera globals for the translated effect shaders (WebGL depth: 0 at near, 1 at far, not reversed)
    if (sceneDepth.width !== width || sceneDepth.height !== height) sceneDepth.setSize(width, height);
    const n = cam.near, f = cam.far;
    effectGlobals.uScreen.value.set(width, height, 1 + 1 / width, 1 + 1 / height);
    effectGlobals.uProj.value.set(1, n, f, 1 / f);
    effectGlobals.uZBuffer.value.set(1 - f / n, f / n, (1 - f / n) / f, (f / n) / f);
    renderer.setRenderTarget(sceneDepth); renderer.setClearColor(0, 0); renderer.clear();
    beforeDepth?.(); world.overrideMaterial = depthOnly; renderer.render(world, cam); world.overrideMaterial = null; afterDepth?.();
    effectGlobals.uCameraDepth.value = sceneDepth.depthTexture;
    renderer.setRenderTarget(fx); renderer.setClearColor(0, 0); renderer.clear();
    renderer.autoClear = false;
    beforeDepth?.(); world.overrideMaterial = depthOnly; renderer.render(world, cam); world.overrideMaterial = null; afterDepth?.();
    cam.layers.set(FX_LAYER); renderer.render(world, cam); cam.layers.mask = layers;
    renderer.autoClear = autoClear; world.background = background;
    const on = !!(bloom && (bloom.intensity ?? 0) > 0 && mips.length);
    if (on) {
      const p = prefilter.uniforms;
      p.tSrc.value = fx.texture; p.uTexel.value.set(1 / width, 1 / height);
      p.uThreshold.value = bloom.threshold ?? .9; p.uKnee.value = bloom.softKnee ?? .5; p.uClamp.value = bloom.clamp ?? 10;
      pass(prefilter, mips[0].a);
      for (let i = 0; i < mips.length; i++) {
        const m = mips[i];
        if (i) { blur.uniforms.tSrc.value = mips[i - 1].a.texture; blur.uniforms.uDir.value.set(0, 0); pass(blur, m.a) }
        blur.uniforms.tSrc.value = m.a.texture; blur.uniforms.uDir.value.set(1 / m.w, 0); pass(blur, m.b);
        blur.uniforms.tSrc.value = m.b.texture; blur.uniforms.uDir.value.set(0, 1 / m.h); pass(blur, m.a);
      }
      upsample.uniforms.uScatter.value = bloom.scatter ?? .9;
      for (let i = mips.length - 2; i >= 0; i--) {
        upsample.uniforms.tHigh.value = mips[i].a.texture; upsample.uniforms.tLow.value = mips[i + 1].a.texture; pass(upsample, mips[i].b);
        [mips[i].a, mips[i].b] = [mips[i].b, mips[i].a];
      }
    }
    if (SAFE_FLASH) {
      average.uniforms.tFx.value = fx.texture; average.uniforms.tPrev.value = avg[0].texture;
      pass(average, avg[1]); avg.reverse();
    }
    const u = composite.uniforms;
    u.tAvg.value = avg[0].texture;
    u.tFx.value = fx.texture; u.tBloom.value = on ? mips[0].a.texture : null; u.uBloom.value = on ? bloom.intensity : 0;
    u.uTint.value.setRGB(...(bloom?.tint || [1, 1, 1]).slice(0, 3));
    renderer.autoClear = false; pass(composite, null); renderer.autoClear = autoClear;
    renderer.setClearColor(clear, clearAlpha);
  }
  return {render, dispose() { sceneDepth.dispose(); fx?.dispose(); avg.forEach(t => t.dispose()); for (const m of mips) { m.a.dispose(); m.b.dispose() } }};
}
