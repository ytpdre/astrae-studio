// Story library, reader and player for the Library page.
// Data: ui/story/index.json and ui/story/scenes/<id>.json (tools/build_story.py), made
// from the game's own story scripts. The player stages each script step the way the
// game does: background, music, sound, voice, Spine portraits in five slots with their
// expressions, emoji, camera moves, pop-up images, title cards and the dialogue box.
'use strict';
(() => {
  const L = window.AstraeLibrary;
  if (!L) return;
  const {el, icon, richHTML, asset, href, who, LANG_TAGS} = L;
  // The story player's own language: null follows the page's picker; a pick in the player holds while it stays open and
  // never changes the page (a change on the page, opening or closing the player go back to following it)
  let storyLang = null;
  const lang = () => storyLang ?? L.lang();
  const pick = t => storyLang == null ? L.pick(t) : t == null ? '' : typeof t === 'string' ? t : (t[storyLang] || t[2] || t.find(Boolean) || '');
  const $ = id => document.getElementById(id);
  const DATA = 'ui/story/';
  let index = null;
  const sceneCache = new Map();
  const loadIndex = () => index ? Promise.resolve(index) : fetch(DATA + 'index.json', {cache: 'no-cache'}).then(r => r.json()).then(j => (index = j));
  const loadScene = id => sceneCache.get(id) || (sceneCache.set(id, fetch(DATA + 'scenes/' + encodeURIComponent(id) + '.json', {cache: 'no-cache'}).then(r => { if (!r.ok) throw Error('Scene ' + id + ' is missing'); return r.json() })), sceneCache.get(id));
  const fileOf = id => { const a = id && asset(id); return a?.files?.[0] ? href(a.files[0]) : null };
  window.AstraeNGUI?.init({fileOf, href, sprite: n => 'ui/sprites/' + n + '.png'});
  const thumbOf = id => { const a = id && asset(id); return a ? href(a.thumbnail || a.files?.[0] || '') : null };
  const speaker = i => i == null ? null : index.speakers[i];
  // the name on a line: `as` when the box shows another name ("???") than the portrait's character in `who`
  const shownWho = step => step.as ?? step.who;
  const nameOf = i => { const s = speaker(i); return s ? pick(s.n) : '' };
  // A speaker's small icon: the character's own (Img_Character_Small); Shunin has none in the game, so theirs is drawn
  // from the Shunin_STI portrait (ui/icons/shunin.png)
  const speakerIcon = s => { if (!s?.cid) return null; if (/^Shunin/.test(s.cid)) return 'ui/icons/shunin.png'; const c = (window.ASTRAE_FACES || window.ASTRAE_CAST || []).find(x => x.id === s.cid); return c ? href(c.img) : null };
  // The story's own markup on top of the Library's: ruby, shaking text, [rs] replies.
  // The scripts write a line break as a literal backslash-n: a break inside a line; leading ones (full narration's
  // spacing before a paragraph, which its panel lays out itself) are dropped.
  const storyHTML = text => richHTML((text || '').replace(/^(?:\\n|\n)+/, '').replace(/\\n/g, '\n'))
    .replace(/\[ruby=([^\]]*)\]([\s\S]*?)\[\/ruby\]/g, '<ruby>$2<rt>$1</rt></ruby>')
    .replace(/\[sz=(\d+)\]/gi, '<span style="font-size:$1%">').replace(/\[\/sz\]/gi, '</span>')      // text size (the line maker's)
    .replace(/\[vib(?:=([\d.]+))?\]/gi, (m, n) => n ? `<span class="vib" data-s="${n}">` : '<span class="vib">').replace(/\[\/vib\]/gi, '</span>')
    // mid-line cues (the game's DialogLabel runs them as the text reaches them): [swa=ms] / [wa=ms] pause the typing,
    // [sfa=NN] changes the speaker's face, [ani=name] plays a motion, [em=label] shows an emoji. Kept as empty markers.
    .replace(/\[(swa|wa|sfa|ani|em)=([^\]]*)\]/gi, (m, k, v) => `<i class="cue" data-k="${k.toLowerCase()}" data-v="${v}"></i>`)
    .replace(/\[rs\]\s*/g, '').replace(/\[\/?[a-z]+(=[^\]]*)?\]/gi, '');
  const textOf = step => pick(step.t);
  // Shaking text, as the game's [vib] markup and #vibtext lines (the script parser wraps a #vibtext line in [vib]...[/vib]):
  // every character becomes its own box, moved each frame by shakeLetters(). Latin words stay unbreakable; CJK may wrap.
  function vibrate(node, all) {
    for (const root of all ? [node] : [...node.querySelectorAll('.vib')]) {
      const strength = root.dataset?.s;
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), texts = [];
      for (let n; (n = walk.nextNode());) if (!n.parentElement.closest('rt')) texts.push(n);
      for (const n of texts) {
        const f = document.createDocumentFragment();
        for (const part of n.data.split(/(\s+)/)) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { f.append(part); continue }
          const word = /[\u3000-\u9fff\uac00-\ud7af\uff00-\uffef]/.test(part) ? f : f.appendChild(Object.assign(document.createElement('span'), {className: 'vw'}));
          for (const ch of part) {
            const c = document.createElement('span'); c.className = 'vc'; c.textContent = ch;
            if (strength) c.dataset.s = strength;
            word.append(c);
          }
        }
        n.replaceWith(f);
      }
    }
  }
  // DialogLabel.VibrationEffect (native code, Android build): each frame, every letter of a [vib] range moves by
  // s*sin(2t) + rand(-s, s) across and s*cos(2t) + rand(-s, s) up, with s = 2 units ([vib=n] sets it) and t the game time.
  // The label builder gives each letter its own effect range, so the sine part is shared and the random part is not; no
  // rotation, no smoothing. Units are the label's (UI units, 3120 across the stage); shadows follow the letters.
  function shakeLetters(scope, now, k) {
    const t = now / 1000, sn = Math.sin(2 * t), cs = Math.cos(2 * t);
    for (const c of scope.querySelectorAll('.vc')) {
      const s = Number(c.dataset.s) || 2;
      const x = (s * sn + (Math.random() * 2 - 1) * s) * k, y = (s * cs + (Math.random() * 2 - 1) * s) * k;
      c.style.transform = `translate(${x.toFixed(2)}px,${(-y).toFixed(2)}px)`;
    }
  }
  const NG = window.AstraeNGUI;
  // Label text: the game's markup removed (ruby keeps its base), "\\n" as a line break.
  const plainText = t => (t || '').replace(/\\n/g, '\n').replace(/\[ruby=[^\]]*\]([\s\S]*?)\[\/ruby\]/g, '$1').replace(/\[[^\]]*\]/g, '').replace(/<[^>]+>/g, '').trim();
  // "Episode 2 - First Encounter" / "2화 첫 만남" -> the number and the name, as the episode card shows them.
  const episodeParts = text => {
    const i = text.indexOf(' - '); if (i > 0) return [text.slice(0, i), text.slice(i + 3)];
    const m = text.match(/^(\S*\d+\S*)\s+(.+)$/); return m ? [m[1], m[2]] : ['', text];
  };
  const KIND_LABEL = {Kizuna: 'Bond story', Uncommon: 'Special bond story', Vignette: 'Vignette story', Repeat: 'Date talk', Goods: 'Gift reaction', SpecialGift: 'Favourite gift reaction', Bye: 'Goodbye',
    Rp: 'Date talks (extra)', RepeatStart: 'Date start', AfterNormalGift: 'After a gift', AfterSpecialGift: 'After a special gift', ExitWithoutGift: 'Leaving without a gift'};

  /* ---------- Library dialog ---------- */
  let tab = 'main';
  // Battles and side quests have no script; they are listed only when asked for.
  let showBattles = (() => { try { return localStorage.getItem('astrae-story-battles') === '1' } catch { return false } })();
  function openLibrary() {
    $('story').showModal();
    $('storybody').replaceChildren(el('p', {class: 'meta', text: 'Loading the story…'}));
    loadIndex().then(renderLibrary).catch(e => $('storybody').replaceChildren(el('p', {text: 'The story data could not be loaded: ' + e.message})));
  }
  function tabs() {
    const bar = $('storytabs'); bar.replaceChildren();
    for (const [id, label] of [['main', 'Main story'], ['events', 'Events'], ['bonds', 'Bond stories & dates'], ['other', 'Facilities']]) {
      bar.append(el('button', {type: 'button', 'aria-pressed': String(!query && tab === id), text: label, onclick: () => { remember(); tab = id; setQuery(''); renderLibrary() }}));
    }
    // the line maker (ui/story-maker.js): scenes of your own, played by this player
    if (window.AstraeStoryMaker?.unlocked()) bar.append(el('button', {type: 'button', class: 'st-makertab', 'aria-pressed': String(!query && tab === 'maker'), onclick: () => { remember(); tab = 'maker'; setQuery(''); renderLibrary() }},
      'Line maker', el('small', {text: 'Experimental'})));
    bar.append(searchBox());
    if (!query && (tab === 'main' || tab === 'events')) bar.append(el('label', {class: 'st-toggle', title: 'Battles and side quests have no story script'},
      el('input', {type: 'checkbox', checked: showBattles || null, onchange: e => { showBattles = e.target.checked; try { localStorage.setItem('astrae-story-battles', showBattles ? '1' : '0') } catch {} renderLibrary() }}),
      'Show battles'));
  }
  function sceneStats(ids) {
    let lines = 0, voiced = 0; const cast = new Set();
    for (const id of ids) { const s = index.scenes[id]; if (!s) continue; lines += s.lines; voiced += s.voiced; s.cast.forEach(c => cast.add(c)) }
    return {lines, voiced, cast: [...cast]};
  }
  function faceImg(cid) { const c = (window.ASTRAE_FACES || window.ASTRAE_CAST || []).find(x => x.id === cid); return c ? el('img', {src: href(c.img), alt: who(cid), title: who(cid), loading: 'lazy'}) : null }
  function episodeCard(ep, arc) {
    const st = sceneStats(ep.scenes || []), playable = (ep.scenes || []).some(id => index.scenes[id]);
    const title = ep.title ? pick(ep.title) : ep.label ? pick(ep.label).split(' · ').pop() : ep.id;
    const card = el('li', {class: 'st-ep' + (playable ? '' : ' nostory')},
      el('span', {class: 'num', text: [ep.type && ep.type !== 'Story' ? ep.type : '', ep.n !== undefined && ep.n !== '' ? 'Episode ' + ep.n : ''].filter(Boolean).join(' · ') || (ep.scenes || []).join(', ')}),
      el('b', {lang: LANG_TAGS[lang()]}, ...htmlNodes(title)),
      ep.desc ? el('p', {class: 'epdesc', lang: LANG_TAGS[lang()], text: pick(ep.desc).replace(/\[[^\]]*\]/g, '')}) : null,
      playable ? el('span', {class: 'meta', text: st.lines ? `${st.lines.toLocaleString('en-US')} lines · ${st.voiced.toLocaleString('en-US')} voiced` : 'Staging only (pictures, music, captions)'}) : el('span', {class: 'meta', text: ep.type === 'Battle' ? 'Battle, no script' : 'No script in this capture'}),
      st.cast.length ? el('span', {class: 'faces'}, ...st.cast.slice(0, 12).map(faceImg).filter(Boolean)) : null,
      playable ? el('span', {class: 'acts'},
        el('button', {class: 'btn small', type: 'button', onclick: () => play(ep.scenes, title)}, icon('play'), 'Play'),
        el('button', {class: 'btn ghost small', type: 'button', onclick: () => read(ep.scenes, title)}, 'Read')) : null);
    return card;
  }
  const SHORT = {'Normal quest': 'Normal', 'Hard quest': 'Hard', 'Very hard quest': 'Very hard', 'Challenge quest': 'Challenge'};
  // Group an arc's entries by episode number: the story episode gets a card, and the battles and
  // side stories with no script are listed inside it as compact lines (or one slim row if alone).
  function arcCards(arc) {
    const groups = new Map();
    for (const ep of arc.episodes) { const k = ep.n ?? ep.id; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(ep) }
    const out = [];
    for (const [n, eps] of groups) {
      const stories = eps.filter(ep => (ep.scenes || []).some(id => index.scenes[id]));
      const rest = eps.filter(ep => !stories.includes(ep));
      const quests = showBattles ? questLines(rest) : null;
      if (stories.length) {
        stories.forEach((ep, i) => { const card = episodeCard(ep, arc); if (i === 0 && quests) card.append(quests); out.push(card) });
      } else if (quests) out.push(el('li', {class: 'st-questrow'}, el('span', {class: 'num', text: n !== '' && n != null ? 'Episode ' + n : ''}), quests));
    }
    return out;
  }
  function questLines(eps) {
    if (!eps.length) return null;
    const byTitle = new Map();
    for (const ep of eps) {
      const title = ep.title ? pick(ep.title) : ep.label ? pick(ep.label).split(' · ').pop() : ep.id;
      const key = (SHORT[ep.type] ? 'quest' : ep.type || '') + '|' + title;
      if (!byTitle.has(key)) byTitle.set(key, {title, kinds: [], side: !SHORT[ep.type]});
      byTitle.get(key).kinds.push(SHORT[ep.type] || ep.type || '');
    }
    return el('ul', {class: 'st-quests'}, ...[...byTitle.values()].map(q => el('li', {lang: LANG_TAGS[lang()]},
      el('span', {class: 'qk', text: q.side ? q.kinds[0] || 'Side' : q.kinds.join(' · ')}), el('span', {class: 'qt', text: q.title.replace(/\[[^\]]*\]/g, '')}))));
  }
  function htmlNodes(text) { const s = el('span'); s.innerHTML = storyHTML(text); return [s] }
  /* ---------- Arc headers: the game's story-pack banner, over the arc's key art ---------- */
  // Packs and key art from the game: Img_ScenarioPack_Banner_<pack> (tools/build_story_banners.py -> ui/banners/), and the
  // vignette whose name is the arc's title: VT30026 "Tokyo, a Public Official, and a Magician" (Prologue), VT30027 "The Night
  // of the Vanished Magician and Urban Legend Hunters" (Shinjuku). Minato: VT30030, the arc's trio (Erin, Anna, Riria) under the
  // cherry blossoms (not in this build's vignette table), over its pack background (Bg_ScenarioPack_Minato_Story) while it loads.
  const ARC_ART = {'1000': {pack: '1000', spine: 'VT30026_Spine'}, '1001': {pack: '1001', spine: 'VT30030_Spine', still: 'ui/banners/1001_bg.webp'},
    '20001': {pack: '1001', spine: 'VT30030_Spine', still: 'ui/banners/1001_bg.webp'},
    '1002': {pack: '1002', spine: 'VT30027_Spine'},
    // mini stories: the pack's cover card (Img_PackContent_Cover_<pack>) over a blurred copy of its photo
    '2001': {cover: 'ui/banners/2001_cover.webp', bg: 'ui/banners/2001_bg.webp'}, '2002': {cover: 'ui/banners/2002_cover.webp', bg: 'ui/banners/2002_bg.webp'}};
  const BANNER_LANG = ['kr', 'jp', 'en', 'zht'];
  let heroes = [];
  function stopHeroes() { for (const h of heroes) h.stop(); heroes = [] }
  function arcHero(arc) {
    const art = ARC_ART[arc.id];
    const copy = el('div', {class: 'copy'},
      art?.pack ? el('img', {class: 'banner', src: `ui/banners/${art.pack}_${BANNER_LANG[lang()]}.webp`, alt: '', decoding: 'async'}) : null,
      el('h3', {lang: LANG_TAGS[lang()], text: pick(arc.title)}),
      arc.desc ? el('p', {class: 'cdesc', lang: LANG_TAGS[lang()], text: pick(arc.desc).replace(/\[[^\]]*\]/g, '')}) : null);
    if (!art) return el('div', {class: 'st-hero plain'}, copy);
    const hero = el('div', {class: 'st-hero' + (art.cover ? ' covered' : '')}, art.still ? el('div', {class: 'art still', style: `background-image:url("${art.still}")`})
      : el('div', {class: 'art blur', style: `background-image:url("${art.bg || `ui/banners/${art.pack}_${BANNER_LANG[lang()]}.webp`}")`}), copy,
      art.cover ? el('img', {class: 'st-cover', src: art.cover, alt: '', decoding: 'async'}) : null);
    if (art.spine) {
      const canvas = el('canvas', {class: 'art live', 'aria-hidden': 'true'});
      hero.prepend(canvas);
      heroes.push(heroSpine(canvas, art.spine, hero));
    }
    return hero;
  }
  // The vignette animation, drawn behind the header: sized to the header's height, kept to the right, paused off screen.
  function heroSpine(canvas, label, hero) {
    let alive = true, visible = true, raf = 0;
    const seen = new IntersectionObserver(([e]) => { visible = e.isIntersecting; if (visible && alive && !raf) raf = requestAnimationFrame(frame) });
    seen.observe(hero);
    let S, gl, renderer, skeleton, state, bounds, last = performance.now();
    function frame(now) {
      raf = 0;
      if (!alive || !canvas.isConnected) return stop();
      if (!visible || document.hidden || !$('story').open) { last = now; return }
      const dpr = Math.min(devicePixelRatio || 1, 2), W = Math.round(canvas.clientWidth * dpr), H = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H }
      const dt = Math.min(.05, (now - last) / 1000); last = now;
      state.update(dt); state.apply(skeleton);
      // The whole picture at the header's height, anchored right; its left edge fades into the page (mask below).
      const s = H * 1.04 / bounds.h;
      skeleton.scaleX = skeleton.scaleY = s;
      skeleton.x = W - bounds.w * s / 2 - (bounds.x + bounds.w / 2) * s;
      const edge = Math.max(0, (W - bounds.w * s) / W * 100);
      if (canvas._edge !== Math.round(edge)) {
        canvas._edge = Math.round(edge);
        const m = `linear-gradient(90deg,transparent ${edge.toFixed(1)}%,#000 ${Math.min(100, edge + 24).toFixed(1)}%)`;
        canvas.style.webkitMaskImage = canvas.style.maskImage = m;
      }
      skeleton.y = H / 2 - (bounds.y + bounds.h / 2) * s;
      skeleton.updateWorldTransform(S.Physics.update);
      renderer.camera.setViewport(W, H); renderer.camera.position.x = W / 2; renderer.camera.position.y = H / 2; renderer.camera.update();
      gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      renderer.begin(); renderer.drawSkeleton(skeleton, false); renderer.end();
      raf = requestAnimationFrame(frame);
    }
    function stop() { alive = false; seen.disconnect(); if (raf) cancelAnimationFrame(raf); raf = 0 }
    (async () => {
      try {
        S = await loadSpineRuntime(); await loadManifest();
        const info = Object.values(manifest).find(m => m.label === label); if (!info || !alive) return;
        gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: false, antialias: true});
        renderer = new S.SceneRenderer(canvas, gl);
        const at = 'viewer/' + info.atlas, sk = 'viewer/' + info.skeleton;
        const [atlasText, binary] = await Promise.all([fetch(href(at)).then(r => r.text()), fetch(href(sk)).then(r => r.arrayBuffer())]);
        const atlas = new S.TextureAtlas(atlasText);
        await Promise.all(atlas.pages.map(page => new Promise((res, rej) => { const img = new Image(); img.onload = () => { page.setTexture(new S.GLTexture(gl, img)); res() }; img.onerror = rej; img.src = new URL(page.name, new URL(at, location.href)).href })));
        const data = new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(binary));
        if (!alive) return;
        skeleton = new S.Skeleton(data); state = new S.AnimationState(new S.AnimationStateData(data));
        if (data.skins.length) skeleton.setSkinByName(data.skins[0].name);
        skeleton.setToSetupPose(); skeleton.updateWorldTransform(S.Physics.reset);
        const anim = data.animations.find(a => /idle|loop/i.test(a.name)) || data.animations[0];
        if (anim) { state.setAnimation(0, anim.name, true); state.update(0); state.apply(skeleton); skeleton.updateWorldTransform(S.Physics.reset) }
        // Frame the picture by its largest image (the painted background): petals and sparkles drift far outside it.
        let best = null;
        for (const slot of skeleton.drawOrder) {
          const a = slot.getAttachment(); if (!a || !(a instanceof S.RegionAttachment || a instanceof S.MeshAttachment)) continue;
          const n = a instanceof S.RegionAttachment ? 8 : a.worldVerticesLength, v = new Float32Array(n);
          if (a instanceof S.RegionAttachment) a.computeWorldVertices(slot, v, 0, 2); else a.computeWorldVertices(slot, 0, n, v, 0, 2);
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          for (let i = 0; i < n; i += 2) { x0 = Math.min(x0, v[i]); x1 = Math.max(x1, v[i]); y0 = Math.min(y0, v[i + 1]); y1 = Math.max(y1, v[i + 1]) }
          if (!best || (x1 - x0) * (y1 - y0) > best.w * best.h) best = {x: x0, y: y0, w: x1 - x0, h: y1 - y0};
        }
        const off = new S.Vector2(), size = new S.Vector2(); skeleton.getBounds(off, size, []);
        bounds = best && best.w * best.h > size.x * size.y * .2 ? best : {x: off.x, y: off.y, w: size.x || 1, h: size.y || 1};
        hero.classList.add('alive');
        raf = requestAnimationFrame(frame);
      } catch { /* the banner backdrop stays */ }
    })();
    return {stop};
  }

  // Each tab keeps its scroll position and open character cards while you read, play or switch tabs.
  const memo = {};
  let showing = 'list';
  function remember() {
    const root = $('storybody');
    if (showing === 'search') memo.search = {q: query, scroll: root.scrollTop, shown: root.querySelectorAll('.st-hit').length};
    if (showing !== 'list') return;
    memo[tab] = {scroll: root.scrollTop, open: [...root.querySelectorAll('details.st-char[open]')].map(d => d.dataset.id)};
  }
  function restore() {
    const m = memo[tab], root = $('storybody');
    if (!m) { root.scrollTop = 0; return }
    for (const d of root.querySelectorAll('details.st-char')) d.open = m.open.includes(d.dataset.id);
    root.scrollTop = m.scroll;
    requestAnimationFrame(() => { root.scrollTop = m.scroll });   // after images and open cards take their height
  }
  /* ---------- Search: scenes by their words, in the reading language ---------- */
  // ui/story/search_<lang>.json (tools/build_story_search.py): {scene: ["speaker\ttext", ...]}, loaded on the first search.
  // Every word must appear somewhere in the scene ("quoted words" as a phrase); a speaker's name finds their lines.
  const SEARCH_LANG = ['kr', 'jp', 'en', 'zht'];
  const searchData = {};
  const loadSearch = () => { const l = SEARCH_LANG[lang()]; return searchData[l] ||= fetch(DATA + `search_${l}.json`, {cache: 'no-cache'}).then(r => { if (!r.ok) throw Error('no search index'); return r.json() }) };
  let query = '', box = null, timer = 0, places = null;
  const termsOf = q => (q.toLowerCase().match(/"[^"]+"|\S+/g) || []).map(t => t.replace(/"/g, '').trim()).filter(Boolean);
  const ready = q => q.length >= 2 || /[^\x00-\x7f]/.test(q);           // one CJK character is a word
  function setQuery(q) { query = q; if (box) box.querySelector('input').value = q }
  function searchBox() {
    if (box) return box;
    const input = el('input', {type: 'search', placeholder: 'Search story text', 'aria-label': 'Search the story text', spellcheck: 'false', autocomplete: 'off',
      oninput: () => { clearTimeout(timer); timer = setTimeout(() => {
        const q = input.value.trim(); if (q === query || (q && !ready(q))) return;
        const at = input.selectionStart;
        if (!q) { query = ''; renderLibrary() } else { if (!query) remember(); query = q; tabs(); renderSearch() }
        input.focus(); input.setSelectionRange(at, at);                 // tabs() re-attaches the box
      }, 220) },
      onkeydown: e => { if (e.key === 'Escape' && input.value) { e.preventDefault(); e.stopPropagation(); input.value = ''; input.dispatchEvent(new Event('input')) } }});
    return (box = el('label', {class: 'st-search'}, icon('search'), input));
  }
  // Where each scene sits in the story window, for the result's heading.
  function scenePlaces() {
    if (places?.lang === lang()) return places.map;
    const map = new Map(), put = (id, where, title) => { if (!map.has(id)) map.set(id, {where, title}) }, plain = t => t.replace(/\[[^\]]*\]/g, '');
    for (const arc of index.arcs) for (const ep of arc.episodes) {
      const title = ep.title ? pick(ep.title) : ep.label ? pick(ep.label).split(' · ').pop() : ep.id;
      const num = ep.n !== undefined && ep.n !== '' ? 'Episode ' + ep.n : '';
      for (const id of ep.scenes || []) put(id, [arc.kind === 'event' ? 'Event' : 'Main story', plain(pick(arc.title)), num].filter(Boolean).join(' · '), plain(title));
    }
    for (const [cid, v] of Object.entries(index.characters)) {
      const name = cid === 'CH10000' ? 'Shunin' : who(cid);
      for (const s of v.bond) put(s.id, name + ' · Bond story', index.scenes[s.id]?.title ? plain(pick(index.scenes[s.id].title)) : `${KIND_LABEL[s.kind] || s.kind} ${s.n}`);
      for (const s of v.date) put(s.id, name + ' · Date map', `${KIND_LABEL[s.kind] || s.kind} ${s.n}${s.time ? ' (' + s.time + ')' : ''}`);
    }
    for (const c of index.content) for (const id of c.scenes) put(id, 'Facilities', index.scenes[c.id]?.title ? plain(pick(index.scenes[c.id].title)) : c.id.replace(/_/g, ' '));
    places = {lang: lang(), map};
    return map;
  }
  // Latin words match from the start of a word ("erin" finds Erin's, not wondering); other scripts anywhere.
  const termSrc = t => (/^[\x00-\x7f]+$/.test(t) ? '(?<![\\p{L}\\p{N}])' : '') + t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const termRE = terms => new RegExp('(' + terms.map(termSrc).join('|') + ')', 'giu');
  function marked(text, re) {
    const s = el('span');
    text.split(re).forEach((part, i) => s.append(i % 2 ? el('mark', {text: part}) : part));
    return s;
  }
  async function renderSearch(more = false) {
    const q = query, root = $('storybody'), terms = termsOf(q);
    stopHeroes(); showing = 'search';
    if (!more) root.replaceChildren(el('p', {class: 'meta', text: 'Searching…'}));
    let data;
    try { data = await loadSearch() } catch { root.replaceChildren(el('p', {class: 'meta', text: 'The search index could not be loaded.'})); return }
    if (q !== query || !terms.length) return;
    const map = scenePlaces(), hits = [], tests = terms.map(t => new RegExp(termSrc(t), 'iu'));
    for (const id of [...map.keys(), ...Object.keys(data).filter(id => !map.has(id))]) {
      const lines = data[id]; if (!lines) continue;
      if (!tests.every(t => lines.some(l => t.test(l)))) continue;
      hits.push({id, lines: lines.filter(l => tests.some(t => t.test(l)))});
    }
    const re = termRE(terms), total = hits.reduce((n, h) => n + h.lines.length, 0);
    const m = memo.search?.q === q ? memo.search : null, limit = Math.max(60, m?.shown || 0, more ? root.querySelectorAll('.st-hit').length + 60 : 0);
    const card = h => {
      const place = map.get(h.id) || {where: 'Other', title: h.id}, title = place.title || h.id;
      const snip = line => {
        let [name, text] = line.split('\t');
        const at = text.search(re);                     // long lines: the part around the first match
        if (text.length > 170 && at > 70) text = '…' + text.slice(at - 50);
        if (text.length > 170) text = text.slice(0, 168) + '…';
        return el('p', {class: 'snip', lang: LANG_TAGS[lang()]}, name ? el('b', {}, marked(name, re)) : null, marked(text, re));
      };
      return el('li', {class: 'st-hit'},
        el('span', {class: 'num', lang: LANG_TAGS[lang()], text: place.where}),
        el('b', {class: 'ttl', lang: LANG_TAGS[lang()], text: title}),
        ...h.lines.slice(0, 3).map(snip),
        h.lines.length > 3 ? el('span', {class: 'meta', text: `+ ${h.lines.length - 3} more matching line${h.lines.length > 4 ? 's' : ''}`}) : null,
        el('span', {class: 'acts'},
          el('button', {class: 'btn small', type: 'button', onclick: () => play([h.id], title)}, icon('play'), 'Play'),
          el('button', {class: 'btn ghost small', type: 'button', onclick: () => read([h.id], title, terms)}, 'Read')));
    };
    root.replaceChildren(...[
      el('p', {class: 'st-hitcount'}, hits.length ? `${hits.length} scene${hits.length > 1 ? 's' : ''} · ${total} matching line${total > 1 ? 's' : ''}` : 'No matches',
        el('span', {class: 'meta', text: ` in the ${['Korean', 'Japanese', 'English', 'Chinese'][lang()]} text`})),
      el('ul', {class: 'st-hits'}, ...hits.slice(0, limit).map(card)),
      hits.length > limit ? el('button', {class: 'btn ghost small st-more', type: 'button', onclick: () => { const at = root.scrollTop; renderSearch(true).then(() => { root.scrollTop = at }) }}, `Show more (${hits.length - limit})`) : null].filter(Boolean));
    if (!more) root.scrollTop = m ? m.scroll : 0;
  }
  // the reader's floating Back / Top buttons leave with it
  let readerFloat = null;
  function dropReaderFloat() { readerFloat?.abort(); readerFloat = null }
  /* ---------- Dates ---------- */
  // A date on the date map, as the game runs it (DateField_RepeatScenario, one group per character, time of day and
  // outfit): a date talk (Repeat, one of two at random), then the gift screen: a gift (the AfterNormalGift step: the
  // character's Goods reaction, one of two), a favourite gift (AfterSpecialGift: SpecialGift, one of two) or leaving
  // without one (ExitWithoutGift: Bye). Each step also names a shared Shunin scene (CH10000), but those are placeholder
  // test notes in this build ("임시 공용 반복 … 테스트"), as are the Rp scenes; neither is shown.
  const DATE_KINDS = ['Repeat', 'Goods', 'SpecialGift', 'Bye'];
  // the gift screen's choices: the game's own "Give a gift." / "Say goodbye." (Localize_UI); the favourite is ours
  const GIFT_CHOICES = [['Goods', ['선물을 준다.', 'プレゼントする。', 'Give a gift.', '贈送禮物。']],
    ['SpecialGift', ['선물을 준다. (좋아하는 선물)', 'プレゼントする。（好きなプレゼント）', 'Give a gift. (a favourite)', '贈送禮物。（喜歡的禮物）']],
    ['Bye', ['작별 인사를 한다.', '別れの挨拶をする。', 'Say goodbye.', '道別。']]];
  const anyOf = list => list[Math.floor(Math.random() * list.length)];
  const sceneChip = (s, text, label) => el('button', {type: 'button', title: s.id + ' · click to play, right-click to read', onclick: () => play([s.id], label),
    oncontextmenu: e => { e.preventDefault(); read([s.id], label) }}, text);
  // one scene: the talk, then a choice of the endings (each a branch of its own); each picked at random among its versions
  async function playDate(set, title) {
    const of = kind => set.filter(s => s.kind === kind);
    const talk = anyOf(of('Repeat')).id, ends = GIFT_CHOICES.map(([kind, t]) => [t, of(kind).length ? anyOf(of(kind)).id : null]).filter(e => e[1]);
    await loadIndex();
    const [first, ...rest] = await Promise.all([talk, ...ends.map(e => e[1])].map(loadScene));
    const opts = ends.map(([t], i) => ({id: 'gift' + (i + 1), t}));
    const steps = [...first.steps, {k: 'choice', opts, t: opts[0].t}];
    // each reaction is a script of its own: it starts on an empty stage
    rest.forEach((sc, i) => { steps.push({reset: 1, sel: opts[i].id}); for (const st of sc.steps) steps.push({...st, sel: opts[i].id}) });
    custom({id: 'DateRun_' + talk, steps}, title);
  }
  function dateHub(cid, dates) {
    const outfits = [...new Set(dates.map(s => s.variant || ''))], times = ['day', 'night'].filter(t => dates.some(s => s.time === t));
    let time = times[0], outfit = '';
    const hub = el('div', {class: 'st-date'});
    // a casual-clothes set counts only once its speaker has a portrait: Erin's, Anna's and others' are in the scripts
    // but not yet in the game (their 사복 speakers have no portrait), so their button stays greyed out
    const ready = {'': true};
    for (const o of outfits.filter(Boolean)) {
      const talk = dates.find(s => (s.variant || '') === o && s.kind === 'Repeat');
      ready[o] = null;
      if (talk) loadScene(talk.id).then(sc => { ready[o] = sc.steps.some(st => st.who != null && speaker(st.who)?.spine && speaker(st.who)?.cid === cid); draw() }).catch(() => {});
    }
    const draw = () => {
      const set = dates.filter(s => s.time === time && (s.variant || '') === outfit).sort((a, b) => a.n - b.n);
      const of = kind => set.filter(s => s.kind === kind);
      const label = `${who(cid)} · Date (${time}${outfit ? ', casual clothes' : ''})`;
      const seg = (values, current, update) => el('div', {class: 'st-seg', role: 'group'}, ...values.map(([v, t, off]) => el('button', {type: 'button', 'aria-pressed': String(v === current), disabled: off || null,
        title: off ? 'Not in the game yet' : null, onclick: () => { update(v); draw() }}, t)));
      const versions = (kind, title) => of(kind).map((s, i) => sceneChip(s, of(kind).length > 1 ? String.fromCharCode(65 + i) : 'Play', `${label} · ${title}${of(kind).length > 1 ? ' ' + String.fromCharCode(65 + i) : ''}`));
      hub.replaceChildren(
        el('div', {class: 'st-datehead'}, el('b', {text: 'Date'}),
          times.length > 1 ? seg(times.map(t => [t, t === 'day' ? 'Day' : 'Night']), time, v => { time = v }) : el('span', {class: 'st-tag', text: time === 'day' ? 'Day' : 'Night'}),
          outfits.length > 1 ? seg(outfits.map(o => [o, o ? 'Casual clothes' : 'Usual', ready[o] === false]), outfit, v => { outfit = v }) : null,
          outfits.some(o => ready[o] === false) ? el('small', {class: 'st-soon', text: 'Casual clothes: not in the game yet'}) : null),
        el('ol', {class: 'st-flow'},
          el('li', {}, el('span', {class: 'st-stepn', text: '1'}), el('div', {},
            el('b', {text: 'Date talk'}),
            el('div', {class: 'st-vers'}, ...versions('Repeat', 'Date talk')))),
          el('li', {}, el('span', {class: 'st-stepn', text: '2'}), el('div', {},
            el('b', {text: 'Gift'}),
            el('div', {class: 'st-ends'}, ...GIFT_CHOICES.filter(([kind]) => of(kind).length).map(([kind, t]) =>
              el('div', {class: 'st-end'}, el('span', {lang: LANG_TAGS[lang()], text: pick(t)}), el('i', {text: '→ ' + KIND_LABEL[kind]}), el('div', {class: 'st-vers'}, ...versions(kind, KIND_LABEL[kind])))))))),
        el('div', {class: 'actrow'},
          el('button', {class: 'btn small primary', type: 'button', title: 'A date talk at random, then the gift screen as a choice', onclick: () => playDate(set, label)}, icon('play'), 'Play date'),
          el('button', {class: 'btn small', type: 'button', title: 'Every scene of this date as text', onclick: () => read([...set].sort((a, b) => DATE_KINDS.indexOf(a.kind) - DATE_KINDS.indexOf(b.kind) || a.n - b.n).map(s => s.id), label)}, icon('doc'), 'Read')));
    };
    draw();
    return hub;
  }
  function renderLibrary() {
    dropReaderFloat();
    if (query) { tabs(); return renderSearch() }
    tabs(); stopHeroes(); showing = 'list';
    const root = $('storybody'); root.replaceChildren();
    if (tab === 'main' || tab === 'events') {
      // Packs that share a title are one arc in the game (e.g. Minato Chapter 1's episodes and its substory pack 20001).
      const groups = [];
      for (const arc of index.arcs.filter(a => (a.kind === 'event') === (tab === 'events'))) {
        const key = pick(arc.title).trim().toLowerCase(), g = groups.find(x => x.key === key);
        if (g) g.arcs.push(arc); else groups.push({key, arcs: [arc]});
      }
      for (const {arcs} of groups) {
        const cards = arcs.flatMap(arcCards);
        if (!cards.length) continue;
        root.append(el('section', {class: 'st-arc'}, arcHero(arcs.find(a => ARC_ART[a.id]) || arcs[0]), el('ul', {class: 'st-eps'}, ...cards)));
      }
    } else if (tab === 'bonds') {
      let first = true;
      for (const [cid, v] of Object.entries(index.characters)) {
        const dates = v.date.filter(s => DATE_KINDS.includes(s.kind));
        if (cid === 'CH10000' || (!v.bond.length && !dates.length)) continue;
        const pic = (window.ASTRAE_FACES || window.ASTRAE_CAST || []).find(x => x.id === cid);
        const body = el('div', {class: 'st-charbody'});
        if (v.bond.length) body.append(el('div', {class: 'st-chips'}, el('span', {class: 'lbl', text: 'Bond stories'}),
          ...v.bond.map(s => sceneChip(s, index.scenes[s.id]?.title ? pick(index.scenes[s.id].title) : `${KIND_LABEL[s.kind] || s.kind} ${s.n}`, `${who(cid)} · ${KIND_LABEL[s.kind] || s.kind} ${s.n}`))));
        if (dates.length) body.append(dateHub(cid, dates));
        const counts = [v.bond.length ? v.bond.length + (v.bond.length > 1 ? ' bond stories' : ' bond story') : '', dates.length ? 'dates' : ''].filter(Boolean).join(' · ');
        root.append(el('details', {class: 'st-char', 'data-id': cid, open: first || null},
          el('summary', {}, pic ? el('img', {class: 'pic', src: href(pic.img), alt: ''}) : el('span', {class: 'pic'}), el('span', {class: 'st-charname'}, el('b', {text: who(cid)}), el('small', {text: cid + ' · ' + counts}))),
          body));
        first = false;
      }
    } else if (tab === 'maker' && window.AstraeStoryMaker?.unlocked()) {
      window.AstraeStoryMaker.render(root);
    } else {
      root.append(el('ul', {class: 'st-eps'}, ...index.content.map(c => episodeCard({id: c.id, scenes: c.scenes, title: index.scenes[c.id]?.title || [c.id, c.id, c.id.replace(/_/g, ' '), c.id]}, null))));
    }
    restore();
  }

  /* ---------- Reader ---------- */
  // The option each choice before (part si, step i) takes on the way there: the one a later branch line up to the target
  // belongs to (the target's own branch first), else the first. In script order, as the player meets the choices.
  function choicesTo(scenes, si, i) {
    const steps = [];
    scenes.forEach((sc, s) => sc.steps.forEach((st, k) => { if (s < si || (s === si && k <= i)) steps.push(st) }));
    // backwards: each choice takes the option the branch after it needs, else its first
    const decide = new Map();
    let want = steps[steps.length - 1]?.sel || null;
    for (let k = steps.length - 2; k >= 0; k--) {
      const st = steps[k];
      if (st.k === 'choice' && st.opts?.length) {
        const hit = want && st.opts.some(o => o.id === want);
        decide.set(k, hit ? want : st.opts[0].id || '');
        if (hit) want = st.sel || null;               // the choice may itself sit in an earlier branch
      } else if (!want && st.sel) want = st.sel;
    }
    // forwards, as the player runs: lines of a branch not taken are passed over, choices among them too
    let selected = null; const out = [];
    for (let k = 0; k < steps.length - 1; k++) {
      const st = steps[k];
      if (st.sel && st.sel !== selected) continue;
      if (st.k === 'choice' && st.opts?.length) { const id = decide.get(k); out.push(id); if (id) selected = id }
    }
    return out;
  }

  async function read(ids, title, marks) {
    // Called from a character profile too: open the story window first, then read inside it (← Back goes to the story list).
    if (!$('story').open) $('story').showModal(); else remember();
    showing = 'reader';
    const root = $('storybody'); root.replaceChildren(el('p', {class: 'meta', text: 'Loading…'}));
    await loadIndex();
    const [scenes] = await Promise.all([Promise.all(ids.map(loadScene)), loadVideos()]);
    // Videos wait to be played: a card (name, length, play) that becomes the video when pressed. Nothing is fetched before,
    // so a download manager watching the page does not pick the files up on their own.
    const clock = t => Math.floor(t / 60) + ':' + String(Math.round(t % 60)).padStart(2, '0');
    const videoCard = id => {
      const a = asset(id), src = fileOf(id); if (!src) return null;
      const card = el('div', {class: 'rvideo'});
      if (a?.width && a?.height) card.style.aspectRatio = `${a.width} / ${a.height}`;       // the video's own shape (16:9, the logos 4:3)
      card.append(el('button', {type: 'button', class: 'rvplay', title: 'Play the video', 'aria-label': 'Play the video ' + (a?.name || ''),
        onclick: () => { const v = el('video', {src, controls: true, playsinline: true}); card.replaceChildren(v); card.classList.add('on'); v.play().catch(() => {}) }}, icon('play')),
        el('span', {class: 'rvname', text: ['Video', a?.name || id, a?.duration ? clock(a.duration) : ''].filter(Boolean).join(' · ')}));
      return card;
    };
    const box = el('div', {class: 'reader'});
    // Back (upper left) and Play (upper right) float over the list; the title stays at the head of the text
    box.append(el('div', {class: 'rhead'}, el('h3', {lang: LANG_TAGS[lang()]}, ...htmlNodes(title))));
    // Play from a part or a line: the player runs the script up to it quickly, picking on the way the options that
    // lead to it (a line in a branch needs its option), and plays on from there.
    const playFrom = (si, i) => el('button', {class: 'rplay', type: 'button', title: i == null ? 'Play from the start of this part' : 'Play from this line',
      'aria-label': i == null ? 'Play from the start of this part' : 'Play from this line',
      onclick: () => play(ids, title, {s: si, i: i ?? 0, replay: choicesTo(scenes, si, i ?? 0)})}, icon('next'), el('span', {text: i == null ? 'Play this part' : 'Play from here'}));
    const voices = [];
    scenes.forEach((sc, si) => {
      box.append(el('div', {class: 'rscene'}, el('span', {text: sc.id}), playFrom(si, null)));
      let lastBg = null, lastOpts = {};
      sc.steps.forEach((step, i) => {
        const bg = step.bg?.ids?.find(i => i.length > 8);
        if (bg && bg !== lastBg) {
          lastBg = bg;
          if (asset(bg)?.media === 'video') { const c = videoCard(bg); if (c) box.append(c) }
          else {
            // as the image viewer shows it: background art at the 4:3 the game draws (stored as 2048 squares), the rest whole
            const a = asset(bg), t = fileOf(bg) || thumbOf(bg), art = a?.category === 'Backgrounds' && a.type === 'Texture2D';
            if (t) box.append(el('img', {class: 'rbg' + (art ? ' bg43' : ' whole'), src: t, alt: '', loading: 'lazy', decoding: 'async'}));
          }
        }
        // videos the script plays over the story (#videons, #frvideos), in the reader's language
        for (const c of step.c || []) if (c[0] === 'videons' || c[0] === 'frvideos') {
          const vids = videoData?.videos?.[c[1]], id = vids?.[lang()] || vids?.find(Boolean), card = id && videoCard(id);
          if (card) box.append(card);
        }
        if (step.opts) {
          lastOpts = Object.fromEntries(step.opts.map(o => [o.id, o]));
          // the player's (Shunin's) answer: their icon beside it, as for a spoken line
          box.append(el('div', {class: 'rline choice'}, el('div', {class: 'rspeak'}, el('img', {class: 'rface', src: 'ui/icons/shunin.png', alt: '', loading: 'lazy'}),
            el('div', {}, el('div', {class: 'who', text: step.opts.length > 1 ? 'Choice' : 'Prompt'}),
              ...step.opts.map(o => el('div', {class: 'txt opt', lang: LANG_TAGS[lang()]}, (step.opts.length > 1 ? '▸ ' : '') + pick(o.t).replace(/\[[^\]]*\]/g, ''))))), playFrom(si, i)));
          return;
        }
        if (!step.t || !textOf(step)) return;
        const k = step.k, s = speaker(shownWho(step));
        const voice = step.vo ? asset(step.vo) : null;
        const line = el('div', {class: 'rline ' + (k || '') + (step.sel ? ' branch' : '')});
        if (step.sel && lastOpts[step.sel]) line.dataset.branch = '▸ ' + pick(lastOpts[step.sel].t).replace(/\[[^\]]*\]/g, '');
        if (k === 'title') { line.append(el('div', {}, ...htmlNodes(textOf(step))), playFrom(si, i)); box.append(line); return }
        if (voice) voices.push(voice);
        const body = el('div', {});
        let face = null;
        if (s && k !== 'narr' && k !== 'full') {
          // the speaker's icon beside the name and the line, as a chat shows it ("?" for a hidden name like "???", which
          // has no character of its own, so the name stays hidden)
          const pic = speakerIcon(s);
          face = pic ? el('img', {class: 'rface', src: pic, alt: '', loading: 'lazy'}) : el('span', {class: 'rface none', text: '?'});
          body.append(el('div', {class: 'who', text: pick(s.n)}, s.nick ? el('small', {text: pick(s.nick)}) : null));
        }
        const txt = el('div', {class: 'txt', lang: LANG_TAGS[lang()]}); txt.innerHTML = storyHTML(textOf(step)); body.append(txt);
        // a voiced line: the icon is its play button (a badge on its corner; a ring while it plays)
        if (voice) {
          const b = L.playButton(voice, voices); b.classList.add('rvoice');
          if (face) b.prepend(face); else b.classList.add('bare');
          face = b;
        }
        line.append(face ? el('div', {class: 'rspeak'}, face, body) : body, playFrom(si, i)); box.append(line);
      });
    });
    root.replaceChildren(box); root.scrollTop = 0;
    // Floating: back to the story list at the upper left, Play at the upper right, back to the top at the lower right once scrolled down
    dropReaderFloat();
    const ctl = readerFloat = new AbortController();
    const top = el('button', {class: 'rfbtn', type: 'button', title: 'Back to top', 'aria-label': 'Back to top', onclick: () => root.scrollTo({top: 0, behavior: 'smooth'})}, icon('up'));
    const back = el('button', {class: 'rfbtn on', type: 'button', title: 'Back to the story list', 'aria-label': 'Back to the story list', onclick: renderLibrary}, icon('left'));
    const playAll = el('button', {class: 'rfbtn rfplay on', type: 'button', title: 'Play the story', onclick: () => play(ids, title)}, icon('play'), 'Play');
    const float = el('div', {class: 'rfloat'}, top);
    root.prepend(el('div', {class: 'rfback'}, back, playAll));          // sticks to the top of the scrolling list, takes no room
    const sync = () => top.classList.toggle('on', root.scrollTop > 400);
    root.addEventListener('scroll', sync, {passive: true, signal: ctl.signal});
    ctl.signal.addEventListener('abort', () => float.remove());
    $('story').append(float); sync();
    if (marks?.length) {
      const re = termRE(marks), any = new RegExp(re.source, 'iu');
      const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT, {acceptNode: n => n.parentElement.closest('.who, .txt') && any.test(n.data) ? 1 : 2});
      const nodes = []; for (let n; (n = walk.nextNode());) nodes.push(n);
      for (const n of nodes) n.replaceWith(...marked(n.data, re).childNodes);
      const first = box.querySelector('mark');
      if (first) first.closest('.rline').scrollIntoView({block: 'center'});
    }
  }

  /* ---------- Player ---------- */
  let spineReady = null;
  const loadSpineRuntime = () => spineReady ||= new Promise((resolve, reject) => {
    if (window.spine) return resolve(window.spine);
    const s = document.createElement('script'); s.src = 'viewer/vendor/spine-webgl.min.js'; s.onload = () => resolve(window.spine); s.onerror = () => reject(Error('Spine runtime missing')); document.head.append(s);
  });
  let manifest = null;
  const loadManifest = () => manifest ? Promise.resolve(manifest) : fetch('viewer/manifest.json').then(r => r.json()).then(m => (manifest = Object.fromEntries(m.spine.map(s => [s.id, s]))));
  const SLOT_X = {1: .2, 2: .34, 3: .5, 4: .66, 5: .8};
  // #act motions -> the portrait clips (Spr_Anim_*) the holder's Animcontroller plays
  const SPR_ANIM = {greeting: 'Greeting', stiff: 'Stiff', shake: 'Shake', hophop: 'Hophop', jump: 'Jump', falldownl: 'FalldownL', falldownr: 'FalldownR'};
  // Script layer names -> the cut-in prefabs (ScenarioLayer); Select keeps its own player-side version.
  const CUTINS = {middle: 'ScenarioCutInMiddle_T', center: 'ScenarioCutInCenter_T', halfleft: 'ScenarioCutInHalfLeft_T', halfright: 'ScenarioCutInHalfRight_T',
    lefttop: 'ScenarioCutInLeftTop_T', leftbottom: 'ScenarioCutInLeftBottom_T', righttop: 'ScenarioCutInRightTop_T', rightbottom: 'ScenarioCutInRightBottom_T',
    eyecloseupleft: 'ScenarioCutInEyeCloseUpLeft_T', eyecloseupright: 'ScenarioCutInEyeCloseUpRight_T', illustcloseupleft: 'ScenarioCutInIllustCloseUpLeft_T',
    illustcloseupright: 'ScenarioCutInIllustCloseUpRight_T', sticloseup: 'ScenarioCutInSTiCloseUp_T'};
  // The fields a layer has of its own (the main scene's, or a cut-in's while its steps run).
  const LAYER_KEYS = ['layerName', 'layerPlace', 'chars', 'bg', 'bgImgs', 'bgVideo', 'fade', 'keepFade', 'world', 'canvas', 'gl', 'renderer', 'sti', 'stiTex', 'spineCache', 'cam', 'charCam', 'fx', 'dim', 'emojis'];
  // The face a rig's Blink animation was drawn for: the first face its attachment keys show (01 on the rigs seen).
  const blinkFaces = new WeakMap();
  const blinkFace = data => {
    if (!blinkFaces.has(data)) {
      const tl = data.findAnimation('Blink')?.timelines.find(t => t.attachmentNames);
      blinkFaces.set(data, tl ? tl.attachmentNames.find(n => n && n !== '99') || null : null);
    }
    return blinkFaces.get(data);
  };
  // Player settings, kept per browser: volumes 0–1, text speed multiplier.
  const SETTINGS = Object.assign({master: 1, bgm: .7, voice: 1, sfx: .8, speed: 1}, (() => { try { return JSON.parse(localStorage.getItem('astrae-story-settings')) || {} } catch { return {} } })());
  // Effective volume of a channel: its slider × master, unless it (or master) is muted.
  const VOL = k => SETTINGS.mute_master || SETTINGS['mute_' + k] ? 0 : SETTINGS[k] * SETTINGS.master;
  const saveSettings = () => { try { localStorage.setItem('astrae-story-settings', JSON.stringify(SETTINGS)) } catch {} };
  // Portrait framing, measured against the game's footage of CH10005_STI (hair top at 1,364 units,
  // shown 10% below the top edge, 2,691 units tall = two stage heights). All story portraits share
  // one skeleton scale and origin, so this one scale keeps everyone's relative size.
  // ux/uy: one camera-offset unit as a share of the stage width/height.
  // Story UI reference canvas for pop-up sizes (from SP_LetterBox_01, 4800×2700 units, matched to footage).
  const POPUP_REF = {w: 3484, h: 1960};
  // Backgrounds are 4:3 art stored as 2048 x 2048 textures: the game draws them back at 4:3 (its background group is
  // 3120 x 2340 units), screen-wide and centred, so a 16:9 screen shows their middle three quarters (CSS .sq). Fitted on
  // an in-game frame (CS_Minato_01_44, 20:9 phone): correlation 0.996 at 4:3 and 1.005 x the screen width, against 0.773
  // for the square cropped as is. Camera offsets keep the unit measured on the prologue footage (CAM_UNIT).
  const CAM_UNIT = 1.06;
  const SPRITE = name => 'ui/sprites/' + name + '.png';
  const TEXT_CQH = 3.9;        // dialogue text size, measured on the game's screen (name 5cqh, text 3.9cqh)     // cqh per camera unit; background scale at rest
  const BLUR_CQW = .32;
  const SAFE_FLASH = new URLSearchParams(location.search).get('flash') !== 'full';
  const seqFade = tr => { const m = /bgoverlap([\d.]+)/.exec(tr || ''); return m ? Number(m[1]) * 1000 : 0 };
  // The game's portrait shader (AT-Spine/STI-Scenario, from its compiled program), as Spine's batch shader: the two-colour
  // tint Spine needs, then the game's material presets (ScenarioCharacterEffect -> MaterialModifiers/STI_Set_*) in linear
  // light: _Black lift, the top/bottom gradient (HalfBlack) on the mesh's own y, VHS scan lines and distortion in screen
  // space, desaturation with mono levels and tint (Grayscale, Redscale), _Color (Black, Back) and _Dimmer (Dim: speakers'
  // partners), then back to sRGB.
  const STI_VS = `
attribute vec4 a_position; attribute vec4 a_color; attribute vec4 a_color2; attribute vec2 a_texCoords;
uniform mat4 u_projTrans; uniform vec2 u_skel;
varying vec4 v_light; varying vec4 v_dark; varying vec2 v_texCoords; varying float v_localY;
void main () { v_light = a_color; v_dark = a_color2; v_texCoords = a_texCoords; v_localY = (a_position.y - u_skel.x) / u_skel.y; gl_Position = u_projTrans * a_position; }`;
  const STI_FS = `
precision highp float;
varying vec4 v_light; varying vec4 v_dark; varying vec2 v_texCoords; varying float v_localY;
uniform sampler2D u_texture, u_scanTex, u_distTex;
uniform float u_flat, u_dimmer, u_useGrad, u_topPos, u_bottomPos, u_gradExp, u_vhs, u_desat, u_sat, u_monoW, u_monoE, u_monoB, u_time;
uniform vec3 u_black, u_topTint, u_bottomTint, u_scanTint, u_desatTint; uniform vec4 u_color, u_scanP, u_distP; uniform vec2 u_distS, u_screen;
float lin1(float x) { return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4); }
vec3 lin(vec3 c) { return vec3(lin1(c.r), lin1(c.g), lin1(c.b)); }
float enc1(float x) { x = clamp(x, 0.0, 1.0); return x <= 0.0031308 ? x * 12.92 : 1.055 * pow(x, 1.0 / 2.4) - 0.055; }
void main () {
  vec2 uv = v_texCoords; vec3 scan = vec3(0.0);
  if (u_vhs > 0.5) {
    vec2 sp = gl_FragCoord.xy / u_screen;
    scan = lin(texture2D(u_scanTex, sp * u_scanP.xy + u_time * u_scanP.zw).rgb) * u_scanTint;
    uv += lin1(texture2D(u_distTex, sp * u_distP.xy + u_time * u_distP.zw).r) * u_distS;
  }
  vec4 tex = texture2D(u_texture, uv);
  if (u_flat > 0.5) { gl_FragColor = vec4(((tex.a - 1.0) * v_dark.a + 1.0 - tex.rgb) * v_dark.rgb + tex.rgb * v_light.rgb, tex.a * v_light.a); return; }
  vec3 t = lin(tex.rgb); t = t + (1.0 - t) * u_black; t *= lin(v_light.rgb);
  vec3 grad = vec3(1.0);
  if (u_useGrad > 0.5) grad = mix(u_topTint, u_bottomTint, pow(clamp((u_topPos - v_localY) / (u_topPos - u_bottomPos), 0.0, 1.0), u_gradExp));
  vec3 c = t * grad + scan;
  if (u_desat > 0.5) {
    vec3 g = clamp(1.055 * pow(abs(c), vec3(0.416666657)) - 0.055, 0.0, 1.0);
    float m = (g.r + g.g + g.b) / 3.0;
    float L = pow(m * (m * (m * 0.305306011 + 0.682171111) + 0.012522878), u_monoE);
    L = (u_monoW - u_monoB) * L + u_monoB;
    c = u_sat * (c - L * u_desatTint) + L * u_desatTint;
  }
  c *= u_color.rgb;
  vec3 o = c * u_dimmer;
  gl_FragColor = vec4(enc1(o.r), enc1(o.g), enc1(o.b), clamp(tex.a * v_light.a * u_color.a, 0.0, 1.0));
}`;
  // STI_Set_Default, as the shader's own defaults
  const STI_BASE = {f: {_Dimmer: 1, _UseGradient: 0, _UseVHS: 0, _UseDesaturation: 0, _Saturation: 1, _MonoLevelsWhite: 1, _MonoLevelsExponent: 1, _MonoLevelsBlack: 0,
    _TopPosition: 850, _BottomPosition: 200, _GradExponent: 2}, c: {_Color: [1, 1, 1, 1], _Black: [0, 0, 0, 1], _TopTint: [1, 1, 1, 1], _BottomTint: [1, 1, 1, 1],
    _ScanLinesTint: [1, 1, 1, 1], _DesaturationTint: [1, 1, 1, 1]}, v: {_ScanLinesTexParams: [1, 1, 0, 0], _DistortTexParams: [1, 1, 0, 0], _DistortStrength: [0, 0, 0, 0]}, t: {}};
  // a renderer's batch shader becomes the portrait shader (each cut-in canvas has its own context)
  function stiShader(r) {
    try { const sh = new window.spine.Shader(r.context, STI_VS, STI_FS); r.batcherShader.dispose(); r.batcherShader = sh; return sh }
    catch (e) { console.warn('Portrait shader unavailable', e); return null }
  }
  const linC = x => x <= .04045 ? x / 12.92 : Math.pow((x + .055) / 1.055, 2.4);
  const FRAME = {unit: 2 / 2691, root: -.114, head: 180, ux: .017, uy: .005};

  class Player {
    constructor() {
      this.root = el('div', {class: 'vn', role: 'dialog', 'aria-label': 'Story player'});
      this.stage = el('div', {class: 'vn-stage'});
      this.world = el('div', {class: 'vn-world'});
      this.bg = el('div', {class: 'vn-bg'});
      this.bgImgs = [el('img', {alt: ''}), el('img', {alt: ''})]; this.bgVideo = el('video', {playsinline: true});
      this.bg.append(...this.bgImgs, this.bgVideo);
      this.canvas = el('canvas', {class: 'vn-chars'});
      this.pops = el('div', {class: 'vn-pops'}); this.emojis = el('div', {class: 'vn-pops'});
      this.fx = el('div', {class: 'vn-fx'}); this.dim = el('div', {class: 'vn-dim'});
      this.phone = el('div', {class: 'vn-phone'}, el('div', {class: 'deco'}));
      this.phoneOver = el('div', {class: 'vn-phone over'}, el('div', {class: 'bar'}), el('span', {class: 'oncall', text: 'ON CALL'}));
      // Pop-ups (letterbox bars, inserts) are screen-space: the background camera does not move them.
      this.selPanel = el('div', {class: 'vn-selpanel'}, el('div')); this.selDim = el('div', {class: 'vn-seldim'});
      // Character introductions (ScenarioCharacterInfo_T): the scene blurred and dimmed under the portrait, with the dotted rule.
      // The game's prefabs (ui/story-ngui.js) in hosts at their ScenarioLayer depths: the introduction's backdrop under the
      // portraits, emoji over them (both in the world, so camera moves carry them), cut-in windows (25) over the scene,
      // the phone and Tomonet (95) under the dialogue, and title / end cards (110) over it.
      this.insts = new Set(); this.cuts = new Map();
      this.backHost = el('div', {class: 'vn-host'}); this.cutHost = el('div', {class: 'vn-host'});
      this.phoneHost = el('div', {class: 'vn-host'}); this.topHost = el('div', {class: 'vn-host'}); this.trHost = el('div', {class: 'vn-host'});
      // Screen effects (ui/story-fx.js): canvases at the game's render-group depths, and the post-processing vignette
      this.fxBack = el('canvas', {class: 'vn-fxc'}); this.fxMid = el('canvas', {class: 'vn-fxc'});
      this.fxTop = el('canvas', {class: 'vn-fxc'}); this.fxMul = el('canvas', {class: 'vn-fxc mul'});
      this.vignette = el('div', {class: 'vn-vignette'});
      this.world.append(this.bg, this.fxBack, this.fx, this.dim, this.selDim, this.selPanel, this.phone, this.backHost, this.canvas, this.fxMid, this.vignette, this.phoneOver, this.emojis);
      this.screen = el('div', {class: 'vn-pops'});
      this.full = el('div', {class: 'vn-full'});
      this.title = el('div', {class: 'vn-title'}, el('div', {class: 'kind'}), el('div', {class: 'big'}));
      this.dialog = el('div', {class: 'vn-dialog'}, el('div', {class: 'vn-name'}), el('div', {class: 'vn-nick'}), el('div', {class: 'vn-text'}), el('i', {class: 'vn-next'}));
      this.choice = el('div', {class: 'vn-choice'});
      this.chat = el('div', {class: 'vn-chat'});
      this.fade = el('div', {class: 'vn-fade'});
      this.info = el('div', {class: 'vn-info'});
      this.log = el('div', {class: 'vn-log'});
      this.end = el('div', {class: 'vn-end'});
      this.loading = el('div', {class: 'vn-loading', text: 'Loading…'});
      // The game's own button sprites (tools/build_ui_sprites.py): white glyphs on the round menu button.
      const hudButton = (label, sprite, fn, cls = '', on = null) => el('button', {type: 'button', class: 'vn-btn ' + cls, title: label, 'aria-label': label, onclick: e => { e.stopPropagation(); fn() }},
        el('img', {src: SPRITE(sprite), alt: '', draggable: false}), on);
      // Active states from the prefab: a #353536 disc with the #ffe491 ring turning (auto) or the gold icon (fast forward).
      this.autoBtn = hudButton('Auto play (A)', 'Btn_Scenario_Auto', () => this.setAuto(!this.auto), 'auto', el('span', {class: 'on'}, el('i', {class: 'disc'}), el('i', {class: 'ring'}), el('i', {class: 'play'})));
      this.fastBtn = hudButton('Fast forward (F)', 'Btn_Speed_02', () => this.setFast(!this.fast), 'fast', el('span', {class: 'on'}, el('i', {class: 'disc'}), el('i', {class: 'fastico'})));
      this.menuBtn = hudButton('Menu', 'Btn_Scenario_Menu', () => this.toggleMenu(), 'menu');
      // Language (ours): the story's text, names and choices switch at once, in every view
      this.langBtn = el('button', {type: 'button', class: 'vn-btn lang', title: 'Language (T)', 'aria-label': 'Language', 'aria-haspopup': 'true',
        onclick: e => { e.stopPropagation(); this.langList.classList.toggle('on') }});
      this.langList = el('div', {class: 'vn-langs', role: 'menu'}, ...LANG_NAMES.map(([n, label, tag]) => el('button', {type: 'button', role: 'menuitemradio', lang: tag, 'data-n': n, text: label,
        onclick: e => { e.stopPropagation(); this.langList.classList.remove('on'); setLanguage(n) }})));
      this.movieSkip = el('button', {type: 'button', class: 'vn-btn vn-movieskip', title: 'Skip video', 'aria-label': 'Skip video', onclick: e => { e.stopPropagation(); this.endMovie?.() }},
        el('img', {src: SPRITE('Btn_Skip'), alt: '', draggable: false}));
      this.movieSkip.hidden = true;                 // a disc in the menu row (the popup's own spot, top right, is the menu's), right of
      // the language button, which keeps its place while hidden
      this.hud = el('div', {class: 'vn-hud'}, el('i', {class: 'vn-hline'}),
        el('div', {class: 'vn-hrow'}, el('span', {class: 'vn-langwrap'}, this.langBtn, this.langList), this.movieSkip, hudButton('Hide interface (H)', 'Btn_UIHide', () => this.toggleClean(), 'hide'), this.autoBtn, this.menuBtn),
        el('div', {class: 'vn-hcol'}, hudButton('Skip scene (S)', 'Btn_Skip', () => this.skipScene(), 'skip'), hudButton('Log (L)', 'Btn_Dialogue', () => this.toggleLog(), 'log'),
          this.fastBtn, hudButton('Settings', 'Btn_Setting', () => this.toggleSettings(), 'opt'), hudButton('Close (Esc)', 'Btn_Exit', () => this.close(), 'close')));
      this.showLang();
      this.settings = this.buildSettings();
      this.stage.append(this.settings);
      // Videos the script plays over the story (#videons, #frvideos): ScenarioVideo_Popup, a black block with the video and,
      // for the skippable kind, the skip button at the top right; subtitles (the Subtitle table) over both these and
      // video backgrounds
      this.movieVideo = el('video', {playsinline: true});
      this.movie = el('div', {class: 'vn-movie'}, this.movieVideo);
      this.subs = el('div', {class: 'vn-subs'});
      // Seek bar (ours) for whichever video is playing: play / pause, position, time. It shows with the expanded menu,
      // and ←/→ jump 5 s. The story waits on a video background by the video's own clock, so seeking moves the script too.
      this.vPlay = el('button', {type: 'button', class: 'vn-vplay', title: 'Play / pause', 'aria-label': 'Play or pause the video',
        onclick: e => { e.stopPropagation(); const v = this.activeVideo(); if (v) v.paused ? v.play().catch(() => {}) : v.pause() }});
      this.vSeek = el('input', {type: 'range', min: 0, max: 1, step: .1, value: 0, 'aria-label': 'Video position',
        oninput: e => { const v = this.activeVideo(); if (v) this.seekVideo(v, Number(e.target.value)) }});
      this.vTime = el('output', {class: 'num', text: '0:00 / 0:00'});
      this.vbar = el('div', {class: 'vn-vbar', onclick: e => e.stopPropagation()}, this.vPlay, this.vSeek, this.vTime);
      this.stage.append(this.world, this.trHost, this.pops, this.screen, this.cutHost, this.full, this.phoneHost, this.title, this.chat, this.fxTop, this.fxMul, this.dialog, this.choice, this.movie, this.subs, this.vbar, this.topHost, this.fade, this.info, this.hud, this.log, this.end, this.loading);
      new ResizeObserver(() => { const w = this.stage.clientWidth; for (const i of this.insts) i.fit(w) }).observe(this.stage);
      this.root.append(this.stage); document.body.append(this.root);
      this.stage.addEventListener('click', e => {
        if (performance.now() - (this.touchTaken || 0) < 450) return;                       // a two-finger tap or a swipe was handled
        if (this.root.classList.contains('clean')) { this.toggleClean(); return }          // first click brings the interface back
        if (this.settings.classList.contains('on')) return;
        if (this.langList.classList.contains('on')) { this.langList.classList.remove('on'); return }
        if (this.log.classList.contains('on') || e.target.closest('.vn-end,.vn-choice,.vn-settings')) return;
        this.advance();
      });
      // Quality of life (ours): right click hides the interface (as the menu's hide button), or closes the log or the
      // settings when they are open; the wheel reads back (up opens the log) and on (down advances; down again at the
      // bottom of the log closes it). Touch: a two-finger tap does what the right click does, a swipe down opens the log.
      this.stage.addEventListener('contextmenu', e => {
        if (e.target.closest('input,textarea,select')) return;
        e.preventDefault(); this.secondary();
      });
      this.stage.addEventListener('wheel', e => this.wheel(e), {passive: true});
      this.stage.addEventListener('touchstart', e => this.touch(e), {passive: true});
      this.stage.addEventListener('touchend', e => this.touch(e), {passive: true});
      this.stage.addEventListener('touchcancel', () => { this.gesture = null }, {passive: true});
      this.keys = e => {
        if (!this.root.classList.contains('on')) return;
        if (e.key === 'Escape') { e.preventDefault(); if (this.settings.classList.contains('on')) this.toggleSettings(); else if (this.root.classList.contains('clean')) this.toggleClean(); else if (this.log.classList.contains('on')) this.toggleLog(); else this.close() }
        else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && this.activeVideo()) { e.preventDefault(); const v = this.activeVideo(); this.seekVideo(v, Math.max(0, Math.min(v.duration || 0, (v._seekTo ?? v.currentTime) + (e.key === 'ArrowLeft' ? -5 : 5)))) }
        else if (e.key === ' ' || e.key === 'Enter' || e.key === 'ArrowRight') { e.preventDefault(); if (!this.log.classList.contains('on')) this.advance() }
        else if (e.key === 'a' || e.key === 'A') this.setAuto(!this.auto);
        else if (e.key === 'f' || e.key === 'F') this.setFast(!this.fast);
        else if (e.key === 'l' || e.key === 'L') this.toggleLog();
        else if (e.key === 's' || e.key === 'S') this.skipScene();
        else if (e.key === 'h' || e.key === 'H') this.toggleClean();
        else if (e.key === 't' || e.key === 'T') setLanguage(LANG_NAMES[(LANG_NAMES.findIndex(l => l[0] === lang()) + 1) % LANG_NAMES.length][0]);
      };
      // a double click would select a word of the line it also moves past
      // and a pressed button does not keep the focus, so a shortcut key afterwards draws no focus ring on it
      this.stage.addEventListener('mousedown', e => { if (e.detail > 1 || e.target.closest('button,[role=button]')) e.preventDefault() });
      document.addEventListener('keydown', this.keys);
      this.audio = {bgm: new Audio(), voice: new Audio()}; this.audio.bgm.loop = true;
      this.chars = new Map(); this.spineCache = new Map();
      this.auto = false; this.frame = this.frame.bind(this);
    }
    async open(ids, title, startAt = 0, prefer = null) {
      // prefer: the background a random pick lands on (the Library's "Used in" rows)
      if (!this.root.classList.contains('on')) { storyLang = null; this.showLang() }      // a new session starts in the page's language
      this.ids = ids; this.titleText = title; this.prefer = prefer; this.root.classList.add('on'); this.loading.hidden = false; this.end.classList.remove('on');
      this.token = (this.token || 0) + 1; const token = this.token;
      try {
        await Promise.all([loadIndex(), loadManifest(), loadSpineRuntime(), NG ? NG.load() : null, loadVideos()]);
        this.scenes = await Promise.all(ids.map(loadScene));
      } catch (e) { this.loading.textContent = 'Could not load this story: ' + e.message; return }
      if (token !== this.token) return;
      if (!this.gl) this.initGL();
      const ui = index.ui || {}, set = (node, id) => { if (id && fileOf(id)) node.style.backgroundImage = `url("${fileOf(id)}")` };
      set(this.phoneOver.querySelector('.bar'), ui.phoneTop); set(this.phone.querySelector('.deco'), ui.phoneDeco);
      if (ui.phoneFrame && fileOf(ui.phoneFrame)) this.phone.style.borderImageSource = `url("${fileOf(ui.phoneFrame)}")`;
      this.reset(); this.loading.hidden = true;
      // startAt: a step of the first part, or {s: part, i: step, replay: [option ids for the choices on the way]}
      const at = startAt && typeof startAt === 'object' ? startAt : startAt ? {s: 0, i: startAt} : null;
      this.target = at && (at.s || at.i) ? {s: at.s || 0, i: at.i || 0} : null;
      this.replay = at?.replay ? [...at.replay] : [];
      this.run(token);
    }
    // Jump back to a logged line: the script runs again from the top in skip mode (backgrounds, cast, music and camera
    // rebuilt as they stood), with the choices made before that line picked again, and plays on from the line itself.
    jumpTo(at) {
      const before = p => p.s < at.s || (p.s === at.s && p.i < at.i);
      const replay = (this.picks || []).filter(before).map(p => p.id);
      this.token++; const token = this.token;
      this.setAuto(false); this.setFast(false); this.toggleMenu(false);
      this.reset(); this.replay = replay; this.target = at;
      this.run(token);
    }
    initGL() {
      const S = window.spine;
      this.gl = this.canvas.getContext('webgl', {alpha: true, premultipliedAlpha: false, antialias: true});
      this.renderer = new S.SceneRenderer(this.canvas, this.gl);
      this.sti = stiShader(this.renderer);
      this.mainLayer = this.useLayer({});            // read the main layer's fields (useLayer({}) changes nothing)
      this.last = performance.now(); requestAnimationFrame(this.frame);
    }
    // Cut-in layers (Middle, Center, Half*, Left*/Right*, EyeCloseUp*, IllustCloseUp*, STICloseUp): the game's
    // ScenarioCutIn*_T prefab (its window mask, frame and open / close clips) with its own background, fade and
    // portraits, as the layer's features name them (LayerBackgroundRenderFeature panels, LayerSTIFeature holders).
    // A step with that layer runs with the cut-in's fields swapped in; each frame draws every layer.
    useLayer(L) {
      const prev = {};
      for (const k of LAYER_KEYS) { prev[k] = this[k]; if (k in L) this[k] = L[k] }
      return prev;
    }
    cutLayer(name) {
      const prefab = CUTINS[String(name || '').toLowerCase()];
      if (!prefab || !NG?.data) return null;
      if (this.cuts.has(prefab)) return this.cuts.get(prefab);
      const inst = this.ngui(prefab, this.cutHost); if (!inst) return null;
      const feats = {};
      for (const f of (inst.root.def.x || []).find(x => x.cls === 'UIScenarioDialogueLayer')?.feats || []) feats[f.cls] = f.d?._context || {};
      const S = window.spine;
      const frame = el('div', {class: 'vn-cutframe'}), world = el('div', {class: 'vn-world'}), bg = el('div', {class: 'vn-bg'}), fade = el('div', {class: 'vn-fade'});
      const bgImgs = [el('img', {alt: ''}), el('img', {alt: ''})], bgVideo = el('video', {muted: true, playsinline: true, loop: true});
      bg.append(...bgImgs, bgVideo); world.append(bg); frame.append(world, fade);
      const group = feats.LayerBackgroundRenderFeature?._panels?.[0]?.node;
      if (group != null) inst.mount(group, frame, 0, [NG.SW, NG.SH]);
      const holders = (feats.LayerSTIFeature?._stiHolders || []).map(x => x?.node).filter(x => x != null);
      const canvas = el('canvas', {class: 'vn-chars'});
      if (holders.length) { const hn = inst.find(holders[0]); inst.mount(inst.panelOf(hn) || hn, canvas, 400) }
      const gl = canvas.getContext('webgl', {alpha: true, premultipliedAlpha: false, antialias: true});
      const emojis = el('div', {class: 'vn-host'}); this.cutHost.append(emojis);
      const L = {layerName: prefab, inst, feats, holders, chars: new Map(), bg, bgImgs, bgVideo, fade, world, canvas, gl, renderer: gl ? new S.SceneRenderer(canvas, gl) : null, sti: null, stiTex: null,
        spineCache: new Map(), cam: {bg: {x: 0, y: 0, z: 1}, all: {x: 0, y: 0, z: 1}, chars: {x: 0, y: 0, z: 1}}, charCam: {x: 0, y: 0, z: 1},
        fx: el('div'), dim: el('div'), emojis, keepFade: false};
      if (L.renderer) L.sti = stiShader(L.renderer);
      L.layerPlace = (c, w, h, o) => this.placeOnHolder(L, c, w, h, o);
      this.cuts.set(prefab, L);
      const open = feats.LayerTransitionFeature?._openAnimationInfo?.ClipInfos?.[0]?.Clip?.clip;
      if (open && !this.skipping) inst.play(open, 'Animation');
      return L;
    }
    // A cut-in portrait stands on the layer's holder (ScenarioStiPosition_T_*: its Spine child at (0, 1000)); the
    // portrait layer frames by height (1440 units high), as the main layer's fitted framing shows.
    placeOnHolder(L, c, w, h, o) {
      const hs = L.holders; if (!hs.length) return;
      const path = hs.length === 1 ? hs[0] : (SLOT_X[c.slot] ?? .5) < .5 ? hs[0] : hs[hs.length - 1];
      // the portrait hangs from the holder's Char_Pos (StiPosition / Position / CloseUp / Animcontroller move it)
      const n = L.inst.find(path + '/StiPosition/Position/CloseUp/Animcontroller/Char_Pos') || L.inst.find(path); if (!n?.world) return;
      const m = n.world, F = NG.SH / 1440, k = w / NG.SW;
      const ox = m[2] * 1000 + m[4], oy = m[3] * 1000 + m[5], sc = Math.hypot(m[0], m[1]) * F * k;
      c.skeleton.scaleX = sc * (o?.sx || 1); c.skeleton.scaleY = sc * (o?.sy || 1);
      c.skeleton.x = (ox * F + NG.SW / 2) * k + ((c.x ?? .5) - (SLOT_X[c.slot] ?? .5) + (o?.dx || 0)) * w + (o?.ux || 0) * sc;
      c.skeleton.y = (oy * F + NG.SH / 2) * (h / NG.SH) + (o?.dy || 0) * h + (o?.uy || 0) * sc;
    }
    closeCuts(now = false) {
      for (const L of this.cuts.values()) {
        for (const c of L.chars.values()) { c.alive = false; for (const i of c.emoji || []) this.dropNgui(i) }
        const close = L.feats.LayerTransitionFeature?._closeAnimationInfo?.ClipInfos?.[0]?.Clip?.clip;
        const done = () => { this.dropNgui(L.inst); L.emojis.remove(); L.gl?.getExtension('WEBGL_lose_context')?.loseContext() };
        if (now || this.skipping) done();
        else if (close) L.inst.play(close, 'Animation').then(done);
        else { L.inst.el.style.transition = 'opacity .3s'; L.inst.el.style.opacity = 0; setTimeout(done, 320) }
      }
      this.cuts.clear();
    }
    reset() {
      clearTimeout(this.typeTimer); clearTimeout(this.autoTimer); this.typing = false; this.resolveWait = null; this.waiting = null; this.selected = null;
      this.phoneOn(false); this.selectCut(false);
      this.dialog.querySelector('.vn-text').replaceChildren(); this.end.classList.remove('on');
      for (const c of this.chars.values()) c.alive = false;
      this.chars.clear(); this.emojis.replaceChildren(); this.pops.replaceChildren(); this.screen.replaceChildren(); this.chat.replaceChildren();
      this.full.classList.remove('on'); this.full.replaceChildren(); this.title.classList.remove('on'); this.choice.classList.remove('on');
      this.dialog.classList.remove('on', 'done'); this.fade.style.opacity = 0; this.fade.style.transition = ''; this.keepFade = false; this.dim.style.opacity = 0;
      this.fx.className = 'vn-fx'; this.screenFx([]); this.storyFx?.clear(); this.bgImgs.forEach(i => { i.classList.remove('show'); i.removeAttribute('src') }); this.bgVideo.pause(); this.bgVideo.classList.remove('show');
      this.bg.style.background = '#000'; this.cam = {bg: {x: 0, y: 0, z: 1}, all: {x: 0, y: 0, z: 1}, chars: {x: 0, y: 0, z: 1}}; this.applyCamera();
      this.bg.style.filter = ''; this.logLines = []; this.logged = new WeakSet(); this.picks = []; this.replay = [];
      if (this.cuts) this.closeCuts(true); this.cuts = new Map();
      for (const i of this.insts) i.destroy(); this.insts.clear(); this.phoneUI = null; this.boardUI = null; this.introOn = false; this.trInst = null; this.eyeInst = null;
      for (const n of [this.world, this.dialog]) { n._shake = null; n.style.translate = '' }
      this.root.classList.remove('nomenu'); this.worldBlur = ''; this.ppFilter = ''; this.world.style.filter = ''; this.textCarry = ''; this.carrySteps = null; this.lineSteps = null; this.relabels = []; this.voiceCarry = false; this.log.replaceChildren(); this.log.classList.remove('on'); this.root.classList.remove('logging', 'clean', 'cleanfull'); this.langList.classList.remove('on'); this.settings.classList.remove('on'); this.stopAudio(); this.bgmLevel = 1; this.sfxVolume = 1;
    }
    stopAudio() { this.audio.bgm.pause(); this.audio.voice.pause(); (this.sfx || []).forEach(a => a.pause()); this.sfx = []; this.endMovie?.(); this.bgVideo.pause(); this.subsFor(null) }
    close() {
      if (this.returnTo && !this.returnTo.open) {      // back where it was: the scroll saved when Play was pressed (a closed dialog loses it)
        const body = $('storybody'), at = this.returnScroll || 0; this.returnTo.showModal();
        body.scrollTop = at; requestAnimationFrame(() => { body.scrollTop = at });
      }
      this.returnTo = null; this.token++; this.stopAudio(); this.root.classList.remove('on'); storyLang = null; this.setAuto(false); this.setFast(false); this.toggleMenu(false); for (const c of this.chars.values()) c.alive = false; this.chars.clear() }
    toggleMenu(open = !this.hud.classList.contains('open')) { this.hud.classList.toggle('open', open); if (!open) this.langList.classList.remove('on'); this.root.classList.toggle('menu', open); this.menuBtn.setAttribute('aria-pressed', String(open)) }
    // Fast forward: text appears at once and lines move on by themselves until a choice.
    setFast(on) { this.fast = on; this.fastBtn.setAttribute('aria-pressed', String(on)); if (on && this.resolveWait && !this.typing) this.advance(); else if (on && this.typing) this.finishTyping() }
    setAuto(on) { this.auto = on; this.autoBtn.setAttribute('aria-pressed', String(on)); if (on && this.waiting === 'text' && this.dialog.classList.contains('done')) this.scheduleAuto() }
    logStep(step, prefix = '') {
      // Each script step is logged once, however many paths show its text.
      if (!step.t || this.logged.has(step)) return;
      this.logged.add(step);
      const named = !['narr', 'full', 'screen', 'title', 'sys'].includes(step.k);
      this.logLines.push({who: named && shownWho(step) != null ? shownWho(step) : null, step, prefix, vo: step.vo, phone: step.k === 'msg', at: this.pos,
        size: Number((step.c || []).find(c => c[0] === 'fontsize')?.[1]) || 0, vib: (step.c || []).some(c => c[0] === 'vibtext')});
    }
    toggleLog() {
      const on = !this.log.classList.contains('on');
      if (on) {
        // As the game's ScenarioLog_Popup: speaker name over the line, the voice button beside voiced lines, a phone
        // badge on message lines, and the player's choices as a SELECT pill with the choice. Ours adds "Jump here" on each
        // row (on hover; always on touch screens): the story goes back to that line, or offers that choice again.
        const jump = line => {
          if (!line.at) return null;
          const b = el('button', {class: 'vn-jump', type: 'button', title: line.branch ? 'Go back to this choice' : 'Go back to this line',
            onclick: e => { e.stopPropagation(); this.toggleLog(); this.jumpTo(line.at) }});
          b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>';
          b.append(line.branch ? 'Choose again' : 'Jump here');
          return b;
        };
        const rows = this.logLines.map(line => {
          line = {...line, name: line.who != null ? nameOf(line.who) : '', text: line.opt ? pick(line.opt.t) : line.prefix + textOf(line.step)};
          const t = el('p', {lang: LANG_TAGS[lang()]}); t.innerHTML = storyHTML(line.text); vibrate(t, line.vib);
          if (line.size) t.style.fontSize = `${line.size * 100 / 3120}cqw`;      // as in the game's log: big lines stay big
          if (line.select) return el('div', {class: 'vn-logline sel'}, el('span', {class: 'pill', text: 'SELECT'}), t, jump(line));
          const row = el('div', {class: 'vn-logline' + (line.name ? '' : ' narr')});
          if (line.vo && fileOf(line.vo)) row.append(el('button', {class: 'vn-replay', type: 'button', title: 'Play this line', 'aria-label': 'Play this line',
            onclick: e => { e.stopPropagation(); this.voice(line.vo) }}, el('img', {src: SPRITE('Img_ScenarioLogBtn'), alt: '', draggable: false})));
          if (line.name) row.append(el('b', {}, line.name, line.phone ? el('i', {class: 'badge'}, el('img', {src: SPRITE('Img_ScenarioLogPhone'), alt: 'Phone', draggable: false})) : null));
          row.append(t); const j = jump(line); if (j) row.append(j); return row;
        });
        const back = el('button', {type: 'button', class: 'vn-btn back', title: 'Back (Esc)', 'aria-label': 'Back', onclick: e => { e.stopPropagation(); this.toggleLog() }},
          el('img', {src: SPRITE('Btn_Back'), alt: ''}));
        this.log.replaceChildren(el('div', {class: 'vn-loghead'}, el('h3', {}, el('img', {src: SPRITE('Img_CommonTopUIDeco'), alt: ''}), 'Log'), back),
          el('div', {class: 'vn-loglist'}, ...rows));
        this.log.onclick = e => { if (e.target === this.log) this.toggleLog() };
      }
      this.log.classList.toggle('on', on); this.root.classList.toggle('logging', on); if (on) this.log.scrollTop = this.log.scrollHeight;
      this.logEndSeen = false;
    }
    toggleClean() {
      const on = this.root.classList.toggle('clean');
      this.root.classList.toggle('cleanfull', on && this.full.classList.contains('on'));     // the narration's dim goes with it
      this.langList.classList.remove('on'); this.worldFilter();
    }
    // right click / two-finger tap: close what is open over the story, else hide or bring back the interface
    secondary() {
      if (this.settings.classList.contains('on')) this.toggleSettings();
      else if (this.log.classList.contains('on')) this.toggleLog();
      else if (this.hud.classList.contains('open')) this.toggleMenu(false);
      else if (!this.end.classList.contains('on')) this.toggleClean();
    }
    wheel(e) {
      if (this.settings.classList.contains('on') || !e.deltaY) return;
      // one step per gesture: a trackpad sends a stream of small events, a wheel a few large ones
      const now = performance.now(), fresh = now - (this.wheelAt || 0) > 220; this.wheelAt = now;
      if (this.log.classList.contains('on')) {
        const atEnd = this.log.scrollTop + this.log.clientHeight >= this.log.scrollHeight - 2;
        if (e.deltaY > 0 && fresh && atEnd && this.logEndSeen) this.toggleLog();
        this.logEndSeen = atEnd && e.deltaY > 0 ? true : atEnd && this.logEndSeen;
        return;
      }
      if (!fresh && now - (this.wheelStep || 0) < 350) return;
      this.wheelStep = now;
      if (e.deltaY < 0) this.toggleLog();
      else if (this.root.classList.contains('clean')) this.toggleClean();
      else if (!this.end.classList.contains('on')) this.advance();
    }
    touch(e) {
      const now = performance.now();
      if (e.type === 'touchstart') {
        if (!this.gesture || e.touches.length === 1) this.gesture = {t0: now, n: 0, start: new Map(), moved: 0};
        const g = this.gesture; g.n = Math.max(g.n, e.touches.length);
        for (const t of e.changedTouches) g.start.set(t.identifier, [t.clientX, t.clientY]);
        return;
      }
      const g = this.gesture; if (!g) return;
      let dx = 0, dy = 0;
      for (const t of e.changedTouches) {
        const s0 = g.start.get(t.identifier); if (!s0) continue;
        dx = t.clientX - s0[0]; dy = t.clientY - s0[1]; g.moved = Math.max(g.moved, Math.hypot(dx, dy));
      }
      if (e.touches.length) return;                                      // wait for the last finger to lift
      this.gesture = null;
      const quick = now - g.t0 < 400;
      if (g.n >= 2) { if (quick && g.moved < 30) { this.touchTaken = now; this.secondary() } return }
      if (this.log.classList.contains('on') || this.settings.classList.contains('on') || e.target.closest('.vn-end,.vn-choice')) return;
      const h = this.stage.clientHeight;
      if (dy > Math.max(60, h * .12) && Math.abs(dy) > Math.abs(dx) * 1.5 && now - g.t0 < 700) { this.touchTaken = now; this.toggleLog() }
    }
    toggleSettings() { this.settings.classList.toggle('on') }
    buildSettings() {
      // Laid out like the game's Options screen: sections, white rows, gold sliders with a sparkle handle, Mute boxes.
      // The track is drawn by a wrapper the range overhangs by half the star, so the star centres on the fill's end
      // and reaches both ends of the line.
      const fill = (input) => input.parentNode.style.setProperty('--p', ((input.value - input.min) / (input.max - input.min) * 100) + '%');
      const row = (label, key, opts = {}) => {
        const {min = 0, max = 1, step = .01, fmt = v => String(Math.round(v * 100)), mute = true} = opts;
        const out = el('output', {class: 'num', text: fmt(SETTINGS[key])});
        const input = el('input', {type: 'range', min, max, step, value: SETTINGS[key], 'aria-label': label,
          oninput: e => { SETTINGS[key] = Number(e.target.value); out.textContent = fmt(SETTINGS[key]); fill(e.target); saveSettings(); this.applyVolumes() }});
        const track = el('span', {class: 'vtrack'}, input); fill(input);
        const box = mute ? el('label', {class: 'mute'}, 'Mute', el('input', {type: 'checkbox', checked: SETTINGS['mute_' + key] || null, 'aria-label': 'Mute ' + label,
          onchange: e => { SETTINGS['mute_' + key] = e.target.checked; saveSettings(); this.applyVolumes() }})) : el('span');
        return el('div', {class: 'vrow'}, el('span', {class: 'vlabel', text: label}), out, track, box);
      };
      const back = el('button', {type: 'button', class: 'vn-btn back', title: 'Back (Esc)', 'aria-label': 'Back', onclick: e => { e.stopPropagation(); this.toggleSettings() }},
        el('img', {src: SPRITE('Btn_Back'), alt: ''}));
      return el('div', {class: 'vn-settings', role: 'dialog', 'aria-label': 'Options'},
        el('header', {}, el('h3', {text: 'Options'}), back),
        el('h4', {text: 'Master Settings'}), row('Master Volume', 'master'),
        el('h4', {text: 'Advanced Volume Settings'}), row('BGM', 'bgm'), row('Voice', 'voice'), row('Sound Effects', 'sfx'),
        el('h4', {text: 'Story'}), row('Text Speed', 'speed', {min: .5, max: 3, step: .25, fmt: v => v + '×', mute: false}),
        el('p', {class: 'hint', text: 'Keys: Space or click next · A auto · F fast forward · L log · H hide interface · S skip scene · Esc close'}));
    }
    applyVolumes() {
      const b = this.audio.bgm; if (!b._fade) b.volume = Math.min(1, (this.bgmLevel ?? 1) * VOL('bgm'));
      this.audio.voice.volume = VOL('voice');
      (this.sfx || []).forEach(a => a.volume = Math.min(1, (this.sfxVolume ?? 1) * VOL('sfx')));
      this.bgVideo.volume = this.movieVideo.volume = VOL('bgm');           // story videos carry their own music
    }
    skipScene() { this.skipping = true; this.endMovie?.(); this.advance() }
    // #videons (no skip) / #frvideos: the named video (Video table: its file for the language) in the popup, to its end
    async movieClip(name, skippable) {
      if (this.skipping) return;
      const ids = videoData?.videos?.[name], id = ids?.[lang()] || ids?.find(Boolean), src = id && fileOf(id);
      if (!src) return;
      const v = this.movieVideo;
      v.src = src; v.volume = VOL('bgm'); this.movieSkip.hidden = !skippable;
      this.movie.classList.add('on'); this.root.classList.add('movie'); this.subsFor(v, asset(id)?.name);
      await new Promise(done => {
        const end = () => { if (this.endMovie !== end) return; this.endMovie = null; v.onended = v.onerror = null; done() };
        this.endMovie = end; v.onended = end; v.onerror = end; v.play().catch(end);
      });
      v.pause(); v.removeAttribute('src'); v.load(); this.movieSkip.hidden = true;
      this.movie.classList.remove('on'); this.root.classList.remove('movie'); if (this.subVideo === v) this.subsFor(null);
    }
    // Subtitles for a playing video: the Subtitle group named after it; the newest line that has started and not run out
    // (RemainTime for the language) is shown, in the story's caption style, as the game's lines overlap
    subsFor(video, name) {
      this.subVideo = video && videoData?.subs?.[name] ? video : null; this.subLines = this.subVideo ? videoData.subs[name] : null;
      this.subKey = ''; this.subs.replaceChildren();
    }
    // the video the seek bar works on: the popup's, else a video background on screen
    activeVideo() {
      if (this.movie.classList.contains('on')) return this.movieVideo;
      const v = this.bgVideo; return v.classList.contains('show') && v.getAttribute('src') ? v : null;
    }
    // a jump: the Library's seekMedia (a local copy of the file on the first one); the bar says so while it loads
    seekVideo(v, t) {
      v._seekTo = t; this.vbar.classList.add('loading');
      (L.seekMedia ? L.seekMedia(v, t) : Promise.resolve(v.currentTime = t)).finally(() => { if (!v._localLoad) { this.vbar.classList.remove('loading'); v._seekTo = null } });
    }
    syncBar() {
      const v = this.activeVideo();
      this.vbar.classList.toggle('on', !!v); if (!v) return;
      const d = v.duration || 0, clock = t => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0');
      if (Number(this.vSeek.max) !== d && d) this.vSeek.max = d;
      if (document.activeElement !== this.vSeek) this.vSeek.value = v.currentTime;
      const time = (v._localLoad ? 'Loading… ' : '') + clock(v.currentTime) + ' / ' + clock(d); if (this.vTime.textContent !== time) this.vTime.textContent = time;
      const icon = v.paused ? 'play' : 'pause'; if (this.vPlay.dataset.icon !== icon) { this.vPlay.dataset.icon = icon; this.vPlay.innerHTML = icon === 'play' ? PLAY_SVG : PAUSE_SVG }
    }
    // A row's wait while its video background plays: by the video's clock (from where it started), so seeking ahead
    // brings the next rows sooner and pausing holds them; a click moves on as for any wait
    videoWait(v, ms) {
      if (this.skipping || this.fast) return this.wait(ms);
      const t0 = v.currentTime * 1000;
      return new Promise(resolve => {
        const done = () => { clearInterval(iv); if (this.resolveWait === done) this.resolveWait = null; resolve() };
        const iv = setInterval(() => { if (v._localLoad) return; if (v.ended || v.error || !v.getAttribute('src') || v.currentTime * 1000 >= t0 + ms) done() }, 100);
        this.resolveWait = done;
      });
    }
    syncSubs() {
      const v = this.subVideo; if (!v) return;
      const t = v.currentTime * 1000, L = lang();
      let line = null;
      for (const s of this.subLines) if (s[0] <= t && t < s[0] + (s[1][L] || s[1][2] || 0)) line = s;
      const key = line ? line[0] + ':' + L : '';
      if (key === this.subKey) return;
      this.subKey = key; this.subs.replaceChildren();
      if (!line) return;
      const n = el('div', {class: 'vn-screen vn-sub', lang: LANG_TAGS[L]}); n.innerHTML = storyHTML(line[2][L] || line[2][2]);
      const size = line[3] || 65;
      n.style.fontSize = (size * 100 / 3120).toFixed(3) + 'cqw'; n.style.lineHeight = ((size + 30) * 100 / 3120).toFixed(3) + 'cqw';
      this.subs.append(n);
    }
    advance() {
      if (this.typing) { this.finishTyping(); return }
      if (this.resolveWait) { const r = this.resolveWait; this.resolveWait = null; r() }
    }
    wait(ms, clickable = true) {
      if (this.skipping) return Promise.resolve();
      if (this.fast) ms = Math.min(ms, 250);
      return new Promise(resolve => { const t = setTimeout(() => { if (this.resolveWait === done) this.resolveWait = null; resolve() }, ms); const done = () => { clearTimeout(t); resolve() }; if (clickable) this.resolveWait = done });
    }
    waitClick() {
      if (this.skipping) return Promise.resolve();
      this.waiting = 'text';
      return new Promise(resolve => {
        this.resolveWait = () => { this.waiting = null; clearTimeout(this.autoTimer); resolve() };
        if (this.fast) this.autoTimer = setTimeout(() => this.fast && this.resolveWait && this.advance(), 140);
        else if (this.auto) this.scheduleAuto();
      });
    }
    scheduleAuto() {
      clearTimeout(this.autoTimer);
      const go = () => { if (this.auto && this.resolveWait && !this.typing) this.advance() };
      const v = this.audio.voice;
      if (!v.paused && !v.ended) v.onended = () => { this.autoTimer = setTimeout(go, 700) };
      else this.autoTimer = setTimeout(go, 900 + 28 * (this.dialogText || '').length);
    }
    async run(token) {
      for (let s = 0; s < this.scenes.length; s++) {
        const scene = this.scenes[s]; this.skipping = false;
        if (s > 0) this.clearCast();
        this.preload(scene);
        this.info.textContent = this.titleText ? (typeof this.titleText === 'string' ? this.titleText.replace(/\[[^\]]*\]/g, '') : '') + (this.scenes.length > 1 ? ` · part ${s + 1} of ${this.scenes.length}` : '') : scene.id;
        for (let i = 0; i < scene.steps.length; i++) {
          if (token !== this.token) return;
          const t = this.target;
          if (t) { this.skipping = s < t.s || (s === t.s && i < t.i); if (!this.skipping) { this.target = null; this.replay = [] } }
          const step = scene.steps[i];
          if (step.sel && step.sel !== this.selected) continue;      // another branch of an earlier choice
          this.pos = {s, i};
          const L = step.layer ? this.cutLayer(step.layer) : null;
          if (L) { const prev = this.useLayer(L); try { await this.step(step, token) } finally { this.useLayer(prev) } }
          else await this.step(step, token);
        }
        this.audio.voice.pause();
      }
      if (token !== this.token) return;
      this.dialog.classList.remove('on'); this.audio.bgm.pause();
      this.endPrompt();
    }

    // The end of an episode, as the game's Continue Scenario popup: the next episode of the same arc (or the same
    // character's next bond story) to continue into; at the last one, the same card offers to replay the story.
    endPrompt() {
      const next = followingEpisode(this.ids), here = episodeOf(this.ids);
      const btn = (cls, label, onclick) => el('button', {type: 'button', class: cls, onclick}, el('i', {'aria-hidden': 'true'}), el('span', {text: pick(label)}));
      const name = text => el('div', {class: 'name'}, el('span', {text}));
      const card = next
        ? [el('h3', {text: pick(END_TEXT.continueTitle)}), el('div', {class: 'rule'}),
           el('div', {class: 'body'}, el('p', {text: pick(END_TEXT.continueAsk)}), name(next.name)),
           el('div', {class: 'foot'}, btn('x', END_TEXT.exit, () => this.close()), btn('ok', END_TEXT.continue, () => this.open(next.ids, next.label)))]
        : [el('h3', {text: pick(END_TEXT.notice)}), el('div', {class: 'rule'}),
           el('div', {class: 'body'}, name(here?.name || this.titleText || ''), el('p', {text: pick(END_TEXT.replayAsk)})),
           el('div', {class: 'foot'}, btn('x', END_TEXT.close, () => this.close()), btn('ok', END_TEXT.confirm, () => this.open(this.ids, this.titleText, 0, this.prefer)))];
      this.end.replaceChildren(el('div', {class: 'vn-pop', role: 'dialog', 'aria-label': pick(next ? END_TEXT.continueTitle : END_TEXT.notice)}, el('div', {class: 'tab'}, el('i')), el('div', {class: 'paper'}, ...card.slice(0, 3)), card[3]));
      this.end.classList.add('on');
    }

    /* --- one script step --- */
    // A new script starts on an empty stage: the characters of the one before leave (the game loads each script on its
    // own; a story of several parts, or a date's talk and its reaction, would otherwise keep them standing).
    clearCast() {
      for (const c of this.chars.values()) { c.alive = false; for (const i of c.emoji || []) this.dropNgui(i) }
      this.chars.clear(); this.emojis.replaceChildren();
    }
    async step(step, token) {
      const cmds = step.c || [];
      if (step.reset) this.clearCast();
      if (cmds.some(c => c[0] === 'all' && c[1] === 'hide')) this.hideAll();
      if (cmds.some(c => c[0] === 'dialogoff')) this.dialog.classList.remove('on');
      const videoSerial = this.bgVideoSerial;
      if (step.tr || step.bg) await this.transition(step);
      const ownVideo = this.bgVideoSerial !== videoSerial ? this.bgVideo : null;       // this row started a video background
      if (step.bgm) this.music(step.bgm);
      if (step.se) step.se.forEach(id => this.sound(id));
      // Screen effects belong to the row that names them (the effect column; one name per line).
      this.screenFx((step.fx || '').split(/\n/).map(n => n.trim()).filter(Boolean));
      // On title rows the pop-up is the card's emblem, drawn by the title card itself.
      this.popups = step.k === 'title' ? [] : step.pop || [];
      if (!cmds.some(c => c[0] === 'pi')) this.syncPopups();
      // the row's other portraits (staged beside the speaker), then the speaker, who is the one lit
      for (const [slot, who, face] of step.also || []) await this.ensureCharacter(slot, who, face);
      if (step.slot && step.who != null) await this.ensureCharacter(step.slot, step.who, step.face);
      else if (step.also) for (const c of this.chars.values()) c.speaking = false;
      // #n;closeup holds for its own row: the character's next line without it is framed as usual
      for (const slot of [step.slot, ...(step.also || []).map(a => a[0])]) if (slot && this.chars.get(slot)) this.chars.get(slot).closeUp = false;
      let waitMs = 0, waitTouch = false;
      for (const c of cmds) {
        const [name, ...a] = c;
        switch (name) {
          case 'act': this.act(a[0], a[1], a.slice(2)); break;
          case 'em': this.emoji(a[0], a[1]); break;
          case 'wait': waitMs += Number(a[0]) || 0; break;
          case 'wt': case 'wtbh': waitTouch = true; break;
          case 'pi': this.popup(a); break;
          // the line maker's placing (not in the game's scripts): [slot, x (0-1 across), y (share of the height, up),
          // scale, flipped, ms]; x slides over ms when the portrait is showing, the rest applies at once
          case 'mkpos': {
            const c = this.chars.get(a[0]); if (!c) break;
            const x = Number(a[1]), ms = this.skipping ? 0 : Number(a[5]) || 0;
            c.mk = {y: Number(a[2]) || 0, s: Number(a[3]) || 1, flip: !!Number(a[4])}; c.home = x;
            if (ms && c.alpha > .05 && !c.hidden && Math.abs(c.x - x) > .001) c.motion = {type: 'move', from: c.x, to: x, t0: performance.now(), ms}; else c.x = x;
            break;
          }
          case 'menuoff': this.root.classList.add('nomenu'); break;            // the menu buttons leave for the closing cards
          case 'menuon': this.root.classList.remove('nomenu'); break;
          case 'quickmodedisable': this.setFast(false); break;
          // blur strength measured on the game's full narration (#bgblur;95: edges soften over ~0.3 % of the width)
          case 'bgstblur': this.world.style.transition = `filter ${Number(a[1]) || 0}ms`; this.worldBlur = Number(a[0]) ? `blur(${(Number(a[0]) / 100) * BLUR_CQW}cqw)` : ''; this.worldFilter(); break;
          case 'bgblur': this.bg.style.transition = `filter ${Number(a[1]) || 0}ms`; this.bg.style.filter = Number(a[0]) ? `blur(${(Number(a[0]) / 100) * BLUR_CQW}cqw)` : ''; break;
          case 'bgdim': case 'dim': this.dim.style.opacity = (Number(a[0]) || 0) / 100; break;
          case 'zmb': this.camera('bg', a); break;
          case 'zmbc': this.camera('all', a); break;
          case 'zmc': this.camera('chars', a); break;
          case 'zmct': this.camera('slot', a.slice(1), Number(a[0])); break;
          case 'bgmvolume': this.fadeMusic((Number(a[0]) || 0) / 100, Number(a[1]) || 0); break;
          case 'sfxvolume': this.sfxVolume = (Number(a[0]) || 0) / 100; break;
          case 'clearst': {        // #clearST;smooth;ms fades the captions out
            const ms = a[0] === 'smooth' ? Number(a[1]) || 1000 : 0, nodes = [...this.screen.children];
            if (!ms || this.skipping) nodes.forEach(n => n.remove());
            else nodes.forEach(n => { n.style.transition = `opacity ${ms}ms`; n.style.opacity = 0; setTimeout(() => n.remove(), ms) });
            break;
          }
          case 'fullnaclear': this.full.classList.remove('on'); this.full.replaceChildren(); break;
          case 'messageclear': this.clearMessages(); break;
          // #NewMsg (LayerPhoneFeature PlayNotifyNew): an open phone buzzes (New: it shakes, the screen goes dark and the
          // "New" badge blinks, then the mail comes back); a closed one comes up with the badge (New_Open)
          case 'newmsg':
            if (step.layer === 'Tomonet') { this.board()?.play('UIAni_ScenarioCutInTomonet_New'); break }
            if (this.phoneUI) { this.dialog.classList.remove('on'); await this.phoneReturn(); await this.phoneUI.play('UIAni_ScenarioCutInPhone_New', 'Animation', this.fastClip()) }
            else await this.phoneOpen('UIAni_ScenarioCutInPhone_New_Open')?.done;
            break;
          case 'cutinon': if (/phone/i.test(a[0] || '')) this.phoneOpen(); if (/tomonet/i.test(a[0] || '')) this.board(); if (/^select/i.test(a[0] || '')) this.selectCut(true); break;
          case 'cutinoff': this.closeMessages(); this.closeCuts(); this.bg.style.filter = ''; this.selectCut(false); break;
          case 'bgshakehigh': case 'bgshakemiddle': case 'bgshakelow': this.shake(this.world, name.replace('bgshake', '')); break;
          case 'bgshakinglow': this.shake(this.world, 'low', true); break;
          case 'bgshakingoff': this.world._shake = null; this.world.style.translate = ''; break;
          case 'dialogshakehigh': case 'dialogshakemiddle': case 'dialogshakelow': this.shake(this.dialog, name.replace('dialogshake', '')); break;
          case 'chapter': case 'episode': case 'episode_sl': case 'episode_sr': case 'place': break;
          case 'stm': case 'stl': case 'str': this.screenText(name, a, step); break;
          case 'tbc': await this.endCard('ScenarioTobecontinued_T', 'UIAni_ScenarioTobecontinued_Open_', Number(a[0]) || 3000); break;
          case 'ending': await this.endCard('ScenarioFin_T', 'UIAni_ScenarioTobeFin_Open_', Number(a[0]) || 3000); break;
          case 'videons': await this.movieClip(a[0], false); break;
          case 'frvideos': await this.movieClip(a[0], true); break;
        }
      }
      if (step.k === 'title') {
        // A card's own time, else the row's wait (the card stays up through it), else 3 s.
        const own = Number((step.c || []).find(c => /^(chapter|episode|place)/.test(c[0]))?.slice(-1)[0]);
        this.cardStep = step;
        await this.titleCard(step.style, textOf(step), own || waitMs || 3000, step.pop?.[0]);
        if (!own) waitMs = 0;
      }
      // the dialogue box takes over from full narration (its panel closes when the box opens)
      if (['say', 'na', 'narr', 'choice', 'msg', 'intro'].includes(step.k) && this.full.classList.contains('on')) { this.full.classList.remove('on'); this.full.replaceChildren() }
      if (step.k === 'full') await this.fullText(step);
      if (step.k === 'msg' || step.k === 'sys') { if (step.layer === 'Tomonet') this.boardLine(step); else await this.phoneLine(step) }
      const speaks = step.t && ['say', 'na', 'narr', 'msg', 'full', 'sys', 'intro'].includes(step.k);
      // A new line stops the last voice unless that line said #voicecontinue (it then plays on under this one).
      if (speaks && !step.vo && !this.voiceCarry) this.audio.voice.pause();
      this.voiceCarry = cmds.some(c => c[0] === 'voicecontinue');
      if (step.vo) this.voice(step.vo);
      if (step.k === 'say' || step.k === 'na' || step.k === 'narr') await this.say(step);
      if (step.k === 'intro') await this.charIntro(step);
      if (step.k === 'choice') await this.offerChoice(step);
      else if (speaks && !['say', 'na', 'narr', 'intro'].includes(step.k)) { this.logStep(step); await this.waitClick() }
      if (waitMs) await (ownVideo ? this.videoWait(ownVideo, waitMs) : this.wait(waitMs));
      if (waitTouch) await this.waitClick();
    }

    /* --- backgrounds and transitions --- */
    async transition(step) {
      this.dropEyeCatch();
      // After the Select cut-in's choice the game fades the whole screen to black before the next scene.
      if (this.root.classList.contains('select') && step.bg && step.bg.ids?.[0] === 'black' && !this.skipping) {
        this.fade.style.background = '#1a1a1b'; await this.fadeTo(1, 500); this.keepFade = true;     // stays black until the next picture
      } else if (step.bg && step.bg.ids?.[0] !== 'black') this.keepFade = false;
      const [type, ms] = step.tr || ['', 0];
      if (NG?.data && /^(eye(in|out|blink)|horizon(in|out)|slide(left|right|up|down))$/.test(type)) return this.prefabTransition(type, step, ms);
      if (NG?.data && /^eyecatch/.test(type)) { if (step.bg) await this.setBackground(step.bg); if (!this.skipping) this.eyeCatch(step); return }
      const colour = /^w/.test(type) ? '#fff' : '#1a1a1b';            // the ScenarioTransition table's black is #1a1a1b
      const out = /out$/.test(type), into = /in$/.test(type), both = /^w?l?fade$/.test(type);
      this.fade.style.background = colour;
      if (out || both) { await this.fadeTo(1, both ? ms / 2 : ms) }
      if (step.bg) await this.setBackground(step.bg, type === 'bgoverlap' ? ms : null);
      if (into) { this.keepFade = false; this.fade.style.transition = 'none'; this.fade.style.opacity = 1; void this.fade.offsetWidth; await this.fadeTo(0, ms) }
      else if (both) await this.fadeTo(0, ms / 2);
      // fadeoutN is Out = fade N ms, In = 0 ms in the ScenarioTransition table: once the new background is up the
      // colour lifts at once (what follows - portraits, the dialogue - shows on the new, often black, picture)
      else if (out && !this.keepFade) { this.fade.style.transition = 'none'; this.fade.style.opacity = 0 }
      else if (!out && !this.keepFade && this.fade.style.opacity === '1' && step.bg) await this.fadeTo(0, 300);
    }
    // Eye, horizon and slide transitions: ScenarioTransition_T's own variants and clips (fitted to the step's time).
    // eyeout / horizonout close and stay closed until the matching -in opens on the new picture.
    async prefabTransition(type, step, ms) {
      const variant = /^eye/.test(type) ? 'ScenarioTransitionEye_T' : /^horizon/.test(type) ? 'ScenarioTransitionHorizon_T' : 'ScenarioTransitionSlide_T';
      if (this.skipping) { if (step.bg) await this.setBackground(step.bg); if (!/out$/.test(type)) { this.dropNgui(this.trInst); this.trInst = null } return }
      let inst = this.trInst;
      if (!inst || inst.variant !== variant) {
        this.dropNgui(inst);
        inst = this.trInst = this.ngui('ScenarioTransition_T', this.trHost); if (!inst) { if (step.bg) await this.setBackground(step.bg); return }
        inst.variant = variant; inst.only(variant); inst.active(variant + '/Animation', true);
      }
      const A = variant + '/Animation', speed = (name, share = 1) => (NG.data.clips[name]?.len || 1) / Math.max(.05, (ms || 1000) * share / 1000);
      const run = (name, share) => inst.play(name, A, {speed: speed(name, share)});
      const done = () => { this.dropNgui(inst); if (this.trInst === inst) this.trInst = null };
      if (variant === 'ScenarioTransitionSlide_T') {
        const d = {slideleft: 'L', slideright: 'R', slideup: 'T', slidedown: 'B'}[type];
        await run(`UIAni_ScenarioTransitionSlide${d}_in`, .5);
        if (step.bg) await this.setBackground(step.bg);
        await run(`UIAni_ScenarioTransitionSlide${d}_Out`, .5);
        return done();
      }
      const [close, open] = variant === 'ScenarioTransitionEye_T' ? ['UIAni_ScenarioTransitionEye_Close', 'UIAni_ScenarioTransitionEye_Open'] : ['UIAni_ScenarioTransitionHorizon_Close', 'UIAni_ScenarioTransitionHorizon_Open'];
      if (type === 'eyeblink') { await run('UIAni_ScenarioTransitionEye_blink'); if (step.bg) await this.setBackground(step.bg); return done() }
      if (/out$/.test(type)) { await run(close); if (step.bg) await this.setBackground(step.bg); return }
      if (step.bg) await this.setBackground(step.bg);
      await run(open);
      done();
    }
    // Eye catch (eyecatchw / eyecatchb; ScenarioEyeCatch_UI): the new picture zooms in from 1.5x out of a blur; its logo
    // layer (a glow at one corner: Title_TopL / TopR / BottomL / BottomR, the _logoInfos position types) slides and fades
    // in from 2 to 4 s and holds until the scene changes. The logo is the next rows' pop-up: its #pi position names the
    // corner (-65,-85: bottom left), and it hangs from that corner's node at the prefab's Texture_Title size (1024 units),
    // so it slides and fades with the layer (popup() mounts it there).
    // coloured glows in the corners; it plays over the scene for its six seconds while the story goes on.
    eyeCatch(step) {
      const inst = this.ngui('ScenarioEyeCatch_UI', this.trHost), id = step.bg?.ids?.find(i => i.length > 8);
      if (!inst) return;
      if (id && fileOf(id)) { const img = el('img', {src: fileOf(id), alt: ''}); img.style.objectFit = 'cover'; inst.mount('Animation/ScenarioBackgroundGroups_T/Group1', img, 0, [NG.SW, NG.SH]) }
      const steps = this.scenes?.[this.pos?.s]?.steps || [], at = this.pos?.i ?? 0;
      let xy = null;
      for (let k = at + 1; k < Math.min(steps.length, at + 4) && !xy; k++) xy = popupXY((steps[k].c || []).find(c => c[0] === 'pi'));
      const corner = eyeCorner(xy);
      for (const c of ['Title_TopL', 'Title_TopR', 'Title_BottomL', 'Title_BottomR']) inst.active('Animation/Layer_UI/' + c, c === corner);
      this.dropEyeCatch(); this.eyeInst = inst;
      inst.play('UIAni_ScenarioEyeCatch_Open', 'Animation');
    }
    dropEyeCatch() {
      const inst = this.eyeInst; if (!inst) return; this.eyeInst = null;
      if (this.skipping) return this.dropNgui(inst);
      inst.el.style.transition = 'opacity .5s'; inst.el.style.opacity = 0; setTimeout(() => this.dropNgui(inst), 520);
    }
    fadeTo(opacity, ms) {
      if (this.skipping) { this.fade.style.transition = 'none'; this.fade.style.opacity = opacity; return Promise.resolve() }
      this.fade.style.transition = `opacity ${ms}ms linear`; this.fade.style.opacity = opacity;
      return new Promise(r => setTimeout(r, ms));
    }
    preload(scene) {
      // Warm the cache with the scene's backgrounds and pop-ups so cuts are instant.
      const ids = new Set();
      for (const st of scene.steps) { (st.bg?.ids || []).forEach(i => i.length > 8 && ids.add(i)); (st.pop || []).forEach(p => ids.add(p.id)) }
      for (const id of ids) { const a = asset(id); if (a?.media === 'image' && fileOf(id)) { const img = new Image(); img.decoding = 'async'; img.src = fileOf(id) } }
    }
    async setBackground(bg, crossfade) {
      const serial = this.bgSerial = (this.bgSerial || 0) + 1;      // a later change cancels a pending second step
      let ids = bg.ids;
      if (bg.mode === 'sequence' && this.skipping) ids = ids.slice(-1);
      // Reduced flashes (the default; ?flash=full plays them): a run of plain colours cut every 100 ms is a full-screen
      // strobe (white, black, white, black at 10 Hz). It settles on its last colour with a short fade instead.
      if (bg.mode === 'sequence' && SAFE_FLASH && ids.length > 1 && ids.every(i => ['black', 'white', 'red'].includes(i)) && (bg.cut ?? 0) < 400) {
        ids = ids.slice(-1); crossfade = Math.max(crossfade || 0, 250);
      }
      if (bg.mode === 'random') ids = [ids.includes(this.prefer) ? this.prefer : ids[Math.floor(Math.random() * ids.length)]];
      // An image sequence (ScenarioBGName CutDuration, TransitionType bgoverlapN): the first picture cuts in; each picture
      // stays CutDuration ms once it is fully in, then the next fades in over N s. (Counting the cut from the start of the
      // fade stacked a 2 s fade on another every 0.7 s and ran to the last picture.) This order fits the rows' own waits:
      // Prologue 01's runs end just before the cut to black that follows them.
      const seq = bg.mode === 'sequence' && ids.length > 1 && !this.skipping;
      const nextAfter = (crossfade || 0) + (bg.cut || 0);
      const first = ids[0];
      const shown = this.bgImgs.find(i => i.classList.contains('show')), next = this.bgImgs.find(i => i !== shown);
      this.bgVideo.pause(); this.bgVideo.classList.remove('show'); if (this.subVideo === this.bgVideo) this.subsFor(null);
      if (['black', 'white', 'red'].includes(first)) {
        // A plain colour: fade the picture away over it when the step cross-fades (the white flashes).
        this.bg.style.background = {black: '#1a191c'}[first] || first;
        this.bgImgs.forEach(i => { i.style.transition = crossfade ? `opacity ${crossfade}ms` : 'none'; i.classList.remove('show') });
        if (seq) setTimeout(() => { if (this.bgSerial === serial) this.setBackground({ids: ids.slice(1), mode: 'sequence', cut: bg.cut, tr: bg.tr}, seqFade(bg.tr)) }, nextAfter);
        return;
      }
      const a = asset(first);
      if (a?.media === 'video') {
        if (this.skipping) return;
        this.bgVideoSerial = (this.bgVideoSerial || 0) + 1;
        const v = this.bgVideo; v.src = fileOf(first); v.volume = VOL('bgm'); v.classList.add('show'); v.play().catch(() => {});
        this.bgImgs.forEach(i => i.classList.remove('show')); this.subsFor(v, a.name); return;
      }
      const src = fileOf(first); if (!src) return;
      if (shown && shown.getAttribute('src') === src) return;   // same picture: nothing to change
      this.bg.style.background = '#000';
      // Swap only once the new picture is decoded, so a cut never flashes black.
      next.src = src;
      const shape = () => next.classList.toggle('sq', next.naturalWidth > 0 && next.naturalWidth === next.naturalHeight);
      next.onload = shape; if (next.complete) shape();
      if (!this.skipping) try { await Promise.race([next.decode(), new Promise(r => setTimeout(r, 1500))]) } catch {}
      next.style.transition = crossfade ? `opacity ${crossfade}ms` : 'none'; if (shown) shown.style.transition = crossfade ? `opacity ${crossfade}ms` : 'none';
      void next.offsetWidth; next.classList.add('show'); shown?.classList.remove('show');
      if (seq) setTimeout(() => { if (this.bgSerial === serial) this.setBackground({ids: ids.slice(1), mode: 'sequence', cut: bg.cut, tr: bg.tr}, seqFade(bg.tr)) }, nextAfter);
    }
    // The game's ScenarioBGEffect prefabs and volumes (ui/story-fx.js); until they load, or without WebGL, the CSS stand-ins.
    screenFx(names) {
      this.fxNames = names;
      if (this.fxModule === undefined) {
        this.fxModule = null;
        import('./story-fx.js?v=12').then(async m => {
          const d = await m.load();
          if (!d) return;
          this.storyFx = m.createStoryFx({back: this.fxBack, mid: this.fxMid, top: this.fxTop, multiply: this.fxMul}); this.fxData = d;
          this.fxModule = m; this.screenFx(this.fxNames);
        }).catch(e => console.warn('Story effects unavailable', e));
      }
      const m = this.fxModule;
      if (!m) { this.fx.className = 'vn-fx' + (names.includes('[집중선]') ? ' focus' : names.includes('[보케]') ? ' bokeh' : ''); return }
      this.fx.className = 'vn-fx';
      this.storyFx.set(this.skipping ? [] : names);
      const v = m.volumeStyle(names);
      this.ppFilter = v?.filter || ''; this.worldFilter();
      this.vignette.style.backgroundImage = v?.vignette ? `url(${v.vignette})` : '';
      this.vignette.classList.toggle('on', !!v?.vignette);
    }
    worldFilter() { this.world.style.filter = [this.root.classList.contains('clean') ? '' : this.worldBlur, this.ppFilter].filter(Boolean).join(' ') }
    camera(target, a, slot) {
      // #zmb;mode;x,y;size;duration — 200 is the normal framing, smaller sizes zoom in.
      const [mode, xy = '0,0', size = '200', dur = '0'] = a;
      const [x, y] = xy.split(',').map(Number), z = 200 / (Number(size) || 200), ms = mode === 'instant' ? 0 : Number(dur) || 0;
      const v = {x: x || 0, y: y || 0, z, ms: this.skipping ? 0 : ms};
      if (target === 'slot') { const c = this.chars.get(slot); if (c) c.cam = {...v, start: performance.now(), from: {...(c.camNow || {x: 0, y: 0, z: 1})}}; return }
      this.cam[target] = v; this.applyCamera();
    }
    applyCamera() {
      // Offsets are in background units: 200 across its width and 200 down its height, so they grow with the zoom
      // (fitted on two in-game frames: #zmb 0,35 at size 200 and 42,-40 at size 110).
      const t = (v, el, unit = 1) => { const k = v.z, m = v.z * unit; el.style.transition = `transform ${v.ms || 0}ms ease-in-out`; el.style.transform = `translate(${-v.x * m / 2}cqw, ${v.y * m / 2}cqh) scale(${k})` };
      t(this.cam.bg, this.bg, CAM_UNIT); t(this.cam.all, this.world);
      this.charCam = this.cam.chars;
    }
    // Shakes: the game's UIAni_Scenario_BGShake_* / DialogShake_* clips (offsets in UI units on the layer / dialogue box)
    shake(node, level, loop = false) {
      const name = (node === this.dialog ? 'UIAni_Scenario_DialogShake_' : 'UIAni_Scenario_BGShake_') + ({high: 'High', middle: 'Middle', low: 'Low'}[level] || 'Low') + (loop ? 'Loop' : '');
      const clip = NG?.data?.clips[name];
      if (!clip || this.skipping) return;
      const token = node._shake = {}, t0 = performance.now(), cx = clip.cv.find(c => c.a === 'pos.x'), cy = clip.cv.find(c => c.a === 'pos.y');
      const tick = now => {
        if (node._shake !== token) return;
        let t = (now - t0) / 1000;
        if (clip.wrap === 2) t %= clip.len; else if (t > clip.len) { node.style.translate = ''; node._shake = null; return }
        const k = this.stage.clientWidth / NG.SW;
        node.style.translate = `${(cx ? NG.curve(cx.k, t) : 0) * k}px ${-(cy ? NG.curve(cy.k, t) : 0) * k}px`;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    /* --- sound --- */
    music(id) {
      const a = this.audio.bgm;
      if (id === 'stop' || id === 'stop-smooth') { if (id === 'stop') a.pause(); else this.fadeVolume(a, 0, 1200, () => { a.pause(); this.applyVolumes() }); return }
      const src = fileOf(id); if (!src) return;
      if (a.dataset.id === id && !a.paused) return;
      a.dataset.id = id; a.src = src; a.volume = Math.min(1, (this.bgmLevel ?? 1) * VOL('bgm')); a.play().catch(() => {});
    }
    fadeMusic(level, ms) { this.bgmLevel = level; this.fadeVolume(this.audio.bgm, Math.min(1, level * VOL('bgm')), ms) }
    fadeVolume(a, to, ms, done) {
      clearInterval(a._fade); a._fade = null;
      if (!ms || this.skipping) { a.volume = Math.max(0, Math.min(1, to)); done?.(); return }
      const from = a.volume, start = performance.now();
      a._fade = setInterval(() => { const k = Math.min(1, (performance.now() - start) / ms); a.volume = Math.max(0, Math.min(1, from + (to - from) * k)); if (k >= 1) { clearInterval(a._fade); a._fade = null; done?.() } }, 50);
    }
    sound(id) { if (id === 'stop') { (this.sfx || []).forEach(a => a.pause()); this.sfx = []; return } const src = fileOf(id); if (!src || this.skipping) return; const a = new Audio(src); a.volume = Math.min(1, (this.sfxVolume ?? 1) * VOL('sfx')); a.play().catch(() => {}); (this.sfx ||= []).push(a); a.onended = () => { this.sfx = this.sfx.filter(x => x !== a) } }
    voice(id) { if (this.skipping) return; const v = this.audio.voice; v.onended = null; v.pause(); const src = fileOf(id); if (!src) return; v.src = src; v.volume = VOL('voice'); v.play().catch(() => {}) }

    /* --- characters (Spine portraits) --- */
    async loadSpine(id) {
      if (this.spineCache.has(id)) return this.spineCache.get(id);
      const S = window.spine, info = manifest[id], gl = this.gl;
      const job = (async () => {
        const base = 'viewer/', at = base + info.atlas, sk = base + info.skeleton;
        const [atlasText, binary] = await Promise.all([fetch(href(at)).then(r => r.text()), fetch(href(sk)).then(r => r.arrayBuffer())]);
        const atlas = new S.TextureAtlas(atlasText);
        await Promise.all(atlas.pages.map(page => new Promise((res, rej) => { const img = new Image(); img.onload = () => { page.setTexture(new S.GLTexture(gl, img)); res() }; img.onerror = rej; img.src = new URL(page.name, new URL(at, location.href)).href })));
        const data = new S.SkeletonBinary(new S.AtlasAttachmentLoader(atlas)).readSkeletonData(new Uint8Array(binary));
        return data;
      })();
      this.spineCache.set(id, job); return job;
    }
    async ensureCharacter(slot, who, face) {
      const s = speaker(who); if (!s?.spine) return;
      let c = this.chars.get(slot);
      if (!c || c.spine !== s.spine) {
        const S = window.spine; let data;
        try { data = await this.loadSpine(s.spine) } catch { return }
        const skeleton = new S.Skeleton(data), state = new S.AnimationState(new S.AnimationStateData(data));
        state.data.defaultMix = .15;
        if (data.skins.length) skeleton.setSkinByName(data.skins[0].name);
        skeleton.setToSetupPose(); skeleton.updateWorldTransform(S.Physics.reset);
        const off = new S.Vector2(), size = new S.Vector2(); skeleton.getBounds(off, size, []);
        if (data.findAnimation('Idle')) state.setAnimation(0, 'Idle', true);
        const old = c; c = {slot, who, spine: s.spine, data, skeleton, state, bounds: {x: off.x, y: off.y, w: size.x, h: size.y}, x: SLOT_X[slot] || .5, alpha: 0, targetAlpha: 1, dx: 0, dy: 0, t0: performance.now(), motion: null, alive: true, blinkAt: performance.now() + 2500, color: 1};
        if (old) old.alive = false;
        this.chars.set(slot, c);
      }
      // A named character stands in one place at a time: put in another slot, they leave the one they held (scripts
      // re-place a character that way, e.g. 2;하루 then #2;m3 while she stood at 3). Extras such as mannequins or
      // shop clerks can appear several times at once.
      const cid = s.cid || '';
      if (slot !== 'intro' && /^(CH1|Shunin)/.test(cid)) for (const [k, o] of this.chars) {
        if (k === slot || k === 'intro' || speaker(o.who)?.cid !== cid) continue;
        o.alive = false; for (const i of o.emoji || []) this.dropNgui(i); this.chars.delete(k);
      }
      // Back on stage after sliding out (dl/dr leave x off screen): stand in the slot again unless a slide is under way.
      if ((c.hidden || c.x < 0 || c.x > 1) && !(c.motion && /^(slidein|move)$/.test(c.motion.type))) { c.x = c.home ?? SLOT_X[slot] ?? .5; if (c.motion?.type === 'slideout') c.motion = null }
      c.who = who; c.targetAlpha = 1; c.hidden = false;
      // Re-setting the same expression would replay it from its first frame (the neutral face).
      // Expressions swap at once: a blend would show the face underneath (01, or 99 mid-blink) for a few frames.
      this.setFace(c, face);
      for (const [k, other] of this.chars) other.speaking = k === slot;
    }
    setFace(c, face) { if (face && face !== c.face && c.data.findAnimation(face)) { c.state.setAnimation(2, face, false).mixDuration = 0; c.face = face; c.state.clearTrack(3) } }
    // A mid-line cue on the line's character (the speaker's slot, else whoever is speaking)
    lineCue(step, k, v) {
      const slot = step.slot || [...this.chars].find(([, c]) => c.speaking)?.[0], c = slot && this.chars.get(slot);
      if (!c) return;
      if (k === 'sfa') this.setFace(c, String(v).padStart(2, '0'));
      else if (k === 'ani') this.act(slot, String(v).toLowerCase(), []);
      else if (k === 'em') this.emoji(slot, step.ems?.[v]);
    }
    selectCut(on) { if (on && !this.root.classList.contains('select')) this.selStart = performance.now(); this.root.classList.toggle('select', on) }
    phoneOn(on) { this.phone.classList.toggle('on', on); this.phoneOver.classList.toggle('on', on) }
    hideAll() { for (const c of this.chars.values()) { c.targetAlpha = 0; c.hidden = true; c.effect = ''; for (const i of c.emoji || []) this.dropNgui(i); c.emoji = [] } this.phoneOn(false) }
    act(slot, action, args) {
      const c = this.chars.get(slot); if (!c) return;
      const now = performance.now();
      switch (action) {
        case 'hide': case 'd': c.targetAlpha = 0; c.hidden = true; break;
        case 'a': if (c.x < 0 || c.x > 1) { c.x = c.home ?? SLOT_X[slot] ?? .5; c.motion = null } c.targetAlpha = 1; c.hidden = false; break;
        case 'al': c.x0 = -0.2; c.motion = {type: 'slidein', t0: now, ms: 500}; c.targetAlpha = 1; break;
        case 'ar': c.x0 = 1.2; c.motion = {type: 'slidein', t0: now, ms: 500}; c.targetAlpha = 1; break;
        case 'dl': c.motion = {type: 'slideout', to: -0.3, t0: now, ms: 500}; c.targetAlpha = 0; break;
        case 'dr': c.motion = {type: 'slideout', to: 1.3, t0: now, ms: 500}; c.targetAlpha = 0; break;
        case 'm1': case 'm2': case 'm3': case 'm4': case 'm5': c.motion = {type: 'move', from: c.x, to: SLOT_X[action[1]], t0: now, ms: 400}; break;
        case 'closeup': c.closeUp = true; break;
        case 'effect': {
          const name = (args[0] || '').toLowerCase();
          // a prefab (magic auras, the trial flash) plays on the character; a preset changes its material
          if (this.fxData?.char[name]?.type === 'PREFAB') { if (this.storyFx && !this.skipping) { this.storyFx.stop(c.fxInst); c.fxInst = this.storyFx.charEffect(name) } break }
          c.effect = name; if (c.effect === 'radio') this.phoneOn(true); break;
        }
        case 'effectclear': if (c.effect === 'radio') this.phoneOn(false); c.effect = ''; this.storyFx?.stop(c.fxInst); c.fxInst = null; break;
        case 'h': break;      // mouth/hold flag in the game; nothing to show here
        default: {
          const clip = NG?.data?.clips['Spr_Anim_' + SPR_ANIM[action]];
          if (clip) { c.motion = {type: 'clip', clip, t0: now, ms: clip.len * 1000}; break }
          c.motion = {type: action, t0: now, ms: {back: 400}[action] || 400};
        }
      }
    }
    // Emoji: the game's ScenarioEmoji_<res> prefab and its clip, set on the corner of the portrait's EmojiBox named by
    // the emoji table (TopLeft, TopRight, MiddleLeft, MiddleRight), and scaled with the portrait.
    emoji(slot, e) {
      if (!e) return;
      const c = this.chars.get(slot); if (!c) return;
      if (e.se) this.sound(e.se);
      if (this.skipping || !e.res) return;
      const inst = this.ngui('ScenarioEmoji_' + e.res, this.emojis); if (!inst) return;
      inst.anchor = e.anchor || (e.side === 'right' ? 'TopRight' : 'TopLeft');
      // a new emoji replaces the one on the same corner; the left and right halves of a pair ([반짝_좌] + [반짝_우]) stay together
      for (const old of (c.emoji || []).filter(o => o.anchor === inst.anchor)) this.dropNgui(old);
      c.emoji = [...(c.emoji || []).filter(o => o.anchor !== inst.anchor), inst];
      inst.el.style.visibility = 'hidden';          // placed by the next frame
      const len = Math.max(0, ...(inst.find('Animation')?.def.an?.clips || []).map(n => NG.data.clips[n]?.len || 0)) || 2.5;
      setTimeout(() => { this.dropNgui(inst); c.emoji = (c.emoji || []).filter(x => x !== inst) }, Math.min(len, 4) * 1000 + 50);
    }
    placeEmoji(c, w, h) {
      const st = NG.data?.sti[manifest?.[c.spine]?.label] || {}, box = st.emoji || [0, 2000, 500, 500], sp = st.spine || [0, 1000];
      for (const inst of c.emoji) {
        const a = inst.anchor, sk = c.skeleton, k = NG.SW / w;
        const ax = box[0] + (/Right$/.test(a) ? box[2] / 2 : /Left$/.test(a) ? -box[2] / 2 : 0), ay = box[1] + (/^Top/.test(a) ? box[3] / 2 : /^Bottom/.test(a) ? -box[3] / 2 : 0);
        const px = sk.x + (ax - sp[0]) * sk.scaleX, py = sk.y + (ay - sp[1]) * sk.scaleY;
        inst.root.pos = [px * k - NG.SW / 2, py * NG.SH / h - NG.SH / 2];
        inst.root.scale = [Math.abs(sk.scaleX) * k, Math.abs(sk.scaleY) * NG.SH / h];
        inst.el.style.visibility = c.alpha > .05 ? '' : 'hidden';
        inst.update();
      }
    }
    ngui(name, host, rootProps) {
      const i = NG?.create(name, rootProps); if (!i) return null;
      i.fit(this.stage.clientWidth || 1); host.append(i.el); this.insts.add(i);
      return i;
    }
    dropNgui(i) { if (i) { i.destroy(); this.insts.delete(i) } }
    motionOffset(c, now) {
      const m = c.motion; if (!m) return {dx: 0, dy: 0, sx: 1, sy: 1};
      const k = Math.min(1, (now - m.t0) / m.ms), e = 1 - Math.pow(1 - k, 2);
      let dx = 0, dy = 0, sx = 1, sy = 1, ux = 0, uy = 0;
      if (m.type === 'clip') {
        // the clip moves the portrait's Animcontroller in portrait units; it holds its last frame (FalldownL/R end off screen)
        const t = Math.min(m.clip.len, (now - m.t0) / 1000);
        for (const cv of m.clip.cv) {
          const v = NG.curve(cv.k, t);
          if (cv.a === 'pos.x') ux = v; else if (cv.a === 'pos.y') uy = v; else if (cv.a === 'scale.x') sx = v; else if (cv.a === 'scale.y') sy = v;
        }
        return {dx, dy, sx, sy, ux, uy};
      }
      switch (m.type) {
        case 'hophop': dy = Math.abs(Math.sin(k * Math.PI * 2)) * .035; break;
        case 'jump': dy = Math.sin(k * Math.PI) * .06; break;
        case 'greeting': dy = -Math.sin(k * Math.PI) * .035; break;
        case 'stiff': sy = 1 + Math.sin(k * Math.PI) * .03; sx = 1 - Math.sin(k * Math.PI) * .015; dy = Math.sin(k * Math.PI) * .01; break;
        case 'shake': dx = Math.sin(k * Math.PI * 8) * (1 - k) * .015; break;
        case 'back': dy = -Math.sin(k * Math.PI) * .02; break;
        case 'move': c.x = m.from + (m.to - m.from) * e; break;
        case 'slidein': c.x = c.x0 + ((c.home ?? SLOT_X[c.slot] ?? .5) - c.x0) * e; break;
        case 'slideout': if (m.from == null) m.from = c.x; c.x = m.from + (m.to - m.from) * e; break;
      }
      if (k >= 1) c.motion = null;
      return {dx, dy, sx, sy};
    }
    frame(now) {
      if (!this.gl) return;
      requestAnimationFrame(this.frame);
      const dt = Math.min(.05, (now - this.last) / 1000); this.last = now;
      if (!this.root.classList.contains('on')) return;
      this.drawLayer(now, dt);
      if (this.storyFx?.active) this.storyFx.frame(dt);
      shakeLetters(this.root, now, this.stage.clientWidth / 3120);
      this.syncSubs(); this.syncBar();
      for (const L of this.cuts.values()) { const prev = this.useLayer(L); try { this.drawLayer(now, dt) } finally { this.useLayer(prev) } }
    }
    drawLayer(now, dt) {
      const S = window.spine, canvas = this.canvas, dpr = Math.min(devicePixelRatio || 1, 2);
      // a cut-in's canvas lives inside its (scaled) prefab: size the drawing buffer by what is on screen
      const box = this.layerName ? canvas.getBoundingClientRect() : null;
      const w = Math.round((box ? box.width : canvas.clientWidth) * dpr), h = Math.round((box ? box.height : canvas.clientHeight) * dpr);
      if (!w || !h) return;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h }
      const r = this.renderer; r.camera.setViewport(w, h); r.camera.position.x = w / 2; r.camera.position.y = h / 2; r.camera.zoom = 1; r.camera.update();
      const gl = this.gl; gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
      r.begin();
      const cc = this.charCam || {x: 0, y: 0, z: 1};
      const ordered = [...this.chars.values()].sort((a, b) => (a.speaking ? 1 : 0) - (b.speaking ? 1 : 0));
      for (const c of ordered) {
        if (!c.alive) continue;
        c.alpha += (c.targetAlpha - c.alpha) * Math.min(1, dt * 12);
        if (c.alpha < .01 && c.targetAlpha === 0) continue;
        if (this.introOn && c.slot !== 'intro') { for (const i of c.emoji || []) i.el.style.visibility = 'hidden'; continue }
        // Blink: the rig's Blink swaps the face to 99 (eyes shut) and back to the face it was made for (its first key, 01),
        // so it plays above the expression track, and only while that face is showing; other expressions keep their eyes.
        if (now > c.blinkAt) {
          c.blinkAt = now + 2500 + Math.random() * 3500;
          const open = blinkFace(c.data);
          if (open && (c.face || open) === open && !c.state.tracks[3]) c.state.setAnimation(3, 'Blink', false).trackEnd = c.data.findAnimation('Blink').duration;
        }
        c.state.update(dt); c.state.apply(c.skeleton);
        const o = this.motionOffset(c, now);
        let cam = c.cam ? (() => { const k = c.cam.ms ? Math.min(1, (now - c.cam.start) / c.cam.ms) : 1, f = c.cam.from; return {x: f.x + (c.cam.x - f.x) * k, y: f.y + (c.cam.y - f.y) * k, z: f.z + (c.cam.z - f.z) * k} })() : {x: 0, y: 0, z: 1};
        c.camNow = cam;
        // Portraits stand at their slot with the shared scale; camera moves zoom around the head.
        const base = h * FRAME.unit, z = cam.z * cc.z;
        const sx0 = (c.x + o.dx) * w + (o.ux || 0) * base * z, sy0 = h * FRAME.root + o.dy * h + (o.uy || 0) * base * z;
        const hx = sx0, hy = sy0 + (c.bounds.y + c.bounds.h - FRAME.head) * base;
        c.skeleton.scaleX = base * z * o.sx; c.skeleton.scaleY = base * z * o.sy;
        c.skeleton.x = hx + (sx0 - hx) * z + (cam.x + cc.x) * FRAME.ux * w;
        c.skeleton.y = hy + (sy0 - hy) * z - (cam.y + cc.y) * FRAME.uy * h;
        if (c.mk) { c.skeleton.scaleX *= c.mk.s * (c.mk.flip ? -1 : 1); c.skeleton.scaleY *= c.mk.s; c.skeleton.y += c.mk.y * h }    // the line maker's placing
        if (this.layerPlace) this.layerPlace(c, w, h, o);
        // Close-up (STIScenarioFeature.SetCloseUp): the STI's CloseUp node (the STI root, 1000 units under the Spine node)
        // scales by ConstCommon ScenarioStiCloseupSize / 1000 (1.6) and moves to y = the portrait's CloseUpOffset -
        // ScenarioStiCloseupOffsetY (1350). The Spine node goes from 1000 to 1.6 * 1000 - 1350 + offset: the head stays
        // about where it was and the portrait grows 1.6 times.
        if (c.closeUp) { const k = c.skeleton.scaleY; c.skeleton.y += ((speaker(c.who)?.cu || 0) - 750) * k; c.skeleton.scaleX *= 1.6; c.skeleton.scaleY *= 1.6 }
        const radio = c.effect === 'radio' && this.phone.classList.contains('on');
        let clip = null;
        if (radio) {
          this.phone.style.left = this.phoneOver.style.left = (Math.min(.8, Math.max(.2, c.x)) * 100) + '%';
          const pr = this.phone.getBoundingClientRect(), cr = this.canvas.getBoundingClientRect(), k = w / cr.width;
          const bar = this.phoneOver.querySelector('.bar').getBoundingClientRect();
          const left = (pr.left - cr.left) * k, right = (pr.right - cr.left) * k, top = (bar.bottom - cr.top) * k, bottom = (pr.bottom - cr.top) * k;
          clip = [left, h - bottom, right - left, bottom - top];
          const kz = .92, headY = h - (top + (bottom - top) * .1);          // head top a little below the status bar
          c.skeleton.scaleX = base * kz * o.sx; c.skeleton.scaleY = base * kz * o.sy;
          c.skeleton.x = (left + right) / 2;
          c.skeleton.y = headY - (c.bounds.y + c.bounds.h - FRAME.head * .35) * base * kz;
        }
        // Select cut-in: the portrait stands large at the right and comes in from a black silhouette.
        const select = this.root.classList.contains('select');
        let reveal = 1;
        if (select) {
          // ScenarioCutInSelect_T holds the portrait at (1000, -2500) scale 1.3 where the slots stand at (0, -1970)
          // scale 1.1: the same portrait, grown 1.3/1.1 about that root and moved there (units: 3120 across).
          const unit = w / 3120, k = 1.3 / 1.1, rsx = w / 2, rsy = h / 2 - 1970 * unit, rcx = w / 2 + 1000 * unit, rcy = h / 2 - 2500 * unit;
          const stdX = w / 2 + (cam.x + cc.x) * 0;            // slot 3, as the cut-in uses
          c.skeleton.x = rcx + k * (stdX - rsx);
          c.skeleton.y = rcy + k * (c.skeleton.y - rsy);
          c.skeleton.scaleX *= k; c.skeleton.scaleY *= k;
          reveal = Math.max(0, Math.min(1, ((now - (this.selStart || 0)) / 1000 - .333) / .334));
        }
        const scale = c.skeleton.scaleY;
        // the speaker's partners take the Dim preset (STI_Set_Dim: _Dimmer 0.6 in linear light, 0.78 on screen)
        const dim = !(c.speaking || this.chars.size < 2);
        // Phone-call silhouettes: light and dark tint equal give a flat fill.
        // (with the portrait shader, a phone call is the HalfBlack gradient under the phone's own tints, below)
        const flat = !this.sti && radio ? [.17, .25, .4] : !this.sti && /black/.test(c.effect || '') ? [.05, .05, .07] : null;
        for (const slot of c.skeleton.slots) { slot.darkColor ||= new S.Color(0, 0, 0, 1); if (flat) slot.darkColor.set(flat[0], flat[1], flat[2], 1); else slot.darkColor.set(0, 0, 0, 1) }
        if (flat) c.skeleton.color.set(flat[0], flat[1], flat[2], c.alpha);
        else if (this.sti) c.skeleton.color.set(reveal, reveal, reveal, c.alpha);
        else { const k = (dim ? .78 : 1) * reveal; c.skeleton.color.set(k, k, k, c.alpha) }
        c.skeleton.updateWorldTransform(S.Physics.update);
        this.stiPreset(c, dim, !!flat, w, h, now);
        // its prefab effect sits on the STI position node: 1000 units under the Spine node, at the holder's scale
        if (c.fxInst && !this.layerName) { const k = c.skeleton.scaleY * 1755 / h; this.storyFx.place(c.fxInst, (c.skeleton.x - w / 2) * 3120 / w, (c.skeleton.y - h / 2) * 1755 / h - 1000 * k, k) }
        if (clip) {           // draw inside the phone screen only
          r.end();
          gl.enable(gl.SCISSOR_TEST); gl.scissor(...clip.map(Math.round));
          r.begin();
          r.drawSkeleton(c.skeleton, false); r.end(); gl.disable(gl.SCISSOR_TEST); r.begin();
        } else r.drawSkeleton(c.skeleton, false);
        if (c.emoji?.length) this.placeEmoji(c, w, h);
      }
      r.end();
    }

    // The portrait material for this character: STI_Set_Default, its #n;effect preset, Dim for a non-speaker
    stiPreset(c, dim, flat, w, h, now) {
      const sh = this.sti; if (!sh) return;
      const r = this.renderer; r.batcher.flush?.();
      const P = {f: {...STI_BASE.f}, c: {...STI_BASE.c}, v: {...STI_BASE.v}, t: {}}, D = this.fxData?.char || {};
      const add = p => { if (!p) return; Object.assign(P.f, p.f); Object.assign(P.c, p.c); Object.assign(P.v, p.v); Object.assign(P.t, p.t) };
      add(D[c.effect]?.preset);
      // a phone call (ScenarioCharacterEffect Radio): the portrait goes dark from the shoulders up (the gradient preset)
      // under the phone's Deco_Character tints (the .vn-phone.over layer)
      if (c.effect === 'radio' && this.phone.classList.contains('on')) add(D.halfblack?.preset);
      if (dim) add(D.dim?.preset || {f: {_Dimmer: .6}});
      const col = k => { const v = P.c[k] || [1, 1, 1, 1]; return [linC(v[0]), linC(v[1]), linC(v[2]), v[3]] };       // Color properties upload in linear
      sh.bind();
      sh.setUniform2f('u_skel', c.skeleton.y, c.skeleton.scaleY || 1); sh.setUniform2f('u_screen', w, h); sh.setUniformf('u_time', now / 1000);
      sh.setUniformf('u_flat', flat ? 1 : 0); sh.setUniformf('u_dimmer', P.f._Dimmer);
      sh.setUniformf('u_useGrad', P.f._UseGradient); sh.setUniformf('u_topPos', P.f._TopPosition); sh.setUniformf('u_bottomPos', P.f._BottomPosition); sh.setUniformf('u_gradExp', P.f._GradExponent);
      sh.setUniformf('u_desat', P.f._UseDesaturation); sh.setUniformf('u_sat', P.f._Saturation); sh.setUniformf('u_monoW', P.f._MonoLevelsWhite); sh.setUniformf('u_monoE', P.f._MonoLevelsExponent); sh.setUniformf('u_monoB', P.f._MonoLevelsBlack);
      const [b0, b1, b2] = col('_Black'), tt = col('_TopTint'), bt = col('_BottomTint'), st = col('_ScanLinesTint'), dt = col('_DesaturationTint'), cc = col('_Color');
      sh.setUniform3f('u_black', b0, b1, b2); sh.setUniform3f('u_topTint', tt[0], tt[1], tt[2]); sh.setUniform3f('u_bottomTint', bt[0], bt[1], bt[2]);
      sh.setUniform3f('u_scanTint', st[0], st[1], st[2]); sh.setUniform3f('u_desatTint', dt[0], dt[1], dt[2]); sh.setUniform4f('u_color', cc[0], cc[1], cc[2], cc[3]);
      const vhs = P.f._UseVHS > .5 && this.stiTexture(P.t._ScanLinesTex) && this.stiTexture(P.t._DistortTex);
      sh.setUniformf('u_vhs', vhs ? 1 : 0);
      if (vhs) {
        const sp = P.v._ScanLinesTexParams, dp = P.v._DistortTexParams, ds = P.v._DistortStrength;
        sh.setUniform4f('u_scanP', sp[0], sp[1], sp[2], sp[3]); sh.setUniform4f('u_distP', dp[0], dp[1], dp[2], dp[3]); sh.setUniform2f('u_distS', ds[0], ds[1]);
        this.stiTexture(P.t._ScanLinesTex).bind(1); this.stiTexture(P.t._DistortTex).bind(2);
        sh.setUniformi('u_scanTex', 1); sh.setUniformi('u_distTex', 2); this.gl.activeTexture(this.gl.TEXTURE0);
      }
    }
    // the presets' textures (scan lines, distortion), repeating, once loaded
    stiTexture(path) {
      if (!path) return null;
      this.stiTex ||= new Map();
      if (!this.stiTex.has(path)) {
        this.stiTex.set(path, null);
        const img = new Image(); img.crossOrigin = 'anonymous';
        img.onload = () => { const S = window.spine, t = new S.GLTexture(this.renderer.context, img); t.setWraps(S.TextureWrap.Repeat, S.TextureWrap.Repeat); t.setFilters(S.TextureFilter.Linear, S.TextureFilter.Linear); this.stiTex.set(path, t) };
        img.src = 'viewer/assets/vfx/' + path.split('/').map(encodeURIComponent).join('/');
      }
      return this.stiTex.get(path);
    }

    /* --- text --- */
    async say(step) {
      this.phoneHold();
      const s = speaker(shownWho(step)), narr = step.k === 'narr';
      this.chat.classList.remove('on');
      const [nameEl, nickEl, textEl] = this.dialog.children;
      nameEl.textContent = narr ? '' : s ? pick(s.n) : ''; nickEl.textContent = narr || !s?.nick ? '' : pick(s.nick);
      this.dialog.classList.toggle('narr', narr); this.dialog.classList.add('on'); this.dialog.classList.remove('done');
      textEl.lang = LANG_TAGS[lang()];
      const cmds = step.c || [], carry = this.textCarry || ''; this.textCarry = '';
      this.lineSteps = [...(this.carrySteps || []), step]; this.carrySteps = null; this.lineVib = cmds.some(c => c[0] === 'vibtext');
      const own = textOf(step), text = carry ? carry + ' ' + own : own; this.dialogText = text.replace(/\[[^\]]*\]/g, '');
      let from = 0;
      if (carry) { const t = document.createElement('div'); t.innerHTML = storyHTML(carry + ' '); from = t.textContent.length }
      const speed = (Number((step.c || []).find(c => c[0] === 'serialspeed')?.[1]) || s?.speed || 30) / SETTINGS.speed;
      this.sizeText(textEl, step);
      this.logStep(step);
      await this.typeOut(textEl, text, speed, cmds.some(c => c[0] === 'vibtext'), from, (k, v) => this.lineCue(step, k, v));
      const auto = cmds.find(c => c[0] === 'autowait');
      if (cmds.some(c => c[0] === 'textcontinue')) { this.textCarry = text; this.carrySteps = this.lineSteps; return }      // its own #wait follows, then the next line
      this.dialog.classList.add('done');
      if (auto) await this.wait(Number(auto[1]) || 0, false);
      else await this.waitClick();
    }
    sizeText(textEl, step) {
      const size = Number((step.c || []).find(c => c[0] === 'fontsize')?.[1]);
      textEl.style.fontSize = size ? `${size * 100 / 3120}cqw` : '';      // #fontsize is the label's size in units (the log shows it so)
      textEl.style.lineHeight = size ? `${(size + 12) * 100 / 3120}cqw` : '';   // + the label's spacingY (12)
    }
    // The language changed: everything on screen is written again from its script step (no typing), the log and the
    // end card too. Prefab labels (title cards, the phone, Tomonet, introductions) rerun the setters they were given.
    relang() {
      if (this.typing) this.finishTyping?.();
      const tag = LANG_TAGS[lang()];
      this.showLang();
      const steps = this.lineSteps;
      if (steps && this.dialog.classList.contains('on')) {
        const last = steps[steps.length - 1], s = speaker(shownWho(last)), narr = this.dialog.classList.contains('narr');
        const [nameEl, nickEl, textEl] = this.dialog.children;
        nameEl.textContent = narr ? '' : s ? pick(s.n) : ''; nickEl.textContent = narr || !s?.nick ? '' : pick(s.nick);
        const text = steps.map(textOf).join(' ');
        this.dialogText = text.replace(/\[[^\]]*\]/g, '');
        textEl.lang = tag; this.sizeText(textEl, last); textEl.innerHTML = storyHTML(text); vibrate(textEl, this.lineVib); this.fitText(textEl);
      }
      for (const p of this.full.children) if (p._step) { p.lang = tag; p.innerHTML = storyHTML(textOf(p._step).replace(/^(\\n|\n)+/, '')) }
      for (const n of this.screen.children) if (n._step) { n.lang = tag; n.innerHTML = storyHTML(textOf(n._step)) }
      for (const b of this.choice.children) if (b._opt) { b.lang = tag; b.firstChild.replaceChildren(...htmlNodes(pick(b._opt.t))) }
      this.relabels = this.relabels.filter(([inst, fn]) => { if (!this.insts.has(inst)) return false; fn(); return true });
      if (this.log.classList.contains('on')) { const at = this.log.scrollTop; this.toggleLog(); this.toggleLog(); this.log.scrollTop = at }
      if (this.end.classList.contains('on') && this.end.querySelector('.vn-pop')) this.endPrompt();
    }
    // a prefab label that follows the language: set now, set again on a change
    label(inst, set) { set(); this.relabels.push([inst, set]) }
    showLang() {
      const n = lang();
      this.langBtn.textContent = LANG_NAMES.find(l => l[0] === n)?.[3] || '';
      for (const b of this.langList.children) b.setAttribute('aria-checked', String(Number(b.dataset.n) === n));
    }
    typeOut(node, text, speed, vib = false, from = 0, onCue = null) {
      node.innerHTML = storyHTML(text);
      vibrate(node, vib);
      this.fitText(node);
      // the mid-line cues, each at the number of characters before it (those in carried-over text already ran)
      const cues = []; let at = 0;
      for (const w = document.createTreeWalker(node, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT); w.nextNode();) {
        const n = w.currentNode;
        if (n.nodeType === 3) at += n.textContent.length;
        else if (n.classList.contains('cue') && at >= from) cues.push({at, k: n.dataset.k, v: n.dataset.v});
      }
      let ci = 0;
      // run the cues up to `upto` characters, in order: a pause stops there (the rest run after it) and only counts while typing
      const run = (upto, typing, pauses = typing) => {
        for (; ci < cues.length && cues[ci].at <= upto; ci++) {
          const q = cues[ci];
          if (q.k === 'swa' || q.k === 'wa') { if (pauses && Number(q.v) > 0) { ci++; return Number(q.v) } }
          else if (onCue && (typing || q.k === 'sfa')) onCue(q.k, q.v);   // when skipped, the line still ends on its last face
        }
        return 0;
      };
      if (this.skipping || this.fast) { run(Infinity, false); return Promise.resolve() }
      // reveal character by character, keeping markup intact
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT), parts = [];
      while (walker.nextNode()) { parts.push([walker.currentNode, walker.currentNode.textContent]); walker.currentNode.textContent = '' }
      const total = parts.reduce((n, p) => n + p[1].length, 0);
      let shown = from; this.typing = true;
      return new Promise(resolve => {
        const reveal = () => {
          if (!this.typing) return resolve();
          shown++; let left = shown;
          for (const [n, full] of parts) { const k = Math.max(0, Math.min(full.length, left)); n.textContent = full.slice(0, k); left -= full.length }
          if (shown >= total) { run(total, true, false); this.typing = false; return resolve() }   // cues after the last letter, without their pause
          this.typeTimer = setTimeout(tick, speed);
        };
        const tick = () => {
          if (!this.typing) return resolve();
          const pause = run(shown, true);
          if (pause) this.typeTimer = setTimeout(tick, pause); else reveal();
        };
        this.finishTyping = () => { clearTimeout(this.typeTimer); run(Infinity, false); for (const [n, full] of parts) n.textContent = full; this.typing = false; resolve() };
        tick();
      });
    }
    // DialogLabel shrinks a line that would overflow its box (its shrinker): the font steps down until the whole text fits.
    fitText(node) {
      if (!node.clientHeight || node.scrollHeight <= node.clientHeight + 1) return;
      const fs = parseFloat(getComputedStyle(node).fontSize), unit = node.parentElement.closest('.vn-stage').clientWidth / 3120;
      for (let f = fs; f > fs * .5 && node.scrollHeight > node.clientHeight + 1; f -= fs * .04) {
        node.style.fontSize = f + 'px'; node.style.lineHeight = (f + 12 * unit) + 'px';
      }
    }
    async offerChoice(step) {
      const opts = step.opts || [{id: '', t: step.t}];
      this.dialog.classList.remove('on');
      const picked = await new Promise(resolve => {
        let chosen = false;
        this.choice.replaceChildren(...opts.map(o => {
          const b = el('div', {class: 'opt', role: 'button', tabindex: '0', lang: LANG_TAGS[lang()], onclick: e => {
            e.stopPropagation(); if (chosen) return; chosen = true;
            b.classList.add('pressed'); this.choice.classList.add('picked');
            setTimeout(() => resolve(o), this.fast ? 0 : 583);
          }, onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); b.click() } }}, el('span', {}, ...htmlNodes(pick(o.t))));
          b._opt = o; return b;
        }));
        // [rs] replies use the UI layer's Side group (Grid at 799, -320; 1318-wide buttons), [s] choices the Center group
        this.choice.classList.toggle('side', (!!step.rs || this.phone.classList.contains('on')) && !this.root.classList.contains('select'));
        this.choice.classList.add('on');
        if (this.skipping) { const want = this.replay.shift(); resolve(opts.find(o => (o.id || '') === want) || opts[0]) }
      });
      this.choice.classList.remove('on', 'picked');
      if (picked.id) this.selected = picked.id;
      this.picks.push({...this.pos, id: picked.id || ''});
      this.logLines.push({select: true, opt: picked, at: this.pos, branch: opts.length > 1});
    }
    // Title cards from the game's prefabs and clips (intro, a hold, outro): chapter (ScenarioTitlePack_T), episode
    // (ScenarioTitleChapter_T, Full), episode_sl / episode_sr (its Small Left / Right) and place (ScenarioLayerUI_T's
    // Location label, over the scene while it plays on). The hold is the card's own time, at least its DefaultWait clip.
    async titleCard(style, text, ms, logo) {
      if (this.skipping || !NG?.data) return;
      const plain = plainText(text);
      if (style === 'place') {
        const inst = this.ngui('ScenarioLayerUI_T', this.topHost); if (!inst) return;
        const loc = 'Animation/Panel_3/Top/Location';
        inst.only(loc); this.label(inst, () => inst.text(loc + '/Root/Animation/Label_Text', plainText(this.cardStep ? textOf(this.cardStep) : text)));
        inst.play('UIAni_ScenarioLocation_Open', loc + '/Root/Animation');
        await this.wait(ms);
        inst.el.style.transition = 'opacity .4s'; inst.el.style.opacity = 0;
        setTimeout(() => this.dropNgui(inst), 450);
        return;
      }
      let inst, anim, clips;
      if (style === 'chapter') {
        inst = this.ngui('ScenarioTitlePack_T', this.topHost); if (!inst) return;
        anim = 'Animation'; clips = 'UIAni_ScenarioTitlePack_Open_';
        const step = this.cardStep; this.label(inst, () => inst.text('Animation/Layer_UI/Label_Title', plainText(step ? textOf(step) : text)));
        if (logo && fileOf(logo.id)) { inst.texture('Animation/Layer_UI/Texture/Texture_Pack', fileOf(logo.id)); inst.active('Animation/Layer_UI/Texture/Texture_Pack', true) }
      } else {
        inst = this.ngui('ScenarioTitleChapter_T', this.topHost); if (!inst) return;
        const full = style === 'episode', side = style === 'episode_sr' ? 'Right' : 'Left';
        inst.active('Full', full); inst.active('Small', !full);
        if (!full) { inst.active('Small/Animation/Left', side === 'Left'); inst.active('Small/Animation/Right', side === 'Right') }
        const base = full ? 'Full/Animation/Layer_UI/Text/' : `Small/Animation/${side}/Text/Table/`, step = this.cardStep;
        this.label(inst, () => {
          const t = plainText(step ? textOf(step) : text), [num, name] = full ? episodeParts(t) : ['', t];
          inst.text(base + 'Label_ChapterNumber', num); inst.text(base + 'Label_ChapterName', name);
        });
        anim = full ? 'Full/Animation' : 'Small/Animation'; clips = `UIAni_ScenarioTitleChapter_${full ? 'Full' : 'Small'}_Open_`;
      }
      this.dialog.classList.remove('on');
      const len = n => NG.data.clips[clips + n]?.len || 0;
      await inst.play(clips + 'Intro', anim);
      inst.play(clips + 'DefaultWait', anim, {loop: true});
      await this.wait(Math.max(len('DefaultWait') * 1000, ms - (len('Intro') + len('Outro')) * 1000));
      await inst.play(clips + 'Outro', anim);
      this.dropNgui(inst);
    }
    // To Be Continued / Fin (ScenarioTobecontinued_T, ScenarioFin_T): the card stays up to the end of the story, with
    // the menu buttons gone.
    async endCard(prefab, clips, ms) {
      if (this.skipping) return;
      const inst = this.ngui(prefab, this.topHost); if (!inst) return;
      if (prefab === 'ScenarioFin_T') inst.active('Animation/Panel_1', false), inst.active('Animation/Panel_2', false);
      this.dialog.classList.remove('on'); this.root.classList.add('nomenu');
      await inst.play(clips + 'Intro', 'Animation');
      inst.play(clips + 'DefaultWait', 'Animation', {loop: true});
      await this.wait(ms);
    }
    // Character introduction (#chintro; ScenarioCharacterInfo_T): its backdrop (the blurred scene and the #29292b dim)
    // under the portraits, its labels over them; the portrait stands where the prefab's holder puts it (slot 3, x1.1).
    async charIntro(step) {
      const cmd = (step.c || []).find(c => c[0] === 'chintro') || [], ms = Number(cmd[4]) || 2000, s = speaker(step.who);
      this.dialog.classList.remove('on'); this.chat.classList.remove('on');
      this.logStep(step);
      if (this.skipping || !NG?.data) return;
      await this.ensureCharacter('intro', step.who, cmd[2]);
      this.introOn = true;
      const back = this.ngui('ScenarioCharacterInfo_T', this.backHost), front = this.ngui('ScenarioCharacterInfo_T', this.topHost);
      for (const p of ['Animation/Layer_UI', 'Animation/Layer_Character']) back?.active(p, false);
      for (const p of ['Animation/Layer_Background', 'Animation/Layer_Blur', 'Animation/Layer_Character']) front?.active(p, false);
      const L = 'Animation/Layer_UI/Bottom/Text/';
      if (front) this.label(front, () => {
        front.text(L + 'Label_CharacterName', plainText(s ? pick(s.n) : ''));
        front.text(L + 'Label_info_01', plainText(s?.nick ? pick(s.nick) : ''));
        front.text(L + 'Label_info_02', plainText(textOf(step)));
      });
      const both = (clip, o) => Promise.all([back?.play('UIAni_ScenarioCharacterInfo_Open_' + clip, 'Animation', o), front?.play('UIAni_ScenarioCharacterInfo_Open_' + clip, 'Animation', o)]);
      await both('Intro');
      both('DefaultWait', {loop: true});
      await this.wait(ms);
      await this.waitClick();
      await both('Outro');
      this.dropNgui(back); this.dropNgui(front); this.introOn = false;
      const c = this.chars.get('intro'); if (c) { c.alive = false; this.chars.delete('intro') }
    }
    // The phone (ShuninPhone layer; ScenarioCutInShuninPhone_T): the flip phone, then mail rows built from its templates
    // (a name and an envelope over white bubbles for others, yellow bubbles for Shunin), newest kept in view.
    phoneOpen(clip = 'UIAni_ScenarioCutInPhone_Open') {
      if (!NG?.data) return null;           // built while skipping too, so a jump back finds the thread as it was
      if (!this.phoneUI) {
        this.phoneUI = this.ngui('ScenarioCutInShuninPhone_T', this.phoneHost);
        if (this.phoneUI) { this.phoneUI.onLayout = p => this.fitBlocks(p); this.phoneUI.done = this.phoneUI.play(clip, 'Animation', {speed: this.skipping ? 100 : 1}) }
      }
      return this.phoneUI;
    }
    // A spoken line while the phone is up (Ren's dates: she texts, then talks): the phone drops to the lower left and
    // its thread fades (Hold); the next message brings it back first (Return).
    phoneHold() {
      const p = this.phoneUI;
      if (!p || p.held) return;
      p.held = true; p.play('UIAni_ScenarioCutInPhone_Hold', 'Animation', this.fastClip());
    }
    async phoneReturn() {
      const p = this.phoneUI;
      if (!p?.held) return;
      p.held = false; await p.play('UIAni_ScenarioCutInPhone_Return', 'Animation', this.fastClip());
    }
    async phoneLine(step) {
      this.dialog.classList.remove('on');
      const p = this.phoneOpen(); if (!p) return;
      await this.phoneReturn();
      const T = 'Animation/Layer_UI/Message/Scroll/Table', text = () => plainText(textOf(step));
      if (step.k === 'sys') {
        const it = p.clone(T + '/ScenarioCutInPhoneMailSystem_T', T);
        this.label(p, () => p.text(it.find('Animation/Label_Text'), text())); p.play('UIAni_ScenarioCutInPhoneSystem_Open', it.find('Animation'), this.fastClip());
        p.last = null;
      } else {
        const right = step.side === 'right';
        let item = p.last;
        if (!item || item.side !== step.side || item.who !== step.who) {
          item = p.clone(T + (right ? '/ScenarioCutInPhoneMailRight_T' : '/ScenarioCutInPhoneMailLeft_T'), T);
          item.side = step.side; item.who = step.who; p.last = item;
          if (!right) { const who = step.who; this.label(p, () => p.text(item.find('Animation/Label_Name'), plainText(nameOf(who)))); p.play('UIAni_ScenarioCutInPhoneMail_Open', item.find('Animation'), this.fastClip()) }
        }
        // the sender's "typing..." dots (ScenarioCutInMailWritingLeft_T: fade in, then the dots bob) before the message
        if (!right && step.typing && !this.skipping) {
          const dots = p.clone(T + '/ScenarioCutInPhoneMailLeft_T/Animation/Table_Message/ScenarioCutInMailWritingLeft_T', item.find('Animation/Table_Message'));
          p.scrollEnd('Animation/Layer_UI/Message/Scroll', T);
          let gone = false;
          p.play('UIAni_ScenarioCutInPhoneWriting_Open', dots.find('Animation')).then(() => gone || p.play('UIAni_ScenarioCutInPhoneWriting_Loop', dots.find('Animation'), {loop: true}));
          await this.wait(step.typing);
          gone = true; p.stop(dots.find('Animation')); p.remove(dots);
        }
        const tpl = right ? T + '/ScenarioCutInPhoneMailRight_T/Table_Text/ScenarioCutInMailMessageRight_T' : T + '/ScenarioCutInPhoneMailLeft_T/Animation/Table_Message/ScenarioCutInMailMessageLeft_T';
        const block = p.clone(tpl, item.find(right ? 'Table_Text' : 'Animation/Table_Message'));
        // the line maker's own settings: step.fs scales the bubble's text, [vib] shakes it (the scripts use neither here)
        const lbl = block.find('Animation/Label_Text'), fs = Number(step.fs) || 1;
        if (fs !== 1 && lbl?.w) { lbl.w.fs = Math.round(lbl.w.fs * fs); if (lbl.el) Object.assign(lbl.el.style, {fontSize: lbl.w.fs + 'px', lineHeight: (lbl.w.fs + (lbl.w.sp?.[1] || 0)) + 'px'}) }
        this.label(p, () => {
          if (!/\[(vib|sz=|b\]|i\]|c\]\[)/i.test(textOf(step)) || !lbl?.el) return p.text(lbl, text());      // markup: drawn as HTML
          p.text(lbl, storyHTML(textOf(step)), true); vibrate(lbl.el, false); p.update(true);
        });
        p.play(right ? 'UIAni_ScenarioCutInPhoneMessageR_Open' : 'UIAni_ScenarioCutInPhoneMessageL_Open', block.find('Animation'), this.fastClip());
      }
      p.scrollEnd('Animation/Layer_UI/Message/Scroll', T);
    }
    // A message block is a fixed 250-unit row stacked at -55 spacing, which leaves 4 units between one-line bubbles
    // (136 high). A longer bubble would run into the next one, so the row keeps its 114 units over the bubble and the
    // bubble moves up by half the growth (on its Animation node: the open clip slides the label itself), so the
    // 57-unit margins, and the 4-unit gap, stay the same for any length.
    // Runs after every relayout of the phone (a bubble is measured only once its row is shown); true when a row changed.
    fitBlocks(p) {
      let changed = false;
      p.root.each(block => {
        if (!block.tpl || !/MailMessage(Left|Right)_T$/.test(block.name) || !block.w) return;
        const anim = block.find('Animation'), bg = block.find('Animation/Texture_Bg');
        if (!anim || !bg?.w || !bg.shown) return;
        block.base ||= {h: block.w.sz[1], y: anim.pos[1]};
        const grow = Math.max(0, Math.round(bg.w.sz[1] - 136));
        if (block.w.sz[1] !== block.base.h + grow) { block.w.sz[1] = block.base.h + grow; anim.pos[1] = block.base.y + grow / 2; changed = true }
      });
      return changed;
    }
    // Tomonet (ScenarioCutInTomonet_T): a forum thread; every message is a numbered post, its name coloured by side.
    board() {
      if (!NG?.data) return null;
      if (!this.boardUI) { this.boardUI = this.ngui('ScenarioCutInTomonet_T', this.phoneHost); if (this.boardUI) { this.boardUI.count = 0; this.boardUI.play('UIAni_ScenarioCutInTomonet_Open', 'Animation', {speed: this.skipping ? 100 : 1}) } }
      return this.boardUI;
    }
    boardLine(step) {
      this.dialog.classList.remove('on');
      const b = this.board(); if (!b) return;
      const T = 'Animation/Layer_UI/Tomonet/Scroll_Thread/Table', it = b.clone(T + '/ScenarioCutInTomonetThread_T', T);
      b.count++;
      b.text(it.find('Animation/Head/Label_Number'), String(b.count).padStart(3, '0') + '  :');
      const name = it.find('Animation/Head/Label_Name');
      this.label(b, () => b.text(name, step.k === 'sys' ? '' : plainText(nameOf(step.who))));
      if (name?.w) name.w.rgb = step.side === 'right' ? [0, 81, 4] : [20, 5, 253], name.el && (name.el.style.color = `rgb(${name.w.rgb})`);
      const big = (step.c || []).some(c => c[0] === 'fontsize' && Number(c[1]) > 75);
      for (const k of ['00_Anchor', '01_Image', big ? '02_Normal' : '03_Big']) b.active(it.find('Animation/Table_Thread/' + k), false);
      this.label(b, () => b.text(it.find(`Animation/Table_Thread/${big ? '03_Big' : '02_Normal'}/Label_Thread`), plainText(textOf(step))));
      b.scrollEnd('Animation/Layer_UI/Tomonet/Scroll_Thread', T);
    }
    fastClip() { return this.skipping ? {speed: 100} : {} }      // clips started while skipping end at once
    clearMessages() {
      for (const ui of [this.phoneUI, this.boardUI]) {
        if (!ui) continue;
        for (const T of ['Animation/Layer_UI/Message/Scroll/Table', 'Animation/Layer_UI/Tomonet/Scroll_Thread/Table']) {
          const t = ui.find(T); if (t) for (const k of [...t.kids]) if (k.tpl) ui.remove(k);
        }
        ui.last = null; if (ui.count) ui.count = 0;
      }
    }
    closeMessages() {
      const close = (ui, clip) => {
        if (!ui) return;
        // a lowered phone is already out of the way: it fades instead of jumping back up to slide off
        if (ui.held && !this.skipping) { ui.el.style.transition = 'opacity .4s'; ui.el.style.opacity = 0; setTimeout(() => this.dropNgui(ui), 400); return }
        ui.play(clip, 'Animation', this.fastClip()).then(() => this.dropNgui(ui));
      };
      close(this.phoneUI, 'UIAni_ScenarioCutInPhone_Close'); close(this.boardUI, 'UIAni_ScenarioCutInTomonet_Close');
      this.phoneUI = null; this.boardUI = null; this.chat.classList.remove('on');
    }
    screenText(name, args, step) {
      const xy = (args.find(a => /^-?\d+,-?\d+$/.test(a)) || '0,0').split(',').map(Number);
      const node = el('div', {class: 'vn-screen', lang: LANG_TAGS[lang()]}); node.innerHTML = storyHTML(textOf(step)); node._step = step;
      // #fontsize is the label's size in UI units, as for the dialogue box (3120 across); the screen-text labels
      // (ScenarioLayerUI_T ScreenText_*) add 30 units between lines and draw an NGUI outline (#1a1a1b at 70 %, +-3)
      const size = Number((step.c || []).find(c => c[0] === 'fontsize')?.[1]) || 82;
      node.style.fontSize = (size * 100 / 3120).toFixed(3) + 'cqw'; node.style.lineHeight = ((size + 30) * 100 / 3120).toFixed(3) + 'cqw';
      if (name === 'stm') node.style.maxWidth = '46cqw';
      const x = 50 + xy[0] * .5, y = 50 - xy[1] * .5;
      node.style.left = x + '%'; node.style.top = y + '%'; node.style.transform = name === 'stm' ? 'translate(-50%,-50%)' : name === 'str' ? 'translate(-100%,-50%)' : 'translate(0,-50%)';
      if (name === 'stm') node.style.textAlign = 'center';
      this.screen.append(node);
      if (step.t) this.logStep(step);
    }
    // Full narration: each line is a label added under the last, typed out at the default speed
    fullText(step) {
      const p = el('p', {lang: LANG_TAGS[lang()]}); p._step = step; this.full.append(p); this.full.classList.add('on'); this.dialog.classList.remove('on');
      const speed = (Number((step.c || []).find(c => c[0] === 'serialspeed')?.[1]) || 30) / SETTINGS.speed;
      return this.typeOut(p, textOf(step).replace(/^(\\n|\n)+/, ''), speed);
    }
    chatLine(step) {
      this.chat.classList.add('on'); this.dialog.classList.remove('on');
      const m = el('div', {class: 'm' + (step.k === 'sys' ? ' sys' : step.side === 'right' ? ' right' : '')});
      if (step.k !== 'sys' && step.who != null) m.append(el('b', {text: nameOf(step.who)}));
      const t = el('span'); t.innerHTML = storyHTML(textOf(step)); m.append(t);
      this.chat.append(m);
      while (this.chat.children.length > 6) this.chat.firstChild.remove();
    }
    syncPopups() {
      const want = new Set(this.popups.map(p => p.id));
      for (const img of [...this.pops.children, ...(this.eyeInst?.el.querySelectorAll('[data-pid]') || [])]) if (!want.has(img.dataset.pid)) img.remove();
      for (const p of this.popups) { const img = this.popupImage(p); img.style.transition = 'none'; img.style.opacity = 1 }
    }
    findPop(id) { return this.eyeInst?.el.querySelector(`[data-pid="${id}"]`) || this.pops.querySelector(`[data-pid="${id}"]`) }
    popupImage(p) {
      let img = this.findPop(p.id);
      if (!img) {
        img = el('img', {alt: '', src: fileOf(p.id)}); img.dataset.pid = p.id;
        // Pop-ups are sized on the story UI's reference canvas: the table's Width/Height, else the image's own size.
        const size = (w, h) => { if (img.dataset.eye) return; img.style.width = (w / POPUP_REF.w * 100) + '%'; img.style.height = (h / POPUP_REF.h * 100) + '%' };
        if (p.w) size(p.w, p.h); else img.onload = () => size(img.naturalWidth, img.naturalHeight);
        this.pops.append(img);
        // During an eye catch the screen-wide pop-up (SP_EyeCatch_White / Black) is drawn inside it, over the zooming
        // picture (its Blur panel) and under the logo layer, at its table size in the prefab's units
        if (this.eyeInst && p.center && p.w) {
          img.dataset.eye = 1;
          this.eyeInst.mount('Animation/Blur', img, 1, [p.w * NG.SW / POPUP_REF.w, p.h * NG.SH / POPUP_REF.h]);
        }
      }
      return img;
    }
    popup(a) {
      // #pi;index;a|d|i;x,y;duration — show (a: fade in, i: instantly) or hide (d) pop-up image n of this step
      const n = Number(a[0]) - 1, mode = (a[1] || 'a').toLowerCase(), ms = Number(a[3]) || 500;
      const p = (this.popups || [])[n]; if (!p) return;
      let img = this.findPop(p.id);
      if (mode === 'd') { if (img) { img.style.transition = `opacity ${ms}ms`; img.style.opacity = 0; setTimeout(() => img.remove(), ms) } return }
      img ||= this.popupImage(p);
      const xy = popupXY(['pi', ...a]);
      if (xy && !p.center && this.eyeInst) {
        if (!img.dataset.eye) { img.dataset.eye = 1; img.style.opacity = 0; this.eyeInst.mount('Animation/Layer_UI/' + eyeCorner(xy), img, 5, [1024, 1024]) }
      } else if (xy && !p.center) { img.style.left = `${50 + xy[0] * .5}%`; img.style.top = `${50 - xy[1] * .5}%` }
      img.style.transition = mode === 'i' ? 'none' : `opacity ${ms}ms`; void img.offsetWidth; img.style.opacity = 1;
    }
  }

  // #pi;n;mode;x,y;ms -> [x, y] (null when the row gives no position)
  // the eye catch's logo corner (its _logoInfos: Title_TopL / TopR / BottomL / BottomR) for a #pi position
  const eyeCorner = xy => 'Title_' + (xy && xy[1] > 0 ? 'Top' : 'Bottom') + (xy && xy[0] > 0 ? 'R' : 'L');
  const popupXY = c => { const m = c && /^(-?[\d.]+),(-?[\d.]+)$/.exec(c[3] || ''); return m ? [Number(m[1]), Number(m[2])] : null };
  // The game's own words for the end-of-episode popup (Localize_UI)
  const END_TEXT = {
    continueTitle: ['시나리오 이어하기', 'シナリオを続ける', 'Continue Scenario', '繼續劇情'],
    continueAsk: ['다음 에피소드를 이어서 진행하시겠습니까?', '次のエピソードをプレイしますか？', 'Continue to the next episode?', '是否要繼續下個篇章？'],
    exit: ['나가기', '中断する', 'Exit', '離開'], continue: ['이어하기', 'プレイする', 'Continue', '繼續'],
    notice: ['알림', 'ご案内', 'Notice', '通知'], replayAsk: ['해당 스토리를 다시 보시겠습니까?', 'このストーリーをもう一度見ますか？', 'Replay this Story?', '是否要重新觀看該劇情？'],
    close: ['닫기', '閉じる', 'Close', '關閉'], confirm: ['확인', '確認', 'Confirm', '確認']};
  // where a scene list sits in the story: its arc's episodes (with scenes) or its character's bond stories
  function storyRun(ids) {
    const first = ids?.[0]; if (!first || !index) return null;
    for (const a of index.arcs) {
      const eps = a.episodes.filter(e => e.scenes?.length), i = eps.findIndex(e => e.scenes.includes(first));
      if (i >= 0) return {list: eps.map(e => ({ids: e.scenes, label: pick(e.label), name: bareName(pick(e.title || index.scenes[e.scenes[0]]?.title || e.label))})), i};
    }
    for (const [cid, v] of Object.entries(index.characters)) {
      const i = v.bond.findIndex(b => b.id === first);
      if (i >= 0) return {list: v.bond.map(b => ({ids: [b.id], label: `${who(cid)} · ${pick(index.scenes[b.id]?.title || ['']) || b.id}`, name: index.scenes[b.id]?.title ? pick(index.scenes[b.id].title) : b.id})), i};
    }
    return null;
  }
  // an episode card's title is "Episode 2 - Name" (第2話 - ..., 2화 ...): the popup shows the name alone
  const bareName = t => String(t || '').replace(/^[^-–]*?\s[-–]\s/, '').replace(/^\d+화\s+/, '');
  const episodeOf = ids => { const r = storyRun(ids); return r ? r.list[r.i] : null };
  const followingEpisode = ids => { const r = storyRun(ids); return r ? r.list[r.i + 1] || null : null };

  // [index, name, lang tag, short label], in the order of the page's language picker
  const LANG_NAMES = [[2, 'English', 'en', 'EN'], [1, '日本語', 'ja', 'JP'], [0, '한국어', 'ko', 'KR'], [3, '繁體中文', 'zh-Hant', 'CN']];
  // the player's language only: the page and the Library keep theirs
  function setLanguage(n) {
    if (n === lang()) return;
    storyLang = n === L.lang() ? null : n;
    player?.relang();
  }
  const PLAY_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>', PAUSE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor"/></svg>';
  // Story videos and their subtitles (tools/build_story_videos.py)
  let videoData = null, videoLoad = null;
  const loadVideos = () => videoLoad ||= fetch(DATA + 'videos.json', {cache: 'no-cache'}).then(r => r.ok ? r.json() : null).catch(() => null).then(d => (videoData = d || {videos: {}, subs: {}}));
  let player = null;
  function play(ids, title, startAt, prefer) {
    player ||= new Player();
    $('audio')?.pause();
    const list = $('story');
    if (list.open) remember();
    player.returnScroll = list.open ? $('storybody').scrollTop : 0;
    player.returnTo = list.open ? list : null;
    if (list.open) list.close();          // a modal dialog would otherwise stay above the player
    player.open(ids, title, startAt, prefer);
  }

  /* ---------- wiring ---------- */
  $('story-button').hidden = false;
  $('story-button').onclick = openLibrary;
  $('story-close').onclick = () => $('story').close();
  $('story').addEventListener('click', e => { if (e.target === $('story')) $('story').close() });
  L.onLanguage?.(() => { storyLang = null; if ($('story').open && index) renderLibrary(); if (player?.root.classList.contains('on')) player.relang() });
  // Where a background appears in the story (tools/build_story_bguses.py): [{id, step, where, title}], in story order.
  let bgUses = null;
  async function uses(assetId) {
    await loadIndex();
    bgUses ||= fetch(DATA + 'bg_uses.json').then(r => r.ok ? r.json() : {}).catch(() => ({}));
    const places = scenePlaces();
    return ((await bgUses)[assetId] || []).map(([id, step, pool]) => ({id, step, pool: pool || 0, ...(places.get(id) || {where: '', title: id})}));
  }
  // A scene of the line maker's: played like a stored one, under its own id, with extra speakers (custom names) added
  // after the game's for this play only.
  let speakerBase = null;
  async function custom(scene, title, extraSpeakers = [], startAt = 0) {
    await loadIndex();
    speakerBase ??= index.speakers.length;
    index.speakers.length = speakerBase; index.speakers.push(...extraSpeakers);
    index.scenes[scene.id] = {title: [title, title, title, title]};
    sceneCache.set(scene.id, Promise.resolve(scene));
    play([scene.id], title, startAt);
  }
  // what the line maker builds from: the story index, the rigs (manifest) and the Spine runtime
  const makerKit = {speakerIcon, FRAME, SLOT_X, shakeLetters, plainText, loadIndex, loadManifest, loadSpineRuntime, get index() { return index }, get manifest() { return manifest }, speakerBase: () => speakerBase ?? index?.speakers.length, storyHTML, vibrate, pick: t => pick(t), lang};
  window.AstraeStory = {open: openLibrary, play, read, uses, custom, kit: makerKit, refresh: () => { if ($('story').open && index) renderLibrary() }, get player() { return player }};
})();
