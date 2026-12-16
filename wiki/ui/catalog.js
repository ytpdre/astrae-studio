// Astrae Asset Catalog: browsing, filtering, previewing.
// The inventory is embedded in index.html so the page also works when opened
// straight from disk, without the local launcher.
'use strict';
(() => {
  const DB = JSON.parse(document.getElementById('catalog-data').textContent), ALL = DB.assets, summary = DB.summary;
  const CAST = window.ASTRAE_CAST || [];
  // Names read from the game's profile sheet; characters without one keep their ID.
  const NAMES = window.ASTRAE_NAMES || {};
  const who = id => NAMES[id] || id;
  // The game's 3D battle stages (tools/build_stages.py -> ui/stages_data.js) join the inventory as their own category;
  // each opens in the stage viewer. Story pictures and the stages' loose parts keep their categories under clearer names.
  const STAGES = window.ASTRAE_STAGES || [];
  for (const s of STAGES) ALL.push({id: 'stage-' + s.scene, name: s.place + ' · ' + s.variant, category: '3D stages', subcategory: s.place, type: 'Scene', status: 'exported',
    media: 'stage', files: [], thumbnail: s.thumb || '', scene: s.scene, stages: s.stages, grounds: s.grounds, export_bytes: s.bytes,
    unity_path: 'Assets/_AT_Live/ENV/' + s.env + '/' + s.scene + '.unity', source: '', character: ''});
  if (STAGES.length) summary.categories['3D stages'] = STAGES.length;
  const CAT_LABEL = {Backgrounds: '2D backgrounds', Environments: '3D stage parts'};
  const catLabel = c => CAT_LABEL[c] || c;
  const $ = id => document.getElementById(id);
  const count = n => Number(n).toLocaleString('en-US');
  const bytes = n => n >= 1e9 ? (n / 1e9).toFixed(2) + ' GB' : n >= 1e6 ? (n / 1e6).toFixed(1) + ' MB' : n >= 1000 ? (n / 1000).toFixed(1) + ' KB' : n + ' B';
  const clock = s => { s = Math.max(0, Math.round(s || 0)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0') };
  const href = path => path.split('/').map(encodeURIComponent).join('/');
  const store = {
    get(key, fallback = null) { try { return localStorage.getItem('astrae-' + key) ?? fallback } catch { return fallback } },
    set(key, value) { try { localStorage.setItem('astrae-' + key, value) } catch {} }
  };
  function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node[key] = value;
      else if (value !== false && value != null) node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...children.filter(c => c != null));
    return node;
  }
  function icon(name) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', '#i-' + name); svg.append(use); svg.setAttribute('aria-hidden', 'true'); return svg;
  }
  // Long asset names wrap after underscores instead of in the middle of a word.
  function soft(name) { const f = document.createDocumentFragment(); name.split('_').forEach((part, i, all) => { f.append(part + (i < all.length - 1 ? '_' : '')); if (i < all.length - 1) f.append(document.createElement('wbr')) }); return f }
  /* ---------- Game text (ui/game_text.js, built by tools/build_game_text.py) ---------- */
  // Text arrives in the game's four languages, always in the order [Korean, Japanese, English, Traditional Chinese].
  const GT = window.ASTRAE_TEXT || {notes: {}, chars: {}, costumes: {}, story: []};
  const LANG_TAGS = ['ko', 'ja', 'en', 'zh-Hant'];
  let lang = Number(store.get('lang', 2)); if (!(lang >= 0 && lang < 4)) lang = 2;
  const pick = t => t == null ? '' : typeof t === 'string' ? t : (t[lang] || t[2] || t.find(Boolean) || '');
  const escapeHTML = s => s.replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  // The game's own markup: [c][RRGGBB]…[-][/c] colour, [i] [b], {@US} skill-type icons, [FULLNAME] the player.
  // {@...} tokens in skill text are the game's inline icons (NGUI TextEmoticon atlas, tools/build_ui_sprites.py).
  const EMOTICON = {AP: 'Emoticon_SkillElement_ActionPoint', Cooldown: 'Emoticon_SkillElement_Cooldown', Duration: 'Emoticon_SkillElement_Duration',
    NS: 'Emoticon_NSSkill_Public01', US: 'Emoticon_US_Public', SS: 'Emoticon_SS_Public', BS: 'Emoticon_BSR_Public', DOS: 'Emoticon_Dominion_Public', CS: 'Emoticon_Guard_Public_01',
    ...Object.fromEntries(['Caelum', 'Chaos', 'Homines', 'Lux', 'Nox', 'Terra'].map(e => [e, 'Emoticon_Element_' + e])),
    ...Object.fromEntries(['Anchor', 'Attacker', 'Breaker', 'Supporter', 'Sweeper', 'Tanker'].map(r => [r, 'Emoticon_Role_' + r])),
    ...Object.fromEntries(['CH10007', 'CH10012_01', 'CH10012_02', 'CH10012_03', 'CH10012_04', 'CH10021', 'CH10026', 'CH10034'].map(t => ['Token' + t, 'Emoticon_Token_' + t]))};
  const EMO_TITLE = {AP: 'AP', Cooldown: 'Cooldown', Duration: 'Duration', NS: 'Skill', US: 'Ultimate', SS: 'Tag skill', BS: 'Basic attack', DOS: 'Dominion', CS: 'Guard'};
  function richHTML(text) {
    return escapeHTML(text)
      .replace(/\[c\]\[([0-9A-Fa-f]{6})\]/g, '<span class="gc" style="--gc:#$1">').replace(/\[-\]\[\/c\]|\[\/c\]|\[-\]/g, '</span>')
      .replace(/\[(\/?)([ib])\]/g, '<$1$2>').replace(/\{@(\w+)\}(\s*)/g, (m, k, sp) => EMOTICON[k] ? `<img class="emo" src="ui/sprites/${EMOTICON[k]}.png" alt="${k}" title="${EMO_TITLE[k] || k}">` + sp : '').replace(/\[FULLNAME\]\s*/g, '')
      .replace(/\n/g, '<br>');
  }
  function rich(tag, value, cls) {
    const node = el(tag, {class: cls}); node.innerHTML = richHTML(pick(value));
    if (typeof value !== 'string') node.lang = LANG_TAGS[lang];
    return window.AstraeGlossary ? window.AstraeGlossary.decorate(node) : node;   // combat terms explained on hover (ui/glossary.js)
  }
  const GL = window.AstraeGlossary;
  // A profile section with the glossary's ⓘ beside its title.
  const withGlossary = (details, focus) => { if (GL) details.querySelector('summary').append(GL.button(focus)); return details };
  const plain = value => pick(value).replace(/\[[^\]]*\]|\{@\w+\}/g, '').replace(/\s+/g, ' ').trim();
  const notesOf = a => GT.notes[a.id] || [];
  // Music: where it plays. Each use is its name plus what the description adds ("Free Time night", "Shinjuku Arc menu music");
  // like uses merge ("Erin, Mai Relationship Vignette lobby", "Minato Arc · Dark City, Shiba Park - Midnight battle",
  // "Minato Arc victory · 37 battles"). Returns {text: the first few, all: every one}.
  const USE_SUFFIX = {'Screen music.': '', 'Screen music at night.': ' night', 'Chapter menu music.': ' menu music', 'Battle intro music.': ' battle',
    'Battle music.': ' battle', 'Victory music.': ' victory', 'Defeat music.': ' defeat', 'Story scene music.': ' story scene',
    'Plays with this lobby background.': ' lobby', 'None': ''};
  const USE_SHOWN = 4;
  function musicUse(a) {
    const screens = [], fights = new Map();          // fights: "arc|kind" -> stage names, in order
    for (const n of notesOf(a)) {
      if (n.k !== 'Music use') continue;
      const title = plain(n.t).replace(/^(.+? Arc) Chapter \d+\b/, '$1'), d = Array.isArray(n.d) ? n.d[2] || '' : n.d || '', suffix = USE_SUFFIX[d];
      const kind = (/^ (battle|victory|defeat)$/.exec(suffix || '') || [])[1];
      if (kind) {
        const [arc, ...rest] = title.split(' · ');
        const key = (rest.length ? arc : '') + '|' + kind, stages = fights.get(key) || fights.set(key, []).get(key);
        const stage = rest.length ? rest.join(' · ') : arc;
        if (stage && !stages.includes(stage)) stages.push(stage);
      } else {
        const label = title ? title + (suffix ?? (d ? ' · ' + plain(n.d).replace(/\.$/, '') : ''))
          : ((suffix || '').trim().replace(/^./, c => c.toUpperCase()) || plain(n.d).replace(/\.$/, ''));
        if (label && !screens.includes(label)) screens.push(label);
      }
    }
    const uses = screens.filter(u => !(u.endsWith(' night') && screens.includes(u.slice(0, -6))));
    // names that differ only in their first word read as one: "Erin, Mai Relationship Vignette lobby"
    const merged = [];
    for (const u of uses) {
      const sp = u.indexOf(' '), tail = sp > 0 ? u.slice(sp) : '';
      const twin = tail.split(' ').length > 2 && merged.find(m => m.tail === tail);
      if (twin) twin.heads.push(u.slice(0, sp)); else merged.push({heads: [sp > 0 ? u.slice(0, sp) : u], tail});
    }
    let out = merged.map(m => m.heads.join(', ') + m.tail);
    // single lobby backgrounds read as one list too, unless a name has its own comma: "Under the Curtain of Stars, Fluttering Heart lobby"
    const lobbies = out.filter(u => u.endsWith(' lobby') && !u.slice(0, -6).includes(',') && !u.includes(' Relationship Vignette'));
    if (lobbies.length > 1) out = out.flatMap(u => u === lobbies[0] ? [lobbies.map(l => l.slice(0, -6)).join(', ') + ' lobby'] : lobbies.includes(u) ? [] : [u]);
    for (const [key, stages] of fights) {
      const [arc, kind] = key.split('|');
      if (!arc && [...fights.keys()].some(k => k !== key && k.endsWith('|' + kind))) continue;   // an unnamed battle beside named ones
      out.push(!arc ? kind[0].toUpperCase() + kind.slice(1) + ' music' + (stages.length > 1 ? ' · ' + stages.length + ' battles' : '')
        : stages.length >= 3 ? arc + (kind === 'battle' ? '' : ' ' + kind) + ' · ' + stages.length + ' battles' : arc + ' · ' + stages.join(', ') + ' ' + kind);
    }
    if (!out.length) return {text: '', all: ''};
    return {text: out.slice(0, USE_SHOWN).join(' / ') + (out.length > USE_SHOWN ? ' +' + (out.length - USE_SHOWN) : ''), all: out.join('\n')};
  }
  // A short game name for cards and rows: an item's name, a line's first words, a costume name.
  function gameLabel(a) {
    if (a.media === 'stage') return a.stages ? a.stages + (a.stages === 1 ? ' battle' : ' battles') : 'No battle yet';
    const use = musicUse(a).text;
    if (use) return use;
    for (const n of notesOf(a)) if (n.t && !['Story background', 'Battle stage', 'Music use', 'Localized image'].includes(n.k)) return plain(n.t);
    for (const n of notesOf(a)) if (n.d && (n.k === 'Line' || n.k === 'Subtitles' || n.k === 'Video')) return plain(n.d);
    for (const n of notesOf(a)) {      // voices without a transcript: when they play, or which episode
      const situation = n.k === 'Voice' && (n.f || []).find(f => f[0] === 'Situation');
      if (situation) return pick(situation[1]);
      if (n.k === 'Story voice' && n.t) return plain(n.t);
    }
    return '';
  }
  const flat = v => v == null ? '' : typeof v === 'string' ? v : v.join(' ');
  const gameSearch = a => notesOf(a).map(n => [flat(n.t), flat(n.d), ...(n.f || []).map(f => flat(f[1]))].join(' ')).join(' ');

  const GLYPH = {stage: 'cube', audio: 'note', video: 'film', model: 'cube', text: 'doc', data: 'braces', binary: 'box', unity: 'box', image: 'box'};
  const KIND = {stage: '3D stage', audio: 'Audio', video: 'Video', model: '3D mesh', text: 'Text', data: 'Unity data', binary: 'Binary', unity: 'Unity object', image: 'Image'};
  const STATUS = {exported: 'Extracted files', '': 'Everything in the inventory', inventoried: 'Kept as Unity data only', failed: 'Export issues'};
  const PAGE = 72;

  const state = {q: '', category: '', character: '', type: '', status: 'exported', sort: '', dir: '', view: ''};
  // Collection order and names start ascending; sizes and durations start with the biggest, as they always did.
  const sortDir = () => state.dir || (!state.sort || state.sort === 'name' ? 'asc' : 'desc');
  let filtered = [], shown = 0, timer, autoView = 'grid', openIndex = -1, playing = null;
  const texts = ALL.map(a => [a.name, a.category, a.subcategory, a.type, a.character, NAMES[a.character], a.unity_path, a.source, gameSearch(a)].join(' ').toLowerCase());
  ALL.forEach((a, i) => a._i = i);
  const BYID = new Map(ALL.map(a => [a.id, a]));
  const isBackground = a => a.category === 'Backgrounds' && a.type === 'Texture2D';
  const isWide = a => isBackground(a) || a.media === 'stage';
  const isVeryWide = a => a.width && a.height && a.width / a.height > 3.5;  // vignette/artifact strips ~4:1

  /* ---------- Filters ---------- */
  const categories = [...new Set(ALL.map(a => a.category))].sort((a, b) => (summary.categories[b] || 0) - (summary.categories[a] || 0));
  // 3D stages sit right after the 2D backgrounds, their loose parts after that.
  for (const [c, after] of [['3D stages', 'Backgrounds'], ['Environments', '3D stages']]) {
    const i = categories.indexOf(c), j = categories.indexOf(after);
    if (i >= 0 && j >= 0) { categories.splice(i, 1); categories.splice(categories.indexOf(after) + 1, 0, c) }
  }

  function matches(a, i, words, skip) {
    return (skip === 'category' || !state.category || a.category === state.category)
      && (!state.character || a.character === state.character)
      && (!state.type || a.type === state.type)
      && (!state.status || a.status === state.status)
      && words.every(w => texts[i].includes(w));
  }
  function apply({keepScroll = false} = {}) {
    const words = state.q.toLowerCase().trim().split(/\s+/).filter(Boolean);
    const perCategory = new Map(); let total = 0;
    filtered = [];
    for (let i = 0; i < ALL.length; i++) {
      const a = ALL[i];
      if (!matches(a, i, words, 'category')) continue;
      perCategory.set(a.category, (perCategory.get(a.category) || 0) + 1); total++;
      if (!state.category || a.category === state.category) filtered.push(a);
    }
    const sorters = {
      name: (a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}),
      size: (a, b) => (a.export_bytes || 0) - (b.export_bytes || 0),
      duration: (a, b) => (a.duration || 0) - (b.duration || 0),
      pixels: (a, b) => (a.width || 0) * (a.height || 0) - (b.width || 0) * (b.height || 0)
    };
    if (sorters[state.sort]) filtered.sort(sorters[state.sort]);
    if (sortDir() === 'desc') filtered.reverse();
    const sample = filtered.slice(0, 40);
    autoView = sample.length && sample.filter(a => a.thumbnail).length < sample.length / 2 ? 'list' : 'grid';
    renderRail(perCategory, total); renderActive(); renderProfile(); syncControls(); writeHash();
    shown = 0; $('grid').replaceChildren(); renderMore();
    if (!keepScroll && window.scrollY > $('grid').offsetTop) window.scrollTo({top: 0});
  }
  function set(patch, options) { Object.assign(state, patch); apply(options) }
  function reset() { set({q: '', category: '', character: '', type: '', status: 'exported', sort: '', dir: ''}) }

  function renderRail(perCategory, total) {
    const rail = $('rail'); rail.replaceChildren();
    const button = (value, text, n) => el('button', {class: 'cat' + (n ? '' : ' zero'), 'aria-pressed': String(state.category === value), onclick: () => set({category: value})}, el('span', {text}), el('span', {class: 'n', text: count(n)}));
    rail.append(button('', 'Everything', total));
    for (const c of categories) rail.append(button(c, catLabel(c), perCategory.get(c) || 0));
  }
  function renderActive() {
    const root = $('active'); root.replaceChildren();
    const chip = (text, clear) => root.append(el('button', {class: 'chip', title: 'Remove this filter', onclick: clear}, text, icon('x')));
    if (state.q.trim()) chip('“' + state.q.trim() + '”', () => set({q: ''}));
    if (state.character) chip(who(state.character), () => set({character: ''}));
    if (state.type) chip(state.type, () => set({type: ''}));
    if (state.status !== 'exported') chip(STATUS[state.status], () => set({status: 'exported'}));
    if (root.children.length > 1 || (root.children.length && state.category)) root.append(el('button', {class: 'clear', text: 'Clear all', onclick: reset}));
    const cast = state.character && CAST.find(c => c.id === state.character);
    if (cast?.studio) root.append(el('a', {class: 'btn small studio-link', href: 'viewer/index.html#' + cast.studio}, icon('wand'), 'See ' + who(cast.id) + ' in the studio'));
    root.hidden = !root.children.length;
  }
  function syncControls() {
    if (document.activeElement !== $('search')) $('search').value = state.q;
    $('sort').value = state.sort;
    const dir = sortDir(), flip = $('sort-dir');
    flip.classList.toggle('desc', dir === 'desc');
    flip.setAttribute('aria-label', 'Sort direction: ' + (dir === 'asc' ? 'ascending' : 'descending') + '. Click to reverse.');
    flip.title = dir === 'asc' ? 'Ascending (click for descending)' : 'Descending (click for ascending)';
    const view = state.view || autoView;
    $('view-grid').setAttribute('aria-pressed', String(view === 'grid')); $('view-list').setAttribute('aria-pressed', String(view === 'list'));
    $('grid').classList.toggle('list', view === 'list');
    $('title').textContent = state.category ? catLabel(state.category) : 'Everything';
    const n = filtered.length;
    $('results').textContent = count(n) + (n === 1 ? ' entry' : ' entries') + (state.character ? ' for ' + who(state.character) : '') + (state.status === 'exported' ? '' : ' · ' + STATUS[state.status].toLowerCase());
    if (state.character && castGroup) castGroup(state.character);
    for (const face of document.querySelectorAll('.face')) face.setAttribute('aria-pressed', String((face.dataset.id || '') === state.character));
  }

  /* ---------- Cards ---------- */
  function describe(a) {
    const v = [];
    if (a.width) v.push(a.width + ' × ' + a.height);
    if (a.duration != null) v.push(a.duration < 60 ? a.duration.toFixed(1) + ' s' : clock(a.duration));
    if (a.media === 'stage') { v.push('3D scene'); return v.join(' · ') }
    v.push(a.media === 'image' || a.media === 'audio' || a.media === 'video' ? a.type : KIND[a.media] + ' · ' + a.type);
    return v.join(' · ');
  }
  // list: the clips Previous / Next step through from this one (an array, filled by the caller); the Library's own
  // list when left out
  function playButton(a, list) {
    const on = playing === a;
    return el('button', {class: 'playbtn' + (on && !$('audio').paused ? ' on' : ''), 'data-play': a.id, 'aria-label': (on && !$('audio').paused ? 'Pause ' : 'Play ') + a.name, onclick: event => { event.stopPropagation(); toggleAudio(a, list) }}, icon(on && !$('audio').paused ? 'pause' : 'play'));
  }
  function tile(a, index) {
    const wide = isWide(a), veryWide = isVeryWide(a), node = el('article', {class: 'tile' + (a.thumbnail ? '' : ' plain') + (veryWide ? ' verywide' : wide ? ' wide' : '') + (isBackground(a) && a.width === a.height ? ' bg43' : '') + (playing === a ? ' playing' : ''), 'data-id': a.id});
    const art = el('div', {class: 'art'});
    if (a.thumbnail) art.append(el('img', {src: href(a.thumbnail), alt: '', loading: 'lazy', decoding: 'async'}));
    else art.append(el('span', {class: 'glyph'}, icon(GLYPH[a.media] || 'box')));
    if (a.character) art.append(el('span', {class: 'who', text: who(a.character), title: a.character}));
    const game = gameLabel(a);
    const body = el('div', {class: 'body'}, el('h2', {class: 'name'}, soft(a.name)), game ? el('p', {class: 'gname', text: game, title: musicUse(a).all || game, lang: LANG_TAGS[lang]}) : null, el('p', {class: 'meta', text: describe(a)}));
    if (a.status !== 'exported') body.append(el('span', {class: 'flag', text: a.status === 'failed' ? 'Export issue' : 'Unity data only'}));
    node.append(art, body, el('button', {class: 'cover', 'aria-label': 'Open ' + a.name, onclick: () => openDetail(index)}));
    if (a.media === 'audio' && a.files?.length) node.append(playButton(a));
    return node;
  }
  function row(a, index) {
    const node = el('article', {class: 'row' + (playing === a ? ' playing' : ''), 'data-id': a.id});
    let lead;
    if (a.media === 'audio' && a.files?.length) lead = playButton(a);
    else if (a.thumbnail) lead = el('span', {class: 'lead'}, el('img', {src: href(a.thumbnail), alt: '', loading: 'lazy', decoding: 'async'}));
    else lead = el('span', {class: 'lead'}, icon(GLYPH[a.media] || 'box'));
    const {text: use, all: uses} = musicUse(a);       // one line with the category, so music rows keep one height
    const where = a.category + (a.subcategory && a.subcategory !== a.character ? ' / ' + a.subcategory : '') + (use ? ' · ' + use : '');
    const game = use ? '' : gameLabel(a);
    node.append(lead,
      el('h2', {class: 'name'}, soft(a.name), game ? el('span', {class: 'sub game', text: game, title: game, lang: LANG_TAGS[lang]}) : null,
        el('span', {class: 'sub', text: where + (a.status === 'exported' ? '' : ' · Unity data only'), title: uses || null})),
      el('span', {class: 'cell hide-m', text: a.character ? who(a.character) : '', title: a.character || null}),
      el('span', {class: 'cell hide-m', text: a.type}),
      el('span', {class: 'cell r', text: a.duration != null ? (a.duration < 60 ? a.duration.toFixed(1) + ' s' : clock(a.duration)) : a.width ? a.width + ' × ' + a.height : a.export_bytes ? bytes(a.export_bytes) : ''}),
      el('button', {class: 'cover', 'aria-label': 'Open ' + a.name, onclick: () => openDetail(index)}));
    return node;
  }
  function renderMore() {
    const grid = $('grid'), view = state.view || autoView, make = view === 'list' ? row : tile;
    if (!filtered.length) {
      grid.classList.remove('list');
      // a character with nothing in this collection (an NPC whose only art is its Studio portrait)
      const cast = state.character && !state.q.trim() && !state.category && CAST.find(c => c.id === state.character);
      if (cast) grid.append(el('div', {class: 'empty'}, el('h2', {text: 'No files for ' + who(cast.id) + ' here'}),
        el('p', {text: cast.studio ? 'Their portrait is in the Studio.' : 'Nothing extracted for this character in this collection.'}),
        cast.studio ? el('a', {class: 'btn primary', href: 'viewer/index.html#' + cast.studio}, icon('wand'), 'Open in the Studio') : null));
      else grid.append(el('div', {class: 'empty'}, el('h2', {text: 'Nothing matches these filters'}), el('p', {text: 'Try a shorter search or remove a filter.'}),
        el('button', {class: 'btn primary', text: 'Clear all filters', onclick: reset})));
      $('more').hidden = true; return;
    }
    const fragment = document.createDocumentFragment(), end = Math.min(filtered.length, shown + PAGE);
    for (let i = shown; i < end; i++) fragment.append(make(filtered[i], i));
    grid.append(fragment); shown = end;
    $('more').hidden = shown >= filtered.length;
    $('more-button').textContent = 'Show more (' + count(filtered.length - shown) + ' left)';
  }
  new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting) && shown < filtered.length) renderMore() }, {rootMargin: '900px'}).observe($('more'));
  $('more-button').onclick = renderMore;

  /* ---------- Audio ---------- */
  // Seeking. The host (Cloudflare Pages) answers a byte-range request with the whole file, and the browser then treats the
  // clip as not seekable at all. The first jump fetches the whole file (often from the cache, as the player is fetching
  // it too) and plays on from a local copy, at the asked time and in the same play / pause state; later jumps are instant.
  // Jumps asked while the copy loads keep only the last. Resolves once the media is at its place.
  function seekMedia(m, t) {
    if (!m.getAttribute('src')) return Promise.resolve();
    const inRange = [...Array(m.seekable.length).keys()].some(i => t >= m.seekable.start(i) && t <= m.seekable.end(i) && m.seekable.end(i) > 0);
    if (inRange || m.src.startsWith('blob:')) { m.currentTime = t; return Promise.resolve() }
    m._seekTo = t;
    if (m._localLoad) return m._localLoad;
    const src = m.src;
    m._localLoad = fetch(src).then(r => { if (!r.ok) throw Error(r.status); return r.blob() }).then(blob => new Promise(done => {
      if (m.src !== src) return done();                          // another clip meanwhile
      const url = URL.createObjectURL(blob), playing = !m.paused, rate = m.playbackRate;
      m.addEventListener('loadedmetadata', () => {
        m.currentTime = Math.min(m._seekTo, m.duration || m._seekTo); m.playbackRate = rate;
        if (playing) m.play().catch(() => {});
        m.addEventListener('emptied', () => URL.revokeObjectURL(url), {once: true});   // freed when the next clip loads
        done();
      }, {once: true});
      m.src = url;
    })).catch(() => {}).finally(() => { m._localLoad = null; m.dispatchEvent(new Event('seekload')) });
    m.dispatchEvent(new Event('seekload'));
    return m._localLoad;
  }
  const audio = $('audio');
  let queue = null;
  function toggleAudio(a, list) {
    if (playing === a) { abLoop.intent(); if (audio.paused) audio.play().catch(() => {}); else audio.pause(); return }
    queue = list || null; startAudio(a);
  }
  function startAudio(a) {
    playing = a; audio.src = href(a.files[0]); audio.playbackRate = audio.defaultPlaybackRate; $('player').hidden = false; $('player-name').textContent = a.name;
    audio.play().catch(() => toast('This clip could not be played.', true));
    syncPlaying();
    abLoop.track(a);
  }
  // Previous / Next: the list the clip was started from (a story's voiced lines), else the Library's audio as filtered
  const playlist = () => queue || filtered.filter(x => x.media === 'audio' && x.files?.length);
  function skip(d) {
    if (!playing) return;
    if (d < 0 && audio.currentTime > 3) { audio.currentTime = 0; return }       // as most players: back to the start first
    const list = playlist(), next = list[list.indexOf(playing) + d];
    if (next) startAudio(next);
  }
  function stopAudio() { audio.pause(); audio.removeAttribute('src'); playing = null; $('player').hidden = true; syncPlaying(); abLoop.track(null) }
  function syncPlaying() {
    const paused = audio.paused;
    for (const node of document.querySelectorAll('.tile,.row')) node.classList.toggle('playing', !!playing && node.dataset.id === playing.id);
    for (const b of document.querySelectorAll('[data-play]')) {
      const on = !!playing && b.dataset.play === playing.id && !paused;
      b.classList.toggle('on', on); b.querySelector('use').setAttribute('href', on ? '#i-pause' : '#i-play');
    }
    $('player-icon').setAttribute('href', paused ? '#i-play' : '#i-pause'); $('player-toggle').setAttribute('aria-label', paused ? 'Play' : 'Pause');
    if (playing) { const list = playlist(), i = list.indexOf(playing); $('player-next').disabled = i < 0 || i >= list.length - 1; $('player-prev').disabled = i < 0 }
  }
  for (const name of ['play', 'pause', 'ended']) audio.addEventListener(name, syncPlaying);
  audio.addEventListener('timeupdate', () => {
    const d = audio.duration || playing?.duration || 0;
    $('player-seek').max = d || 1; if (document.activeElement !== $('player-seek')) $('player-seek').value = audio.currentTime;
    $('player-time').textContent = clock(audio.currentTime) + ' / ' + clock(d);
  });
  audio.addEventListener('error', () => { if (playing) { toast('This clip could not be played.', true); stopAudio() } });
  $('player-toggle').onclick = () => playing && toggleAudio(playing);
  $('player-seek').oninput = () => seekMedia(audio, Number($('player-seek').value));
  audio.addEventListener('seekload', () => $('player').classList.toggle('loading', !!audio._localLoad));
  $('player-close').onclick = stopAudio;
  $('player-prev').onclick = () => skip(-1); $('player-next').onclick = () => skip(1);
  // playback speed (remembered): each click steps up, past 2× back to 0.5×
  const RATES = [.5, .75, 1, 1.25, 1.5, 2];
  const setRate = r => { audio.defaultPlaybackRate = audio.playbackRate = r; $('player-rate').textContent = r + '×'; $('player-rate').classList.toggle('on', r !== 1); store.set('rate', String(r)) };
  setRate(RATES.includes(Number(store.get('rate', '1'))) ? Number(store.get('rate', '1')) : 1);
  $('player-rate').onclick = () => setRate(RATES[(RATES.indexOf(audio.playbackRate) + 1) % RATES.length] ?? 1);
  // A modal window (the story, a detail view) sits in the browser's top layer, over anything else on the page: the
  // player moves into the topmost open one so it stays in view and usable, and back to the page when they close.
  const modals = [];
  new MutationObserver(records => {
    for (const r of records) {
      const d = r.target; if (d.tagName !== 'DIALOG') continue;
      const i = modals.indexOf(d);
      if (d.open && d.matches(':modal') && i < 0) modals.push(d); else if (!d.open && i >= 0) modals.splice(i, 1);
    }
    const home = modals[modals.length - 1] || document.body;
    if ($('player').parentNode !== home) home.append($('player'));
  }).observe(document.body, {subtree: true, attributes: true, attributeFilter: ['open']});
  // BGM 区间循环（原 astrae-music-loop.user.js v1.3.0）：开启「Loop this track」时，如果该 BGM 在详情页里有 Loop 区间（Music 卡片，如 Loop 20.78–108.78 s），
  // 就按该区间无缝循环；没有区间信息的音频保持原来的整首循环。Web Audio 采样级无缝循环（直连输出 + 静音保活 <audio>），支持后台/锁屏播放与 Media Session 控制。
  const abLoop = (() => {
    // 详情页「Music」卡片：{k:'Music', f:[['Track','2'],['Loop','20.78–108.78 s']]}
    // 有的曲子有多条 Music 记录（如 BGM_009 另有一条 4.40–4.50 s 的短区间），按以下顺序挑：
    //   1) Track 与文件名里的 BGM 编号一致  2) Track 是短编号（不是 19 位的哈希 ID）  3) 区间最长
    function loopFromNotes(notes, name) {
      const cands = [];
      for (const n of notes || []) {
        if (!n || n.k !== 'Music' || !Array.isArray(n.f)) continue;
        const f = {};
        for (const [k, v] of n.f) f[k] = pick(v);
        const m = /(\d+(?:\.\d+)?)\s*[–—~-]\s*(\d+(?:\.\d+)?)/.exec(f.Loop || '');
        if (!m) continue;
        const start = parseFloat(m[1]), end = parseFloat(m[2]);
        if (!(end > start) || end - start < 0.2) continue;
        cands.push({start, end, track: (f.Track || '').trim()});
      }
      if (!cands.length) return null;
      const num = /BGM_0*(\d+)/i.exec(name || '');
      const score = c => (num && c.track === num[1] ? 4 : 0) + (/^\d{1,6}$/.test(c.track) ? 2 : 0);
      cands.sort((a, b) => score(b) - score(a) || (b.end - b.start) - (a.end - a.start));
      return cands[0];
    }

    const LOG = (...a) => console.debug('[astrae-loop]', ...a);

    // ---------- 状态 ----------
    let cur = null;          // 当前曲目 {url, name, loop:{start,end}|null}
    let mode = 'off';        // 'off' 原样 | 'wa' Web Audio 无缝循环 | 'el' 直接操作 <audio> 跳转（倍速≠1 或 Web Audio 不可用时）
    let token = 0;
    let ctx = null, gain = null, outEl = null, streamDest = null, ourOutPause = false;
    let nodeRate = 1, sysPaused = false, intentAt = 0;
    let node = null, nodeT0 = 0, nodeOff = 0, waLoop = null, waBuf = null, pausedPos = 0;
    let prevMuted = false, weMuted = false, busy = false, ourBlob = null;
    let selfSeekTarget = null, lastElTime = 0, ticker = 0, seekPending = false;
    const cache = new Map(); // url → Promise<{blob, ab, buffer?}>

    // AudioContext 只能在用户手势里启动：任何点击/按键时顺便创建/唤醒
    function unlock() {
      try {
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return;
          // latencyHint 'playback'：大缓冲、省电、抗卡顿；不指定 sampleRate = 用设备原生采样率，避免额外重采样
          try { ctx = new AC({latencyHint: 'playback'}) } catch (e) { ctx = new AC() }
          gain = ctx.createGain();
          if (OUTPUT === 'stream') {
            // v1.2 的做法：Web Audio → MediaStream → <audio srcObject>。Android 上这条路走 WebRTC 式的自适应播放缓冲，
            // 起播阶段会拉伸/压缩时间（音调、速度飘、卡顿），所以不再默认
            try {
              streamDest = ctx.createMediaStreamDestination();
              outEl = new Audio(); outEl.srcObject = streamDest.stream;
              gain.connect(streamDest);
            } catch (e) { streamDest = outEl = null; gain.connect(ctx.destination) }
          } else {
            gain.connect(ctx.destination);              // 声音直连扬声器：不经过任何缓冲/变速环节
            if (OUTPUT === 'keepalive') {               // 另放一段循环的「几乎无声」WAV，让 Android 认定页面在播放媒体（后台不挂起、有锁屏控件）
              outEl = new Audio(URL.createObjectURL(silentWav(10))); outEl.loop = true; outEl.preload = 'auto';
            }
          }
          if (outEl) { outEl.setAttribute('data-astrae-loop-out', OUTPUT); outEl.addEventListener('pause', onOutPause) }
          ctx.addEventListener('statechange', resumeCtx);
        }
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      } catch (e) { LOG('AudioContext unavailable', e) }
    }
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);

    // 引擎选择：'auto' = 桌面前台用 Web Audio（采样级无缝），手机或页面隐藏时用真实 <audio>（不静音，定时器精确跳转）
    // Android Chrome 会把「静音的 <audio> + 纯 Web Audio」当成非媒体播放：熄屏/切后台时暂停静音媒体、挂起音频，也不进锁屏媒体通知。
    // 'auto'：1× 一律 Web Audio；倍速≠1 时桌面用 <audio> 跳转（保留变速不变调），手机仍用 Web Audio（变速会变调，但无缝且能后台）
    // 'el' 只在 Web Audio 不可用时作为后备
    const ENGINE = 'auto';                              // 'auto' | 'wa' | 'el'
    // 输出方式（某种在你的设备上有问题时改这里）：
    //   'keepalive'（默认）Web Audio 直连输出，另放一个循环的近乎无声 <audio> 保持后台媒体会话
    //   'direct'   Web Audio 直连输出，不放保活音频（前台最纯净；后台可能被挂起）
    //   'stream'   v1.2 的 MediaStream → <audio> 输出（Android 上起播阶段可能音调/速度飘）
    const OUTPUT = 'keepalive';
    // 10 秒 8kHz 单声道 16bit WAV，内容是 ±1 LSB 的抖动（约 -90 dB，听不见，但不是「静音媒体」）
    function silentWav(sec) {
      const rate = 8000, n = rate * sec, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
      const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)) };
      str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); v.setUint32(16, 16, true);
      v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true);
      v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36, 'data'); v.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, (i & 1) ? 1 : -1, true);
      return new Blob([buf], {type: 'audio/wav'});
    }
    const MOBILE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent) || (navigator.userAgentData && navigator.userAgentData.mobile);
    const wantWA = () => ENGINE === 'wa' || (ENGINE === 'auto' && (MOBILE || Math.abs(audio.playbackRate - 1) < 1e-3));

    // 用户操作（站点按钮、Media Session）记个时间：页面隐藏时 <audio> 被浏览器暂停 ≠ 用户暂停
    const markIntent = () => { intentAt = performance.now() };
    const isUserAction = () => !document.hidden || performance.now() - intentAt < 1500;

    function outPlay() {
      if (!outEl) return;
      if (ctx.state !== 'running') ctx.resume().catch(() => {});
      if (outEl.paused) outEl.play().catch(e => {      // 没有用户激活之类的原因播不了 → 直接输出到扬声器（前台可用）
        LOG('output <audio> play failed', e);
        if (OUTPUT === 'stream') try { gain.disconnect(); gain.connect(ctx.destination) } catch (x) {}
        outEl.removeEventListener('pause', onOutPause); outEl = null;
      });
    }
    function outPause() { if (outEl && !outEl.paused) { ourOutPause = true; outEl.pause() } }
    // 输出用的 <audio> 被系统暂停（拔耳机、来电/别的 App 抢音频焦点、通知栏暂停）→ 视为真正的暂停
    function onOutPause() {
      if (ourOutPause) { ourOutPause = false; return }
      if (mode === 'wa' && node) { markIntent(); pausedPos = waPos(); stopNode(); if (!audio.paused) audio.pause(); seekEl(pausedPos); msUpdate() }
    }
    function resumeCtx() {
      if (ctx && mode === 'wa' && node && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => {});
    }

    const enabled = () => audio.loop;

    function load(url) {
      if (!cache.has(url)) {
        const p = fetch(url).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.arrayBuffer() })
          .then(ab => ({ab, blob: new Blob([ab], {type: 'audio/mpeg'}), buffer: null}));
        p.catch(() => cache.delete(url));
        cache.set(url, p);
        while (cache.size > 3) cache.delete(cache.keys().next().value);
      }
      return cache.get(url);
    }
    async function decoded(data) {
      if (!data.buffer) data.buffer = await new Promise((ok, bad) => {
        const r = ctx.decodeAudioData(data.ab.slice(0), ok, bad);
        if (r && r.then) r.then(ok, bad);
      });
      return data.buffer;
    }
    const clampLoop = (L, dur) => {
      const end = Math.min(L.end, dur || L.end), start = Math.max(0, Math.min(L.start, end - 0.05));
      return {start, end};
    };

    // 让 <audio> 可以任意跳转：Cloudflare Pages 不支持 Range 请求，直接设 currentTime 往往无效（站点自己的 seekMedia 也是这么处理的）
    function ensureSeekable(blob) {
      if (audio.src.startsWith('blob:')) return Promise.resolve();
      return new Promise(done => {
        const t = audio.currentTime, playing = !audio.paused, rate = audio.playbackRate, t0 = performance.now(), track = cur;
        const url = URL.createObjectURL(blob);
        busy = true;
        let over = false;
        const finish = () => { if (over) return; over = true; busy = false; done() };
        setTimeout(finish, 8000);
        audio.addEventListener('loadedmetadata', () => {
          if (cur !== track) return finish();             // 换本地副本途中切歌/停止：不碰新曲目，也不把已停止的播放器重新播起来
          const el = playing ? (performance.now() - t0) / 1000 * rate : 0;
          audio.currentTime = Math.min(t + el, audio.duration || t); audio.playbackRate = rate;
          if (playing) audio.play().then(finish, finish); else finish();
        }, {once: true});
        if (ourBlob) URL.revokeObjectURL(ourBlob);
        ourBlob = url; audio.src = url;
      });
    }
    function seekEl(t) {
      if (!audio.src.startsWith('blob:') || !isFinite(t)) return;
      selfSeekTarget = t; audio.currentTime = t;
    }

    // ---------- Web Audio 引擎：AudioBufferSourceNode.loopStart/loopEnd，采样级无缝 ----------
    function stopNode() {
      if (node) { try { node.onended = null; node.stop() } catch (e) {} node.disconnect(); node = null }
    }
    function startNode(off) {
      stopNode();
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const n = ctx.createBufferSource();
      n.buffer = waBuf; n.loop = true; n.loopStart = waLoop.start; n.loopEnd = waLoop.end;
      const r = audio.playbackRate || 1; nodeRate = Math.abs(r - 1) < 1e-3 ? 1 : r; n.playbackRate.value = nodeRate;   // 1× 时严格为 1，杜绝重采样
      n.connect(gain); n.start(0, off);
      node = n; nodeT0 = ctx.currentTime; nodeOff = off;
      outPlay();
    }
    function waPos() {
      if (!node) return pausedPos;
      let p = nodeOff + (ctx.currentTime - nodeT0) * nodeRate;
      if (p >= waLoop.end) p = waLoop.start + (p - waLoop.start) % (waLoop.end - waLoop.start);
      return p;
    }
    const mapIn = (t, L) => (t >= L.end || t < 0) ? L.start : t;     // 在区间末尾之后 → 回到区间起点

    async function engageWA(data, my) {
      const buffer = await decoded(data);
      if (my !== token) return;
      if (mode !== 'off') disengage();
      waBuf = buffer; waLoop = clampLoop(cur.loop, buffer.duration);
      mode = 'wa';
      if (!weMuted) { prevMuted = audio.muted; weMuted = true }
      audio.muted = true;
      gain.gain.value = audio.volume;
      pausedPos = mapIn(audio.currentTime, waLoop);
      if (!audio.paused) startNode(pausedPos);
      await ensureSeekable(data.blob);                  // <audio> 静音继续走，只用来驱动站点自己的进度条/时间显示
      if (mode !== 'wa') return;
      if (!audio.paused && !node) startNode(pausedPos);
      seekEl(waPos());
      LOG('Web Audio loop', cur.name, waLoop);
    }

    // ---------- 后备引擎：直接在 <audio> 上跳转（倍速≠1 时保留站点的「变速不变调」） ----------
    // 不用 rAF / 固定 10ms 轮询：按「离区间终点还剩多久」排定下一次检查，越接近终点检查越密；
    // 后台标签页里正在出声的页面不受定时器节流，timeupdate 也会顺带触发检查
    function elCheck() {
      clearTimeout(ticker); ticker = 0;
      if (mode !== 'el' || !cur || !cur.loop) return;
      if (busy || audio.paused || audio.seeking) { if (!audio.paused) ticker = setTimeout(elCheck, 50); return }
      const L = clampLoop(cur.loop, audio.duration), t = audio.currentTime, rate = audio.playbackRate || 1;
      const remain = (L.end - t) / rate;
      if (remain <= 0.012) { seekEl(L.start + Math.max(0, Math.min(t - L.end, 0.25))); ticker = setTimeout(elCheck, 50); return }
      ticker = setTimeout(elCheck, Math.max(4, Math.min(remain * 1000 - 10, 250)));
    }
    async function engageEl(data, my) {
      if (mode !== 'off') disengage();
      mode = 'el';
      await ensureSeekable(data.blob);
      if (mode !== 'el' || my !== token) return;
      elCheck();
      LOG('element loop', cur.name, cur.loop);
    }

    function disengage() {
      const isPlayingIntent = mode === 'wa' && !!node;
      if (mode === 'wa') {
        const p = waPos();
        stopNode(); outPause(); sysPaused = false;
        seekEl(p);                                      // 从听到的位置接着按原逻辑播放
        if (audio.paused && !document.hidden && isPlayingIntent) audio.play().catch(() => {});
      }
      if (weMuted) { audio.muted = prevMuted; weMuted = false }
      clearTimeout(ticker); ticker = 0;
      mode = 'off';
    }

    // ---------- 统一调度 ----------
    async function reconcile() {
      const my = ++token;
      updateButton();
      const want = enabled() && cur && cur.loop && audio.getAttribute('src');
      if (!want) { if (mode !== 'off') disengage(); return }
      if (!ctx || ctx.state === 'closed') unlock();
      let kind = ctx && wantWA() ? 'wa' : 'el';
      if (kind === 'wa' && ctx.state !== 'running') {
        try { await Promise.race([ctx.resume(), new Promise((_, no) => setTimeout(no, 400))]) } catch (e) {}
        if (my !== token) return;
        if (ctx.state !== 'running') kind = 'el';
      }
      if (mode === kind) return;
      let data;
      try { data = await load(cur.url) } catch (e) { LOG('load failed', e); return }
      if (my !== token || !cur) return;
      if (mode !== 'off') disengage();
      try {
        if (kind === 'wa') await engageWA(data, my); else await engageEl(data, my);
      } catch (e) {
        LOG('engage failed, fallback', e);
        if (my === token) { disengage(); await engageEl(data, my) }
      }
    }

    function setTrack(a) {
      token++;
      if (!a) { stopNode(); outPause(); sysPaused = false; if (weMuted) { audio.muted = prevMuted; weMuted = false } clearTimeout(ticker); ticker = 0; mode = 'off' }
      else if (mode !== 'off') disengage();
      if (a && ourBlob) { URL.revokeObjectURL(ourBlob); ourBlob = null }
      cur = a ? {url: audio.src, name: a.name, loop: loopFromNotes(notesOf(a), a.name)} : null;
      reconcile(); msRefresh();
    }

    function updateButton() {
      const L = cur && cur.loop;
      $('player-loop').title = L ? `Loop this track（区间 ${L.start.toFixed(2)}–${L.end.toFixed(2)} s）` : 'Loop this track';
      $('player-loop').toggleAttribute('data-ab-loop', !!L);
    }

    // ---------- 事件 ----------
    audio.addEventListener('play', () => { if (mode === 'el') elCheck() });
    audio.addEventListener('play', () => {
      if (mode === 'wa' && !busy) {
        if (node) { sysPaused = false; seekEl(waPos()) }            // 回到前台后 <audio> 重新走起来：只对齐进度，不打断声音
        else { pausedPos = mapIn(audio.currentTime, waLoop); startNode(pausedPos) }
      } else if (mode === 'off' && cur && cur.loop && enabled()) reconcile();
    });
    audio.addEventListener('pause', () => {
      if (mode !== 'wa' || busy || !node) return;
      if (isUserAction()) { pausedPos = waPos(); stopNode(); outPause(); sysPaused = false; seekEl(pausedPos) }
      else sysPaused = true;                            // 页面隐藏时浏览器暂停了静音的 <audio>：声音照常，回前台再续上
      msUpdate();
    });
    // 规范里 seek 结束时 timeupdate 先于 seeked 触发（且 seeking 已为 false），用标记挡住这段时间的同步
    audio.addEventListener('seeking', () => { seekPending = true });
    audio.addEventListener('seeked', () => {
      seekPending = false;
      const t = audio.currentTime;
      if (selfSeekTarget != null && Math.abs(t - selfSeekTarget) < 0.08) { selfSeekTarget = null; lastElTime = t; return }
      selfSeekTarget = null;
      if (busy) return;
      const nativeWrap = t < 0.5 && lastElTime > (audio.duration || Infinity) - 1.2;   // 原生 loop 在文件末尾回到 0
      if (mode === 'wa') {
        if (nativeWrap) return seekEl(waPos());
        pausedPos = mapIn(t, waLoop);
        if (!audio.paused || node) startNode(pausedPos);
        if (Math.abs(pausedPos - t) > 0.05) seekEl(pausedPos);
      } else if (mode === 'el') {
        const L = clampLoop(cur.loop, audio.duration);
        if (nativeWrap || t >= L.end) seekEl(L.start);
      }
      lastElTime = audio.currentTime;
    });
    audio.addEventListener('timeupdate', () => {
      if (audio.seeking || seekPending) return;          // 跳转过程中也会触发 timeupdate，交给 seeked 处理
      if (mode === 'wa' && !busy && node && selfSeekTarget == null) {
        const p = waPos();
        if (Math.abs(audio.currentTime - p) > 0.3) seekEl(p);   // 区间回绕后把（静音的）<audio> 拉回来，进度条跟着走
      } else if (mode === 'el') elCheck();
      lastElTime = audio.currentTime;
    });
    audio.addEventListener('ratechange', () => {
      if (mode === 'wa' && node && Math.abs((audio.playbackRate || 1) - nodeRate) > 1e-6) startNode(waPos());   // 按新倍速重新起步
      if (mode !== 'off' || (cur && cur.loop)) reconcile();
    });
    audio.addEventListener('volumechange', () => { if (gain) gain.gain.value = audio.volume });

    // ---------- 后台播放 ----------
    // 站点本身没有任何因页面隐藏而暂停的逻辑；隐藏时只需保证 AudioContext 和输出 <audio> 活着，回前台把站点的静音 <audio> 续上
    function onVisible() {
      resumeCtx();
      if (mode === 'wa' && node) {
        outPlay();
        if (audio.paused) audio.play().catch(() => {}); else seekEl(waPos());
      }
      msUpdate();
    }
    document.addEventListener('visibilitychange', () => { if (document.hidden) resumeCtx(); else onVisible() });
    window.addEventListener('pageshow', onVisible);
    window.addEventListener('focus', onVisible);
    document.addEventListener('pointerdown', () => setTimeout(resumeCtx), true);

    // ---------- Media Session：锁屏 / 通知栏的标题与 播放·暂停·上一首·下一首·拖动 ----------
    const ms = navigator.mediaSession;
    function msUpdate() {
      if (!ms) return;
      try {
        if (cur) {
          if (!ms.metadata || ms.metadata.title !== cur.name) {
            const icon = new URL('ui/icons/apple-touch-icon.png', location.href).href;
            const L = cur && cur.loop;
            ms.metadata = new MediaMetadata({title: cur.name, artist: 'Astrae', album: L && enabled() ? `Loop ${L.start.toFixed(2)}–${L.end.toFixed(2)} s` : 'Astrae Library', artwork: [{src: icon, sizes: '180x180', type: 'image/png'}]});
          }
          const wa = mode === 'wa';
          ms.playbackState = (wa ? !!node : !audio.paused) ? 'playing' : 'paused';
          const d = wa && waBuf ? waBuf.duration : audio.duration, pos = wa ? waPos() : audio.currentTime;
          if (ms.setPositionState && isFinite(d) && d > 0) ms.setPositionState({duration: d, playbackRate: audio.playbackRate || 1, position: Math.min(Math.max(0, pos), d)});
        } else { ms.metadata = null; ms.playbackState = 'none' }
      } catch (e) {}
    }
    const msRefresh = () => { if (ms && ms.metadata) ms.metadata = null; msUpdate() };
    if (ms) {
      const seekTo = t => { markIntent(); if (cur) seekMedia(audio, Math.max(0, Math.min(t, audio.duration || t))) };
      const handlers = {
        play: () => {
          if (!cur) return; markIntent();
          if (mode === 'wa' && !node) { startNode(mapIn(pausedPos, waLoop)); sysPaused = document.hidden }
          audio.play().catch(() => {}); msUpdate();
        },
        pause: () => {
          if (!cur) return; markIntent();
          if (mode === 'wa' && node) { pausedPos = waPos(); stopNode(); outPause(); seekEl(pausedPos) }
          audio.pause(); msUpdate();
        },
        previoustrack: () => { if (!$('player-prev').disabled) skip(-1) },
        nexttrack: () => { if (!$('player-next').disabled) skip(1) },
        stop: stopAudio,
        seekto: d => seekTo(d.seekTime),
        seekbackward: d => seekTo((mode === 'wa' ? waPos() : audio.currentTime) - (d.seekOffset || 10)),
        seekforward: d => seekTo((mode === 'wa' ? waPos() : audio.currentTime) + (d.seekOffset || 10)),
      };
      for (const [k, f] of Object.entries(handlers)) { try { ms.setActionHandler(k, f) } catch (e) {} }
      for (const e of ['play', 'pause', 'playing', 'loadedmetadata', 'seeked', 'ratechange', 'emptied', 'durationchange']) audio.addEventListener(e, msUpdate);
    }

    // 调试：控制台里 __astraeLoop() 查看状态
    window.__astraeLoop = () => ({mode, playing: !!node, pos: mode === 'wa' ? +waPos().toFixed(3) : audio.currentTime, loop: waLoop || (cur && cur.loop), ctx: ctx && ctx.state, outPlaying: !!outEl && !outEl.paused, output: OUTPUT, sampleRate: ctx && ctx.sampleRate, nodeRate, sysPaused});
    return {track: setTrack, sync: () => { reconcile(); msRefresh() }, intent: markIntent};
  })();
  // loop the current track (remembered)
  const setLoop = on => { audio.loop = on; $('player-loop').setAttribute('aria-pressed', String(on)); store.set('loop', on ? '1' : ''); abLoop.sync() };
  setLoop(store.get('loop', '') === '1');
  $('player-loop').onclick = () => setLoop(!audio.loop);
  $('player-name').onclick = () => { const i = filtered.indexOf(playing); if (i >= 0) openDetail(i) };

  /* ---------- Detail ---------- */
  function toast(message, error = false) {
    const node = el('div', {class: 'toast' + (error ? ' error' : '')}, el('span', {class: 'msg', text: message}));
    $('toasts').replaceChildren(node); setTimeout(() => node.remove(), 3200);
  }
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('Copied') }
    catch { const t = el('textarea', {style: 'position:fixed;opacity:0'}); t.value = text; document.body.append(t); t.select(); const ok = document.execCommand('copy'); t.remove(); toast(ok ? 'Copied' : 'Copy is not available here', !ok) }
  }
  function renderGameText(a) {
    const same = v => { const t = plain(pick(v) || '').trim(); return !t || t === a.name || /^(IMAGE|TEXTURE|SPRITE|VIDEO|SOUND|NONE)$/i.test(t) };
    let notes = notesOf(a).map(n => ({...n, t: n.t && same(n.t) ? '' : n.t, f: (n.f || []).filter(([, v]) => !same(v))}))
      .filter(n => n.t || n.d || n.f.length || n.k === 'Story background' || (n.c && GT.chars[n.c] && n.c !== state.character));
    // Several ScenarioBGName rows can name the same picture: one card (one "Used in" list) with their scene names,
    // leaving out names that are only an unresolved hash
    const bgNotes = notes.filter(n => n.k === 'Story background');
    if (bgNotes.length) {
      const seen = new Set(), f = bgNotes.flatMap(n => n.f).filter(([k, v]) => { const s = k + '|' + pick(v); return !/^\d{12,}$/.test(String(pick(v)).trim()) && !seen.has(s) && seen.add(s) });
      notes = notes.filter(n => n.k !== 'Story background' || n === bgNotes[0]);
      bgNotes[0].f = f;
    }
    const root = $('gametext'); root.replaceChildren();
    root.hidden = !notes.length; if (!notes.length) return;
    const hasLine = notes.some(n => n.k === 'Line'), linked = new Set();
    for (const n of notes) {
      if (n.k === 'Voice' && hasLine) continue;        // the line note already says who and when
      const card = el('article', {class: 'gnote'}, el('p', {class: 'gk', text: n.k}));
      if (n.t) card.append(rich('h4', n.t, 'gt'));
      if (n.d) {
        const body = rich('div', n.d, 'gd'); card.append(body);
        if (plain(n.d).length > 420) {
          body.classList.add('clamped');
          card.append(el('button', {class: 'linkbtn', text: 'Show all', onclick: e => { const open = body.classList.toggle('clamped'); e.target.textContent = open ? 'Show all' : 'Show less' }}));
        }
      }
      if (n.f?.length) card.append(el('p', {class: 'gf'}, ...n.f.map(([k, v]) => el('span', {}, el('b', {text: k + ' '}), pick(v)))));
      if (n.k === 'Story background') usedIn(a, card);
      if (n.c && GT.chars[n.c] && n.c !== state.character && !linked.has(n.c) && linked.add(n.c)) card.append(el('button', {class: 'linkbtn', onclick: () => { closeDetail(); set({character: n.c}) }}, icon('user'), 'Profile of ' + who(n.c)));
      root.append(card);
    }
  }
  // "Used in": the story scenes that show this background, each playing from the step where it first appears
  function usedIn(a, card) {
    if (!window.AstraeStory?.uses) {                    // story.js loads after this file; a panel opened from the link waits for it
      if (document.readyState !== 'complete') addEventListener('load', () => card.isConnected && usedIn(a, card), {once: true});
      return;
    }
    const box = el('div', {class: 'usedin'}); card.append(box);
    window.AstraeStory.uses(a.id).then(list => {
      if (!card.isConnected) return;
      if (!list.length) { if (card.children.length <= 2) card.remove(); return }
      const row = s => el('li', {}, el('button', {class: 'linkbtn', type: 'button', title: [s.where, s.title].filter(Boolean).join(' · ') + (s.pool ? ' (random place, 1 of ' + s.pool + ')' : ''), onclick: () => { closeDetail(); window.AstraeStory.play([s.id], s.title, s.step, a.id) }},
        icon('play'), el('span', {class: 'uw', text: s.where}), el('span', {class: 'ut', text: s.title}), s.pool ? el('span', {class: 'urnd', text: 'random'}) : ''));
      const shown = list.length <= 10 ? list : list.slice(0, 8), ul = el('ul', {}, ...shown.map(row));
      const rnd = list.filter(s => s.pool).length, fixed = list.length - rnd, scenes = n => count(n) + (n === 1 ? ' scene' : ' scenes');
      const head = card.querySelector('.gk');
      if (head) head.textContent = fixed ? 'Used in ' + scenes(fixed) + (rnd ? ' · random in ' + count(rnd) : '') : 'Random place in ' + scenes(rnd);
      box.append(ul);
      if (list.length > shown.length) box.append(el('button', {class: 'linkbtn', type: 'button', text: 'Show all ' + count(list.length), onclick: e => { ul.replaceChildren(...list.map(row)); e.target.remove() }}));
    });
  }
  function openDetail(index) {
    const a = filtered[index]; if (!a) return;
    openIndex = index;
    $('detailtitle').replaceChildren(soft(a.name));
    $('detailcategory').textContent = catLabel(a.category) + (a.subcategory ? ' / ' + who(a.subcategory) : '');
    const preview = $('preview'), first = a.files && a.files[0]; preview.replaceChildren();
    $('bgpick').hidden = a.media !== 'image';
    $('detail').classList.toggle('compact', !(first && (a.media === 'image' || a.media === 'video')) && a.media !== 'stage');
    if (a.media === 'stage') {
      const go = el('a', {class: 'stagepeek', href: 'viewer/stage.html#' + encodeURIComponent(a.scene), title: 'Open the 3D stage'},
        el('img', {src: href(a.thumbnail), alt: a.name, class: 'wide'}), el('span', {class: 'peekbtn'}, icon('cube'), 'Open 3D stage'));
      preview.append(go);
    } else if (first && a.media === 'image') {
      const img = el('img', {src: href(first), alt: a.name}); if (isBackground(a)) img.className = 'bg43';   // the whole picture, at the 4:3 the game draws
      preview.append(img);
    } else if (first && a.media === 'video') {
      preview.append(el('video', {src: href(first), controls: true, preload: 'metadata'}));
    } else if (first && a.media === 'audio') {
      const button = playButton(a); button.classList.add('bigplay');
      preview.append(el('div', {class: 'big'}, button, el('span', {text: a.duration != null ? a.duration.toFixed(1) + ' seconds' + (a.channels ? ' · ' + (a.channels === 1 ? 'mono' : a.channels === 2 ? 'stereo' : a.channels + ' channels') : '') : 'Audio clip'})));
    } else {
      const text = a.status === 'failed' ? 'This object was kept, but its export needs attention.' : a.media === 'model' ? 'Mesh geometry in OBJ format. Open the file in any 3D viewer. Rigged, animated models are in the Character Studio.' : !first ? 'This Unity object is listed in the inventory and kept inside the unpacked payload.' : 'Open the exported file to inspect it.';
      const big = el('div', {class: 'big'}, icon(GLYPH[a.media] || 'box'), el('span', {text}));
      preview.append(big);
      // Small text and JSON exports can be read in place when the page is served by the launcher.
      if (first && (a.media === 'text' || a.media === 'data') && /\.(txt|json)$/i.test(first) && (a.export_bytes || 0) < 400000 && location.protocol !== 'file:') {
        fetch(href(first)).then(r => r.ok ? r.text() : Promise.reject()).then(body => { if (openIndex === index && $('detail').open) preview.replaceChildren(el('pre', {text: body.length > 60000 ? body.slice(0, 60000) + '\n…' : body})) }).catch(() => {});
      }
    }
    const links = $('links'); links.replaceChildren();
    for (const file of a.files || []) {
      const ext = file.split('.').pop().toUpperCase();
      links.append(el('a', {class: 'btn primary', href: href(file), download: file.split('/').pop()}, icon('down'), 'Download ' + ext));
      links.append(el('a', {class: 'btn icon', href: href(file), target: '_blank', rel: 'noopener', title: 'Open in a new tab', 'aria-label': 'Open in a new tab'}, icon('open')));
    }
    if (first && isBackground(a)) {
      links.append(el('a', {class: 'btn', href: 'background-viewer.html?asset=' + encodeURIComponent(first), target: '_blank', rel: 'noopener', title: 'As a 16:9 screen shows it in the game'}, icon('image'), 'Game view'));
      if (a.width >= 1024 && a.width === a.height) links.append(el('a', {class: 'btn', href: 'viewer/index.html?backdrop=' + encodeURIComponent(first), title: 'Use as the Studio background'}, icon('wand'), 'Studio'));
    }
    if (a.media === 'stage') {
      links.append(el('a', {class: 'btn primary', href: 'viewer/stage.html#' + encodeURIComponent(a.scene)}, icon('cube'), 'Open 3D stage'));
      links.append(el('a', {class: 'btn', href: 'viewer/index.html?stage=' + encodeURIComponent(a.scene) + '#model', title: 'Use as the Studio backdrop'}, icon('wand'), 'Studio'));
    }
    const cast = a.character && CAST.find(c => c.id === a.character);
    if (cast?.studio) links.append(el('a', {class: 'btn', href: 'viewer/index.html#' + cast.studio, title: 'See ' + who(a.character) + ' in the Studio'}, icon('wand'), 'Studio'));
    renderGameText(a);
    const facts = $('detailfacts'); facts.replaceChildren();
    let into = facts;
    const fact = (label, value, copyable) => { if (!value) return; const item = el('div', {}, el('dt', {text: label}), el('dd', {text: value})); if (copyable) item.append(el('button', {class: 'copy', 'aria-label': 'Copy ' + label.toLowerCase(), title: 'Copy', onclick: () => copy(value)}, icon('copy'))); into.append(item) };
    const summary = [a.media === 'stage' ? '3D stage' : a.type,
      a.width ? a.width + ' × ' + a.height + (isBackground(a) && a.width === a.height ? ' (4:3 in game)' : '') : '',
      a.duration != null ? (a.duration < 60 ? a.duration.toFixed(1) + ' s' : clock(a.duration)) : '',
      a.export_bytes ? bytes(a.export_bytes) : ''].filter(Boolean).join(' · ');
    fact('File', summary);
    if (a.media === 'stage') {
      fact('Battles using it', a.stages ? count(a.stages) : 'None yet');
      fact('Ground IDs', (a.grounds || []).map(g => g.ground).join(', '), true);
      fact('Scene', a.scene, true);
    }
    if (a.character) fact('Character', NAMES[a.character] ? NAMES[a.character] + ' (' + a.character + ')' : a.character, true);
    const tech = el('dl', {class: 'facts'});
    facts.append(el('details', {class: 'techfacts'}, el('summary', {text: 'Technical details'}), tech));
    into = tech;
    fact('Unity path', a.unity_path || 'Embedded object', !!a.unity_path);
    fact('Source bundle', a.source, true);
    fact('Object ID', a.path_id, true);
    fact('Revision', a.revision);
    fact('Unpacked payload', a.raw_folder, true);
    $('note').textContent = a.error || (a.status !== 'exported' ? a.note || '' : ''); $('note').className = a.error ? 'note failed' : 'note';
    $('position').textContent = count(index + 1) + ' of ' + count(filtered.length) + ' · use ← → to browse';
    $('prev').disabled = index <= 0; $('next').disabled = index >= filtered.length - 1;
    if (!$('detail').open) $('detail').showModal();
    writeHash();
  }
  function closeDetail() {
    for (const media of $('preview').querySelectorAll('video')) media.pause();
    $('detail').close(); $('preview').replaceChildren(); openIndex = -1; writeHash();
  }
  function step(delta) {
    const next = openIndex + delta; if (next < 0 || next >= filtered.length) return;
    while (shown <= next) renderMore();
    openDetail(next);
  }
  $('close').onclick = closeDetail; $('prev').onclick = () => step(-1); $('next').onclick = () => step(1);
  $('detail').addEventListener('cancel', event => { event.preventDefault(); closeDetail() });
  $('detail').addEventListener('click', event => { if (event.target === $('detail')) closeDetail() });
  $('detail').addEventListener('keydown', event => {
    if (/INPUT|TEXTAREA|VIDEO/.test(event.target.tagName)) return;
    if (event.key === 'ArrowLeft') { event.preventDefault(); step(-1) } else if (event.key === 'ArrowRight') { event.preventDefault(); step(1) }
  });
  for (const b of $('bgpick').querySelectorAll('button')) b.onclick = () => { $('viewerstage').dataset.bg = b.dataset.bg; for (const o of $('bgpick').querySelectorAll('button')) o.setAttribute('aria-pressed', String(o === b)); store.set('preview-bg', b.dataset.bg) };
  const savedBg = store.get('preview-bg'); if (savedBg) $('bgpick').querySelector('[data-bg="' + savedBg + '"]')?.click();

  /* ---------- Character profile ---------- */
  // Pictures for files the page does not list (the hosted build ships these few in GT.pics).
  const thumbOf = id => { const a = BYID.get(id) || GT.extra?.[id]; return a ? a.thumbnail || (a.media === 'image' && a.files?.[0]) : GT.pics?.[id] };
  // Icons (white glyphs on transparent) need the PNG; the hosted build ships these in GT.pics too.
  const iconOf = id => { const a = BYID.get(id); return a ? (/\.png$/i.test(a.files?.[0] || '') ? a.files[0] : a.thumbnail) : GT.pics?.[id] };
  const four = n => n && [n.kr, n.jp, n.en, n.zht];
  // A character's name in the chosen game-text language (costume full name for enemies), else the label used elsewhere.
  const whoIn = id => { const p = GT.chars[id], c = (p?.costumes || [])[0]; return (p?.names && pick(four(p.names))) || (c?.names?.full && pick(c.names.full)) || who(id) };
  // Open any asset, even one the current filters hide, keeping the character filter when it still applies.
  function openAsset(id) {
    const a = BYID.get(id);
    if (!a) { const x = GT.extra?.[id]; if (x?.files?.[0] || x?.thumbnail) window.open(href(x.files?.[0] || x.thumbnail), '_blank', 'noopener'); return }
    let i = filtered.indexOf(a);
    if (i < 0) { set({q: '', category: '', type: '', status: '', character: a.character === state.character ? state.character : ''}); i = filtered.indexOf(a) }
    if (i < 0) return;
    while (shown <= i) renderMore();
    openDetail(i);
  }
  function assetChip(id, label) {
    const a = BYID.get(id); if (!a) return null;
    const chip = el('span', {class: 'achip'});
    if (a.media === 'audio' && a.files?.length) chip.append(playButton(a));
    chip.append(el('button', {class: 'linkbtn', text: label || a.name, title: 'Show ' + a.name, onclick: () => { $('story').open && $('story').close(); openAsset(id) }}));
    return chip;
  }
  const block = (title, n, open, ...content) => el('details', {class: 'pblock', open: open || null}, el('summary', {}, title, n != null ? el('span', {class: 'n', text: String(n)}) : null), ...content);
  const TIME = {DAY: 'Day', NIGHT: 'Night'};
  // The profile's Lines, grouped by where they play (the line's situation, e.g. "Office · touch 003", "Grow up · level up")
  const LINE_GROUPS = [
    {key: 'greet', label: 'Greetings', re: /^Office · (day |night )?enter\b/},
    {key: 'touch', label: 'Touch', re: /^(Office|Barracks) · (hidden )?touch\b/},
    {key: 'mission', label: 'Missions', re: /^Office · mission\b/},
    {key: 'event', label: 'Holidays & birthdays', re: /^Office · (character birthday|user birthday|christmas|new year|halloween|double seventh)\b/},
    {key: 'costume', label: 'Costume room', re: /^Costume/},
    {key: 'battle', label: 'Battle', re: /^Battle\b/},
    {key: 'growth', label: 'Growth', re: /^Grow up\b/},
    {key: 'gacha', label: 'Recruitment', re: /^Gacha\b/},
    {key: 'gift', label: 'Gifts & vignettes', re: /^(Favor|VT\d+)/},
    {key: 'lobby', label: 'Other lobbies', re: /^(Barracks|Raid lobby|Store lobby|Installation lobby|Farming dungeon|Guidebook doll|Sp \d+)\b/},
    {key: 'title', label: 'Title screen', re: /^Logo\b/},
    {key: 'other', label: 'Other', re: /./},
  ];
  const lineGroup = l => LINE_GROUPS.find(g => g.re.test(l.s || '') || g.key === 'other').key;
  // Voice clips with no text, by their Voice table event (Battle_ShoutNormal01, Favor_SpecialGift_001, MainStore_Touch...)
  const voiceGroup = v => /^Battle_/.test(v.e) ? 'battle' : /^CostumeRoom_/.test(v.e) ? 'costume' : /^(Favor_|VT\d+_FavorVignette)/.test(v.e) ? 'gift' : /^Logo_/.test(v.e) ? 'title' : /^GrowUp_/.test(v.e) ? 'growth' : 'lobby';
  // battle events in the order a fight runs, and what each one is
  const BATTLE_VOICE = [
    [/^Battle_Intro/, 'Battle start'],
    [/^Battle_NormalSkill0*(\d+)(?:_([a-z]))?/, m => 'Skill ' + m[1] + (m[2] ? ' (' + m[2] + ')' : '')],
    [/^Battle_UltimateSkill\d*(?:_([a-z]))?/, m => 'Ultimate' + (m[1] ? ' (' + m[1] + ')' : '')],
    [/^Battle_LinkUltimateSkill/, 'Link ultimate'],
    [/^Battle_Dominion/, 'Dominion skill'],
    [/^Battle_SSE/, 'SSE'],
    [/^Battle_ShoutCharging/, 'Charging'],
    [/^Battle_Shout(Weak|Normal|Strong)/, m => 'Attack shout · ' + m[1].toLowerCase()],
    [/^Battle_Positive(Short|Medium)/, m => 'Cheer · ' + m[1].toLowerCase()],
    [/^Battle_Damage(Weak|Normal|Strong)/, m => 'Taking a hit · ' + m[1].toLowerCase()],
    [/^Battle_Groan/, 'Groan'],
    [/^Battle_Breaked/, 'Broken'],
    [/^Battle_PhaseChange(?:_([a-z]))?/, m => 'Phase change' + (m[1] ? ' (' + m[1] + ')' : '')],
    [/^Battle_Death/, 'Knocked out'],
    [/^Battle_Victory/, 'Victory'],
  ];
  const STRENGTH = {Weak: 0, Normal: 1, Strong: 2, Short: 0, Medium: 1};
  const battleRank = e => {
    const i = BATTLE_VOICE.findIndex(([re]) => re.test(e)), s = (e.match(/(Weak|Normal|Strong|Short|Medium)/) || [])[1];
    return (i < 0 ? 99 : i) * 1000 + (STRENGTH[s] || 0) * 100 + Number((e.match(/Skill0*(\d+)/) || [])[1] || 0) * 10 + ((e.match(/_([a-z])$/) || [])[1] || 'a').charCodeAt(0) - 97;
  };
  const voiceLabel = e => {
    for (const [re, label] of BATTLE_VOICE) { const m = e.match(re); if (m) return typeof label === 'function' ? label(m) : label }
    if (/^CostumeRoom_Intro/.test(e)) return 'Costume room';
    if (/^Favor_SpecialGift/.test(e)) return 'Special gift';
    if (/^VT\d+_FavorVignette/.test(e)) return 'Relationship vignette';
    return e.replace(/(_\d+)+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2').split('_').join(' · ');
  };
  const pad2 = n => String(n).padStart(2, '0');
  // Stat names as the game's character screen shows them; rates are stored ×100 (5000 = 50%).
  const STAT = {AttackPower: ['Attack'], StrikePower: ['Strike'], MaxHP: ['HP'], DefensePoint: ['Defense'], MaxBP: ['BP'],
    MaxGeneralDamage: ['Skill damage cap'], MaxUltimateDamage: ['Ultimate damage cap'], DefensePenetrationRate: ['Defense penetration', 1],
    InitialUSCost: ['Starting ultimate gauge'], USCostRegenPoint: ['Ultimate gauge charge'], CriticalChanceRate: ['Critical rate', 1],
    CriticalResistRate: ['Critical rate resistance', 1], CriticalDamageRate: ['Critical damage', 1], CriticalDamageResistRate: ['Critical damage resistance', 1],
    Acumen: ['Acumen'], Technique: ['Technique']};
  const MAIN_STATS = ['AttackPower', 'StrikePower', 'MaxHP', 'DefensePoint'];
  const TILE_STATS = ['AttackPower', 'StrikePower', 'MaxHP', 'MaxBP'];       // the stats that grow with level, as tiles
  function statsPanel(p) {
    const G = GT.growth || {}, curve = G.level?.[p.growth?.level] || {}, stars = G.star?.[p.growth?.star] || {};
    const top = Math.max(1, ...Object.values(curve).map(a => a.length)), cap = Math.min(G.max || top, top);
    const keys = [...MAIN_STATS.filter(k => k in p.stats), ...Object.keys(p.stats).filter(k => !MAIN_STATS.includes(k))];
    const grows = keys.filter(k => curve[k]), starRanks = Math.max(0, ...Object.values(stars).map(a => a.length - 1));
    // Level L: base x (1 + rate/10000) from Character_LevelFactor; stars multiply by (1 + AddTotalStatRate/10000).
    const value = (k, lv, star) => p.stats[k] * (1 + (curve[k]?.[lv - 1] || 0) / 10000) * (1 + (stars[k]?.[star] || 0) / 10000);
    const fmt = (k, v) => STAT[k]?.[1] ? (v / 100).toLocaleString('en-US', {maximumFractionDigits: 1}) + '%' : Math.round(v).toLocaleString('en-US');
    const name = k => GL && GL.statTerm(k) ? GL.term(STAT[k]?.[0] || k, GL.statTerm(k)) : document.createTextNode(STAT[k]?.[0] || k);
    let lv = 1, star = 0;
    const label = el('output', {class: 'num slv'}), list = el('dl', {class: 'sxlist'});   // filled by draw()
    const levels = [1, 10, 20, 30, 40, 50, 60].filter(l => l <= top);
    if (!levels.includes(top)) levels.push(top);
    const tbody = el('tbody');
    const draw = () => {
      label.textContent = 'Lv.' + lv;
      // each growing stat with a bar of how far it is from its value at the top level and stars
      const row = k => {
        const v = value(k, lv, star), max = curve[k] ? value(k, top, starRanks) : 0;
        return el('div', {class: 'sxrow'}, el('dt', {}, name(k)), el('dd', {class: 'num', text: fmt(k, v)}),
          max ? el('span', {class: 'sxbar', style: `--f:${Math.min(100, v / max * 100)}%`}) : null);
      };
      // the main four as tiles, the rest as a compact list
      const tile = k => TILE_STATS.includes(k) && curve[k];
      list.replaceChildren(el('div', {class: 'sxmain'}, ...TILE_STATS.filter(k => keys.includes(k) && curve[k]).map(row)),
        el('div', {class: 'sxsub'}, ...keys.filter(k => !tile(k)).map(row)));
      // the table's milestones plus the chosen level, highlighted
      const tr = (l, cls) => el('tr', {class: cls}, el('th', {class: 'num', text: 'Lv.' + l}), ...grows.map(k => el('td', {class: 'num', text: fmt(k, value(k, l, star))})));
      tbody.replaceChildren(...levels.map(l => tr(l, [l === lv ? 'at' : '', l === cap && top > cap ? 'cap' : ''].join(' ').trim())));
    };
    const slider = goldSlider({min: 1, max: top, label: 'Character level', oninput: v => { lv = v; draw() }});
    const starRow = starRanks ? el('div', {class: 'starrank', role: 'radiogroup', 'aria-label': 'Star rank'}) : null;
    const drawStars = () => starRow && starRow.replaceChildren(...Array.from({length: starRanks}, (_, i) => el('button', {type: 'button', class: i < star ? 'lit' : '',
      role: 'radio', 'aria-checked': String(i + 1 === star), title: (i + 1) + '★', onclick: () => { star = star === i + 1 ? i : i + 1; drawStars(); draw() }},
      el('img', {src: 'ui/sprites/' + (i < star ? 'Img_StarRank_Able' : 'Img_StarRank') + '.png', alt: ''}))));
    drawStars(); draw();
    const controls = el('div', {class: 'sxtop'}, label, slider, starRow);
    const left = el('div', {class: 'sxleft'}, list);
    const table = grows.length ? el('div', {class: 'sxright'}, el('table', {class: 'stable'},
      el('thead', {}, el('tr', {}, el('th', {text: 'Level'}), ...grows.map(k => el('th', {text: STAT[k]?.[0] || k})))), tbody),
      el('p', {class: 'pnote', text: (top > cap ? `Cap Lv.${cap}, Lv.${top} with Magician's Crown. ` : '') + (starRanks ? `Stars +${(stars[grows[0]]?.[1] || 0) / 100}% each. ` : '') + 'Without equipment.'})) : null;
    return el('div', {class: 'sxwrap'}, controls, left, table);
  }
  // The game's gold slider: the track is drawn by the wrapper and the range input overhangs it by half the star
  // on each side, so the star's centre sits exactly on the end of the gold fill and on both ends of the line.
  function goldSlider({min, max, value = min, label, oninput}) {
    const wrap = el('span', {class: 'gtrack'});
    const fill = () => wrap.style.setProperty('--p', ((input.value - min) / (max - min) * 100) + '%');
    const input = el('input', {type: 'range', class: 'gslider', min, max, value, 'aria-label': label, oninput: e => { fill(); oninput(Number(e.target.value)) }});
    wrap.append(input); fill();
    return wrap;
  }
  const SLOT_LABEL = {Ultimate: 'Ultimate', Normal: 'Skill', Switching: 'Tag', Mastery: 'Unique ability', Dominion: 'Dominion', Basic: 'Basic attack', Cross: 'Guard', Passive: 'Passive'};
  // A skill's description at level lv: templates hold {#} where the numbers change between levels.
  const skillText = (sk, lv) => {
    if (sk.tpl) { const nums = sk.nums[Math.min(lv, sk.nums.length) - 1]; return sk.tpl.map((t, i) => { let k = 0; return t.replace(/\{#\}/g, () => nums[i][k++] ?? '') }) }
    return sk.desc?.[Math.min(lv, sk.desc.length) - 1];
  };
  const chipIcon = name => el('img', {class: 'chipico', src: 'ui/sprites/' + name + '.png', alt: ''});
  const skillLevels = sk => sk.nums?.length || sk.desc?.length || 1;
  // Every skill group at once: icon, slot, name and its own level, then its skills (a skill's name only when it differs)
  function skillsPanel(groups, p = {}) {
    const card = g => {
      const max = Math.max(...g.skills.map(skillLevels)), list = el('div', {class: 'sklist'}), lvLabel = el('output', {class: 'num', text: 'Lv.1'});
      const draw = lv => {
        lvLabel.textContent = 'Lv.' + lv;
        list.replaceChildren(...g.skills.map(sk => el('div', {class: 'sk'}, plain(sk.name) !== plain(g.name) ? rich('h5', sk.name) : null,
          el('p', {class: 'skchips'}, sk.range ? el('span', {}, chipIcon(sk.range === 'Long-Range' ? 'Icon_SkillRange_Range' : 'Icon_SkillRange_Melee'), sk.range) : null,
            sk.cd ? el('span', {title: 'Cooldown in rounds', 'data-term': 'cooldown', tabindex: 0}, chipIcon('Icon_SkillElement_Cooldown'), String(sk.cd)) : null,
            sk.ap ? el('span', {title: 'AP cost', 'data-term': 'ap', tabindex: 0}, chipIcon('Icon_SkillElement_AP'), String(sk.ap)) : null),
          skillText(sk, lv) ? rich('div', skillText(sk, lv), 'sdesc') : null)));
      };
      draw(1);
      const pic = g.icon && iconOf(g.icon), dominion = g.slot === 'Dominion' && p.dominion?.cutin;
      return el('section', {class: 'sgroup' + (dominion ? ' wide' : '')},
        dominion ? dominionArt(p.dominion, p.id) : null,
        el('header', {},
          el('span', {class: 'spic'}, pic ? el('img', {src: href(pic), alt: ''}) : icon('star')),
          el('div', {class: 'sgname'}, el('p', {class: 'sslot', text: SLOT_LABEL[g.slot] || g.slot}), rich('h4', g.name)),
          max > 1 ? el('div', {class: 'sglv'}, lvLabel, goldSlider({min: 1, max, label: 'Skill level', oninput: draw})) : null),
        list,
        g.keywords ? el('div', {class: 'skw'}, el('h5', {text: 'Keyword'}), ...g.keywords.map(k => el('div', {}, rich('b', k.name), rich('p', k.desc)))) : null);
    };
    const dom = groups.filter(g => g.slot === 'Dominion' && p.dominion?.cutin);
    return el('div', {}, el('div', {class: 'sgrid'}, ...groups.filter(g => !dom.includes(g)).map(card)), ...dom.map(card));
  }
  // The Dominion Skill's declaration (領地宣言): the battle cut-in (frame + _SDC art + title, viewer/dominion.html) and the
  // UI art (_SUD) in the Studio
  function dominionArt(d, cid) {
    const cutin = 'viewer/dominion.html?c=' + encodeURIComponent(cid);
    // collapsed by default; the player is created when opened (and plays then) and removed when closed
    const box = el('details', {class: 'pdom', ontoggle: () => {
      if (box.open && d.anim) box.append(el('iframe', {class: 'pdomplay', src: cutin + '&embed=1&v=9', title: 'Dominion cut-in', allow: 'autoplay'}));
      else box.querySelector('iframe')?.remove();
    }}, el('summary', {}, el('span', {class: 'pdomlbl', text: 'Dominion cut-in'})));
    return box;
  }
  // Layouts from the game's own screens, in their UI units (centre 0,0, y up), drawn with percentages of a box
  const UI = GT.ui || {};
  const art = id => id && iconOf(id) ? href(iconOf(id)) : '';
  const place = (box, x, y, w, h) => `left:${(x - box[0]) / (box[1] - box[0]) * 100}%;top:${(box[3] - y) / (box[3] - box[2]) * 100}%` +
    (w ? `;width:${w / (box[1] - box[0]) * 100}%` : '') + (h ? `;height:${h / (box[3] - box[2]) * 100}%` : '');
  const ROMAN = ['', 'I', 'II', 'III'];
  // Kleis (CharacterRune_RuneBoard): the ring, the key across it, set I left, II right, III on top, three slots each
  const KLEIS_BOX = [-600, 600, -520, 700];
  const KLEIS_SETS = {          // set -> board: slot positions, number label, level chip
    1: {slots: [[-438, 0], [-379, -219], [-217, -380]], label: [-507, -290], lock: [-507, -356]},
    2: {slots: [[438, 0], [380, -219], [220, -380]], label: [507, -290], lock: [507, -356]},
    3: {slots: [[-224, 382], [0, 442], [223, 382]], label: [0, 563], lock: [0, 627]}};
  function kleisPanel(k) {
    const B = KLEIS_BOX, board = el('div', {class: 'pkboard'});
    (UI.ring || []).forEach((id, i) => board.append(el('img', {class: 'pkring r' + i, src: art(id), alt: '', style: place(B, 0, 0, [894, 544, 292][i], [894, 546, 286][i])})));
    if (k.key) board.append(el('img', {class: 'pkkey', src: art(k.key), alt: '', style: place(B, 0, 0, 368, 1470)}));
    for (const st of k.sets || []) {
      const at = KLEIS_SETS[st.set]; if (!at) continue;
      st.slots.forEach((shape, i) => {
        const [x, y] = at.slots[i] || [0, 0], icon = UI.slots?.[(st.n?.[i] || 0) - 1];
        board.append(el('span', {class: 'pkslot', title: (shape || '').replace('CrossStar', 'Cross star') + ' slot · Set ' + ROMAN[st.set], style: place(B, x, y, 161, 161)},
          UI.slotBg ? el('img', {src: art(UI.slotBg), alt: ''}) : null, icon ? el('img', {class: 'pkicon', src: art(icon), alt: ''}) : null));
      });
      board.append(el('span', {class: 'pknum', text: ROMAN[st.set], style: place(B, ...at.label)}));
      if (st.lv) board.append(el('span', {class: 'pklv', text: 'Lv.' + st.lv, style: place(B, ...at.lock)}));
    }
    return el('div', {class: 'pkleis'}, board);
  }
  // Magic Node (Character_UI, Bg_Type_Potential): the magician's Dominion art (_SUD "Still" at 0.79, at 400,13) in grey,
  // the nodes of NodeType_<group> (offset 374,0) as star, number and name, dotted lines along the unlock order
  const NODE_BOX = [-800, 1500, -810, 810];      // as captured by tools/capture_nodebg.js
  // A node's details: name, voice, what opens it, effect
  // The Magician screen's Type / Role explainer (Character_ElementRoleInfo_Popup), in the game's words and order
  const TI = GT.typeinfo || {};
  function typeName(kind, value) {
    const row = kind === 'role' ? (TI.roles || []).find(r => r[0] === value) : kind === 'element' ? (TI.types || []).find(r => r[0] === value) : null;
    return row?.[1] ? pick(row[1]) : ({NoX: 'Nox', Tanker: 'Defender', Supporter: 'Support'}[value] || value);
  }
  let trDialog = null;
  // Type / Role: the game's own names and descriptions, laid out like the rest of the site. Every entry can be picked;
  // the detail shows its description, the type damage multipliers (ConstCore *DefElementValue) and who has it.
  function typeRoleDialog(p, tab) {
    trDialog ||= document.body.appendChild(el('dialog', {class: 'trdlg', onclick: e => { if (e.target === trDialog) trDialog.close() }}));
    const sel = {type: p.element, role: p.role};
    const draw = () => {
      const isRole = tab === 'role', key = isRole ? 'role' : 'element', list = isRole ? TI.roles || [] : TI.types || [];
      const current = isRole ? p.role : p.element, on = sel[tab] || list[0]?.[0];
      const nameOf = v => pick((list.find(x => x[0] === v) || [])[1]) || (v === 'NoX' ? 'Nox' : v);
      const iconFor = v => { const id = GT.types?.[key]?.[v], pic = id && iconOf(id); return pic ? el('img', {src: href(pic), alt: '', class: isRole ? 'wicon' : 'cicon'}) : null };
      const label = t => pick(TI.labels?.[t]) || (t === 'type' ? 'Type' : 'Role');
      const cards = el('div', {class: 'trgrid'}, ...list.map(([v]) => el('button', {type: 'button', class: 'trcard', 'aria-pressed': String(v === on), onclick: () => { sel[tab] = v; draw() }},
        iconFor(v), el('span', {lang: LANG_TAGS[lang], text: nameOf(v)}), v === current ? el('i', {class: 'trcur', text: pick(TI.labels?.current) || 'Current'}) : null)));
      const who = CAST.filter(c => GT.chars[c.id]?.playable && GT.chars[c.id][key] === on);
      const desc = isRole ? (list.find(r => r[0] === on) || [])[2] : TI.typeDesc;
      const detail = el('section', {class: 'trdetail'},
        el('div', {class: 'trhead'}, iconFor(on), el('div', {}, el('small', {text: label(tab)}), el('b', {lang: LANG_TAGS[lang], text: nameOf(on)}))),
        desc ? rich('p', desc, 'trdesc') : null,
        isRole ? null : el('div', {class: 'trmult'}, ...[['Weak', '×2'], ['Neutral', '×1'], ['Resist', '×0.5']].map(([a, b]) => el('span', {}, a, el('b', {text: b})))),
        who.length ? el('div', {class: 'trwho'}, el('span', {class: 'trlbl', text: who.length + (who.length > 1 ? ' magicians' : ' magician')}),
          el('div', {class: 'trfaces'}, ...who.map(c => el('button', {type: 'button', class: 'trface' + (c.id === p.id ? ' me' : ''), title: c.name,
            onclick: () => { trDialog.close(); if (c.id !== p.id) window.AstraeLibrary?.showCharacter(c.id) }},
            c.img ? el('img', {src: href(c.img), alt: c.name, loading: 'lazy'}) : el('span', {text: (c.name || '').slice(0, 2)}))))) : null);
      trDialog.replaceChildren(
        el('div', {class: 'storyhead'}, el('h2', {text: label('type') + ' & ' + label('role')}),
          el('button', {class: 'btn ghost icon', type: 'button', 'aria-label': 'Close', onclick: () => trDialog.close()}, icon('x'))),
        el('nav', {class: 'storytabs'}, ...['type', 'role'].map(t => el('button', {type: 'button', 'aria-pressed': String(t === tab), lang: LANG_TAGS[lang], text: label(t), onclick: () => { tab = t; draw() }}))),
        el('div', {class: 'trbody'}, cards, detail));
    };
    draw(); if (!trDialog.open) trDialog.showModal();
  }
  // A material as a chip; items open in the compendium
  const MATS = GT.mats || {};
  const big = n => n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n.toLocaleString('en-US');
  function matChip(key, n) {
    const m = MATS[key] || {}, pic = m.icon && iconOf(m.icon), name = m.name ? pick(m.name) : key;
    const body = [pic ? el('img', {src: href(pic), alt: ''}) : null, el('span', {class: 'mcn', text: name}), n ? el('b', {text: '×' + big(n)}) : null];
    return m.item ? el('button', {class: 'mchip', type: 'button', title: name + ' · open in the compendium', 'aria-label': name, onclick: () => window.AstraeCompendium?.openItem(m.item)}, ...body)
      : el('span', {class: 'mchip', title: name}, ...body);
  }
  const sum = list => { const t = new Map(); for (const [k, n] of list) t.set(k, (t.get(k) || 0) + n); return [...t] };
  const chips = list => el('div', {class: 'mchips'}, ...list.map(([k, n]) => matChip(k, n)));
  function upgradePanel(p) {
    const u = p.upgrade, tabs = [], all = [];
    if (u.level?.length) {
      const bands = [];
      for (const [a, b, c] of u.level) { const i = Math.floor(a / 10); (bands[i] ||= {from: a, to: b, cost: []}).to = b; bands[i].cost.push(...c); all.push(...c) }
      tabs.push(['Level', el('table', {class: 'mtable'}, el('tbody', {}, ...bands.filter(Boolean).map(b =>
        el('tr', {}, el('th', {text: `Lv.${b.from} → ${b.to}`}), el('td', {}, chips(sum(b.cost)))))))]);
    }
    if (u.skills?.length) {
      const groups = new Map((p.skills || []).map(g => [g.slot, g]));
      tabs.push(['Skills', el('div', {class: 'mskills'}, ...u.skills.map(s => {
        const g = groups.get(s.slot), pic = g?.icon && iconOf(g.icon), cost = s.steps.flatMap(x => x[2]); all.push(...cost);
        return el('details', {class: 'mskill'}, el('summary', {},
          el('span', {class: 'spic'}, pic ? el('img', {src: href(pic), alt: ''}) : icon('star')),
          el('span', {class: 'msname'}, el('small', {text: SLOT_LABEL[s.slot] || s.slot}), g ? rich('b', g.name) : el('b', {text: s.slot})),
          el('span', {class: 'mslv', text: 'Lv.1 → ' + s.steps.at(-1)[0]}), chips(sum(cost))),
          el('table', {class: 'mtable'}, el('tbody', {}, ...s.steps.map(([lv, req, c]) =>
            el('tr', {}, el('th', {}, 'Lv.' + lv, req > 1 ? el('small', {text: 'needs Lv.' + req}) : null), el('td', {}, chips(c)))))));
      }))]);
    }
    for (const [key, label, mark] of [['star', 'Stars', n => '★' + n], ['nodes', 'Magic nodes', n => 'Node ' + pad2(n)]]) {
      if (!u[key]?.length) continue;
      u[key].forEach(x => all.push(...x[2]));
      tabs.push([label, el('table', {class: 'mtable'}, el('tbody', {}, ...u[key].map(([, b, c]) => el('tr', {}, el('th', {text: mark(b)}), el('td', {}, chips(c))))))]);
    }
    const body = el('div', {class: 'mbody'}), bar = el('div', {class: 'mtabs', role: 'tablist'});
    const show = i => { [...bar.children].forEach((b, n) => b.setAttribute('aria-selected', String(n === i))); body.replaceChildren(tabs[i][1]) };
    tabs.forEach(([label], i) => bar.append(el('button', {type: 'button', role: 'tab', text: label, onclick: () => show(i)})));
    if (tabs.length) show(0);
    return [el('div', {class: 'mtotal'}, el('span', {class: 'lbl', text: 'Everything to max'}), chips(sum(all))), bar, body];
  }
  function nodeCard(n, after) {
    const v = n.voice && BYID.get(n.voice);
    return [el('div', {class: 'pnhead'}, el('span', {class: 'pn', text: pad2(n.n)}), rich('h4', n.name), v ? playButton(v) : null),
      el('small', {text: n.start ? 'Open from the start' : 'After ' + (after[n.n] || []).map(pad2).join(', ')}),
      n.desc ? rich('div', n.desc, 'sdesc') : null];
  }
  function nodesBoard(p, after) {
    const B = NODE_BOX, pos = n => p.potpos[n] && [p.potpos[n][0] + 374, p.potpos[n][1]];
    const board = el('div', {class: 'pnboard'});
    board.append(el('img', {class: 'pnart', src: 'viewer/assets/nodebg/' + p.id + '.webp', alt: '', loading: 'lazy', onerror: e => e.target.remove()}));
    const ns = 'http://www.w3.org/2000/svg', svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', `${B[0]} ${-B[3]} ${B[1] - B[0]} ${B[3] - B[2]}`); svg.setAttribute('class', 'pnlines');
    for (const n of p.potentials) for (const x of n.next || []) {
      const a = pos(n.n), b = pos(x); if (!a || !b) continue;
      const line = document.createElementNS(ns, 'line');
      line.setAttribute('x1', a[0]); line.setAttribute('y1', -a[1]); line.setAttribute('x2', b[0]); line.setAttribute('y2', -b[1]);
      svg.append(line);
    }
    board.append(svg);
    // the card opens on the half of the picture away from the node
    const pop = el('div', {class: 'pnpop', role: 'dialog', hidden: true});
    let open = null;
    const close = () => { pop.hidden = true; open?.setAttribute('aria-expanded', 'false'); open = null };
    for (const n of p.potentials) {
      const at = pos(n.n); if (!at) continue;
      const right = p.potpos[n.n][0] > 0, num = UI.numbers?.[n.n - 1];
      const b = el('button', {class: 'pnnode' + (right ? ' right' : ''), type: 'button', style: place(B, ...at), 'aria-expanded': 'false', title: plain(n.name),
        onclick: e => {
          e.stopPropagation();
          if (open === b) return close();
          open?.setAttribute('aria-expanded', 'false'); open = b; b.setAttribute('aria-expanded', 'true');
          pop.className = 'pnpop ' + (right ? 'onleft' : 'onright'); pop.setAttribute('aria-label', plain(n.name));
          pop.replaceChildren(el('button', {class: 'pnclose', type: 'button', 'aria-label': 'Close', onclick: e => { e.stopPropagation(); close() }}, icon('x')), ...nodeCard(n, after));
          pop.hidden = false;
        }},
        UI.star ? el('img', {class: 'pnstar', src: art(UI.star), alt: ''}) : null,
        num ? el('img', {class: 'pnnum', src: art(num), alt: pad2(n.n)}) : el('b', {class: 'pnnum', text: pad2(n.n)}),
        rich('span', n.name, 'pnname'));
      board.append(b);
    }
    pop.onclick = e => e.stopPropagation();
    board.onclick = close;
    board.onkeydown = e => { if (e.key === 'Escape' && open) { e.stopPropagation(); const b = open; close(); b.focus() } };
    board.append(pop);
    return board;
  }
  function nodesPanel(p) {
    const after = {};
    for (const n of p.potentials) for (const x of n.next || []) (after[x] ||= []).push(n.n);
    const cost = p.potcost, costPic = cost?.icon && iconOf(cost.icon);
    const costLine = cost ? el('p', {class: 'pcost'}, costPic ? el('img', {src: href(costPic), alt: ''}) : null, 'Each node costs ' + [...new Set(cost.each)].join(' / ') + ' × ', cost.name ? rich('b', cost.name) : '') : null;
    if (p.potpos) return [nodesBoard(p, after),
      el('p', {class: 'phint', text: (matchMedia('(hover: none)').matches ? 'Tap' : 'Click') + ' a node for details'}), costLine];
    return [el('ol', {class: 'pnodes'}, ...p.potentials.map(n => el('li', {}, el('div', {}, ...nodeCard(n, after))))), costLine];
  }
  // The date map (Free Time) for one character, laid out from the game's own map data (tools/build_datemap.py):
  // the Tokyo 23 tile (day or night), a label at each of the character's wards where the game puts it (the map's
  // node positions), and the ward's highlight shape. Only the ward under the pointer, or the one picked, lights up,
  // and the panel shows only that ward: the story events placed there (their own place and picture) and one card
  // for roaming about ("Somewhere in <ward>") with everything they might be doing there. The game draws that
  // card's street picture at random from a pool; here it is always the same one for the same ward and time.
  let dateMapJob = null;
  const dateMapData = () => dateMapJob ||= fetch('ui/datemap/datemap.json').then(r => r.ok ? r.json() : null).catch(() => null);
  function dateMap(d, who) {
    const DM = GT.datemap;
    if (!DM?.rects || !DM.size) return null;
    const story = () => window.AstraeStory;
    const spots = [...(d.story || []).filter(e => e.a).map(e => ({...e, story: true})), ...(d.roam?.spots || [])].filter(s => DM.rects[s.a]);
    if (!spots.length) return null;
    const fileOf = id => { const a = id && (BYID.get(id) || GT.extra?.[id]); return a ? (a.files?.[0] || a.thumbnail) : null };
    const art = fileOf(d.art);
    const hash = text => { let h = 7; for (const ch of text) h = (h * 31 + ch.charCodeAt(0)) | 0; return Math.abs(h) };
    const pct = v => (v / DM.size * 100).toFixed(3) + '%';
    const wardName = a => pick(DM.wards?.[a]) || a;
    let time = spots.some(s => s.time !== 'NIGHT') ? 'DAY' : 'NIGHT', sel = null, hov = null;
    const now = () => spots.filter(s => !s.time || s.time === time);
    const wardsNow = () => [...new Set(now().map(s => s.a))];
    // framed like the game: a square around the eleven wards anyone can be met in
    const keys = Object.keys(DM.wards || {}).filter(a => DM.rects[a]);
    const box = keys.reduce((b, a) => { const [l, t, w, h] = DM.rects[a]; return [Math.min(b[0], l), Math.min(b[1], t), Math.max(b[2], l + w), Math.max(b[3], t + h)] }, [DM.size, DM.size, 0, 0]);
    const side = Math.min(DM.size, Math.max(box[2] - box[0], box[3] - box[1]) * 1.1);
    const vx = Math.max(0, Math.min(DM.size - side, (box[0] + box[2] - side) / 2)), vy = Math.max(0, Math.min(DM.size - side, (box[1] + box[3] - side) / 2));
    const base = el('img', {class: 'dmbase', alt: '', draggable: false});
    const labels = el('div', {class: 'dmlabels'});
    // three layers: the map tile, the live effects (ui/datemap.js, WebGL) and the labels, moved together
    const view = el('div', {class: 'dmview', style: `width:${DM.size}px;height:${DM.size}px`}, base);
    const over = el('div', {class: 'dmview dmover', style: `width:${DM.size}px;height:${DM.size}px`}, labels);
    const zoomBy = f => { const W = board.clientWidth; place(cam.k * f, cam.x + W / cam.k / 2, cam.y + W / cam.k / 2, W / 2, W / 2) };
    const board = el('div', {class: 'dmstage'}, view, over,
      el('div', {class: 'dmzoom'}, el('button', {type: 'button', title: 'Zoom in', onclick: e => { e.stopPropagation(); zoomBy(1.35) }}, '+'),
        el('button', {type: 'button', title: 'Zoom out', onclick: e => { e.stopPropagation(); zoomBy(1 / 1.35) }}, '−'),
        el('button', {type: 'button', title: 'Reset view', onclick: e => { e.stopPropagation(); frame() }}, '⤢')));
    const seg = el('div', {class: 'dmtime', role: 'group', 'aria-label': 'Time of day'});
    board.append(seg);
    // Pan and zoom: cam.k screen px per map px, cam.x/y the map px at the stage's top-left corner. The view never
    // leaves the map tile (bounds), and the labels keep their size.
    const cam = {k: 1, x: 0, y: 0};
    const bounds = [0, 0, DM.size, DM.size];
    let fx = null;
    const apply = () => {
      for (const v of [view, over]) { v.style.transform = `translate(${-cam.x * cam.k}px,${-cam.y * cam.k}px) scale(${cam.k})`; v.style.setProperty('--z', cam.k) }
      fx?.frame(cam);                                   // the effects layer reads the same camera every frame
    };
    const place = (k, mx, my, sx, sy) => {          // put map point (mx, my) under stage point (sx, sy) at zoom k
      const W = board.clientWidth || 1, [x0, y0, x1, y1] = bounds, kmin = W / Math.max(x1 - x0, y1 - y0), kmax = W / side * 4;
      cam.k = Math.min(kmax, Math.max(kmin, k));
      cam.x = Math.min(x1 - W / cam.k, Math.max(x0, mx - sx / cam.k));
      cam.y = Math.min(y1 - W / cam.k, Math.max(y0, my - sy / cam.k));
      apply();
    };
    const nodeOf = a => { const at = DM.nodes?.[DM.node?.[a]], [l, t, w, h] = DM.rects[a]; return at || [l + w / 2, t + h / 2] };
    dateMapData().then(D => {
      if (!D || !board.isConnected && !board.parentNode) return;
      fx = window.AstraeDateMapFX?.create(board, D) || null;
      fx?.time(time.toLowerCase());
      const a = hov || sel; fx?.ward(a, a ? nodeOf(a) : null);
      apply();
    });
    const frame = () => { const W = board.clientWidth || 1; place(W / side, vx, vy, 0, 0) };
    new ResizeObserver(() => { const W = board.clientWidth; if (W && !cam.set) { cam.set = true; frame() } else if (W) place(cam.k * W / (cam.w || W), cam.x, cam.y, 0, 0); cam.w = W }).observe(board);
    // One finger (or the mouse) drags; two fingers pinch: the map point between them stays under them while they
    // spread, close or move together.
    let drag = null, pinch = null;
    const touches = new Map();
    const pair = () => { const [a, b] = [...touches.values()], r = board.getBoundingClientRect(); return {d: Math.hypot(a.x - b.x, a.y - b.y) || 1, sx: (a.x + b.x) / 2 - r.left, sy: (a.y + b.y) / 2 - r.top} };
    board.addEventListener('pointerdown', e => {
      if (e.button || e.target.closest('.dmzoom, .dmtime')) return;
      touches.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (touches.size === 2) {
        const p = pair();
        pinch = {d: p.d, k: cam.k, mx: cam.x + p.sx / cam.k, my: cam.y + p.sy / cam.k};
        drag = null; board.dataset.dragged = '1'; board.classList.add('dragging');
      } else if (touches.size === 1) drag = {x: e.clientX, y: e.clientY, cx: cam.x, cy: cam.y, moved: false};
    });
    window.addEventListener('pointermove', e => {
      if (touches.has(e.pointerId)) touches.set(e.pointerId, {x: e.clientX, y: e.clientY});
      if (pinch && touches.size >= 2) { const p = pair(); place(pinch.k * p.d / pinch.d, pinch.mx, pinch.my, p.sx, p.sy); return }
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.moved && Math.hypot(dx, dy) < 4) return;
      drag.moved = true; board.classList.add('dragging');
      place(cam.k, drag.cx - dx / cam.k, drag.cy - dy / cam.k, 0, 0);
    });
    // the click that ends a drag or pinch is not a pick; a touch often sends none, so the mark goes soon after either way
    const settle = () => setTimeout(() => delete board.dataset.dragged, 350);
    const lift = e => {
      touches.delete(e.pointerId);
      if (!touches.size) settle();
      if (pinch) { if (touches.size < 2) pinch = null; drag = null; if (!touches.size) board.classList.remove('dragging'); return }     // no drag picks up after a pinch
      if (drag?.moved) board.dataset.dragged = '1';
      drag = null; board.classList.remove('dragging');
    };
    window.addEventListener('pointerup', lift); window.addEventListener('pointercancel', lift);
    board.addEventListener('wheel', e => {
      e.preventDefault();
      const r = board.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
      place(cam.k * Math.exp(-e.deltaY * 0.0015), cam.x + sx / cam.k, cam.y + sy / cam.k, sx, sy);
    }, {passive: false});
    const panel = el('div', {class: 'dmpanel', 'aria-live': 'polite'});
    // Hover follows the ward's real shape (the masks' pixels), not its box: the boxes overlap.
    const masks = {};
    const mask = a => masks[a] ||= new Promise(done => {
      const img = new Image();
      img.onload = () => { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const x = c.getContext('2d'); x.drawImage(img, 0, 0); done(x.getImageData(0, 0, c.width, c.height)) };
      img.onerror = () => done(null);
      img.src = `ui/datemap/wards/${a}.png`;
    });
    const wardAt = async e => {
      const r = view.getBoundingClientRect(), mx = (e.clientX - r.left) / r.width * DM.size, my = (e.clientY - r.top) / r.height * DM.size;
      for (const a of wardsNow()) {
        const [l, t, w, h] = DM.rects[a];
        if (mx < l || my < t || mx >= l + w || my >= t + h) continue;
        const m = await mask(a);
        if (m && m.data[(Math.floor((my - t) / h * m.height) * m.width + Math.floor((mx - l) / w * m.width)) * 4 + 3] > 96) return a;
      }
      return null;
    };
    const setHover = a => { if (a !== hov) { hov = a; paint() } };
    board.addEventListener('pointermove', async e => { if (drag?.moved || e.target.closest('.dmlabel, .dmzoom, .dmtime')) return; setHover(await wardAt(e)) });
    board.addEventListener('pointerleave', () => setHover(null));
    board.addEventListener('click', async e => {
      if (board.dataset.dragged) { delete board.dataset.dragged; return }       // the end of a drag is not a pick
      if (e.target.closest('.dmlabel, .dmzoom, .dmtime')) return;
      const a = await wardAt(e); sel = a && a !== sel ? a : null; paint();
    });
    const shot = (pic, place) => el('div', {class: 'dmshot'},
      pic ? el('img', {class: 'dmbg', src: 'ui/datemap/places/' + pic + '.webp', alt: '', loading: 'lazy'}) : null,
      art ? el('img', {class: 'dmart', src: href(art), alt: '', loading: 'lazy'}) : null,
      place ? rich('span', place, 'dmplace') : null);
    const paint = () => {
      const a = hov || sel, list = now();
      fx?.ward(a, a ? nodeOf(a) : null);                                         // the lit ward and its sparkles
      for (const b of labels.children) { const on = b.dataset.ward === a; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(b.dataset.ward === sel)) }
      if (!a) {
        panel.replaceChildren(el('div', {class: 'dmempty'}, art ? el('img', {src: href(art), alt: ''}) : null,
          el('p', {text: `Point at a ward to see what ${who || 'they'} might be doing there; click it to keep it open.`})));
        return;
      }
      const here = list.filter(s => s.a === a), events = here.filter(s => s.story), roam = here.filter(s => !s.story);
      const pool = roam.find(s => s.pool)?.pool, pics = pool && DM.pools?.[pool];
      const roamPic = pics ? pics[hash(a + time) % pics.length] : null;
      panel.replaceChildren(
        el('div', {class: 'dmhead'}, el('h5', {text: wardName(a)}), el('span', {text: time === 'DAY' ? 'Daytime' : 'Night'}),
          sel === a ? el('button', {class: 'linkbtn', type: 'button', onclick: () => { sel = null; paint() }}, 'Clear') : null),
        ...events.map(s => el('article', {class: 'dmev'}, shot(s.bg, s.p),
          el('div', {class: 'dmbody'},
            el('span', {class: 'dmkind', text: s.kind === 'Bond' ? 'Bond event' : (s.kind || 'Special') + ' event'}),
            s.t ? rich('b', s.t) : null, s.s ? rich('p', s.s) : null,
            (s.bond || s.date) ? el('small', {text: [s.bond ? 'Bond Lv ' + s.bond : '', s.date ? 'Date Lv ' + s.date : ''].filter(Boolean).join(' · ')}) : null,
            s.scene ? el('div', {class: 'actrow'},
              el('button', {class: 'btn small', type: 'button', onclick: () => story()?.play([s.scene], plain(s.t || s.s || s.scene))}, icon('play'), 'Play'),
              el('button', {class: 'btn small', type: 'button', onclick: () => story()?.read([s.scene], plain(s.t || s.s || s.scene))}, icon('doc'), 'Read')) : null))),
        roam.length ? el('article', {class: 'dmev roam'}, shot(roamPic, roam[0].p),
          el('div', {class: 'dmbody'}, el('span', {class: 'dmkind', text: 'Wandering about · ' + roam.length + (roam.length === 1 ? ' thing' : ' things') + ' they might be doing'}),
            el('ul', {}, ...roam.map(s => rich('li', s.s))))) : null);
    };
    const draw = () => {
      base.src = 'ui/datemap/map_' + (time === 'DAY' ? 'day' : 'night') + '.webp';
      board.dataset.time = time.toLowerCase();
      fx?.time(time.toLowerCase());
      for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.time === time));
      const list = now(), wards = wardsNow();
      if (sel && !wards.includes(sel)) sel = null;
      hov = null;
      // each ward's marker: its name, how many roaming things they might be doing there (yellow, the game's
      // person mark) and, apart from those, how many story events (bond / special) are placed there (red)
      labels.replaceChildren(...wards.map(a => {
        const [x, y] = nodeOf(a), here = list.filter(s => s.a === a), n = here.filter(s => !s.story).length, ev = here.filter(s => s.story).length;
        return el('button', {class: 'dmlabel' + (ev ? ' event' : ''), type: 'button', 'data-ward': a, style: `left:${pct(x)};top:${pct(y)}`, 'aria-pressed': 'false',
          onpointerenter: () => { if (!drag?.moved) setHover(a) }, onclick: e => { e.stopPropagation(); if (board.dataset.dragged) { delete board.dataset.dragged; return } sel = sel === a ? null : a; paint() }},
          el('span', {text: wardName(a)}),
          n ? el('b', {class: 'dmcount', title: n + (n === 1 ? ' thing' : ' things') + ' they might be doing here'}, el('i', {class: 'dmperson'}), String(n)) : null,
          ev ? el('b', {class: 'dmstory', title: ev + (ev === 1 ? ' story event' : ' story events') + ' here (bond / special)'}, String(ev)) : null);
      }));
      paint();
    };
    seg.append(...[['DAY', 'Day'], ['NIGHT', 'Night']].filter(([k]) => spots.some(s => !s.time || s.time === k))
      .map(([k, label]) => el('button', {type: 'button', 'data-time': k, onclick: e => { e.stopPropagation(); time = k; draw() }}, label)));
    draw();
    return el('div', {class: 'dmap'},
      el('p', {class: 'pnote dmnote', text: 'Free Time: the wards they turn up in, as the game\'s map shows them.'}),
      el('div', {class: 'dmgrid'}, board, panel));
  }
  function datesPanel(d, who) {
    const out = [];
    const story = () => window.AstraeStory;       // ui/story.js loads after this file
    if (d.story?.length) out.push(el('table', {class: 'pdates'},
      el('thead', {}, el('tr', {}, ...['#', 'Event', 'Where', 'When', 'Needs', ''].map(t => el('th', {text: t})))),
      el('tbody', {}, ...d.story.map((e, i) => el('tr', {},
        el('td', {class: 'num', text: String(i + 1)}),
        el('td', {}, e.t ? rich('b', e.t) : null, e.s ? rich('div', e.s, 'dstat') : null, el('small', {text: e.kind === 'Bond' ? 'Bond event' : e.kind + ' event'})),
        el('td', {}, e.p ? rich('div', e.p) : null, e.area ? rich('small', e.area) : null),
        el('td', {text: TIME[e.time] || 'Any'}),
        el('td', {text: [e.bond ? 'Bond Lv ' + e.bond : '', e.date ? 'Date Lv ' + e.date : ''].filter(Boolean).join(' · ') || '—'}),
        el('td', {class: 'acts'}, e.scene ? el('div', {class: 'actrow'},
          el('button', {class: 'btn small', type: 'button', onclick: () => story()?.play([e.scene], plain(e.t || e.s || e.scene))}, icon('play'), 'Play'),
          el('button', {class: 'btn small', type: 'button', onclick: () => story()?.read([e.scene], plain(e.t || e.s || e.scene))}, icon('doc'), 'Read')) : null))))));
    const map = dateMap(d, who);
    if (map) out.push(map);
    else if (d.roam) out.push(el('div', {class: 'proam'},
      el('p', {class: 'pnote', text: 'Outside these events they wander the date map: they can turn up in any of these areas, doing one of the things below.'}),
      d.roam.areas ? el('p', {class: 'ptags'}, ...d.roam.areas.map(a => rich('span', a, 'tag'))) : null,
      el('div', {class: 'proamcols'}, ...[['Day', d.roam.day], ['Night', d.roam.night]].filter(([, l]) => l?.length).map(([t, l]) => el('div', {}, el('h5', {text: t}), el('ul', {}, ...l.map(x => rich('li', x))))))));
    return out;
  }
  let profileShown = '';
  function renderProfile(force) {
    const root = $('profile'), id = state.character, p = id && GT.chars[id];
    const signature = (p ? id : '') + '|' + lang;
    if (!force && signature === profileShown) return;
    profileShown = signature; root.replaceChildren(); root.hidden = !p;
    if (!p) return;
    const cast = CAST.find(c => c.id === id), costume = (p.costumes || []).find(c => c.default) || (p.costumes || [])[0];
    const picture = cast ? href(cast.img) : costume && thumbOf(costume.icon || costume.sti);
    const names = four(p.names), title = names ? pick(names) : (costume?.names?.full ? pick(costume.names.full) : who(id));
    const others = names ? [0, 1, 2, 3].filter(i => i !== lang && names[i] && names[i] !== title).map(i => names[i]) : [];
    const typeChip = (kind, value) => {
      if (!value || value === 'NONE') return null;
      const id = GT.types?.[kind]?.[value], pic = id && iconOf(id), label = typeName(kind, value);
      const body = [pic ? el('img', {src: href(pic), alt: kind === 'rarity' ? label : ''}) : null, kind === 'rarity' && pic ? null : el('span', {text: label})];
      if (kind === 'rarity') return el('span', {class: 'ptype rarity', title: 'Rarity: ' + label}, ...body);
      return el('button', {class: 'ptype ' + kind, type: 'button', title: 'What ' + (kind === 'role' ? 'roles' : 'types') + ' mean',
        onclick: () => typeRoleDialog(p, kind === 'role' ? 'role' : 'type')}, ...body);
    };
    const types = [typeChip('rarity', p.rarity), typeChip('role', p.role), typeChip('element', p.element)].filter(Boolean);
    const tags = [p.type && p.type !== 'Playable' ? p.type : '', p.release ? 'Released ' + p.release.slice(0, 10) : ''].filter(v => v && v !== 'NONE');
    const head = el('div', {class: 'phead'},
      el('span', {class: 'ppic'}, picture ? el('img', {src: href(picture), alt: ''}) : icon('user')),
      el('div', {class: 'ptitle'},
        p.signature && iconOf(p.signature) ? el('span', {class: 'psign', role: 'img', 'aria-label': 'Signature', style: `--sign:url("${new URL(href(iconOf(p.signature)), location.href).href}")` + (p.keycolor ? `;--key:${p.keycolor}` : '')}) : null,
        p.signature ? null : el('p', {class: 'crumb', text: (p.playable ? 'Playable character' : 'Character') + ' · ' + id}),
        el('h2', {text: title, lang: names ? LANG_TAGS[lang] : null}),
        others.length || p.signature ? el('p', {class: 'palt', text: [...others, p.signature ? id : ''].filter(Boolean).join(' · ')}) : null,
        types.length || tags.length ? el('p', {class: 'ptags'}, ...types, ...tags.map(t => el('span', {class: 'tag', text: t}))) : null));
    const body = el('div', {class: 'pbody'});
    const facts = el('dl', {class: 'pfacts'});
    const fact = (label, value) => { if (value) facts.append(el('div', {}, el('dt', {text: pick(label)}), rich('dd', value))) };
    for (const [label, value] of p.facts || []) if (label !== 'Name (English)') fact(label, value);
    const long = [];
    for (const [label, value] of p.info || []) {   // likes and dislikes are short; the bio gets its own block
      if ((Array.isArray(value) ? value[2] || pick(value) : value).length > 80) long.push([label, value]); else fact(label, value);   // by English length
    }
    if (p.artifact) fact('Signature artifact', p.artifact);
    if (p.giftItems?.length) facts.append(el('div', {class: 'pgifts'}, el('dt', {text: 'Favourite gifts'}), el('dd', {}, ...p.giftItems.map(id => matChip('I' + id)))));
    else if (p.gifts?.length) fact('Favourite gifts', p.gifts.map(pick).join(', '));
    if (facts.children.length) body.append(facts);
    for (const [label, value] of long) body.append(el('section', {class: 'pbio'}, rich('h3', label), rich('p', value)));
    if (p.speaker?.length && !p.facts?.length) body.append(el('section', {class: 'pbio'}, el('h3', {text: 'In the story'}),
      el('p', {}, ...p.speaker.map(([n, nick]) => el('span', {class: 'tag'}, pick(n) + (nick ? ' · ' + pick(nick) : ''))))));
    if (p.costumes?.length) {
      const row = el('div', {class: 'costumes'});
      for (const c of p.costumes) {
        const pic = thumbOf(c.icon || c.sti), label = c.names.costume ? pick(c.names.costume) : c.names.full ? pick(c.names.full) : c.code;
        const file = [c.sti, c.icon].find(id => id && BYID.has(id)), studio = !file && c.studio;   // else the costume in the studio
        row.append(el('button', {class: 'costume', disabled: !file && !studio, title: c.code + (c.default ? ' · default' : '') + (studio ? ' · open in the studio' : ''),
          onclick: () => file ? openAsset(file) : studio ? location.href = 'viewer/index.html#' + studio : null},
          el('span', {class: 'cpic'}, pic ? el('img', {src: href(pic), alt: '', loading: 'lazy'}) : icon('user')),
          el('span', {class: 'cname', text: label}), el('span', {class: 'cmeta', text: [c.rarity, c.default ? 'Default' : ''].filter(v => v && v !== 'NONE').join(' · ')})));
      }
      body.append(block('Costumes', p.costumes.length, true, row));
    }
    if (p.stats && !Array.isArray(p.stats) && Object.keys(p.stats).length) body.append(withGlossary(block('Stats', null, true, statsPanel(p)), 'attack'));
    if (p.skills?.length && p.skills[0].skills) body.append(withGlossary(block('Skills', p.skills.length, true, skillsPanel(p.skills, p)), 'uspoints'));
    if (p.upgrade) body.append(block('Upgrade materials', null, false, ...upgradePanel(p)));
    if (p.kleis?.sets?.length) body.append(withGlossary(block('Kleis', p.kleis.sets.length, false, kleisPanel(p.kleis)), 'kleis'));
    if (p.potentials?.length && typeof p.potentials[0] === 'object' && !Array.isArray(p.potentials[0])) body.append(withGlossary(block('Magic nodes', p.potentials.length, false, ...nodesPanel(p)), 'magicnode'));
    if (p.appears?.length) body.append(block('Story battles', p.appears.length, false, el('ul', {class: 'plist'}, ...p.appears.map(l => rich('li', l)))));
    if (p.dates && !Array.isArray(p.dates)) body.append(block('Date map', (p.dates.story?.length || 0) + (p.dates.roam ? 1 : 0), false, ...datesPanel(p.dates, title)));
    if (p.lines?.length || p.voices?.length) {
      const item = line => {
        if (line.voice) return voiceItem(line);
        const a = line.v && BYID.get(line.v), parts = Array.isArray(line.t?.[0]) ? line.t : [line.t];
        return el('li', {}, a ? playButton(a) : el('span', {class: 'nov', title: 'No voice clip in this capture'}),
          el('div', {}, ...parts.map(t => rich('p', t)),
            el('small', {}, [line.s, TIME[line.time]].filter(Boolean).join(' · '), parts.length > 1 && a ? ' · one clip for ' + parts.length + ' bubbles' : '',
              a ? ' · ' : '', a ? el('button', {class: 'linkbtn', text: a.name, onclick: () => openAsset(a.id)}) : null)));
      };
      // the table repeats a line once per costume (same clip, text and situation): each is shown once
      const seen = new Set(), lines = (p.lines || []).filter(l => { const k = [l.v, l.s, l.time, JSON.stringify(l.t)].join('|'); return !seen.has(k) && seen.add(k) });
      // clips with no text (battle, gifts, the other lobbies): one row per event, every variant playable; battle in fight order
      const costumeName = code => { const c = (p.costumes || []).find(c => c.code === id + '_' + code); return c?.names?.costume ? pick(c.names.costume) : '' };
      const several = new Set((p.voices || []).map(v => v.cos)).size > 1;
      // One row per event. An event with several versions (the game picks one at random each time) lists them as
      // numbered buttons on the right: pressing one plays it, and the row's play button and file link follow it.
      const voiceItem = v => {
        const clips = v.v.map(i => BYID.get(i)).filter(Boolean);
        let main = playButton(clips[0]);
        const file = el('button', {class: 'linkbtn', type: 'button', text: clips[0].name, onclick: () => openAsset(file.dataset.id)});
        file.dataset.id = clips[0].id;
        const vers = clips.length > 1 ? el('div', {class: 'pvvers', role: 'group', 'aria-label': clips.length + ' versions'},
          ...clips.map((a, k) => el('button', {type: 'button', title: 'Version ' + (k + 1) + ' of ' + clips.length, 'aria-pressed': String(!k), onclick: e => {
            for (const b of vers.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
            const next = playButton(a); main.replaceWith(next); main = next;
            file.textContent = a.name; file.dataset.id = a.id;
            if (playing !== a || $('audio').paused) toggleAudio(a);
          }}, String(k + 1)))) : null;
        return el('li', {class: 'pvoice'}, main,
          el('div', {}, ...(v.t ? v.t.map(t => rich('p', t)) : [el('p', {class: 'pvlabel', text: voiceLabel(v.e)})]),     // captioned clips read like lines
            el('small', {}, v.t ? voiceLabel(v.e) + ' · ' : '', clips.length > 1 ? clips.length + ' versions · ' : '', several && costumeName(v.cos) ? costumeName(v.cos) + ' · ' : '', file)),
          vers);
      };
      const voices = (p.voices || []).filter(v => v.v.some(i => BYID.get(i))).map(v => ({...v, voice: true, s: v.e}));
      voices.sort((x, y) => (voiceGroup(x) === 'battle' && voiceGroup(y) === 'battle') ? battleRank(x.e) - battleRank(y.e) || (x.cos > y.cos) - (x.cos < y.cos) : 0);
      lines.push(...voices);
      // grouped by where the game plays them, each group in the game's own order; chips show one group or all
      const groups = LINE_GROUPS.map(g => ({...g, lines: lines.filter(l => (l.voice ? voiceGroup(l) : lineGroup(l)) === g.key)})).filter(g => g.lines.length);
      const sections = groups.map(g => el('section', {class: 'plsec', 'data-g': g.key},
        el('h4', {class: 'plhead'}, g.label, el('span', {class: 'n', text: String(g.lines.length)})), el('ul', {class: 'plines'}, ...g.lines.map(item))));
      const show = key => {
        for (const c of chips.children) c.setAttribute('aria-pressed', String(c.dataset.g === key));
        for (const s of sections) s.hidden = key !== 'all' && s.dataset.g !== key;
      };
      const chip = (key, label, n) => el('button', {type: 'button', class: 'chip', 'data-g': key, 'aria-pressed': String(key === 'all'), onclick: () => show(key)}, label, el('span', {class: 'n', text: String(n)}));
      const chips = el('div', {class: 'plchips'}, ...(groups.length > 1 ? [chip('all', 'All', lines.length), ...groups.map(g => chip(g.key, g.label, g.lines.length))] : []));
      body.append(block('Lines', lines.length, false, chips, ...sections));
    }
    const toggle = el('button', {class: 'btn ghost small pcollapse', 'aria-expanded': String(store.get('profile-open', '1') === '1'), onclick: () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true'; toggle.setAttribute('aria-expanded', String(open)); toggle.textContent = open ? 'Hide profile' : 'Show profile'; body.hidden = !open; store.set('profile-open', open ? '1' : '0') }});
    toggle.textContent = toggle.getAttribute('aria-expanded') === 'true' ? 'Hide profile' : 'Show profile';
    body.hidden = toggle.getAttribute('aria-expanded') !== 'true';
    head.append(toggle);
    root.append(head, body);
  }

  /* ---------- Story (ui/story.js) ---------- */
  // The story library and player live in ui/story.js; they borrow these helpers.
  const languageHooks = [];
  // GT.extra: pictures the hosted build ships without a Library entry (gear art, story pop-ups).
  window.AstraeLibrary = {el, icon, pick, richHTML, href, who, toast, playButton, openAsset, seekMedia, LANG_TAGS, asset: id => BYID.get(id) || GT.extra?.[id], lang: () => lang,
    showCharacter: id => set({character: id, q: '', category: '', type: ''}),
    onLanguage: fn => languageHooks.push(fn)};

  /* ---------- Cast strip ---------- */
  // Two groups: the playable cast (the game's IsPlayable characters that are released with a costume; pre-release
  // entries and the test NPCs flagged playable are left out) and everyone else (story characters and NPCs).
  const isPlayable = id => { const g = GT.chars[id]; return !!(g?.playable && g.costumes?.length && !/^2029/.test(g.release || '')) };
  let castGroup = null;
  function renderCast() {
    const root = $('cast');
    if (!CAST.length) { root.closest('.cast').hidden = true; return }
    const groups = {playable: CAST.filter(c => isPlayable(c.id)), others: CAST.filter(c => !isPlayable(c.id))};
    let group = '';
    const tabs = {};
    for (const [key, label] of [['playable', 'Playable'], ['others', 'Others & NPCs']]) {
      if (!groups[key].length) continue;
      tabs[key] = el('button', {'aria-pressed': 'false', onclick: () => show(key, true)}, label, el('span', {class: 'n', text: count(groups[key].length)}));
      $('cast-tabs').append(tabs[key]);
    }
    const sync = () => { $('cast-prev').hidden = root.scrollLeft < 8; $('cast-next').hidden = root.scrollLeft + root.clientWidth > root.scrollWidth - 8 };
    function show(key, chosen = false) {
      if (!groups[key]?.length || key === group) return;
      group = key; if (chosen) store.set('castgroup', key);
      for (const [k, b] of Object.entries(tabs)) b.setAttribute('aria-pressed', String(k === key));
      root.replaceChildren(el('button', {class: 'face everyone', 'aria-pressed': String(!state.character), title: 'Show every character', onclick: () => set({character: ''})}, el('span', {class: 'pic'}, icon('star')), el('span', {text: 'Everyone'})));
      for (const c of groups[key]) {
        const img = el('img', {src: href(c.img), alt: '', loading: 'lazy', decoding: 'async', class: c.img.startsWith('viewer/thumbs/') ? 'tall' : ''});
        root.append(el('button', {class: 'face', 'data-id': c.id, 'aria-pressed': String(state.character === c.id), title: (c.name ? c.name + ' · ' : '') + c.id + (c.n ? ' · ' + count(c.n) + ' extracted files' : ''), onclick: () => set({character: state.character === c.id ? '' : c.id})}, el('span', {class: 'pic'}, img), el('span', {class: 'label', text: who(c.id)})));
      }
      root.scrollLeft = 0; sync();
    }
    // a character picked elsewhere (a link, a profile) brings its group up
    castGroup = id => { if (CAST.some(c => c.id === id)) show(isPlayable(id) ? 'playable' : 'others') };
    show(store.get('castgroup', 'playable') === 'others' || !groups.playable.length ? 'others' : 'playable');
    root.addEventListener('scroll', sync, {passive: true}); new ResizeObserver(sync).observe(root); sync();
    $('cast-prev').onclick = () => root.scrollBy({left: -root.clientWidth * .8}); $('cast-next').onclick = () => root.scrollBy({left: root.clientWidth * .8});
  }

  /* ---------- Address bar state ---------- */
  function writeHash() {
    const params = new URLSearchParams();
    for (const key of ['q', 'category', 'character', 'type', 'sort', 'dir', 'view']) if (state[key]) params.set(key, state[key]);
    if (state.status !== 'exported') params.set('status', state.status || 'all');
    if (openIndex >= 0 && filtered[openIndex]) params.set('asset', filtered[openIndex].id);
    const text = params.toString();
    history.replaceState(null, '', text ? '#' + text : location.pathname + location.search);
  }
  function readHash() {
    const params = new URLSearchParams(location.hash.slice(1));
    for (const key of ['q', 'category', 'character', 'type', 'sort', 'dir', 'view']) state[key] = params.get(key) || '';
    state.status = params.has('status') ? (params.get('status') === 'all' ? '' : params.get('status')) : 'exported';
    return params.get('asset');
  }

  /* ---------- Events ---------- */
  $('search').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(() => set({q: $('search').value}), 140) });
  $('sort').addEventListener('change', () => set({sort: $('sort').value, dir: ''}));
  $('sort-dir').onclick = () => set({dir: sortDir() === 'asc' ? 'desc' : 'asc'}, {keepScroll: true});
  $('view-grid').onclick = () => set({view: 'grid'}, {keepScroll: true}); $('view-list').onclick = () => set({view: 'list'}, {keepScroll: true});
  document.addEventListener('keydown', event => {
    if (event.key === '/' && !/INPUT|TEXTAREA|SELECT/.test(event.target.tagName) && !$('detail').open) { event.preventDefault(); $('search').focus(); $('search').select() }
    if (event.key === 'Escape' && event.target === $('search') && $('search').value) { $('search').value = ''; set({q: ''}) }
  });
  $('csv').onclick = () => {
    const cols = ['name', 'game_name', 'category', 'subcategory', 'type', 'character', 'character_name', 'revision', 'status', 'width', 'height', 'duration', 'unity_path', 'source', 'path_id', 'files', 'raw_folder', 'error'];
    const quote = v => { let s = Array.isArray(v) ? v.join(' | ') : String(v ?? ''); if (/^[=+@-]/.test(s)) s = "'" + s; return '"' + s.replaceAll('"', '""') + '"' };
    const csv = '﻿' + cols.join(',') + '\r\n' + filtered.map(a => cols.map(c => quote(c === 'character_name' ? NAMES[a.character] : c === 'game_name' ? gameLabel(a) : a[c])).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
    el('a', {href: url, download: 'astrae-catalog-filtered.csv'}).click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Exported ' + count(filtered.length) + ' rows');
  };
  const activeTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const showTheme = () => $('theme-icon').setAttribute('href', activeTheme() === 'dark' ? '#i-sun' : '#i-moon');
  $('theme-button').onclick = () => { const next = activeTheme() === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; store.set('theme', next); showTheme() };
  showTheme();
  $('lang').value = String(lang);
  $('lang').onchange = () => {
    lang = Number($('lang').value); store.set('lang', String(lang));
    apply({keepScroll: true}); renderProfile(true);
    if ($('detail').open && openIndex >= 0) renderGameText(filtered[openIndex]);
    languageHooks.forEach(fn => fn());
  };

  $('facts').textContent = count(summary.status.exported || 0) + ' files from ' + count(summary.bundles) + ' game bundles' + (summary.status.failed ? ', ' + count(summary.status.failed) + ' could not be exported.' : '.');
  renderCast();
  const wanted = readHash();
  apply({keepScroll: true});
  if (wanted) { const i = filtered.findIndex(a => a.id === wanted); if (i >= 0) { while (shown <= i) renderMore(); openDetail(i) } }
  window.addEventListener('hashchange', () => { readHash(); apply() });
})();
