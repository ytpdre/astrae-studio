// Story screen effects: the game's ScenarioBGEffect prefabs (tools/build_story_fx.py -> ui/story/fx.json), played with
// the Studio's particle engine (viewer/vfx.js) in the scenario's UI space: 3120 x 1755 units around the screen centre,
// under NGUI's root scale (2 / 1755 world units per UI unit at 16:9, so shaders that work in world units, such as the
// explosion's screen areas, see the game's numbers), seen through an orthographic camera from behind (Unity's UI camera
// looks along +Z; the data is mirrored on X).
// The game's UIEffect sorts each part into a render group; here each group is a canvas at that depth in the player:
//   back   BackgroundFront, CharacterBehind   over the background, under the portraits
//   mid    CharacterFront                      over the portraits, under the dialogue
//   top    FrontMost                           over the scene and its cut-ins, under the dialogue box
// Parts blend in linear light into a high-range buffer and are composited in sRGB, through the same reduced-flash
// limiter as the Studio (on unless ?flash=full): the layer's mean brightness is kept at or under LIMIT.
import * as THREE from 'three';
import {Instance, setAssetBase, effectMaterial, loadPorts, effectGlobals} from '../viewer/vfx.js?v=19';

setAssetBase('viewer/assets/vfx/');
const SAFE_FLASH = new URLSearchParams(location.search).get('flash') !== 'full';
const LIMIT = .12, W = 3120, H = 1755;
const GROUP = {none: 'back', bgfront: 'back', charbehind: 'back', charfront: 'mid', front: 'top'};
let data = null, loading = null;
export const load = () => loading ||= Promise.all([fetch('ui/story/fx.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null), loadPorts()]).then(([d]) => (data = d));

const QUAD = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const AVERAGE = `varying vec2 vUv; uniform sampler2D tFx, tPrev; uniform float uEase;
void main() {
  float sum = 0.0;
  for (int y = 0; y < 9; y++) for (int x = 0; x < 16; x++) {
    vec4 f = texture2D(tFx, (vec2(float(x), float(y)) + 0.5) / vec2(16.0, 9.0));
    sum += dot(clamp(f.rgb, 0.0, 4.0), vec3(0.2126, 0.7152, 0.0722));
  }
  float now = sum / 144.0, before = texture2D(tPrev, vec2(0.5)).r;
  gl_FragColor = vec4(now > before ? now : mix(before, now, uEase), 0.0, 0.0, 1.0);
}`;
// linear, premultiplied -> sRGB, premultiplied (additive light has no coverage and is encoded as it is)
const COMPOSITE = `varying vec2 vUv; uniform sampler2D tFx, tAvg; uniform float uSafe;
vec3 enc(vec3 c) { c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
void main() {
  vec4 f = max(texture2D(tFx, vUv), 0.0);
  float k = uSafe > 0.5 ? min(1.0, ${LIMIT} / max(texture2D(tAvg, vec2(0.5)).r, 1e-4)) : 1.0;
  f *= k;
  float a = clamp(f.a, 0.0, 1.0);
  vec3 c = a > 0.002 ? enc(f.rgb / a) * a : enc(f.rgb);
  gl_FragColor = vec4(c, a);
}`;

class Layer {
  constructor(canvas, multiply = false) {
    this.canvas = canvas; this.multiply = multiply;
    this.renderer = new THREE.WebGLRenderer({canvas, alpha: true, premultipliedAlpha: true, antialias: false});
    this.renderer.setClearColor(multiply ? 0xffffff : 0x000000, multiply ? 1 : 0);
    this.renderer.autoClear = false;
    this.scene = new THREE.Scene();
    if (multiply) return;
    this.target = new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, depthBuffer: false});
    const mat = (frag, u) => new THREE.ShaderMaterial({uniforms: u, vertexShader: QUAD, fragmentShader: frag, depthTest: false, depthWrite: false});
    this.average = mat(AVERAGE, {tFx: {value: null}, tPrev: {value: null}, uEase: {value: .15}});
    this.composite = mat(COMPOSITE, {tFx: {value: null}, tAvg: {value: null}, uSafe: {value: SAFE_FLASH ? 1 : 0}});
    this.composite.blending = THREE.NoBlending;
    this.avg = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, {type: THREE.HalfFloatType, depthBuffer: false}));
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false;
    this.quadScene = new THREE.Scene(); this.quadScene.add(this.quad); this.quadCam = new THREE.Camera();
  }
  size() {
    const dpr = Math.min(devicePixelRatio || 1, 2), w = Math.round(this.canvas.clientWidth * dpr), h = Math.round(this.canvas.clientHeight * dpr);
    if (!w || !h) return false;
    if (this.canvas.width !== w || this.canvas.height !== h) { this.renderer.setSize(w, h, false); this.target?.setSize(w, h) }
    return true;
  }
  render(camera) {
    const r = this.renderer;
    if (!this.size()) return;
    const empty = !this.scene.children.some(m => m.visible && m.geometry?.drawRange.count);
    if (empty) { if (!this.blank) { r.setRenderTarget(null); r.clear(); this.blank = true } return }
    this.blank = false;
    if (this.multiply) { r.setRenderTarget(null); r.clear(); r.render(this.scene, camera); return }
    r.setRenderTarget(this.target); r.clear(); r.render(this.scene, camera);
    if (SAFE_FLASH) {
      this.average.uniforms.tFx.value = this.target.texture; this.average.uniforms.tPrev.value = this.avg[0].texture;
      this.quad.material = this.average; r.setRenderTarget(this.avg[1]); r.render(this.quadScene, this.quadCam); this.avg.reverse();
    }
    this.composite.uniforms.tFx.value = this.target.texture; this.composite.uniforms.tAvg.value = this.avg[0].texture;
    this.quad.material = this.composite; r.setRenderTarget(null); r.clear(); r.render(this.quadScene, this.quadCam);
  }
  dispose() { this.renderer.dispose(); this.target?.dispose(); this.avg?.forEach(t => t.dispose()) }
}

// One player's effects: canvases for the hosts, the effects running now and their post-processing.
export function createStoryFx({back, mid, top, multiply}) {
  const layers = {back: new Layer(back), mid: new Layer(mid), top: new Layer(top), mul: new Layer(multiply, true)};
  const K = 2 / H;                                       // UIRoot scale: the screen is 2 units tall
  const camera = new THREE.OrthographicCamera(-W / 2 * K, W / 2 * K, 1, -1, -100, 100);
  camera.position.set(0, 0, -50); camera.up.set(0, 1, 0); camera.lookAt(0, 0, 0); camera.layers.enableAll(); camera.updateMatrixWorld();
  const anchor = new THREE.Object3D(); anchor.scale.setScalar(K); anchor.updateMatrixWorld();
  const mats = new Map(), running = new Map(), chars = new Set();
  let seed = 1;
  const owner = {
    get def() { return data },
    group: new THREE.Group(), model: anchor, mats,
    material(id, streams) {
      const key = id + '|' + (streams || []).join(',');
      if (!mats.has(key)) mats.set(key, effectMaterial(data.mats[id] || {}, streams));
      return mats.get(key);
    },
  };

  function start(name, table = 'bg', at = anchor) {
    const d = data, e = d?.[table][name];
    if (!e?.fx || !d.fx[e.fx]) return null;
    const inst = new Instance({fx: e.fx, seed: seed++}, d, owner, at);
    // each particle system to its render group's canvas; multiplying parts to the multiply canvas
    let k = 0;
    d.fx[e.fx].forEach((n, i) => {
      if (!n.ps) return;
      const em = inst.emitters[k++]; if (!em) return;
      const layer = em.mat.userData.mainPass ? layers.mul : layers[GROUP[e.depth?.[i]] || 'top'];
      layer.scene.add(em.mesh);
    });
    inst.update(0);
    return inst;
  }

  return {
    // the effects a script row names: the same name on the next row keeps running, others stop
    set(names) {
      const want = new Set(names.filter(n => data?.bg[n]?.fx));
      for (const [n, inst] of running) if (!want.has(n)) { inst.stop(); running.delete(n); dying.add(inst) }
      for (const n of want) if (!running.has(n)) { const i = start(n); if (i) running.set(n, i) }
    },
    clear() { for (const i of [...running.values(), ...dying, ...chars]) i.dispose(); running.clear(); dying.clear(); chars.clear() },
    // a character's prefab effect (ScenarioCharacterEffect PREFAB rows): on its own anchor, which place() keeps on the
    // character's STI position node (UI units, the holder's scale)
    charEffect(name) {
      const at = new THREE.Object3D(); at.scale.setScalar(K); at.updateMatrixWorld();
      const inst = start(name, 'char', at); if (!inst) return null;
      inst.anchor = at; chars.add(inst); return inst;
    },
    place(inst, x, y, scale) { inst.anchor.position.set(-x * K, y * K, 0); inst.anchor.scale.setScalar(scale * K) },
    stop(inst) { if (!inst) return; inst.stop(); chars.delete(inst); dying.add(inst) },
    get active() { return running.size > 0 || dying.size > 0 || chars.size > 0 },
    get running() { return running },
    frame(dt) {
      for (const m of mats.values()) m.uniforms.uTime.value += dt;
      for (const i of [...running.values(), ...dying, ...chars]) { i.update(dt); i.draw(camera) }
      for (const i of chars) if (!i.alive) { i.dispose(); chars.delete(i) }
      for (const i of dying) if (!i.alive) { i.dispose(); dying.delete(i) }
      // Unity's screen and projection globals for the translated shaders (the drawing buffer's size, an orthographic camera)
      const c = layers.top.canvas, w = c.width || 1, h = c.height || 1;
      effectGlobals.uScreen.value.set(w, h, 1 + 1 / w, 1 + 1 / h);
      effectGlobals.uProj.value.set(1, camera.near, camera.far, 1 / camera.far);
      effectGlobals.uOrtho.value.set(camera.right, camera.top, 0, 1);
      for (const l of Object.values(layers)) l.render(camera);
    },
    dispose() { this.clear(); for (const l of Object.values(layers)) l.dispose(); for (const m of mats.values()) m.dispose() },
    owner,
  };
}
const dying = new Set();

// Post-processing rows (URP volumes) as CSS on the scene: colour adjustments as filters, the vignette as a multiply
// overlay drawn with URP's formula (dist = |uv - centre| * intensity * 3, x scaled by the aspect when rounded,
// factor = (1 - dist.dist)^(smoothness * 5), colour lerps from the vignette colour to 1), in linear light.
export function volumeStyle(names) {
  const d = data; if (!d) return null;
  let sat = 1, contrast = 1, exposure = 0, vig = null;
  for (const n of names) {
    const v = d.bg[n]?.volume; if (!v) continue;
    const w = v.weight ?? 1, ca = v.ColorAdjustments;
    if (ca) {
      if (ca.saturation != null) sat *= 1 + w * ca.saturation / 100;
      if (ca.contrast != null) contrast *= 1 + w * ca.contrast / 100;
      if (ca.postExposure != null) exposure += w * ca.postExposure;
    }
    if (v.Vignette && w > 0) vig = v.Vignette;
  }
  const filter = [sat !== 1 && `saturate(${Math.max(0, sat).toFixed(3)})`, contrast !== 1 && `contrast(${contrast.toFixed(3)})`,
    exposure && `brightness(${Math.pow(2, exposure / 2.2).toFixed(3)})`].filter(Boolean).join(' ');
  return {filter, vignette: vig ? vignette(vig) : null};
}
const vigCache = new Map();
function vignette(v) {
  const key = JSON.stringify(v);
  if (vigCache.has(key)) return vigCache.get(key);
  const w = 320, h = 180, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d'), img = g.createImageData(w, h), col = v.color || [0, 0, 0, 1], cen = v.center || [.5, .5];
  const inten = (v.intensity ?? 0) * 3, smooth = Math.max(.01, (v.smoothness ?? .2) * 5), round = v.rounded ? W / H : 1;
  const lin = x => x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4), enc = x => x <= .0031308 ? x * 12.92 : 1.055 * Math.pow(x, 1 / 2.4) - .055;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let dx = Math.abs((x + .5) / w - cen[0]) * inten, dy = Math.abs((y + .5) / h - cen[1]) * inten;
    dx *= round;
    const f = Math.pow(Math.max(0, Math.min(1, 1 - (dx * dx + dy * dy))), smooth), i = (y * w + x) * 4;
    // the multiply factor in linear light, as an sRGB multiply (power law: enc(a * b) ~ enc(a) * enc(b))
    for (let k = 0; k < 3; k++) img.data[i + k] = Math.round(255 * enc(col[k] + (1 - col[k]) * f));
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  const url = c.toDataURL(); vigCache.set(key, url); return url;
}
