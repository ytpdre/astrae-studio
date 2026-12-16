// Line maker (experimental): a scene of your own, played by the story player (ui/story.js).
// Pick a background and music, bring characters on stage and write their lines: spoken, narrated or sent by phone.
// A live stage shows the scene at the line being edited: drag a character to place them (height and size too) from
// that line on, flip or hide them; the text takes bold, italic, colour, size, jitter, pauses and mid-line face changes.
// The scene is made of the same script steps tools/build_story.py writes (plus the player's #mkpos for placing), so
// the player stages it as it stages the game's. Kept in this browser only; choices come from ui/story/maker.json
// (tools/build_story_maker.py).
'use strict';
(() => {
  const L = window.AstraeLibrary;
  if (!L) return;
  const {el, icon, href} = L;
  const STORE = 'astrae-line-maker';
  const kit = () => window.AstraeStory?.kit;
  const $ = id => document.getElementById(id);
  let data = null, job = null;
  const load = () => job ||= Promise.all([fetch('ui/story/maker.json').then(r => r.json()), kit().loadIndex()]).then(([d]) => (data = d));
  const uid = () => Math.random().toString(36).slice(2, 9);
  const DIALOG_SIZE = 56;                       // .vn-text: the dialogue label's size in UI units (3120 across)
  const MAX_CAST = 8;
  const SLOT_X = {1: .2, 2: .34, 3: .5, 4: .66, 5: .8, 6: .1, 7: .9, 8: .5};
  const KINDS = [['say', 'Talk'], ['narr', 'Narration'], ['in', 'Phone in'], ['out', 'Phone out']];
  const MOTIONS = [['', 'No motion'], ['greeting', 'Nod'], ['hophop', 'Hop hop'], ['jump', 'Jump'], ['shake', 'Shake'], ['stiff', 'Stiffen'], ['closeup', 'Close-up'],
    ['al', 'Enter from left'], ['ar', 'Enter from right'], ['dl', 'Exit left'], ['dr', 'Exit right'], ['hide', 'Fade out']];
  const SHAKES = [['', 'No box shake'], ['low', 'Box shake: light'], ['middle', 'Box shake: medium'], ['high', 'Box shake: strong']];
  const EMOJI_NAMES = {Angry: 'Angry', Bulb: 'Idea', Dot: '…', Exclamation: '!', Frustration: 'Frustrated', Music: 'Humming', Ok: 'OK', Panic: 'Panic',
    Question: '?', Respond: 'Reply', Shy: 'Shy', Surprise: 'Surprised', Sweat: 'Sweat', Twinkle: 'Sparkle', Upset: 'Upset'};
  const emojiName = res => (EMOJI_NAMES[res.replace(/_[LR]$/, '')] || res) + (/Twinkle/.test(res) ? (res.endsWith('_R') ? ' (right)' : ' (left)') : '');
  const COLORS = ['ffe491', 'ff8fa3', 'ff5a5f', 'ffb86b', 'a6e08f', '7fd1ff', 'b9a2ff', 'ffffff', '9aa0aa', '1d1e23'];

  /* ---------- the scene, kept per browser, with undo ---------- */
  let doc = null;
  const blank = () => ({title: 'My scene', bg: null, bgm: null, cast: [], lines: []});
  const newLine = prev => ({id: uid(), kind: prev?.kind === 'narr' ? 'say' : prev?.kind || 'say', cast: prev?.cast ?? doc?.cast[0]?.key ?? null, face: '', text: '',
    size: 100, jitter: 0, speed: 100, shake: '', motion: '', emoji: '', typing: 0, stage: {}});
  // older scenes (one stage spot per character, onStage) take the free placing: a slot of their own and x, y, size, flip
  function migrate(d) {
    d = Object.assign(blank(), d || {});
    const used = new Set();
    d.cast = (d.cast || []).filter(c => c && c.spine).map(c => {
      c = {...c};
      c.x ??= SLOT_X[c.slot] ?? .5;
      if (!c.slot || used.has(c.slot)) c.slot = [1, 2, 3, 4, 5, 6, 7, 8, 9].find(n => !used.has(n));
      used.add(c.slot);
      c.y ??= 0; c.s ??= 1; c.flip ??= false; c.on ??= c.onStage !== false; delete c.onStage;
      return c;
    });
    d.lines = (d.lines || []).map(l => ({...newLine(), ...l, stage: l.stage || {}}));
    return d;
  }
  doc = migrate((() => { try { return JSON.parse(localStorage.getItem(STORE)) } catch { return null } })());
  let saveTimer = 0;
  const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(() => { try { localStorage.setItem(STORE, JSON.stringify(doc)) } catch {} }, 250) };
  // Undo: a snapshot per change; a run of the same kind of change (typing in one line, dragging one character) is one step.
  let past = [], future = [], last = JSON.stringify(doc), runTag = '', runAt = 0;
  function commit(tag = '') {
    const snap = JSON.stringify(doc);
    if (snap === last) return;
    if (!(tag && tag === runTag && Date.now() - runAt < 1500)) { past.push(last); if (past.length > 300) past.shift() }
    runTag = tag; runAt = Date.now(); future = []; last = snap; save();
  }
  function undo(redo = false) {
    const from = redo ? future : past, to = redo ? past : future;
    if (!from.length) return;
    to.push(last); last = from.pop(); doc = migrate(JSON.parse(last)); runTag = ''; save();
    sel = Math.min(sel, doc.lines.length - 1); refresh();
  }

  /* ---------- the game data behind the choices ---------- */
  const speakers = () => kit().index.speakers;
  const pickText = t => kit().pick(t);
  const rigName = c => pickText(speakers()[c.who].n);
  const faceIcon = cid => { if (/^Shunin/.test(cid || '')) return 'ui/icons/shunin.png'; const f = (window.ASTRAE_FACES || window.ASTRAE_CAST || []).find(x => x.id === cid); return f ? href(f.img) : null };
  const castOf = key => doc.cast.find(c => c.key === key);
  const shownName = c => c.name?.trim() || rigName(c);
  const assetName = id => { const a = L.asset(id); return a ? (a.name || id).replace(/__[0-9a-f]+$/, '').replace(/_/g, ' ').replace(/^BG /, '') : id };
  const thumb = id => { const a = L.asset(id); return a ? href(a.thumbnail || a.files?.[0] || '') : '' };
  const plain = t => (t || '').replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  const avatar = (c, cls = 'mk-ic') => { const src = c && faceIcon(c.cid); return src ? el('img', {class: cls, src, alt: ''}) : el('span', {class: cls + ' none', text: c ? shownName(c).slice(0, 1) : '—'}) };

  // A rig's skeleton data, its atlas pages uploaded to the given WebGL context
  async function loadRig(gl, spine) {
    const K = kit(), S = await K.loadSpineRuntime(); await K.loadManifest();
    const info = K.manifest[spine]; if (!info) return null;
    const at = 'viewer/' + info.atlas, sk = 'viewer/' + info.skeleton;
    const [atlasText, binary] = await Promise.all([fetch(href(at)).then(r => r.text()), fetch(href(sk)).then(r => r.arrayBuffer())]);
    const atlas = new S.TextureAtlas(atlasText);
    await Promise.all(atlas.pages.map(page => new Promise((res, rej) => { const img = new Image(); img.onload = () => { page.setTexture(new S.GLTexture(gl, img)); res() }; img.onerror = rej; img.src = new URL(page.name, new URL(at, location.href)).href })));
    return {atlas, data: new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(binary))};
  }
  const faceNames = sd => sd.animations.map(a => a.name).filter(n => /^\d+$/.test(n) && n !== '99').sort((a, b) => a - b);
  // the box of an attachment, in skeleton space
  function attachmentBox(S, slot) {
    const a = slot?.getAttachment(); if (!a || !(a instanceof S.RegionAttachment || a instanceof S.MeshAttachment)) return null;
    const n = a instanceof S.RegionAttachment ? 8 : a.worldVerticesLength, v = new Float32Array(n);
    if (a instanceof S.RegionAttachment) a.computeWorldVertices(slot, v, 0, 2); else a.computeWorldVertices(slot, 0, n, v, 0, 2);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (let i = 0; i < n; i += 2) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); y0 = Math.min(y0, v[i + 1]); y1 = Math.max(y1, v[i + 1]) }
    return {x0, y0, x1, y1};
  }
  // Each rig's expressions (its numbered animations, 99 being the blink) and a picture of each, framed on the face
  // picture (the slot the expressions swap: "00" on the rigs seen), drawn once per rig on a small canvas of our own.
  const faceJobs = new Map();
  let faceGL = null;
  function faces(spine) {
    if (faceJobs.has(spine)) return faceJobs.get(spine);
    const job = (async () => {
      const S = await kit().loadSpineRuntime();
      if (!faceGL) {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 112;
        const gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true});
        if (!gl) return [];
        faceGL = {canvas, gl, renderer: new S.SceneRenderer(canvas, gl)};
      }
      const rig = await loadRig(faceGL.gl, spine); if (!rig) return [];
      const sd = rig.data, names = faceNames(sd);
      const sk = new S.Skeleton(sd); if (sd.skins.length) sk.setSkinByName(sd.skins[0].name);
      const pose = name => { sk.setToSetupPose(); sd.findAnimation(name).apply(sk, 0, 0, false, null, 1, S.MixBlend.setup, S.MixDirection.mixIn); sk.updateWorldTransform(S.Physics.reset) };
      const faceSlot = names.length ? sd.findAnimation(names[0]).timelines.find(t => t.attachmentNames)?.slotIndex : null;
      if (names.length) pose(names.includes('01') ? '01' : names[0]); else { sk.setToSetupPose(); sk.updateWorldTransform(S.Physics.reset) }
      const off = new S.Vector2(), size = new S.Vector2(); sk.getBounds(off, size, []);
      const fb = faceSlot != null ? attachmentBox(S, sk.slots[faceSlot]) : null;
      const span = fb ? Math.max(fb.x1 - fb.x0, fb.y1 - fb.y0) * 1.55 : size.x * .34;
      const cx = fb ? (fb.x0 + fb.x1) / 2 : off.x + size.x / 2, cy = fb ? fb.y0 + (fb.y1 - fb.y0) * .62 : off.y + size.y * .8;
      const {canvas, gl, renderer} = faceGL, W = canvas.width, out = [];
      for (const name of names) {
        pose(name);
        const s = W / span; sk.scaleX = sk.scaleY = s; sk.x = W / 2 - cx * s; sk.y = W / 2 - cy * s; sk.updateWorldTransform(S.Physics.reset);
        renderer.camera.setViewport(W, W); renderer.camera.position.x = W / 2; renderer.camera.position.y = W / 2; renderer.camera.update();
        gl.viewport(0, 0, W, W); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        renderer.begin(); renderer.drawSkeleton(sk, false); renderer.end();
        out.push({name, url: canvas.toDataURL('image/webp', .85)});
        sk.scaleX = sk.scaleY = 1;
      }
      for (const p of rig.atlas.pages) p.texture?.dispose?.();
      return out;
    })().catch(() => []);
    faceJobs.set(spine, job);
    return job;
  }

  /* ---------- who stands where, line by line ---------- */
  // The stage while a line shows: every cast member's place (x across 0-1, y up as a share of the height, size,
  // flipped), whether they are on stage and their face. It starts from the cast's own settings ("Scene start"); a
  // line's `stage` changes any of these from that line on; the speaker comes on stage with their line, and an exit
  // motion takes them off after it.
  const speakerOf = line => line && (line.kind === 'say' || line.kind === 'in') ? castOf(line.cast) || null : null;
  const copyState = st => Object.fromEntries(Object.entries(st).map(([k, v]) => [k, {...v}]));
  function startState() {
    const st = {};
    for (const c of doc.cast) st[c.key] = {x: c.x, y: c.y, s: c.s, flip: !!c.flip, on: c.on !== false, face: c.face || '01'};
    return st;
  }
  function applyLine(st, line) {
    for (const [k, v] of Object.entries(line.stage || {})) if (st[k]) Object.assign(st[k], v);
    const c = speakerOf(line);
    if (c && st[c.key]) { st[c.key].on = true; if (line.face) st[c.key].face = line.face }
  }
  function afterLine(st, line) { const c = speakerOf(line); if (c && st[c.key] && /^(dl|dr|hide)$/.test(line.motion)) st[c.key].on = false }
  function stateAt(i) {
    const st = startState();
    for (let j = 0; j <= i && j < doc.lines.length; j++) { if (j) afterLine(st, doc.lines[j - 1]); applyLine(st, doc.lines[j]) }
    return st;
  }

  /* ---------- the scene, as script steps ---------- */
  const words = t => [t, t, t, t];
  const moved = (a, b) => a.x !== b.x || a.y !== b.y || a.s !== b.s || a.flip !== b.flip;
  function build() {
    const base = kit().speakerBase();
    // every cast member speaks as a speaker of its own: the rig's, under the name given here
    const extra = doc.cast.map(c => { const s = speakers()[c.who]; return {...s, key: 'maker_' + c.key, n: c.name?.trim() ? words(c.name.trim()) : s.n, nick: c.nick?.trim() ? words(c.nick.trim()) : s.nick} });
    const who = c => base + doc.cast.indexOf(c);
    const mkpos = (c, p, ms) => ['mkpos', c.slot, +p.x.toFixed(4), +p.y.toFixed(4), +p.s.toFixed(3), p.flip ? 1 : 0, ms];
    const steps = [{bg: {ids: [doc.bg || 'black'], mode: 'image'}, ...(doc.bgm ? {bgm: doc.bgm} : {}), tr: ['fadein', 600], c: []}];
    const st = startState();
    for (const c of doc.cast) if (st[c.key].on) steps.push({slot: c.slot, who: who(c), face: st[c.key].face, c: [mkpos(c, st[c.key], 0)]});
    if (steps.length > 1) steps.push({c: [['wait', '400']]});
    const at = [];
    doc.lines.forEach((line, i) => {
      if (i) afterLine(st, doc.lines[i - 1]);
      const prev = copyState(st); applyLine(st, line);
      const sp = speakerOf(line), cmds = [];
      at.push(steps.length);
      // the others: come on (a step of their own, so their portrait loads), go off, or move
      for (const c of doc.cast) {
        if (c === sp) continue;
        const a = prev[c.key], b = st[c.key];
        if (!a.on && b.on) steps.push({slot: c.slot, who: who(c), face: b.face, c: [mkpos(c, b, 0)]});
        else if (a.on && !b.on) cmds.push(['act', c.slot, 'hide']);
        else if (a.on && b.on && moved(a, b)) cmds.push(mkpos(c, b, 400));
      }
      let text = line.text || '';
      if (line.jitter > 0 && text) text = `[vib=${line.jitter}]${text}[/vib]`;
      const step = {t: words(text), c: cmds};
      if (sp) {
        const a = prev[sp.key], b = st[sp.key];
        Object.assign(step, {slot: sp.slot, who: who(sp)});
        if (line.face || !a.on) step.face = b.face;
        if (!a.on) cmds.push(mkpos(sp, b, 0)); else if (moved(a, b)) cmds.push(mkpos(sp, b, 400));
        if (line.motion) cmds.push(['act', sp.slot, line.motion]);
        if (line.emoji) { const e = data.emoji.find(x => x.res === line.emoji); if (e) cmds.push(['em', sp.slot, e]) }
      }
      if (line.shake) cmds.push(['dialogshake' + line.shake]);
      if (line.kind === 'say' || line.kind === 'narr') {
        step.k = sp ? 'say' : 'narr';
        if (line.size !== 100) cmds.push(['fontsize', String(Math.round(DIALOG_SIZE * line.size / 100))]);
        if (line.speed !== 100) cmds.push(['serialspeed', String(Math.max(2, Math.round(30 * 100 / line.speed)))]);
      } else {
        step.k = 'msg'; step.side = line.kind === 'out' ? 'right' : 'left';
        if (line.size !== 100) step.fs = line.size / 100;
        if (line.kind === 'in' && line.typing > 0) step.typing = line.typing;
        if (!sp) step.who = null;
      }
      steps.push(step);
    });
    return {scene: {id: 'Maker_' + uid(), steps}, extra, at};
  }
  function play(from = 0) {
    if (!doc.lines.length) return;
    const {scene, extra, at} = build();
    window.AstraeStory.custom(scene, doc.title || 'My scene', extra, from > 0 ? at[from] : 0);
  }

  /* ---------- the live stage ---------- */
  // Background, the portraits (the player's own layout: FRAME, at each one's place), the dialogue box or the phone
  // for the line being edited. Drag a portrait to place it, wheel over it to size it; its toolbar flips or hides it.
  let sel = -1, selChar = null;         // the line being edited (-1: the scene start) and the picked character
  const pv = {chars: new Map(), rigs: new Map(), st: {}, raf: 0, last: 0};
  function stage() {
    if (pv.stage) return pv.stage;
    pv.bg = el('img', {class: 'mk-bg', alt: '', draggable: false});
    pv.bg.onload = () => pv.bg.classList.toggle('sq', pv.bg.naturalWidth === pv.bg.naturalHeight);     // square textures hold 4:3 art, as in the player
    pv.canvas = el('canvas', {class: 'mk-chars'});
    pv.name = el('div', {class: 'vn-name'}); pv.nick = el('div', {class: 'vn-nick'}); pv.text = el('div', {class: 'vn-text'});
    pv.dialog = el('div', {class: 'vn-dialog mk-dialog'}, pv.name, pv.nick, pv.text);
    pv.phone = el('div', {class: 'mk-phone'});
    pv.tools = el('div', {class: 'mk-chartools', hidden: true});
    pv.where = el('div', {class: 'mk-where'});
    pv.stage = el('div', {class: 'mk-stage'}, pv.bg, pv.canvas, pv.phone, pv.dialog, pv.tools, pv.where);
    let drag = null;
    pv.stage.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('.mk-chartools')) return;
      const key = hit(e);
      selChar = key; drawTools();
      for (const b of document.querySelectorAll('.mk-caststrip [data-key]')) b.classList.toggle('picked', b.dataset.key === selChar);
      if (!key) return;
      const p = pv.st[key];
      drag = {key, x: e.clientX, y: e.clientY, px: p.x, py: p.y, moved: false};
      pv.stage.setPointerCapture(e.pointerId); pv.stage.classList.add('dragging');
    });
    pv.stage.addEventListener('pointermove', e => {
      if (!drag) { pv.stage.style.cursor = hit(e) ? 'grab' : ''; return }
      const r = pv.stage.getBoundingClientRect(), dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      // hold Shift to move across only
      place(drag.key, {x: +Math.min(1.25, Math.max(-.25, drag.px + dx / r.width)).toFixed(4), y: e.shiftKey ? drag.py : +Math.min(.6, Math.max(-.8, drag.py - dy / r.height)).toFixed(4)}, 'drag');
    });
    const end = () => { if (drag) { drag = null; pv.stage.classList.remove('dragging'); refreshList() } };
    pv.stage.addEventListener('pointerup', end); pv.stage.addEventListener('pointercancel', end);
    pv.stage.addEventListener('wheel', e => {
      const key = hit(e) || (selChar && pv.st[selChar]?.on ? selChar : null); if (!key) return;
      e.preventDefault();
      place(key, {s: +Math.min(3, Math.max(.3, pv.st[key].s * Math.exp(-e.deltaY * .0012))).toFixed(3)}, 'size');
    }, {passive: false});
    new IntersectionObserver(([e]) => { pv.visible = e.isIntersecting; if (pv.visible) wake() }).observe(pv.stage);
    return pv.stage;
  }
  // the character under the pointer: the front one whose drawn box holds it
  function hit(e) {
    const r = pv.canvas.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    for (const key of [...drawOrder()].reverse()) {
      const b = pv.chars.get(key)?.box;
      if (b && pv.st[key]?.on && x >= b.l && x <= b.r && y >= b.t && y <= b.b) return key;
    }
    return null;
  }
  const drawOrder = () => { const sp = speakerOf(doc.lines[sel])?.key; return doc.cast.map(c => c.key).sort((a, b) => (a === sp) - (b === sp)) };
  // a change of place, size, flip or presence: the scene start's own settings, else the line's (from it on)
  function place(key, patch, tag) {
    const line = doc.lines[sel];
    if (!line) Object.assign(castOf(key), patch);
    else line.stage[key] = {...(line.stage[key] || {}), ...patch};
    commit(tag + ':' + key + ':' + sel);
    syncStage();
  }
  function resetPlace(key) {
    const line = doc.lines[sel];
    if (!line) Object.assign(castOf(key), {x: SLOT_X[castOf(key).slot] ?? .5, y: 0, s: 1, flip: false});
    else delete line.stage[key];
    commit(); syncStage(); refreshList();
  }
  const rigFor = spine => { if (!pv.rigs.has(spine)) pv.rigs.set(spine, loadRig(pv.gl, spine).catch(() => null)); return pv.rigs.get(spine) };
  async function syncStage() {
    if (!pv.stage) return;
    const line = doc.lines[sel], st = pv.st = stateAt(sel);
    // background
    const bg = doc.bg ? (() => { const a = L.asset(doc.bg); return a ? href(a.files?.[0] || a.thumbnail) : '' })() : '';
    if (pv.bg.dataset.src !== bg) { pv.bg.dataset.src = bg; if (bg) pv.bg.src = bg; else pv.bg.removeAttribute('src'); pv.bg.hidden = !bg }
    // the line's text: the dialogue box (the player's own classes) or the phone run it belongs to
    const K = kit(), phone = line && (line.kind === 'in' || line.kind === 'out');
    pv.dialog.classList.toggle('on', !!line && !phone); pv.dialog.classList.toggle('narr', line?.kind === 'narr' || (line?.kind === 'say' && !speakerOf(line)));
    pv.phone.classList.toggle('on', !!phone);
    if (line && !phone) {
      const c = speakerOf(line), s = c && speakers()[c.who];
      pv.name.textContent = c ? shownName(c) : ''; pv.nick.textContent = c ? (c.nick?.trim() || (s?.nick ? pickText(s.nick) : '')) : '';
      const size = line.size !== 100 ? DIALOG_SIZE * line.size / 100 : 0;
      pv.text.style.fontSize = size ? `${size * 100 / 3120}cqw` : ''; pv.text.style.lineHeight = size ? `${(size + 12) * 100 / 3120}cqw` : '';
      pv.text.innerHTML = K.storyHTML(line.jitter > 0 && line.text ? `[vib=${line.jitter}]${line.text}[/vib]` : line.text || ' ');
      K.vibrate(pv.text, false);
    }
    if (phone) {
      let a = sel; while (a > 0 && /^(in|out)$/.test(doc.lines[a - 1].kind)) a--;
      pv.phone.replaceChildren(el('div', {class: 'mk-phonebar', text: 'MAIL'}), ...doc.lines.slice(a, sel + 1).map(l => {
        const b = el('div', {class: 'mk-bub ' + l.kind}), c = castOf(l.cast);
        if (l.kind === 'in') b.append(el('small', {text: c ? shownName(c) : ''}));
        const t = el('span', {style: l.size !== 100 ? `font-size:${l.size}%` : ''}); t.innerHTML = K.storyHTML(l.jitter > 0 ? `[vib=${l.jitter}]${l.text}[/vib]` : l.text || ' ');
        K.vibrate(t, false); b.append(t);
        return b;
      }));
      pv.phone.scrollTop = pv.phone.scrollHeight;
    }
    pv.where.textContent = line ? `Line ${sel + 1} of ${doc.lines.length}` : 'Scene start';
    // portraits: load what is needed, set faces
    if (!pv.gl) {
      const S = await K.loadSpineRuntime();
      if (!pv.gl) { pv.gl = pv.canvas.getContext('webgl', {alpha: true, premultipliedAlpha: false, antialias: true}); if (!pv.gl) return; pv.renderer = new S.SceneRenderer(pv.canvas, pv.gl) }
    }
    for (const c of doc.cast) {
      const p = st[c.key]; if (!p?.on) continue;
      let ch = pv.chars.get(c.key);
      if (!ch || ch.spine !== c.spine) {
        ch = {spine: c.spine}; pv.chars.set(c.key, ch);
        rigFor(c.spine).then(rig => {
          if (!rig || pv.chars.get(c.key) !== ch) return;
          const S = window.spine, sd = rig.data;
          ch.skeleton = new S.Skeleton(sd); if (sd.skins.length) ch.skeleton.setSkinByName(sd.skins[0].name);
          ch.skeleton.setToSetupPose(); ch.skeleton.updateWorldTransform(S.Physics.reset);
          ch.state = new S.AnimationState(new S.AnimationStateData(sd)); ch.state.data.defaultMix = .15;
          if (sd.findAnimation('Idle')) ch.state.setAnimation(0, 'Idle', true);
          ch.data = sd; ch.face = null; setFace(ch, pv.st[c.key]?.face); wake();
        });
      } else setFace(ch, p.face);
    }
    for (const key of [...pv.chars.keys()]) if (!castOf(key)) pv.chars.delete(key);
    drawTools(); wake();
  }
  const setFace = (ch, face) => { if (ch.data && face && face !== ch.face && ch.data.findAnimation(face)) { ch.state.setAnimation(2, face, false).mixDuration = 0; ch.face = face } };
  const wake = () => { if (!pv.raf && pv.gl) pv.raf = requestAnimationFrame(frame) };
  function frame(now) {
    pv.raf = 0;
    if (!pv.stage?.isConnected || !pv.visible || !$('story')?.open) return;
    pv.raf = requestAnimationFrame(frame);
    const S = window.spine, F = kit().FRAME, dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(pv.canvas.clientWidth * dpr), h = Math.round(pv.canvas.clientHeight * dpr);
    if (!w || !h) return;
    if (pv.canvas.width !== w || pv.canvas.height !== h) { pv.canvas.width = w; pv.canvas.height = h }
    const dt = Math.min(.05, (now - (pv.last || now)) / 1000); pv.last = now;
    const gl = pv.gl, r = pv.renderer;
    r.camera.setViewport(w, h); r.camera.position.x = w / 2; r.camera.position.y = h / 2; r.camera.update();
    gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    r.begin();
    const sp = speakerOf(doc.lines[sel])?.key, onCount = Object.values(pv.st).filter(p => p.on).length;
    for (const key of drawOrder()) {
      const p = pv.st[key], ch = pv.chars.get(key);
      if (!ch?.skeleton || !p?.on) { if (ch) ch.box = null; continue }
      const sk = ch.skeleton, base = h * F.unit;
      ch.state.update(dt); ch.state.apply(sk);
      sk.scaleX = base * p.s * (p.flip ? -1 : 1); sk.scaleY = base * p.s;
      sk.x = p.x * w; sk.y = h * F.root + p.y * h;
      const k = sp && sp !== key && onCount > 1 ? .78 : 1;          // the speaker's partners dim, as in the player
      sk.color.set(k, k, k, 1);
      sk.updateWorldTransform(S.Physics.update);
      r.drawSkeleton(sk, false);
      ch.box = bodyBox(S, sk, w, h, dpr);
    }
    r.end();
    kit().shakeLetters(pv.stage, now, pv.stage.clientWidth / 3120);
    positionTools();
  }
  // the drawn box of a portrait (its pictures, not its particles), in CSS pixels from the canvas's top left
  function bodyBox(S, sk, w, h, dpr) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const slot of sk.drawOrder) {
      if (/particle|light|fx|effect|glow/i.test(slot.data.name) || !slot.bone.active) continue;
      const b = attachmentBox(S, slot); if (!b) continue;
      x0 = Math.min(x0, b.x0); x1 = Math.max(x1, b.x1); y0 = Math.min(y0, b.y0); y1 = Math.max(y1, b.y1);
    }
    if (x0 === Infinity) return null;
    return {l: Math.max(0, x0) / dpr, r: Math.min(w, x1) / dpr, t: Math.max(0, h - y1) / dpr, b: Math.min(h, h - y0) / dpr};
  }
  // the picked character's toolbar, over their head
  function drawTools() {
    const c = selChar && castOf(selChar), p = c && pv.st[c.key];
    pv.tools.hidden = !c || !p?.on;
    if (pv.tools.hidden) return;
    const line = doc.lines[sel], here = line ? line.stage[c.key] : null, isSpeaker = speakerOf(line) === c;
    const btn = (title, text, fn, dis) => el('button', {type: 'button', title, disabled: dis || null, onclick: e => { e.stopPropagation(); fn() }}, text);
    pv.tools.replaceChildren(el('b', {text: shownName(c)}),
      btn('Flip', '⇋', () => place(c.key, {flip: !p.flip}, 'flip')),
      btn('Smaller (or scroll)', '−', () => place(c.key, {s: +Math.max(.3, p.s / 1.12).toFixed(3)}, 'size')),
      btn('Bigger (or scroll)', '+', () => place(c.key, {s: +Math.min(3, p.s * 1.12).toFixed(3)}, 'size')),
      btn(line ? 'Back to where they were before this line' : 'Back to the default place', '↺', () => resetPlace(c.key), line ? !here : false),
      btn(isSpeaker ? 'They speak this line, so they are on stage' : 'Take off stage from here', '✕', () => { place(c.key, {on: false}, 'on'); selChar = null; refreshList() }, isSpeaker));
    positionTools();
  }
  function positionTools() {
    if (pv.tools.hidden) return;
    const b = pv.chars.get(selChar)?.box; if (!b) return;
    const W = pv.stage.clientWidth, tw = pv.tools.offsetWidth;
    pv.tools.style.left = Math.max(4, Math.min(W - tw - 4, (b.l + b.r) / 2 - tw / 2)) + 'px';
    pv.tools.style.top = Math.max(4, b.t + 6) + 'px';
  }

  /* ---------- the editor ---------- */
  let root = null;
  const select = (options, value, onchange, attrs = {}) => el('select', {...attrs, onchange: e => onchange(e.target.value)},
    ...options.map(([v, t]) => el('option', {value: v, selected: v === value || null}, t)));
  const range = (label, min, max, step, value, fmt, oninput) => {
    const out = el('output', {text: fmt(value)});
    return el('label', {class: 'mk-range'}, el('span', {text: label}),
      el('input', {type: 'range', min, max, step, value, oninput: e => { out.textContent = fmt(Number(e.target.value)); oninput(Number(e.target.value)) }}), out);
  };
  function render(into) {
    root = into;
    if (!data) { into.replaceChildren(el('p', {class: 'meta', text: 'Loading the cast…'})); load().then(() => root === into && render(into)).catch(() => into.replaceChildren(el('p', {class: 'meta', text: 'The line maker could not load its data.'}))); return }
    doc.cast = doc.cast.filter(c => speakers()[c.who]);
    if (sel >= doc.lines.length) sel = doc.lines.length - 1;
    pv.castStrip = el('div', {class: 'mk-caststrip'});
    pv.list = el('ol', {class: 'mk-lines'});
    into.replaceChildren(el('div', {class: 'mk', tabindex: -1, onkeydown: keys},
      header(),
      el('div', {class: 'mk-main'},
        el('div', {class: 'mk-left'}, stage(), pv.castStrip,
          el('p', {class: 'mk-tip', text: 'Drag a character to place them (Shift: across only), scroll over them to resize. Changes apply from the selected line on.'})),
        el('div', {class: 'mk-right'}, pv.list,
          el('div', {class: 'mk-addrow'},
            el('button', {type: 'button', class: 'mk-add', onclick: () => addLine(doc.lines.length - 1)}, '+ Add line'),
            el('button', {type: 'button', class: 'mk-add', onclick: pasteScript}, 'Paste a script…'))))));
    refreshList(); syncStage();
  }
  const refresh = () => root && render(root);
  function header() {
    const bgBtn = el('button', {type: 'button', class: 'mk-bgbtn', title: 'Background', onclick: () => picker('bg')},
      doc.bg ? el('img', {src: thumb(doc.bg), alt: ''}) : el('span', {class: 'mk-none', text: 'Black'}),
      el('span', {text: doc.bg ? assetName(doc.bg) : 'Background'}));
    return el('div', {class: 'mk-top'},
      el('input', {class: 'mk-title', type: 'text', value: doc.title, maxlength: 80, 'aria-label': 'Title', oninput: e => { doc.title = e.target.value; commit('title') }}),
      bgBtn,
      select([['', 'No music'], ...data.bgms.map(id => [id, assetName(id)])
        .sort((a, b) => /^AMB/.test(a[1]) - /^AMB/.test(b[1]) || a[1].localeCompare(b[1], undefined, {numeric: true}))], doc.bgm || '', v => { doc.bgm = v || null; commit() }, {class: 'mk-music', 'aria-label': 'Music'}),
      el('div', {class: 'mk-acts'},
        el('button', {type: 'button', class: 'btn', title: 'Undo (Ctrl+Z)', disabled: !past.length || null, onclick: () => undo()}, '↶'),
        el('button', {type: 'button', class: 'btn', title: 'Redo (Ctrl+Y)', disabled: !future.length || null, onclick: () => undo(true)}, '↷'),
        el('button', {type: 'button', class: 'btn', onclick: exportScene, title: 'Save the scene as a file'}, 'Export'),
        el('label', {class: 'btn', title: 'Open a scene file'}, 'Import', el('input', {type: 'file', accept: '.json,application/json', hidden: true, onchange: importScene})),
        el('button', {type: 'button', class: 'btn', onclick: () => { if (confirm('Start a new scene? This one will be cleared (Undo brings it back).')) { doc = blank(); sel = -1; commit(); refresh() } }}, 'New'),
        el('button', {type: 'button', class: 'btn primary', disabled: !doc.lines.length || null, onclick: () => play(Math.max(0, sel))}, icon('play'), sel > 0 ? 'Play from line ' + (sel + 1) : 'Play')));
  }
  // the cast under the stage: pick, rename, bring on / take off at the selected line, remove
  function castStrip() {
    const line = doc.lines[sel], sp = speakerOf(line);
    pv.castStrip.replaceChildren(...doc.cast.map(c => {
      const p = pv.st[c.key] || {};
      return el('div', {class: 'mk-castchip' + (selChar === c.key ? ' picked' : '') + (p.on ? '' : ' off'), 'data-key': c.key},
        el('button', {type: 'button', class: 'mk-castpick', title: 'Pick on the stage', onclick: () => { selChar = c.key; drawTools(); castStrip() }}, avatar(c)),
        el('input', {type: 'text', value: c.name || '', placeholder: rigName(c), title: 'Name in the dialogue box', oninput: e => { c.name = e.target.value; commit('name:' + c.key); syncStage() }, onchange: refreshList}),
        el('button', {type: 'button', class: 'mk-eye', title: c === sp ? 'Speaks this line' : p.on ? 'On stage here: click to take off' : 'Off stage here: click to bring on',
          disabled: c === sp || null, onclick: () => { place(c.key, {on: !p.on}, 'on'); castStrip(); refreshList() }}, p.on ? '●' : '○'),
        el('button', {type: 'button', class: 'mk-x', title: 'Remove ' + shownName(c) + ' from the scene', onclick: () => removeCast(c)}, '×'));
    }), doc.cast.length < MAX_CAST ? el('button', {type: 'button', class: 'mk-castadd', onclick: () => picker('cast')}, '+ Character') : null);
  }
  function removeCast(c) {
    if (doc.lines.some(l => l.cast === c.key) && !confirm(`Remove ${shownName(c)}? Their lines become narration.`)) return;
    doc.cast = doc.cast.filter(x => x !== c);
    for (const l of doc.lines) { if (l.cast === c.key) l.cast = null; delete l.stage[c.key] }
    if (selChar === c.key) selChar = null;
    commit(); refresh();
  }
  function addCast(rig) {
    const used = new Set(doc.cast.map(x => x.slot)), slot = [1, 2, 3, 4, 5, 6, 7, 8].find(n => !used.has(n));
    const xs = doc.cast.map(x => x.x), x = [.5, .3, .7, .15, .85, .4, .6, .05].find(v => xs.every(o => Math.abs(o - v) > .08)) ?? .5;
    const c = {key: uid(), who: rig.who, spine: rig.spine, cid: rig.cid, slot, x, y: 0, s: 1, flip: false, on: true, face: '01', name: ''};
    doc.cast.push(c);
    return c;
  }

  /* --- the lines --- */
  function selectLine(i, focus = false) {
    sel = i; selChar = null; refreshList(); syncStage();
    root?.querySelector('.mk-top .btn.primary')?.replaceWith(header().querySelector('.btn.primary'));
    if (focus) root?.querySelector('.mk-line.sel textarea')?.focus();
    root?.querySelector(sel < 0 ? '.mk-open' : '.mk-line.sel')?.scrollIntoView({block: 'nearest'});
  }
  function addLine(after, init = {}) {
    const line = {...newLine(doc.lines[after] || doc.lines.at(-1)), ...init};
    doc.lines.splice(after + 1, 0, line); commit(); selectLine(after + 1, true);
  }
  function refreshList() {
    if (!pv.list) return;
    pv.st = stateAt(sel);
    castStrip();
    pv.list.replaceChildren(el('li', {class: 'mk-open' + (sel < 0 ? ' sel' : ''), onclick: () => selectLine(-1)},
      el('b', {text: 'Scene start'}), el('small', {text: 'who is on stage, and where, before the first line'})),
      ...doc.lines.map((line, i) => i === sel ? lineEditor(line, i) : lineRow(line, i)));
    const ta = pv.list.querySelector('textarea'); if (ta) grow(ta);
  }
  const KIND_MARK = {say: '', narr: 'Narration', in: 'Phone', out: 'Phone · sent'};
  function lineRow(line, i) {
    const c = castOf(line.cast), shown = line.kind === 'narr' || line.kind === 'out' ? null : c;
    const marks = [Object.keys(line.stage || {}).length ? '⇄' : '', line.jitter || /\[vib/.test(line.text) ? '≋' : '', line.motion ? '↯' : ''].filter(Boolean).join(' ');
    const row = el('li', {class: 'mk-row', draggable: true, 'data-i': i, onclick: () => selectLine(i)},
      el('span', {class: 'mk-grip', title: 'Drag to reorder', text: '⋮⋮'}),
      el('span', {class: 'mk-num', text: String(i + 1)}),
      avatar(shown, 'mk-ic small'),
      el('span', {class: 'mk-rowtext'}, el('b', {text: shown ? shownName(shown) : line.kind === 'out' ? 'You' : 'Narration'}),
        KIND_MARK[line.kind] && line.kind !== 'narr' ? el('em', {text: KIND_MARK[line.kind]}) : null,
        el('span', {text: plain(line.text) || '…'})),
      marks ? el('span', {class: 'mk-marks', text: marks, title: 'Moves characters · jitter · motion'}) : null,
      el('span', {class: 'mk-rowtools'},
        el('button', {type: 'button', title: 'Play from here', onclick: e => { e.stopPropagation(); play(i) }}, icon('play')),
        el('button', {type: 'button', title: 'Delete', onclick: e => { e.stopPropagation(); doc.lines.splice(i, 1); if (sel > i) sel--; commit(); refreshList(); syncStage() }}, '×')));
    // reorder by dragging
    row.addEventListener('dragstart', e => { e.dataTransfer.setData('text/plain', String(i)); e.dataTransfer.effectAllowed = 'move'; row.classList.add('lifting') });
    row.addEventListener('dragend', () => row.classList.remove('lifting'));
    row.addEventListener('dragover', e => { e.preventDefault(); const r = row.getBoundingClientRect(); row.classList.toggle('drop-above', e.clientY < r.top + r.height / 2); row.classList.toggle('drop-below', e.clientY >= r.top + r.height / 2) });
    row.addEventListener('dragleave', () => row.classList.remove('drop-above', 'drop-below'));
    row.addEventListener('drop', e => {
      e.preventDefault(); const from = Number(e.dataTransfer.getData('text/plain')), below = row.classList.contains('drop-below');
      row.classList.remove('drop-above', 'drop-below');
      if (!Number.isInteger(from) || from === i) return;
      const [line] = doc.lines.splice(from, 1); let to = i + (below ? 1 : 0); if (from < to) to--;
      const picked = doc.lines[sel] || null; doc.lines.splice(to, 0, line); sel = picked ? doc.lines.indexOf(picked) : sel;
      commit(); refreshList(); syncStage();
    });
    return row;
  }
  function lineEditor(line, i) {
    const c = castOf(line.cast), withSpeaker = line.kind === 'say' || line.kind === 'in';
    const set = (patch, tag = '', redraw = false) => { Object.assign(line, patch); commit(tag && tag + ':' + line.id); syncStage(); if (redraw) refreshList() };
    // speaker: one click on a cast face; + brings a new character in for this line
    const chips = el('div', {class: 'mk-speakers', role: 'group', 'aria-label': 'Who says it'},
      ...doc.cast.map(x => el('button', {type: 'button', class: 'mk-spk', title: shownName(x), 'aria-pressed': String(x === c), onclick: () => set({cast: x.key, face: ''}, '', true)}, avatar(x), el('span', {text: shownName(x)}))),
      doc.cast.length < MAX_CAST ? el('button', {type: 'button', class: 'mk-spk add', title: 'A new character for this line', onclick: () => picker('cast', n => { line.cast = n.key; line.face = '' })}, '+') : null);
    const kinds = el('div', {class: 'mk-kinds', role: 'group', 'aria-label': 'Kind of line'}, ...KINDS.map(([k, t]) => el('button', {type: 'button', 'aria-pressed': String(line.kind === k), onclick: () => set({kind: k}, '', true)}, t)));
    // face: the current one's picture; a click opens all of them
    const faceBtn = el('button', {type: 'button', class: 'mk-facebtn', title: 'Face for this line', disabled: !c || !withSpeaker || null}, el('span', {class: 'mk-faceimg'}), el('span', {text: 'Face'}));
    const shownFace = () => line.face || stateAt(i)[c?.key]?.face || '01';
    if (c && withSpeaker) faces(c.spine).then(list => { const f = list.find(x => x.name === shownFace()); faceBtn.firstChild.replaceChildren(f?.url ? el('img', {src: f.url, alt: ''}) : el('span', {text: shownFace()})); faceBtn.lastChild.textContent = line.face ? 'Face ' + line.face : 'Face (same)' });
    faceBtn.onclick = () => facePopover(faceBtn, c, line.face, name => set({face: name}, '', true), true);
    // the text and its toolbar
    const ta = el('textarea', {rows: 2, placeholder: line.kind === 'narr' ? 'Narration…' : /in|out/.test(line.kind) ? 'Message…' : 'What do they say?', spellcheck: true});
    ta.value = line.text;
    ta.addEventListener('input', () => { line.text = ta.value; grow(ta); commit('text:' + line.id); syncStage() });
    ta.addEventListener('keydown', e => {
      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key === 'Enter') { e.preventDefault(); addLine(i) }
      else if (mod && (e.key === 'b' || e.key === 'B')) { e.preventDefault(); wrap(ta, line, '[b]', '[/b]') }
      else if (mod && (e.key === 'i' || e.key === 'I')) { e.preventDefault(); wrap(ta, line, '[i]', '[/i]') }
      else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); const j = i + (e.key === 'ArrowUp' ? -1 : 1); if (j >= 0 && j < doc.lines.length) selectLine(j, true) }
    });
    const tb = (title, label, fn, cls = '') => el('button', {type: 'button', class: cls, title, onmousedown: e => e.preventDefault(), onclick: e => fn(e.currentTarget)}, label);
    const toolbar = el('div', {class: 'mk-toolbar', role: 'toolbar', 'aria-label': 'Text formatting'},
      tb('Bold (Ctrl+B)', el('b', {text: 'B'}), () => wrap(ta, line, '[b]', '[/b]')),
      tb('Italic (Ctrl+I)', el('i', {text: 'I'}), () => wrap(ta, line, '[i]', '[/i]')),
      tb('Colour', el('span', {class: 'mk-colourdot'}), b => popover(b, el('div', {class: 'mk-swatches'},
        ...COLORS.map(h => el('button', {type: 'button', style: `--sw:#${h}`, title: '#' + h, onclick: () => { closePop(); wrap(ta, line, `[c][${h}]`, '[-][/c]') }})),
        el('label', {class: 'mk-custom', title: 'Any colour'}, '…', el('input', {type: 'color', value: '#ffe491', onchange: e => { closePop(); wrap(ta, line, `[c][${e.target.value.slice(1)}]`, '[-][/c]') }}))))),
      tb('Text size (the selection)', 'Aa', b => popover(b, el('div', {class: 'mk-menu'}, ...[[60, 'Tiny'], [80, 'Small'], [125, 'Big'], [160, 'Bigger'], [220, 'Huge']].map(([n, t]) =>
        el('button', {type: 'button', onclick: () => { closePop(); wrap(ta, line, `[sz=${n}]`, '[/sz]') }}, el('span', {style: `font-size:${Math.min(n, 170)}%`, text: t}), el('small', {text: n + '%'})))))),
      tb('Jitter (the selection)', '≋', b => popover(b, el('div', {class: 'mk-menu'}, ...[[1, 'Tremble'], [2, 'Shake'], [4, 'Strong'], [7, 'Wild']].map(([n, t]) =>
        el('button', {type: 'button', onclick: () => { closePop(); wrap(ta, line, `[vib=${n}]`, '[/vib]') }}, t, el('small', {text: String(n)})))))),
      el('i', {class: 'mk-sep'}),
      tb('Pause while typing', '⏸', b => popover(b, el('div', {class: 'mk-menu'}, ...[250, 500, 1000, 2000].map(ms =>
        el('button', {type: 'button', onclick: () => { closePop(); insert(ta, line, `[wa=${ms}]`) }}, (ms / 1000) + ' s'))))),
      c && withSpeaker ? tb('Change face here, mid-line', '☺', b => facePopover(b, c, '', name => insert(ta, line, `[sfa=${name}]`), false)) : null,
      tb('Remove formatting (the selection, else the whole line)', '⌫', () => clearFormat(ta, line)),
      el('span', {class: 'mk-tbnote', text: 'Ctrl+Enter: next line'}));
    // line-wide settings
    const settings = el('div', {class: 'mk-settings'},
      range('Size', 60, 180, 5, line.size, v => v + '%', v => set({size: v}, 'size')),
      range('Jitter', 0, 8, 1, line.jitter, v => v ? String(v) : 'Off', v => set({jitter: v}, 'jitter')),
      /in|out/.test(line.kind) ? null : range('Speed', 25, 300, 25, line.speed, v => v + '%', v => set({speed: v}, 'speed')),
      line.kind === 'in' ? range('Typing…', 0, 4000, 250, line.typing, v => v ? (v / 1000) + ' s' : 'Off', v => set({typing: v}, 'typing')) : null,
      withSpeaker && c ? select(MOTIONS, line.motion, v => set({motion: v}, '', true), {'aria-label': 'Motion'}) : null,
      withSpeaker && c ? select([['', 'No emoji'], ...data.emoji.map(e => [e.res, 'Emoji: ' + emojiName(e.res)])], line.emoji, v => set({emoji: v}), {'aria-label': 'Emoji'}) : null,
      /in|out/.test(line.kind) ? null : select(SHAKES, line.shake, v => set({shake: v}), {'aria-label': 'Box shake'}));
    const move = d => { const j = i + d; if (j < 0 || j >= doc.lines.length) return; [doc.lines[i], doc.lines[j]] = [doc.lines[j], doc.lines[i]]; sel = j; commit(); refreshList(); syncStage() };
    return el('li', {class: 'mk-line sel' + (/in|out/.test(line.kind) ? ' phone' : '')},
      el('div', {class: 'mk-linehead'}, el('span', {class: 'mk-num', text: String(i + 1)}), kinds,
        el('div', {class: 'mk-tools'},
          el('button', {type: 'button', title: 'Play from this line', onclick: () => play(i)}, icon('play')),
          el('button', {type: 'button', title: 'Move up (or drag a line)', disabled: !i || null, onclick: () => move(-1)}, '↑'),
          el('button', {type: 'button', title: 'Move down', disabled: i === doc.lines.length - 1 || null, onclick: () => move(1)}, '↓'),
          el('button', {type: 'button', title: 'Duplicate', onclick: () => { doc.lines.splice(i + 1, 0, {...structuredClone(line), id: uid()}); commit(); selectLine(i + 1) }}, '⧉'),
          el('button', {type: 'button', title: 'Delete', onclick: () => { doc.lines.splice(i, 1); sel = Math.min(i, doc.lines.length - 1); commit(); refreshList(); syncStage() }}, '×'))),
      withSpeaker ? el('div', {class: 'mk-who'}, chips, faceBtn) : null,
      toolbar, ta, settings);
  }
  const grow = ta => { ta.style.height = 'auto'; ta.style.height = Math.min(220, ta.scrollHeight + 2) + 'px' };
  // markup around the selection (or an empty pair at the caret, the caret inside)
  // a selection edge inside a tag ([c][ff5a5f]) moves out of it, so markup never splits
  function snap(v, i, back) {
    for (const m of v.matchAll(/\[c\]\[[0-9a-fA-F]{6}\]|\[-\]\[\/c\]|\[[^\][]*\]/g)) {
      const s = m.index, e = s + m[0].length;
      if (i > s && i < e) return back ? s : e;
    }
    return i;
  }
  function wrap(ta, line, open, close) {
    const v = ta.value, a = snap(v, ta.selectionStart, true), b = Math.max(a, snap(v, ta.selectionEnd, false));
    ta.value = v.slice(0, a) + open + v.slice(a, b) + close + v.slice(b);
    ta.focus(); ta.setSelectionRange(a + open.length, b + open.length);
    line.text = ta.value; grow(ta); commit(); syncStage();
  }
  function insert(ta, line, s) {
    const v = ta.value, a = snap(v, ta.selectionStart, false);
    ta.value = v.slice(0, a) + s + v.slice(Math.max(a, ta.selectionEnd));
    ta.focus(); ta.setSelectionRange(a + s.length, a + s.length);
    line.text = ta.value; grow(ta); commit(); syncStage();
  }
  function clearFormat(ta, line) {
    let a = ta.selectionStart, b = ta.selectionEnd;
    if (a === b) { a = 0; b = ta.value.length }
    const part = ta.value.slice(a, b).replace(/\[\/?(b|i|sz|vib|c|-)(=[^\]]*)?\](\[[0-9a-fA-F]{6}\])?/g, '');
    ta.value = ta.value.slice(0, a) + part + ta.value.slice(b);
    ta.focus(); ta.setSelectionRange(a, a + part.length);
    line.text = ta.value; grow(ta); commit(); syncStage();
  }
  // a small menu under a button, inside the Story dialog (the top layer)
  let pop = null;
  function closePop() { pop?.remove(); pop = null; document.removeEventListener('pointerdown', outside, true) }
  const outside = e => { if (pop && !pop.contains(e.target)) closePop() };
  function popover(anchor, content) {
    closePop();
    pop = el('div', {class: 'mk-pop'}, content);
    ($('story') || document.body).append(pop);
    const r = anchor.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    pop.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
    pop.style.top = (r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', outside, true));
  }
  function facePopover(anchor, c, current, pick, keep) {
    const grid = el('div', {class: 'mk-facegrid'}, el('p', {class: 'meta', text: 'Loading faces…'}));
    popover(anchor, grid);
    faces(c.spine).then(list => {
      grid.replaceChildren(
        keep ? el('button', {type: 'button', class: 'mk-face keep', 'aria-pressed': String(!current), title: 'Keep the face they have', onclick: () => { closePop(); pick('') }}, el('span', {text: 'Same'})) : null,
        ...list.map(f => el('button', {type: 'button', class: 'mk-face', title: 'Face ' + f.name, 'aria-pressed': String(f.name === current), onclick: () => { closePop(); pick(f.name) }},
          f.url ? el('img', {src: f.url, alt: ''}) : null, el('small', {text: f.name}))));
      if (!list.length) grid.replaceChildren(el('p', {class: 'meta', text: 'No expressions on this rig.'}));
    });
  }
  function keys(e) {
    if (e.target.closest('textarea, input, select')) return;
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.shiftKey && (e.key === 'z' || e.key === 'Z')) { e.preventDefault(); undo() }
    else if (mod && (e.key === 'y' || e.key === 'Y' || (e.shiftKey && (e.key === 'z' || e.key === 'Z')))) { e.preventDefault(); undo(true) }
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { const j = sel + (e.key === 'ArrowUp' ? -1 : 1); if (j >= -1 && j < doc.lines.length) { e.preventDefault(); selectLine(j) } }
  }

  /* ---------- a script pasted in one go ---------- */
  // "Name: text" lines; "Name (phone): text" a received message, "Me (phone): text" a sent one; a line of its own
  // without a name is narration. Names are matched to the cast, else to the game's characters (who join the cast).
  function pasteScript() {
    const dlg = el('dialog', {class: 'mk-pick mk-paste'}), close = () => dlg.close();
    const ta = el('textarea', {rows: 14, placeholder: 'Erin: Hi there!\nAnna (phone): Where are you?\nMe (phone): On my way.\nThe bell rang.\nAnna: [b]Finally![/b]'});
    const note = el('p', {class: 'meta'});
    const go = () => {
      const added = [], unknown = new Set(), lines = [];
      for (const raw of ta.value.split(/\r?\n/)) {
        const s = raw.trim(); if (!s) continue;
        const m = s.match(/^([^:：]{1,40}?)\s*(?:\((phone|msg|mail|text)\))?\s*[:：]\s*(.+)$/i);
        if (!m) { lines.push({kind: 'narr', cast: null, text: s}); continue }
        const [, name, phone, text] = m;
        if (/^(me|you|i|shunin|主任)$/i.test(name.trim())) { lines.push({kind: phone ? 'out' : 'narr', cast: null, text: phone ? text : `${name}: ${text}`}); continue }
        let c = findCast(name);
        if (!c && doc.cast.length < MAX_CAST) { const rig = findRig(name); if (rig) { c = addCast(rig); if (name.trim().toLowerCase() !== rigName(c).toLowerCase()) c.name = name.trim(); added.push(shownName(c)) } }
        if (!c) { unknown.add(name.trim()); lines.push({kind: 'narr', cast: null, text: `${name.trim()}: ${text}`}); continue }
        lines.push({kind: phone ? 'in' : 'say', cast: c.key, text});
      }
      if (!lines.length) return;
      const at = sel < 0 ? doc.lines.length : sel + 1;
      doc.lines.splice(at, 0, ...lines.map(l => ({...newLine(), ...l})));
      commit(); close(); sel = at; refresh(); syncStage();
      L.toast?.(`${lines.length} lines added` + (added.length ? ` · new: ${added.join(', ')}` : '') + (unknown.size ? ` · not found (kept as narration): ${[...unknown].join(', ')}` : ''));
    };
    dlg.append(el('div', {class: 'mk-pickhead'}, el('h3', {text: 'Paste a script'}), el('span', {class: 'grow'}),
      el('button', {type: 'button', class: 'btn ghost icon', 'aria-label': 'Close', onclick: close}, icon('x'))),
      el('div', {class: 'mk-pastebody'},
        el('p', {class: 'meta', text: 'One line each. "Name: text" for a spoken line, "Name (phone): text" for a message they send, "Me (phone): text" for one you send, and a line without a name for narration. Formatting like [b]…[/b] or [vib=3]…[/vib] works too. New lines go after the selected one.'}),
        ta, note,
        el('div', {class: 'mk-acts'}, el('button', {type: 'button', class: 'btn', onclick: close}, 'Cancel'), el('button', {type: 'button', class: 'btn primary', onclick: go}, 'Add lines'))));
    dlg.addEventListener('close', () => dropDialog(dlg));
    ($('story') || document.body).append(dlg);
    dlg.showModal(); ta.focus();
  }
  const norm = s => s.trim().toLowerCase();
  const findCast = name => doc.cast.find(c => norm(shownName(c)) === norm(name) || norm(rigName(c)) === norm(name))
    || doc.cast.find(c => norm(rigName(c)).split(/\s+/).includes(norm(name)));
  function findRig(name) {
    const n = norm(name), names = r => (speakers()[r.who].n || []).map(x => norm(x || ''));
    return data.cast.find(r => names(r).includes(n) && r.outfit === 1) || data.cast.find(r => names(r).includes(n))
      || data.cast.find(r => names(r).some(x => x.split(/\s+/).includes(n)) && r.outfit === 1) || data.cast.find(r => r.cid.toLowerCase() === n) || null;
  }

  /* ---------- pickers: a character (rig) or a background ---------- */
  // A closed modal is removed a moment later: the page's audio bar moves into the topmost modal (ui/catalog.js) and must
  // be back on the page first.
  const dropDialog = dlg => setTimeout(() => { const p = dlg.querySelector('#player'); if (p) document.body.append(p); dlg.remove() });
  function picker(kind, onPick = null) {
    const dlg = el('dialog', {class: 'mk-pick'}), close = () => dlg.close();
    const q = el('input', {type: 'search', placeholder: kind === 'bg' ? 'Search backgrounds' : 'Search characters'});
    const grid = el('div', {class: 'mk-grid ' + kind});
    const fill = () => {
      const t = q.value.trim().toLowerCase();
      if (kind === 'bg') {
        grid.replaceChildren(el('button', {type: 'button', class: 'mk-tile', onclick: () => { doc.bg = null; close(); commit(); refresh() }}, el('span', {class: 'mk-none', text: 'Black'}), el('small', {text: 'None'})),
          ...data.bgs.filter(id => !t || assetName(id).toLowerCase().includes(t)).map(id => el('button', {type: 'button', class: 'mk-tile', 'aria-pressed': String(id === doc.bg),
            onclick: () => { doc.bg = id; close(); commit(); refresh() }}, el('img', {src: thumb(id), alt: '', loading: 'lazy'}), el('small', {text: assetName(id)}))));
      } else {
        const used = new Set(doc.cast.map(c => c.spine));
        grid.replaceChildren(...data.cast.filter(c => !t || [pickText(speakers()[c.who].n), c.cid].join(' ').toLowerCase().includes(t)).map(c => {
          const ic = faceIcon(c.cid);
          return el('button', {type: 'button', class: 'mk-tile', disabled: used.has(c.spine) || null, onclick: () => {
            const n = addCast(c);
            if (onPick) onPick(n);
            else { if (!doc.lines.length) doc.lines.push(newLine()); for (const l of doc.lines) if (!l.cast && l.kind === 'say') l.cast = n.key }
            close(); commit(); refresh();
          }}, ic ? el('img', {src: ic, alt: '', loading: 'lazy'}) : el('span', {class: 'mk-none', text: '?'}),
            el('small', {text: pickText(speakers()[c.who].n) + (c.outfit > 1 ? ' · outfit ' + c.outfit : '')}));
        }));
      }
    };
    q.oninput = fill; fill();
    dlg.append(el('div', {class: 'mk-pickhead'}, el('h3', {text: kind === 'bg' ? 'Background' : 'Add a character'}), q,
      el('button', {type: 'button', class: 'btn ghost icon', 'aria-label': 'Close', onclick: close}, icon('x'))), grid);
    dlg.addEventListener('click', e => { if (e.target === dlg) close() });
    dlg.addEventListener('close', () => dropDialog(dlg));
    ($('story') || document.body).append(dlg);
    dlg.showModal(); q.focus();
  }

  /* ---------- files ---------- */
  function exportScene() {
    const blob = new Blob([JSON.stringify({astraeLineMaker: 2, ...doc}, null, 1)], {type: 'application/json'});
    const a = el('a', {href: URL.createObjectURL(blob), download: (doc.title || 'scene').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_') + '.json'});
    document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  async function importScene(e) {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      const j = JSON.parse(await f.text());
      if (!j || !Array.isArray(j.lines) || !Array.isArray(j.cast)) throw Error('not a line maker scene');
      const {astraeLineMaker, ...rest} = j;
      doc = migrate(rest); sel = -1; commit(); refresh();
    } catch (err) { alert('Could not open that file: ' + err.message) }
  }

  // Hidden until asked for: ten quick clicks on the site title (the brand link) show the Line maker tab, ten more hide it
  // again. A single click still goes home, a moment later. Kept per browser.
  const LAB = 'astrae-line-maker-on';
  let unlocked = (() => { try { return localStorage.getItem(LAB) === '1' } catch { return false } })();
  const brand = document.querySelector('.brand');
  if (brand) {
    let clicks = 0, timer = 0;
    brand.addEventListener('click', e => {
      if (e.ctrlKey || e.metaKey || e.shiftKey || e.button) return;       // a new tab or window: as usual
      e.preventDefault(); clearTimeout(timer); clicks++;
      if (clicks >= 10) {
        clicks = 0; unlocked = !unlocked;
        try { localStorage.setItem(LAB, unlocked ? '1' : '0') } catch {}
        L.toast?.(unlocked ? 'Line maker unlocked: find it in Story' : 'Line maker hidden');
        window.AstraeStory?.refresh();
        return;
      }
      timer = setTimeout(() => { if (clicks === 1) location.href = brand.href; clicks = 0 }, 450);
    });
  }
  window.AstraeStoryMaker = {render, unlocked: () => unlocked};
})();
