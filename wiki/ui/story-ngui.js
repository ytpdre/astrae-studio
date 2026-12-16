// The game's story UI prefabs (NGUI), drawn in the DOM from ui/story/present.json (tools/build_story_present.py),
// with their legacy animation clips. The story player (ui/story.js) uses it for everything the game builds from
// prefabs: title cards, introductions, emoji, the phone, cut-in windows and transitions.
//
// Model, as NGUI draws it: every panel is a stacking layer ordered by its depth; every widget inside it is ordered by
// its own depth. Positions are NGUI units (the screen is 3120 x 1755 at 16:9, y up, origin at the centre); an instance
// is a 3120 x 1755 box scaled to the stage. Alpha multiplies down the UIRect chain (panels and widgets). Anchors are
// resolved against their target's rectangle (a widget, a panel's clip area, or the screen). Clipping panels and
// stencil meshes clip the widgets under them (a polygon per element, so blurred backdrops still see the scene).
'use strict';
(() => {
  const SW = 3120, SH = 1755;
  const PIV = [[0, 1], [.5, 1], [1, 1], [0, .5], [.5, .5], [1, .5], [0, 0], [.5, 0], [1, 0]];
  let data = null, pending = null, opts = {fileOf: () => null, sprite: n => 'ui/sprites/' + n + '.png', href: u => u};
  const load = () => data ? Promise.resolve(data) : (pending ||= fetch(opts.href('ui/story/present.json'), {cache: 'no-cache'}).then(r => r.json()).then(j => (data = j)));

  /* ---------- curves (Unity: cubic Hermite per key pair; a non-finite slope holds the value) ---------- */
  function curve(k, t) {
    if (!k.length) return 0;
    if (t <= k[0][0]) return k[0][1];
    const last = k[k.length - 1];
    if (t >= last[0]) return last[1];
    let i = 0; while (i < k.length - 2 && k[i + 1][0] <= t) i++;
    const [t0, v0, , o0] = k[i], [t1, v1, i1] = k[i + 1];
    if (o0 == null || i1 == null) return v0;
    const dt = t1 - t0, s = (t - t0) / dt, s2 = s * s, s3 = s2 * s;
    return (2 * s3 - 3 * s2 + 1) * v0 + (s3 - 2 * s2 + s) * o0 * dt + (-2 * s3 + 3 * s2) * v1 + (s3 - s2) * i1 * dt;
  }

  /* ---------- 2D affine matrices [a, b, c, d, e, f]: x' = a x + c y + e, y' = b x + d y + f ---------- */
  const mul = (m, n) => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
  const apply = (m, x, y) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
  const inv = m => { const det = m[0] * m[3] - m[1] * m[2] || 1e-9; return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det] };
  const local = n => { const r = n.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r); return [c * n.scale[0], s * n.scale[0], -s * n.scale[1], c * n.scale[1], n.pos[0], n.pos[1]] };
  // NGUI root (y up, centre origin) -> the instance box (CSS pixels = units, y down, top-left origin)
  const SCREEN = [1, 0, 0, -1, SW / 2, SH / 2];

  // A sprite multiplied by a colour (NGUI's tint), as an object URL, cached per sprite and colour.
  const tints = new Map();
  const tinted = (url, rgb) => {
    const key = url + rgb.join(',');
    if (!tints.has(key)) tints.set(key, new Promise(res => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        g.globalCompositeOperation = 'multiply'; g.fillStyle = `rgb(${rgb.join(',')})`; g.fillRect(0, 0, c.width, c.height);
        g.globalCompositeOperation = 'destination-in'; g.drawImage(img, 0, 0);
        c.toBlob(b => res(b ? URL.createObjectURL(b) : url));      // a blob: URL (border-image ignores data: URLs here)
      };
      img.onerror = () => res(url); img.src = url;
    }));
    return tints.get(key);
  };
  const hex = c => { if (!c) return [255, 255, 255, 1]; const v = c.slice(1); return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16), v.length > 6 ? parseInt(v.slice(6, 8), 16) / 255 : 1] };
  const css = (rgb) => `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;

  class Node {
    constructor(def, parent, inst, tpl = null) {
      this.def = def; this.name = def.n; this.parent = parent; this.inst = inst;
      this.pos = [...(def.p || [0, 0])]; this.scale = [...(def.s || [1, 1])]; this.rot = def.r || 0;
      this.active = !def.off;
      this.tpl = tpl;                                 // the prefab path this subtree was cloned from (clones only)
      if (def.w) {
        const c = hex(def.w.c);
        this.w = {...def.w, sz: [...def.w.sz], rgb: c.slice(0, 3), alpha: c[3], alphaAnim: 1, text: def.w.t === 'lbl' ? def.w.tx || '' : null, html: false, url: null};
      }
      if (def.pn) this.panel = {...def.pn};
      this.blur = (def.x || []).find(x => x.cls === 'UIBlurCommand') ? {intensity: (def.x.find(x => x.cls === 'UIBlurCommand').f || {})._blurIntensity ?? 1} : null;
      this.kids = (def.k || []).map(k => new Node(k, this, inst));      // only a clone's root carries its template path
    }
    path() { const p = []; for (let n = this; n.parent; n = n.parent) p.unshift(n.name); return p.join('/') }
    find(path) {
      if (!path) return this;
      let n = this;
      for (const part of path.split('/')) { n = n.kids.find(k => k.name === part); if (!n) return null }
      return n;
    }
    get shown() { for (let n = this; n; n = n.parent) if (!n.active) return false; return true }
    each(fn) { fn(this); for (const k of this.kids) k.each(fn) }
  }

  class Instance {
    constructor(name, root) {
      this.name = name;
      this.el = document.createElement('div'); this.el.className = 'ngui'; this.el.dataset.prefab = name;
      Object.assign(this.el.style, {position: 'absolute', left: 0, top: 0, width: SW + 'px', height: SH + 'px', transformOrigin: '0 0', pointerEvents: 'none'});
      this.root = new Node(data.prefabs[name], null, this);
      if (root) Object.assign(this.root, root);
      this.playing = new Set(); this.mounts = [];
      this.build();
      this.autoplay(this.root);
      this.update(true);
    }
    // --- structure ---
    find(path) { return this.root.find(path) }
    resolve(from, path) {
      // anchor targets inside a cloned subtree point at the clone's own nodes
      for (let n = from; n; n = n.parent) if (n.tpl != null && (path === n.tpl || path.startsWith(n.tpl + '/'))) return n.find(path.slice(n.tpl.length + 1));
      return path == null ? null : this.find(path);
    }
    clone(tplPath, parentPath = null) {
      const tpl = this.find(tplPath), parent = parentPath == null ? tpl.parent : typeof parentPath === 'string' ? this.find(parentPath) : parentPath;
      const n = new Node(tpl.def, parent, this, tplPath);
      n.tpl = tplPath; n.active = true; parent.kids.push(n);
      this.build(n); this.autoplay(n); this.update(true);
      return n;
    }
    // show one branch of a prefab: every node beside the path to it is switched off
    only(path) {
      let n = this.root;
      for (const part of path.split('/')) {
        for (const k of n.kids) if (k.name !== part) k.active = false;
        n = n.kids.find(k => k.name === part); if (!n) break;
        n.active = true;
      }
      this.update(true);
    }
    // keep the newest rows of a scrolling table in view (UIScrollView restricted to its panel)
    scrollEnd(panelPath, tablePath) {
      const s = this.find(panelPath), t = this.find(tablePath); if (!s?.panel?.cr || !t) return;
      this.update(true);
      const b = this.bounds(t), [, cy, , h] = s.panel.cr, bottom = cy - h / 2, contentBottom = t.pos[1] + b[1];
      if (contentBottom < bottom) { t.pos[1] += bottom - contentBottom; this.update(true) }
    }
    remove(n) { n.each(x => { x.el?.remove(); x.box?.remove() }); n.parent.kids = n.parent.kids.filter(k => k !== n); this.update(true) }
    // --- elements ---
    build(start = this.root) {
      if (!this.rootBox) { this.rootBox = document.createElement('div'); Object.assign(this.rootBox.style, {position: 'absolute', inset: 0}); this.el.prepend(this.rootBox) }
      start.each(n => {
        if (n.panel && !n.box) {
          n.box = document.createElement('div'); n.box.className = 'ngui-panel'; n.box.dataset.node = n.name;
          Object.assign(n.box.style, {position: 'absolute', inset: 0});
          this.el.append(n.box);
        }
        if (n.w && !n.el && !(n.w.t === 'wid' && !n.w.cls) && n.w.cls !== 'UIStencilWriteMesh' && n.w.cls !== 'UIStencilWriteTexture') this.make(n);
      });
    }
    make(n) {
      const w = n.w, e = document.createElement(w.t === 'lbl' ? 'div' : 'i');
      e.className = 'ngui-' + w.t; e.dataset.node = n.name;
      Object.assign(e.style, {position: 'absolute', left: 0, top: 0, transformOrigin: '0 0', display: 'block'});
      if (w.t === 'lbl') {
        const al = w.al || 0, pv = PIV[w.pv];
        const h = al === 1 ? 'left' : al === 2 ? 'center' : al === 3 ? 'right' : al === 4 ? 'justify' : pv[0] === 0 ? 'left' : pv[0] === 1 ? 'right' : 'center';
        Object.assign(e.style, {fontSize: w.fs + 'px', lineHeight: (w.fs + (w.sp?.[1] || 0)) + 'px', letterSpacing: (w.sp?.[0] || 0) + 'px', color: css(w.rgb), textAlign: h,
          whiteSpace: w.ov === 2 ? 'pre' : 'pre-wrap', overflowWrap: 'anywhere', display: 'flex', flexDirection: 'column',
          justifyContent: pv[1] === 1 ? 'flex-start' : pv[1] === 0 ? 'flex-end' : 'center'});
        if (w.ef) {
          const [type, c, dx, dy] = w.ef, col = hex(c), shade = `rgba(${col[0]},${col[1]},${col[2]},${col[3]})`;
          e.style.textShadow = type === 1 || w.cls === 'DialogLabel' || type === 2 && dx === dy && dx > 1 ? `${dx}px ${dy}px 0 ${shade}`
            : `${dx}px ${dy}px 0 ${shade}, ${-dx}px ${dy}px 0 ${shade}, ${dx}px ${-dy}px 0 ${shade}, ${-dx}px ${-dy}px 0 ${shade}`;
        }
        e.textContent = w.text;
      } else if (w.t === 'spr') this.paintSprite(n, e);
      else if (w.t === 'tex') this.paintTexture(n, e);
      n.el = e;
      this.boxOf(n).append(e);
    }
    paintSprite(n, e) {
      const w = n.w, url = opts.sprite(w.sp), meta = data.sprites[w.sp] || {w: 1, h: 1, b: [0, 0, 0, 0]};
      const tint = w.rgb.some(v => v !== 255);
      const [bt, br, bb, bl] = meta.b;
      if (w.st === 1 && (bt || br || bb || bl)) {
        // 9-slice: border-image (a tinted copy of the sprite when it has a colour; mask-box-image draws nothing in Chrome)
        Object.assign(e.style, {borderStyle: 'solid', boxSizing: 'border-box', borderWidth: `${bt}px ${br}px ${bb}px ${bl}px`});
        // NGUI stretches a zero-sized centre (an 8 px box with 4 px borders); CSS draws none, so keep a pixel of centre
        const k = (a, b, size) => a + b >= size ? Math.max(0, (size - 1) / (a + b)) : 1, kx = k(bl, br, meta.w), ky = k(bt, bb, meta.h);
        const sl = [bt * ky, br * kx, bb * ky, bl * kx].map(Math.floor).join(" ");      // whole pixels: fractional slices draw nothing
        const set = src => { e.style.borderImage = `url("${src}") ${sl} fill / ${bt}px ${br}px ${bb}px ${bl}px` };
        if (tint) tinted(url, w.rgb).then(set); else set(url);
      } else {
        const size = w.st === 2 ? `${meta.w}px ${meta.h}px` : '100% 100%', rep = w.st === 2 ? 'repeat' : 'no-repeat';
        if (tint) Object.assign(e.style, {background: css(w.rgb), webkitMask: `url("${url}") 0 0 / ${size} ${rep}`, mask: `url("${url}") 0 0 / ${size} ${rep}`});
        else Object.assign(e.style, {backgroundImage: `url("${url}")`, backgroundSize: size, backgroundRepeat: rep});
      }
      if (w.fl) e.style.scale = w.fl === 1 ? '-1 1' : w.fl === 2 ? '1 -1' : '-1 -1';
    }
    paintTexture(n, e) {
      const w = n.w, url = w.url || (w.tx ? opts.fileOf(w.tx) : null);
      if (n.blurHost()) { e.style.background = 'transparent'; return }
      if (!url) { e.style.background = 'transparent'; return }
      if (w.st === 1 && w.b) {                      // sliced texture: border-image at the texture's pixel borders
        const [bt, br, bb, bl] = w.b;
        Object.assign(e.style, {borderStyle: 'solid', boxSizing: 'border-box', borderWidth: `${bt}px ${br}px ${bb}px ${bl}px`});
        const set = src => { e.style.borderImage = `url("${src}") ${bt} ${br} ${bb} ${bl} fill / ${bt}px ${br}px ${bb}px ${bl}px` };
        if (w.rgb.some(v => v !== 255)) tinted(url, w.rgb).then(set); else set(url);
        return;
      }
      const tint = w.rgb.some(v => v !== 255) && /WhiteBox|Gradient|Dot|Line|Circle|Deco|Eye|Transition|Phone|Mail|Icon|Emoji_Dot/i.test(w.nm || '');
      if (tint) Object.assign(e.style, {background: css(w.rgb), webkitMask: `url("${url}") 0 0 / 100% 100% no-repeat`, mask: `url("${url}") 0 0 / 100% 100% no-repeat`});
      else Object.assign(e.style, {backgroundImage: `url("${url}")`, backgroundSize: '100% 100%', backgroundRepeat: 'no-repeat'});
      if (w.rgb.some(v => v !== 255) && !tint) e.style.filter = `brightness(${(w.rgb[0] + w.rgb[1] + w.rgb[2]) / 765})`;
    }
    // NGUI draws a sprite inside its widget less the margin the atlas trimmed off (UIBasicSprite.drawingDimensions):
    // scaled with the widget for simple and filled sprites (an odd full size adds a unit on the right / top), one unit
    // per pixel for sliced ones, none for tiled ones. Returns the insets [left, right, top, bottom] in widget units.
    padding(n) {
      const w = n.w, pd = w.t === 'spr' && w.st !== 2 && data.sprites[w.sp]?.pd;
      if (!pd) return [0, 0, 0, 0];
      let [l, r, t, b] = pd; const meta = data.sprites[w.sp];
      if (w.st === 1 || w.st === 4) return [l, r, t, b];
      const fw = meta.w + l + r, fh = meta.h + t + b;
      if (fw & 1) r++; if (fh & 1) t++;
      const kx = w.sz[0] / fw, ky = w.sz[1] / fh;
      return [l * kx, r * kx, t * ky, b * ky];
    }
    texture(path, url) { const n = typeof path === 'string' ? this.find(path) : path; if (!n?.w) return; n.w.url = url; n.el && (n.el.removeAttribute('style'), n.el.remove(), n.el = null); this.make(n); this.update(true) }
    text(path, value, html = false) {
      const n = typeof path === 'string' ? this.find(path) : path; if (!n?.w) return;
      n.w.text = value; if (!n.el) return;
      if (html) n.el.innerHTML = value; else n.el.textContent = value;
      this.update(true);
    }
    active(path, on) { const n = typeof path === 'string' ? this.find(path) : path; if (!n) return; const was = n.shown; n.active = on; if (on && !was) this.autoplay(n); this.update(true) }
    boxOf(n) { for (let p = n; p; p = p.parent) if (p.box) return p.box; return this.rootBox }
    panelOf(n) { for (let p = n; p; p = p.parent) if (p.panel) return p; return null }
    // an external element drawn in a node's panel at a depth: either the whole screen (a character canvas) or, with a
    // size, a box placed by the node's transform (a background); both are clipped like the node's widgets
    mount(path, element, depth = 0, size = null) {
      const n = typeof path === 'string' ? this.find(path) : path; if (!n) return;
      Object.assign(element.style, size ? {position: 'absolute', left: 0, top: 0, width: size[0] + 'px', height: size[1] + 'px', transformOrigin: '0 0', zIndex: depth}
        : {position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', zIndex: depth});     // a canvas keeps its own size unless told
      this.boxOf(n).append(element); this.mounts.push({n, element, size});
      this.update(true);
    }
    // --- animation ---
    autoplay(start) {
      start.each(n => { if (n.def.an?.auto && n.def.an.clips[0] && n.shown) this.play(n.def.an.clips[0], n) });
      start.each(n => { for (const tw of n.def.tw || []) if (tw.on) this.tween(n, tw) });
    }
    play(clipName, node = 'Animation', {loop = false, speed = 1} = {}) {
      const owner = typeof node === 'string' ? this.find(node) : node, clip = data.clips[clipName];
      if (!owner || !clip) return Promise.resolve();
      for (const p of [...this.playing]) if (p.owner === owner) { this.playing.delete(p); p.done() }
      return new Promise(done => {
        const curves = clip.cv.map(c => ({...c, node: owner.find(c.p)})).filter(c => c.node);
        const p = {owner, clip, curves, t0: performance.now(), loop: loop || clip.wrap === 2, speed, done};
        this.playing.add(p); this.sample(p, 0); ticker.add(this);
      });
    }
    stop(node = null) { for (const p of [...this.playing]) if (!node || p.owner === node) { this.playing.delete(p); p.done() } }
    sample(p, t) {
      for (const c of p.curves) {
        const v = curve(c.k || [], t), n = c.node;
        switch (c.a) {
          case 'pos.x': n.pos[0] = v; break; case 'pos.y': n.pos[1] = v; break;
          case 'scale.x': n.scale[0] = v; break; case 'scale.y': n.scale[1] = v; break;
          case 'euler.z': n.rot = v; break;
          case 'm_IsActive': { const on = v >= .5; if (on !== n.active) { n.active = on; this.dirty = true; if (on) this.autoplay(n) } } break;
          case 'mColor.a': if (n.w) n.w.alpha = v; break;
          case 'mAlphaAnimation': if (n.w) n.w.alphaAnim = v; break;
          case 'mAlpha': if (n.panel) n.panel.a = v; break;
          case '_blurIntensity': if (n.blur) n.blur.intensity = v; break;
          case 'mRect.x': if (n.w) n.w.uvx = v; break;
        }
      }
    }
    tween(n, tw) {
      const t0 = performance.now() + (tw.delay || 0) * 1000;
      const kind = tw.k, from = tw.from, to = tw.to;
      const p = {owner: n, tween: true, done() {}, step: now => {
        let k = Math.max(0, (now - t0) / 1000 / (tw.dur || 1));
        if (tw.style === 1) k %= 1; else if (tw.style === 2) { k %= 2; if (k > 1) k = 2 - k } else k = Math.min(1, k);
        const e = tw.curve ? curve(tw.curve, k) : k;
        const lerp = (a, b) => Array.isArray(a) ? a.map((v, i) => v + (b[i] - v) * e) : a + (b - a) * e;
        if (/Alpha/.test(kind) && n.w) n.w.alpha = lerp(from, to); else if (/Alpha/.test(kind) && n.panel) n.panel.a = lerp(from, to);
        else if (/Position/.test(kind)) { const v = lerp(from, to); n.pos = [v[0], v[1]] }
        else if (/Scale/.test(kind)) { const v = lerp(from, to); n.scale = [v[0], v[1]] }
        else if (/Rotation/.test(kind)) n.rot = lerp(from, to)[2] ?? 0;
        return tw.style === 0 && k >= 1;
      }};
      this.playing.add(p); ticker.add(this);
    }
    tick(now) {
      for (const p of [...this.playing]) {
        if (p.tween) { if (p.step(now)) this.playing.delete(p); continue }
        let t = (now - p.t0) / 1000 * p.speed;
        if (p.loop && p.clip.len > 0) t %= p.clip.len;
        this.sample(p, Math.min(t, p.clip.len));
        if (!p.loop && t >= p.clip.len) { this.playing.delete(p); p.done() }
      }
      this.update();
      return this.playing.size > 0;
    }
    // --- layout and drawing ---
    rectOf(n) {
      // a node's rectangle in root units: a widget's own, a clipping panel's area, else the screen (or a point)
      if (!n) return [-SW / 2, -SH / 2, SW / 2, SH / 2];
      if (n.w && n.world) {
        const [px, py] = PIV[n.w.pv], [w, h] = n.w.sz, pts = [[-px * w, -py * h], [(1 - px) * w, (1 - py) * h], [-px * w, (1 - py) * h], [(1 - px) * w, -py * h]].map(([x, y]) => apply(n.world, x, y));
        return [Math.min(...pts.map(p => p[0])), Math.min(...pts.map(p => p[1])), Math.max(...pts.map(p => p[0])), Math.max(...pts.map(p => p[1]))];
      }
      if (n.panel?.cl && n.world) { const [cx, cy, w, h] = n.panel.cr, a = apply(n.world, cx - w / 2, cy - h / 2), b = apply(n.world, cx + w / 2, cy + h / 2); return [a[0], a[1], b[0], b[1]] }
      if (n.panel || !n.parent) return [-SW / 2, -SH / 2, SW / 2, SH / 2];
      const [x, y] = n.world ? apply(n.world, 0, 0) : [0, 0];
      return [x, y, x, y];
    }
    anchor(n) {
      const an = n.w.an, pw = n.parent.world, ip = inv(pw), [px, py] = PIV[n.w.pv];
      const side = (a, horiz) => {
        const t = a[2] === null ? null : this.resolve(n, a[2]), r = this.rectOf(t);
        const lo = horiz ? r[0] : r[1], hi = horiz ? r[2] : r[3], v = lo + (hi - lo) * a[0];
        const loc = horiz ? apply(ip, v, apply(pw, n.pos[0], n.pos[1])[1])[0] : apply(ip, apply(pw, n.pos[0], n.pos[1])[0], v)[1];
        const k = horiz ? Math.hypot(ip[0], ip[1]) : Math.hypot(ip[2], ip[3]);
        return loc + a[1] * (k ? 1 : 1);
      };
      if (an.l || an.r) {
        const l = an.l ? side(an.l, true) : null, r = an.r ? side(an.r, true) : null;
        if (l != null && r != null) { n.w.sz[0] = Math.max(0, r - l); n.pos[0] = l + px * n.w.sz[0] }
        else if (l != null) n.pos[0] = l + px * n.w.sz[0]; else n.pos[0] = r - (1 - px) * n.w.sz[0];
      }
      if (an.b || an.t) {
        const b = an.b ? side(an.b, false) : null, t = an.t ? side(an.t, false) : null;
        if (b != null && t != null) { n.w.sz[1] = Math.max(0, t - b); n.pos[1] = b + py * n.w.sz[1] }
        else if (b != null) n.pos[1] = b + py * n.w.sz[1]; else n.pos[1] = t - (1 - py) * n.w.sz[1];
      }
    }
    measure(n) {
      // labels that resize with their text (ResizeFreely 2, ResizeHeight 3)
      const w = n.w; if (!n.el || w.t !== 'lbl') return;
      // a new clone is measured in the pass that shows it: show it first (a hidden label measures 0 x 0 and its
      // bubble collapses until the next relayout); when the whole instance is hidden, measure again later
      if (n.el.style.display === 'none') n.el.style.display = 'flex';
      const box = this.boxOf(n); if (box.style.display === 'none') box.style.display = '';
      if (!n.el.getClientRects().length) { if (w.text) this.dirty = true; return }
      if (!w.ov) {                                   // ShrinkContent: the font scales down until the text fits the box
        const e = n.el, [bw, bh] = w.sz; let f = w.fs;
        e.style.width = bw + 'px'; e.style.height = 'auto';
        const fits = () => e.scrollWidth <= bw + 1 && e.scrollHeight <= bh + 2;
        e.style.fontSize = f + 'px'; e.style.lineHeight = (f + (w.sp?.[1] || 0)) + 'px';
        while (!fits() && f > w.fs * .4) { f -= Math.max(1, w.fs * .04); e.style.fontSize = f + 'px'; e.style.lineHeight = (f + (w.sp?.[1] || 0)) + 'px' }
        e.style.height = bh + 'px';
        return;
      }
      if (!(w.ov === 2 || w.ov === 3)) return;
      const e = n.el; e.style.width = w.ov === 3 ? w.sz[0] + 'px' : 'max-content'; e.style.height = 'auto';
      if (w.ov === 2) { e.style.maxWidth = w.ow ? w.ow + 'px' : 'none'; e.style.whiteSpace = w.ow ? 'pre-wrap' : 'pre' }
      let ow = w.ov === 2 ? Math.ceil(e.offsetWidth) + 1 : w.sz[0];
      if (w.ov === 2) e.style.whiteSpace = !w.ow || ow < w.ow ? 'pre' : 'pre-wrap';      // one line when it fits: no rounding wraps
      e.style.width = ow + 'px';
      const oh = Math.ceil(e.scrollHeight);
      e.style.maxWidth = '';
      if (ow !== w.sz[0] || oh !== w.sz[1]) { w.sz = [ow, oh]; return true }
    }
    bounds(n) {
      // the widgets under n, in n's local space (NGUI's relative widget bounds), for tables
      const inv0 = inv(n.world); let b = null;
      n.each(x => {
        if (!x.w || !x.shown || x === n && !x.w) return;
        const r = this.rectOf(x), a = apply(inv0, r[0], r[1]), c = apply(inv0, r[2], r[3]);
        const lo = [Math.min(a[0], c[0]), Math.min(a[1], c[1])], hi = [Math.max(a[0], c[0]), Math.max(a[1], c[1])];
        b = b ? [Math.min(b[0], lo[0]), Math.min(b[1], lo[1]), Math.max(b[2], hi[0]), Math.max(b[3], hi[1])] : [...lo, ...hi];
      });
      return b || [0, 0, 0, 0];
    }
    table(n) {
      const tb = n.def.tb, kids = n.kids.filter(k => k.shown || !tb.hide);
      const cols = tb.cols > 0 ? tb.cols : kids.length || 1;
      let x = 0, y = 0, rowH = 0, col = 0;
      const widths = [];
      const bs = kids.map(k => { k.world = mul(n.world, local(k)); this.computeWorld(k); return this.bounds(k) });
      bs.forEach((b, i) => { const c = i % cols; widths[c] = Math.max(widths[c] || 0, b[2] - b[0]) });
      kids.forEach((k, i) => {
        const b = bs[i], c = i % cols;
        if (c === 0 && i) { x = 0; y += (tb.dir === 1 ? 1 : -1) * (rowH + tb.pad[1] * 2); rowH = 0 }
        k.pos = [x + tb.pad[0] - b[0], tb.dir === 1 ? y + tb.pad[1] - b[1] : y - tb.pad[1] - b[3]];
        x += widths[c] + tb.pad[0] * 2; rowH = Math.max(rowH, b[3] - b[1]); col = c;
      });
      // UITable.pivot (RepositionVariableSize): the laid-out cells move so the table's own point is at that pivot of their
      // bounds, e.g. Right (5): they end at the table's origin, as the episode_sr title card's text grows to the left
      if (tb.pv && kids.length) {
        const px = [0, .5, 1, 0, .5, 1, 0, .5, 1][tb.pv] ?? 0, py = [1, 1, 1, .5, .5, .5, 0, 0, 0][tb.pv] ?? 1;
        let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
        kids.forEach((k, i) => { const b = bs[i]; x0 = Math.min(x0, k.pos[0] + b[0]); x1 = Math.max(x1, k.pos[0] + b[2]); y0 = Math.min(y0, k.pos[1] + b[1]); y1 = Math.max(y1, k.pos[1] + b[3]) });
        const fx = (x1 - x0) * px, fy = -(y1 - y0) * (1 - py);
        for (const k of kids) k.pos = [k.pos[0] - fx, k.pos[1] - fy];
      }
    }
    grid(n) {
      const g = n.def.gr, kids = n.kids.filter(k => k.shown || !g.hide);
      kids.forEach((k, i) => {
        const a = g.max > 0 ? i % g.max : i, b = g.max > 0 ? Math.floor(i / g.max) : 0;
        k.pos = g.arr === 1 ? [b * g.cw, -a * g.ch] : [a * g.cw, -b * g.ch];
      });
      if (g.pv && kids.length) {           // centre-pivoted grids are centred on their node
        const n1 = Math.min(kids.length, g.max || kids.length), w = (n1 - 1) * (g.arr === 1 ? 0 : g.cw), h = (n1 - 1) * (g.arr === 1 ? g.ch : 0);
        const [px, py] = PIV[g.pv]; kids.forEach(k => { k.pos[0] -= w * px; k.pos[1] += h * (1 - py) });
      }
    }
    computeWorld(n) { for (const k of n.kids) { k.world = mul(n.world, local(k)); this.computeWorld(k) } }
    update(relayout = false) {
      if (this.dirty) { relayout = true; this.dirty = false }
      const root = this.root;
      root.world = local(root);
      this.computeWorld(root);
      // anchors and layout groups (twice: anchors may point at nodes laid out after them)
      for (let pass = 0; pass < (relayout ? 3 : 1); pass++) {
        root.each(n => {
          if (n.w?.an && n.parent && n.shown) { this.anchor(n); n.world = mul(n.parent.world, local(n)); this.computeWorld(n) }
          if (n.w && relayout && n.shown && this.measure(n)) { n.world = mul(n.parent ? n.parent.world : [1, 0, 0, 1, 0, 0], local(n)) }
          if (n.def.tb && n.shown) { this.table(n); this.computeWorld(n) }
          if (n.def.gr && n.shown) { this.grid(n); this.computeWorld(n) }
        });
      }
      // clip regions: clipping panels (rectangles) and stencil meshes (polygons), in root units
      root.each(n => { n.clip = n.parent ? n.parent.clip : null });
      root.each(n => {
        if (n.panel?.cl && n.shown) { const r = this.rectOf(n); n.clip = [[r[0], r[1]], [r[2], r[1]], [r[2], r[3]], [r[0], r[3]]]; n.each(x => { if (x !== n) x.clip = n.clip }) }
        const mask = n.w?.cls === 'UIStencilWriteMesh' && n.w.mesh && data.meshes[n.w.mesh];
        if (mask && n.shown && n.parent) {
          // the mesh's XZ plane faces the camera; one mesh unit is half the reference screen height (720 units)
          // (a negative scale does not mirror the mask: the STI close-up's frame sprite only lines up unmirrored)
          const ln = local({...n, scale: n.scale.map(Math.abs)}), m = mul(mul(n.parent.world, ln), [720, 0, 0, 720, 0, 0]), poly = this.hull(mask.v.map(([x, y]) => apply(m, x, y)));
          n.parent.each(x => { if (x !== n) x.clip = poly });
        }
      });
      // panel stacking and per-widget styles
      root.each(n => {
        if (n.box) { n.box.style.zIndex = Math.round(n.panel.d) + 1000; n.box.style.display = n.shown ? '' : 'none' }
      });
      root.each(n => {
        if (!n.el) return;
        const on = n.shown;
        n.el.style.display = on ? (n.w.t === 'lbl' ? 'flex' : 'block') : 'none';
        if (!on) return;
        const [px, py] = PIV[n.w.pv], [W, H] = n.w.sz, [pl, pr, pt, pb] = this.padding(n);
        const w = W - pl - pr, h = H - pt - pb;
        // element space (y down, top-left origin) -> widget local -> root -> box
        const toLocal = [1, 0, 0, -1, -px * W + pl, (1 - py) * H - pt], m = mul(SCREEN, mul(n.world, toLocal));
        n.el.style.transform = `matrix(${m.map(v => +v.toFixed(4)).join(',')})`;
        n.el.style.width = w + 'px'; n.el.style.height = h + 'px';
        n.el.style.zIndex = Math.round(n.w.d) + 500;
        n.el.style.opacity = Math.max(0, Math.min(1, this.alpha(n)));
        if (n.w.uvx != null || n.w.uv) { const uv = n.w.uv || [0, 0, 1, 1]; n.el.style.backgroundSize = `${w / uv[2]}px ${h / uv[3]}px`; n.el.style.backgroundPosition = `${-(n.w.uvx ?? uv[0]) * w / uv[2]}px ${-(1 - uv[1] - uv[3]) * h / uv[3]}px`; n.el.style.backgroundRepeat = 'repeat' }
        const blur = n.blurHost();
        if (blur) { const r = 18 * (blur.intensity ?? 1); n.el.style.backdropFilter = n.el.style.webkitBackdropFilter = r > .1 ? `blur(${r}px)` : '' }
        if (n.clip) {
          const im = inv(m), pts = n.clip.map(([x, y]) => apply(im, x + SW / 2, SH / 2 - y));
          n.el.style.clipPath = `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
        } else n.el.style.clipPath = '';
      });
      for (const {n, element, size} of this.mounts) {
        element.style.display = n.shown ? '' : 'none';
        let m = [1, 0, 0, 1, 0, 0];
        if (size) { m = mul(SCREEN, mul(n.world, [1, 0, 0, -1, -size[0] / 2, size[1] / 2])); element.style.transform = `matrix(${m.map(v => +v.toFixed(4)).join(',')})` }
        if (n.clip) {
          const im = inv(m), pts = n.clip.map(([x, y]) => apply(im, x + SW / 2, SH / 2 - y));
          element.style.clipPath = `polygon(${pts.map(([x, y]) => `${x.toFixed(1)}px ${y.toFixed(1)}px`).join(',')})`;
        } else element.style.clipPath = '';
      }
      this.onUpdate?.(this);
      // after a relayout the owner may adjust sizes from what was measured (returns true to lay out once more)
      if (relayout && this.onLayout && !this.inLayout) { this.inLayout = true; try { if (this.onLayout(this)) this.update(true) } finally { this.inLayout = false } }
    }
    alpha(n) {
      let a = 1;
      for (let p = n; p; p = p.parent) { if (p.w) a *= p.w.alpha * (p.w.alphaAnim ?? 1); else if (p.panel) a *= p.panel.a }
      return a;
    }
    hull(pts) {
      // convex hull (the masks are quads); keeps the polygon's order for clip-path
      const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
      const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
      const lo = [], hi = [];
      for (const q of p) { while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop(); lo.push(q) }
      for (const q of p.reverse()) { while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], q) <= 0) hi.pop(); hi.push(q) }
      return lo.slice(0, -1).concat(hi.slice(0, -1));
    }
    fit(stageWidth) { this.k = stageWidth / SW; this.el.style.transform = `scale(${this.k})`; this.update(true) }
    destroy() { this.stop(); ticker.delete(this); this.el.remove() }
  }
  Node.prototype.blurHost = function () { for (let p = this; p; p = p.parent) if (p.blur) return p.blur; return null };

  // one animation loop for every instance that has something playing
  // (frames pause in a hidden tab; a slow timer keeps clips finishing there, so a story waiting on one never stalls)
  const ticker = new Set();
  let raf = 0, last = 0, timer = 0;
  const loop = now => {
    raf = 0; last = performance.now();
    for (const inst of [...ticker]) if (!inst.tick(now ?? last)) ticker.delete(inst);
    if (ticker.size) raf = requestAnimationFrame(loop); else { clearInterval(timer); timer = 0 }
  };
  const _add = ticker.add.bind(ticker);
  ticker.add = inst => {
    _add(inst);
    if (!raf) raf = requestAnimationFrame(loop);
    if (!timer) timer = setInterval(() => { if (performance.now() - last > 120) { cancelAnimationFrame(raf); raf = 0; loop(performance.now()) } }, 100);
    return ticker;
  };

  window.AstraeNGUI = {
    init(o) { Object.assign(opts, o) },
    load,
    get data() { return data },
    create(name, root) { return data?.prefabs[name] ? new Instance(name, root) : null },
    curve, SW, SH,
  };
})();
