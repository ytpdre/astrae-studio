/* The date map's live layer (Free Time), drawn with WebGL over the map tile: the lit ward with the game's
   UI_FX_AreaHighlight shader, the sparkles over it, the clouds round the map and the night city lights.
   Everything comes from ui/datemap/datemap.json (tools/build_datemap.py), read from the game's bundles:
   - highlight: tokyoAreaPackedAtlas_Day / _Night material values, the packed atlas and each ward's sprite rect.
     The fragment program is the game's (inbuild/shaders/UI_FX_AreaHighlight/002_frag.metal, the
     _INNER_STROKE_ON variant): mask x MaskBoost, a noise pattern scrolled by _SpeedParams and distorted along y,
     tinted _FxColor x _FxIntensity, alpha mask x _BaseOpacity, and a 2-texel inner stroke found from the eight
     neighbours. Its halftone / screen-noise term is scaled by _GlobalPatternParams, which the game sets from code
     (not in the data); it is left out.
   - fx.emitters: the ParticleSystems under DateField_UI/.../Map/VFX: start lifetime, size, rotation, rate and
     bursts per loop, box / circle shape, colour, alpha over life and size over life. Clouds and city lights are
     meshes (the cloud plane uses one cloud of the four-cloud texture; the city lights are 500 small quads).
   Textures without alpha (white on black) are drawn premultiplied, as their One / OneMinusSrcAlpha blend does.
   window.AstraeDateMapFX.create(stage, data) -> {frame(cam), ward(name, at), time('day'|'night'), stop()}. */
(() => {
  const VS = `attribute vec2 p; attribute vec2 uv; attribute vec4 c; uniform vec2 screen; varying vec2 vUv; varying vec4 vC;
    void main(){ vUv = uv; vC = c; gl_Position = vec4(p.x / screen.x * 2.0 - 1.0, 1.0 - p.y / screen.y * 2.0, 0.0, 1.0); }`;
  // UI_FX_AreaHighlight, _INNER_STROKE_ON (stroke direction (0,0): every neighbour counts)
  const FS_WARD = `precision mediump float; varying vec2 vUv; varying vec4 vC;
    uniform sampler2D mask, pattern; uniform vec4 channel, speed, fxColor, strokeColor; uniform vec2 distortXY;
    uniform float texel, strokeWidth, strokeIntensity, boost, opacity, fxIntensity, time, fade;
    float m(vec2 o){ return clamp(dot(texture2D(mask, vUv + o), channel) * boost, 0.0, 1.0); }
    void main(){
      float c = m(vec2(0.0)); vec2 d = vec2(texel * strokeWidth);
      float s = 0.0;
      s = max(s, c - m(vec2(d.x, 0.0))); s = max(s, c - m(vec2(-d.x, 0.0)));
      s = max(s, c - m(vec2(0.0, d.y))); s = max(s, c - m(vec2(0.0, -d.y)));
      s = max(s, c - m(d)); s = max(s, c - m(-d)); s = max(s, c - m(vec2(d.x, -d.y))); s = max(s, c - m(vec2(-d.x, d.y)));
      s = clamp(s * strokeIntensity, 0.0, 1.0) * strokeColor.a;
      float dist = texture2D(pattern, vUv + speed.zw * time).r;
      float p = texture2D(pattern, vUv + speed.xy * time + distortXY * dist).r * fxIntensity;
      vec3 col = c * (p * fxColor.rgb + clamp(1.0 - fxIntensity, 0.0, 1.0));
      col = mix(col, min(strokeColor.rgb, vec3(1.0)), s);
      float a = c * opacity * fade;
      gl_FragColor = vec4(col * a, a);
    }`;
  const FS_FX = `precision mediump float; varying vec2 vUv; varying vec4 vC; uniform sampler2D tex;
    void main(){ vec3 t = texture2D(tex, vUv).rgb; float l = max(t.r, max(t.g, t.b)); gl_FragColor = vec4(t * vC.rgb * vC.a, l * vC.a); }`;

  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = r => r[0] === 'curve' ? r[1] : rand(r[0], r[1]);
  const at = (keys, t) => {                      // a curve or alpha gradient at t (0..1), linear between keys
    if (!keys?.length) return 1;
    if (t <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) if (t <= keys[i][0]) { const [t0, v0] = keys[i - 1], [t1, v1] = keys[i]; return v0 + (v1 - v0) * (t - t0) / Math.max(1e-6, t1 - t0) }
    return keys[keys.length - 1][1];
  };

  function create(stage, D) {
    const canvas = document.createElement('canvas');
    canvas.className = 'dmfx';
    const gl = canvas.getContext('webgl', {premultipliedAlpha: true, alpha: true, antialias: true});
    if (!gl) return null;
    stage.append(canvas);
    const compile = (fs) => {
      const pr = gl.createProgram();
      for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(pr, s) }
      gl.linkProgram(pr);
      const u = {}, n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(pr, i); u[a.name] = gl.getUniformLocation(pr, a.name) }
      return {pr, u, p: gl.getAttribLocation(pr, 'p'), uv: gl.getAttribLocation(pr, 'uv'), c: gl.getAttribLocation(pr, 'c')};
    };
    const WARD = compile(FS_WARD), FX = compile(FS_FX);
    const buf = gl.createBuffer();
    const textures = {};
    const texture = (url, repeat) => textures[url] ||= (() => {
      const t = gl.createTexture(), entry = {t, ready: false};
      const img = new Image();
      img.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);              // v up, as Unity samples
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
        entry.ready = true;
      };
      img.src = url;
      return entry;
    })();
    const T = {atlas: texture('ui/datemap/atlas.png'), noise: texture('ui/datemap/fx/noise.png', true),
      cloud: texture('ui/datemap/fx/cloud.png'), flare: texture('ui/datemap/fx/flare.png'), dot: texture('ui/datemap/fx/dot.png')};
    const meshes = D.fx?.meshes || {};
    const emitters = (D.fx?.emitters || []).map(e => ({...e, parts: [], clock: 0, done: new Set()}));
    let cam = {k: 1, x: 0, y: 0}, ward = null, wardAt = null, wardShown = 0, time = 'day', raf = 0, last = 0, t0 = performance.now();

    // particles: {age, life, size, rot, x, y, alpha keys / grow}
    const spawn = (e, origin) => {
      const [ox, oy] = origin;
      let x = ox, y = oy;
      if (e.shape?.type === 5) x += rand(-0.5, 0.5) * e.shape.width;                    // box (only its x is wide)
      else if (e.shape?.type === 10) { const r = Math.sqrt(Math.random()) * e.shape.radius, a = Math.random() * Math.PI * 2; x += Math.cos(a) * r; y += Math.sin(a) * r }
      e.parts.push({age: 0, life: pick(e.life), size: pick(e.size), rot: pick(e.rotation), x, y});
    };
    const origin = e => e.kind === 'sparkle' ? wardAt : e.pos;
    const step = (e, dt) => {
      const o = origin(e);
      for (const p of e.parts) p.age += dt;
      e.parts = e.parts.filter(p => p.age < p.life);
      if (!o) return;
      const before = e.clock;
      e.clock += dt;
      const loops = Math.floor(e.clock / e.duration) - Math.floor(before / e.duration);
      const tin = e.clock % e.duration, tbefore = before % e.duration;
      for (const [bt, n] of e.bursts) if ((loops > 0 && (bt >= tbefore || bt < tin)) || (loops === 0 && bt >= tbefore && bt < tin)) for (let i = 0; i < n; i++) spawn(e, o);
      const rate = e.rate[0];
      if (rate > 0) { e.acc = (e.acc || 0) + rate * dt; while (e.acc >= 1) { e.acc -= 1; spawn(e, o) } }
    };
    // prewarm: as if the loop had been running a whole lifetime already (the clouds' "prewarm")
    for (const e of emitters) if (e.prewarm) { const span = Math.max(...e.life.filter(v => typeof v === 'number')); for (let s = 0; s < span; s += 0.5) step(e, 0.5) }

    const W = () => canvas.width, H = () => canvas.height;
    const toScreen = (x, y) => [(x - cam.x) * cam.k * dpr, (y - cam.y) * cam.k * dpr];
    let dpr = 1;
    const quad = (out, corners, uvs, col) => {   // two triangles: corners/uvs in TL, TR, BR, BL order
      for (const i of [0, 1, 2, 0, 2, 3]) out.push(corners[i][0], corners[i][1], uvs[i][0], uvs[i][1], col[0], col[1], col[2], col[3]);
    };
    const draw = (prog, verts) => {
      if (!verts.length) return;
      const a = new Float32Array(verts);
      gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW);
      const S = 32;
      gl.enableVertexAttribArray(prog.p); gl.vertexAttribPointer(prog.p, 2, gl.FLOAT, false, S, 0);
      if (prog.uv >= 0) { gl.enableVertexAttribArray(prog.uv); gl.vertexAttribPointer(prog.uv, 2, gl.FLOAT, false, S, 8) }
      if (prog.c >= 0) { gl.enableVertexAttribArray(prog.c); gl.vertexAttribPointer(prog.c, 4, gl.FLOAT, false, S, 16) }
      gl.drawArrays(gl.TRIANGLES, 0, a.length / 8);
    };
    const drawWard = (now) => {
      const sp = ward && D.atlas?.sprites?.[ward], r = ward && D.wards?.[ward];
      if (!sp || !r || !T.atlas.ready || !T.noise.ready || wardShown <= 0) return;
      const [X, Y, Wd, Hd, rotated, ch] = sp, S = D.atlas.size, [l, t, w, h] = r;
      // the ward's corners on the map and their atlas UVs (v up); a sideways-packed sprite is turned back
      const corners = [[l, t], [l + w, t], [l + w, t + h], [l, t + h]].map(([x, y]) => toScreen(x, y));
      const uv = (s, q) => rotated ? [(X + (1 - q) * Wd) / S, (Y + Hd - s * Hd) / S] : [(X + s * Wd) / S, (Y + Hd - q * Hd) / S];
      const uvs = [uv(0, 0), uv(1, 0), uv(1, 1), uv(0, 1)];
      const v = []; quad(v, corners, uvs, [1, 1, 1, 1]);
      const M = D.highlight?.[time] || D.highlight?.day || {};
      gl.useProgram(WARD.pr);
      gl.uniform2f(WARD.u.screen, W(), H());
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, T.atlas.t); gl.uniform1i(WARD.u.mask, 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, T.noise.t); gl.uniform1i(WARD.u.pattern, 1);
      gl.uniform4f(WARD.u.channel, ch === 0 ? 1 : 0, ch === 1 ? 1 : 0, ch === 2 ? 1 : 0, ch === 3 ? 1 : 0);
      gl.uniform4fv(WARD.u.speed, M._SpeedParams || [0, -0.03, -0.07, -0.12]);
      gl.uniform4fv(WARD.u.fxColor, M._FxColor || [0.5, 0.7, 1, 1]);
      gl.uniform4fv(WARD.u.strokeColor, M._InnerStrokeColor || [4, 3.8, 3.5, 1]);
      gl.uniform2f(WARD.u.distortXY, ...(M._DistortStrengthXY || [0, -0.6]).slice(0, 2));
      gl.uniform1f(WARD.u.texel, 1 / S);
      gl.uniform1f(WARD.u.strokeWidth, M._InnerStrokeEnabled ? (M._InnerStrokeWidth ?? 2) : 0);
      gl.uniform1f(WARD.u.strokeIntensity, M._InnerStrokeIntensity ?? 1);
      gl.uniform1f(WARD.u.boost, M._MaskBoost ?? 5);
      gl.uniform1f(WARD.u.opacity, M._BaseOpacity ?? 0.649);
      gl.uniform1f(WARD.u.fxIntensity, M._FxIntensity ?? 2.5);
      gl.uniform1f(WARD.u.time, (now - t0) / 1000);
      gl.uniform1f(WARD.u.fade, Math.min(1, wardShown));
      draw(WARD, v);
    };
    const drawParts = (e, tex) => {
      if (!tex.ready || !e.parts.length) return;
      const v = [];
      for (const p of e.parts) {
        const f = p.age / p.life, a = e.alpha ? at(e.alpha, f) : 1, g = e.grow ? at(e.grow[2], f) * e.grow[1] : 1;
        if (a <= 0 || g <= 0) continue;
        const col = [e.color[0], e.color[1], e.color[2], a];
        if (e.kind === 'sparkle') {                                   // billboard
          const s = p.size * g / 2;
          quad(v, [[p.x - s, p.y - s], [p.x + s, p.y - s], [p.x + s, p.y + s], [p.x - s, p.y + s]].map(([x, y]) => toScreen(x, y)), [[0, 1], [1, 1], [1, 0], [0, 0]], col);
          continue;
        }
        const mesh = meshes[e.kind];
        if (!mesh) continue;
        const cs = Math.cos(p.rot), sn = Math.sin(p.rot), k = p.size * g;
        const P = mesh.v.map(([mx, my]) => { const x = mx * k, y = my * k; return toScreen(p.x + x * cs - y * sn, p.y - (x * sn + y * cs)) });
        for (const [i0, i1, i2] of mesh.tri) for (const i of [i0, i1, i2]) v.push(P[i][0], P[i][1], mesh.uv[i][0], mesh.uv[i][1], ...col);
      }
      gl.useProgram(FX.pr);
      gl.uniform2f(FX.u.screen, W(), H());
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex.t); gl.uniform1i(FX.u.tex, 0);
      draw(FX, v);
    };
    let frames = 0;
    const frame = now => {
      raf = requestAnimationFrame(frame); frames++;
      const dt = Math.min(0.1, (now - (last || now)) / 1000); last = now;
      const r = stage.getBoundingClientRect();
      dpr = Math.min(2, window.devicePixelRatio || 1);
      const cw = Math.round(r.width * dpr), ch = Math.round(r.height * dpr);
      if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch }
      wardShown = ward ? Math.min(1, wardShown + dt * 6) : 0;
      gl.viewport(0, 0, cw, ch);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const e of emitters) if (e.time === time) step(e, dt);
      drawWard(now);
      for (const e of emitters) if (e.time === time && e.kind === 'citylight') drawParts(e, T.dot);
      for (const e of emitters) if (e.time === time && e.kind === 'sparkle') drawParts(e, T.flare);
      for (const e of emitters) if (e.time === time && e.kind === 'cloud') drawParts(e, T.cloud);
    };
    // only animate while the map is on screen
    const seen = new IntersectionObserver(([en]) => { if (en.isIntersecting) { if (!raf) { last = 0; raf = requestAnimationFrame(frame) } } else { cancelAnimationFrame(raf); raf = 0 } });
    seen.observe(stage);
    canvas.inspect = () => ({frames, raf, ward, wardAt, time, cam, emitters: emitters.map(e => [e.kind, e.time, e.parts.length])});     // for the console
    return {
      frame(c) { cam = c },
      ward(name, point) { if (name !== ward) { ward = name; wardShown = 0; for (const e of emitters) if (e.kind === 'sparkle') { e.parts = []; e.clock = 0 } } wardAt = name ? point : null },
      time(t) { time = t },
      stop() { cancelAnimationFrame(raf); raf = 0; seen.disconnect(); canvas.remove() },
    };
  }
  window.AstraeDateMapFX = {create};
})();
