import * as THREE from 'three';

/*
  The scene's post-processing volume (URP), applied as the game does after drawing the scene
  (values from the scene's PPV_* volume profile, recorded by tools/build_stages.py):
    bloom   prefilter with threshold and soft knee (clamped), a mip chain blurred at each level,
            folded back up with lerp(high, low, scatter); added to the scene times intensity
    colour  post exposure (2^EV), then the vignette (centre, intensity × 3, smoothness × 5, as URP passes them)
  Film grain and chromatic aberration are left out (small, and only noise in a still image).
*/
const QUAD_VERT = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const PREFILTER = `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold, uKnee, uClamp;
void main() {
  vec3 c = vec3(0.0);   // a 4-tap box while halving, like URP's prefilter
  c += texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb; c += texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb;
  c += texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb; c += texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb;
  c = min(c * 0.25, vec3(uClamp));
  float br = max(c.r, max(c.g, c.b));
  float knee = uThreshold * uKnee + 1e-5;
  float soft = clamp(br - uThreshold + knee, 0.0, 2.0 * knee); soft = soft * soft / (4.0 * knee + 1e-5);
  gl_FragColor = vec4(c * max(soft, br - uThreshold) / max(br, 1e-5), 1.0);
}`;
const BLUR = `varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uDir;
void main() {   // 9-tap gaussian, as URP's bloom blur
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
  c += (texture2D(tSrc, vUv + uDir * 1.3846153846).rgb + texture2D(tSrc, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture2D(tSrc, vUv + uDir * 3.2307692308).rgb + texture2D(tSrc, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;
const UPSAMPLE = `varying vec2 vUv; uniform sampler2D tHigh, tLow; uniform float uScatter;
void main() { gl_FragColor = vec4(mix(texture2D(tHigh, vUv).rgb, texture2D(tLow, vUv).rgb, uScatter), 1.0); }`;
const COMPOSITE = `varying vec2 vUv; uniform sampler2D tScene, tBloom; uniform float uBloom, uExposure, uVigOn, uVigIntensity, uVigSmooth, uAspect; uniform vec2 uVigCenter; uniform vec3 uVigColor, uBloomTint;
void main() {
  vec4 s = texture2D(tScene, vUv);
  vec3 c = s.rgb;
  if (uBloom > 0.0) c += texture2D(tBloom, vUv).rgb * uBloom * uBloomTint;
  c *= uExposure;
  if (uVigOn > 0.5) {
    vec2 d = abs(vUv - uVigCenter) * uVigIntensity; d.x *= uAspect;
    float f = pow(clamp(1.0 - dot(d, d), 0.0, 1.0), uVigSmooth);
    c *= mix(uVigColor, vec3(1.0), f);
  }
  gl_FragColor = linearToOutputTexel(vec4(c, s.a));
}`;

export function createPost(renderer) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  const scene = new THREE.Scene(); scene.add(quad); quad.frustumCulled = false;
  const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({vertexShader: QUAD_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false});
  const prefilter = mat(PREFILTER, {tSrc: {value: null}, uTexel: {value: new THREE.Vector2()}, uThreshold: {value: 1}, uKnee: {value: .5}, uClamp: {value: 65000}});
  const blur = mat(BLUR, {tSrc: {value: null}, uDir: {value: new THREE.Vector2()}});
  const upsample = mat(UPSAMPLE, {tHigh: {value: null}, tLow: {value: null}, uScatter: {value: .7}});
  const composite = mat(COMPOSITE, {tScene: {value: null}, tBloom: {value: null}, uBloom: {value: 0}, uBloomTint: {value: new THREE.Color(1, 1, 1)}, uExposure: {value: 1},
    uVigOn: {value: 0}, uVigIntensity: {value: 0}, uVigSmooth: {value: 1}, uVigCenter: {value: new THREE.Vector2(.5, .5)}, uVigColor: {value: new THREE.Color(0, 0, 0)}, uAspect: {value: 1}});
  const opts = {type: THREE.HalfFloatType, depthBuffer: false};
  const LEVELS = 6;
  let main = null, mips = [], width = 0, height = 0;
  function setSize(w, h) {
    if (w === width && h === height) return;
    width = w; height = h;
    main?.dispose(); for (const m of mips) { m.a.dispose(); m.b.dispose() }
    main = new THREE.WebGLRenderTarget(w, h, {type: THREE.HalfFloatType, samples: 4});
    mips = [];
    let mw = Math.max(1, w >> 1), mh = Math.max(1, h >> 1);
    for (let i = 0; i < LEVELS && mw > 2 && mh > 2; i++, mw = Math.max(1, mw >> 1), mh = Math.max(1, mh >> 1))
      mips.push({a: new THREE.WebGLRenderTarget(mw, mh, opts), b: new THREE.WebGLRenderTarget(mw, mh, opts), w: mw, h: mh});
  }
  const pass = (material, target) => { quad.material = material; renderer.setRenderTarget(target); renderer.render(scene, camera) };
  const size = new THREE.Vector2();
  function render(world, cam, post = {}) {
    renderer.getDrawingBufferSize(size);
    setSize(size.x, size.y);
    renderer.setRenderTarget(main); renderer.render(world, cam);
    const b = post.FinalBloomVolumeComponent || post.Bloom;
    const bloomOn = !!(b && (b.intensity ?? 0) > 0 && mips.length);
    if (bloomOn) {
      const p = prefilter.uniforms;
      p.tSrc.value = main.texture; p.uTexel.value.set(1 / width, 1 / height);
      p.uThreshold.value = b.threshold ?? .9; p.uKnee.value = b.softKnee ?? .5; p.uClamp.value = b.clamp ?? 65000;
      pass(prefilter, mips[0].a);
      for (let i = 0; i < mips.length; i++) {
        const m = mips[i];
        if (i) { blur.uniforms.tSrc.value = mips[i - 1].a.texture; blur.uniforms.uDir.value.set(0, 0); pass(blur, m.a) }   // halve
        blur.uniforms.tSrc.value = m.a.texture; blur.uniforms.uDir.value.set(1 / m.w, 0); pass(blur, m.b);
        blur.uniforms.tSrc.value = m.b.texture; blur.uniforms.uDir.value.set(0, 1 / m.h); pass(blur, m.a);
      }
      upsample.uniforms.uScatter.value = b.scatter ?? .7;
      for (let i = mips.length - 2; i >= 0; i--) {   // fold each lower level back into the one above
        upsample.uniforms.tHigh.value = mips[i].a.texture; upsample.uniforms.tLow.value = mips[i + 1].a.texture; pass(upsample, mips[i].b);
        [mips[i].a, mips[i].b] = [mips[i].b, mips[i].a];
      }
    }
    const u = composite.uniforms, v = post.Vignette, ca = post.ColorAdjustments || {};
    u.tScene.value = main.texture; u.tBloom.value = bloomOn ? mips[0].a.texture : null; u.uBloom.value = bloomOn ? b.intensity : 0;
    u.uBloomTint.value.setRGB(...(b?.tint || [1, 1, 1]).slice(0, 3));
    u.uExposure.value = Math.pow(2, ca.postExposure || 0);
    u.uVigOn.value = v && v.intensity ? 1 : 0;
    if (v) { u.uVigIntensity.value = v.intensity * 3; u.uVigSmooth.value = Math.max((v.smoothness ?? .2) * 5, 1e-3); u.uVigCenter.value.set(...(v.center || [.5, .5])); u.uVigColor.value.setRGB(...(v.color || [0, 0, 0]).slice(0, 3), THREE.SRGBColorSpace) }
    u.uAspect.value = width / Math.max(height, 1);
    pass(composite, null);
  }
  return {render, setSize, dispose() { main?.dispose(); for (const m of mips) { m.a.dispose(); m.b.dispose() } }};
}
// shared with the Studio's effects pass (fx-post.js)
export {QUAD_VERT, PREFILTER, BLUR, UPSAMPLE};
