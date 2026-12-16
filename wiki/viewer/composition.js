// Astrae Character Studio: interface logic.
// Rendering lives in spine-viewer.js (2D) and three-composition.js (3D);
// both expose the same small API used here.
import {createSpineViewer} from './spine-viewer.js?v=20';
import {loadVoices, linesFor, createVoicePlayer} from './voices.js?v=1';

const $ = id => document.getElementById(id);
const stage = $('stage');
const store = {
  get(key, fallback = null) { try { return localStorage.getItem('astrae-' + key) ?? fallback } catch { return fallback } },
  set(key, value) { try { localStorage.setItem('astrae-' + key, value) } catch {} }
};
const pathURL = p => p.split('/').map(encodeURIComponent).join('/');
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

let manifest, mode = 'spine', selected = null, spineView = null, threeView = null, threeModule;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches, speed = 1, token = 0, lastTime = performance.now();
let duration = 0, elapsed = 0, adding = false, tool = 'view', showSelection = false, kind = '', lastFailed = null;
let backgrounds = null, backdropImage = null;
let stages = null, stageScene = null;   // the game's 3D battle stages (viewer/stages.json), shown behind 3D models
let animOrder = [], skinOptions = [];   // what the dock's pickers (and the mouse wheel over them) step through
const undoStack = [];
const characterNames = new Map();   // ID → name, from character_database.json
// Costume names and short profiles from the game's tables (game_profiles.json, tools/build_game_text.py).
// Text is [Korean, Japanese, English, Traditional Chinese]; the language follows the Library's picker.
let profiles = {costumes: {}, chars: {}};
const gameLang = (() => { const v = Number(store.get('lang', 2)); return v >= 0 && v < 4 ? v : 2 })();
const LANG_TAGS = ['ko', 'ja', 'en', 'zh-Hant'];
const gpick = t => !t ? '' : typeof t === 'string' ? t : (t[gameLang] || t[2] || t.find(Boolean) || '');
const gplain = t => gpick(t).replace(/\[[^\]]*\]|\{@\w+\}/g, '').trim();
const costumeName = a => { const c = a && profiles.costumes[a.label]; return c ? gplain(c.costume || c.full) : '' };
const current =() => mode === 'spine' ? spineView : threeView;
const label = asset => asset?.name || asset?.label || 'Character';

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

/* ---------- Library ---------- */
function kindOf(asset) {
  if (asset.kind === 'model') return 'Rigged model';
  if (asset.label.endsWith('_STI')) return 'Standing portrait';
  if (asset.label.includes('_SUD')) return 'Character illustration';
  return 'Spine animation';
}
const thumbURL = asset => 'thumbs/' + asset.kind + '-' + encodeURIComponent(asset.id) + '.webp' + (asset.kind === 'model' ? '?v=2' : '');   // v2: cards redrawn with the toon shading
// Rendered thumbnails come first; the atlas sheet or a plain ID tile stand in when one is missing.
function thumb(asset, className = '') {
  const img = el('img', {alt: '', loading: 'lazy', decoding: 'async', class: className});
  img.onerror = () => {
    if (asset.thumbnail && !img.dataset.sheet) { img.dataset.sheet = '1'; img.classList.add('sheet'); img.src = pathURL(asset.thumbnail); }
    else img.replaceWith(el('span', {class: 'mono', text: asset.kind === 'model' ? '3D' : '2D'}));
  };
  img.src = thumbURL(asset);
  return img;
}
function assetsForMode() { return mode === 'spine' ? manifest.spine : manifest.models.filter(m => m.available) }
function updateKinds() {
  const all = assetsForMode(), counts = new Map();
  for (const a of all) counts.set(kindOf(a), (counts.get(kindOf(a)) || 0) + 1);
  if (kind && !counts.has(kind)) kind = '';
  $('kinds').replaceChildren();
  $('kinds').hidden = counts.size < 2;
  const names = {'Standing portrait': 'Standing portraits', 'Character illustration': 'Illustrations', 'Spine animation': 'Other animations'};
  const order = ['Standing portrait', 'Character illustration', 'Spine animation'];
  for (const [value, text, n] of [['', 'All', all.length], ...[...counts].sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([k, n]) => [k, names[k] || k, n])])
    $('kinds').append(el('button', {class: 'chip', 'aria-pressed': String(kind === value), onclick: () => { kind = value; updateKinds(); updateList() }}, text, el('span', {class: 'n', text: String(n)})));
}
function updateList() {
  if (!manifest) return;
  const words = $('search').value.toLowerCase().trim().split(/\s+/).filter(Boolean), engine = current();
  const list = assetsForMode().filter(a => (!kind || kindOf(a) === kind) && words.every(w => [a.label, a.character, a.name || '', kindOf(a)].join(' ').toLowerCase().includes(w)));
  const inScene = new Set((engine?.items || []).map(i => i.asset.id));
  $('count').textContent = list.length + (list.length === 1 ? ' set.' : ' sets.');
  const root = $('librarylist'), keepScroll = root.scrollTop;
  const focused = document.activeElement?.closest?.('#librarylist .card'), focusKey = focused?.dataset.key, focusPart = document.activeElement?.classList.contains('add') ? '.add' : '.pick';
  root.replaceChildren();
  if (!list.length) {
    root.append(el('div', {class: 'empty'}, 'Nothing matches “' + $('search').value.trim() + '”.', el('br'), el('button', {class: 'btn small', text: 'Clear search', onclick: () => { $('search').value = ''; kind = ''; updateKinds(); updateList(); $('search').focus() }})));
    return;
  }
  const groups = new Map();
  for (const a of list) { const key = a.character || ''; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(a) }
  const ordered = [...groups].sort((a, b) => !a[0] - !b[0]);
  for (const [character, assets] of ordered) {
    const heading = characterNames.get(character) || character || (mode === 'spine' ? 'Scenes and effects' : 'Other models');
    root.append(el('div', {class: 'grouplabel', title: character || null}, heading, el('span', {text: (characterNames.has(character) ? character + ' · ' : '') + assets.length})));
    const grid = el('div', {class: 'cardgrid'});
    for (const a of assets) {
      const isSelected = selected?.id === a.id && selected?.kind === a.kind, name = label(a);
      const detail = a.kind === 'spine' ? kindOf(a) : (a.animation_count ? a.animation_count + ' animations' : 'Rest pose');
      const brief = a.kind === 'spine' ? {'Standing portrait': 'Portrait', 'Character illustration': 'Illustration', 'Spine animation': 'Animation'}[detail] : (a.animation_count ? a.animation_count + ' clips' : 'Rest pose');
      const short = costumeName(a) || (character && a.label.startsWith(character + '_') ? a.label.slice(character.length + 1) : name);
      const pick = el('button', {class: 'pick', title: name + ' · ' + detail, 'aria-pressed': String(isSelected), onclick: () => loadAsset(a, {append: adding})},
        el('span', {class: 'art'}, thumb(a)),
        el('span', {class: 'cap'}, el('b', {text: short}), el('small', {text: brief})));
      const card = el('div', {class: 'card' + (inScene.has(a.id) ? ' in-scene' : '') + (isSelected ? ' selected' : ''), 'data-key': a.kind + '/' + a.id}, pick);
      if (inScene.has(a.id)) card.append(el('span', {class: 'badge', title: 'In the scene'}, icon('star')));
      card.append(el('button', {class: 'add', 'aria-label': 'Add ' + name + ' to the scene', title: 'Add to the scene', onclick: () => loadAsset(a, {append: true})}, icon('plus')));
      grid.append(card);
    }
    root.append(grid);
  }
  root.scrollTop = keepScroll;
  if (focusKey) root.querySelector('.card[data-key="' + CSS.escape(focusKey) + '"] ' + focusPart)?.focus({preventScroll: true});
}
function setAdding(value) {
  adding = value;
  $('adding').hidden = !value;
  document.body.classList.toggle('adding-character', value);
  document.querySelector('.addlayer')?.setAttribute('aria-pressed', String(value));
  if (value) { document.body.classList.remove('panels-hidden'); syncPanelsButton(); resizeViews() }
}

/* ---------- Status, toasts, undo ---------- */
function notice(text, quiet = false) {
  $('emptyscene').hidden = true; $('loading').hidden = false; $('loading').classList.remove('error'); $('loading').classList.toggle('quiet', quiet);
  $('loadingtext').textContent = text; $('retry').hidden = true;
}
function ready() { $('loading').hidden = true }
function fail(text, retry) {
  $('loading').hidden = false; $('loading').classList.add('error'); $('loading').classList.remove('quiet');
  $('loadingtext').textContent = text; $('retry').hidden = !retry; lastFailed = retry || null;
}
function toast(message, {actions = [], image = '', error = false, sticky = false, key = ''} = {}) {
  if (key) $('toasts').querySelector('[data-key="' + key + '"]')?.remove();
  const node = el('div', {class: 'toast' + (error ? ' error' : ''), 'data-key': key || null});
  if (image) node.append(el('img', {src: image, alt: ''}));
  node.append(el('span', {class: 'msg', text: message}));
  for (const action of actions) {
    if (action.href) node.append(el('a', {href: action.href, text: action.label, target: action.download ? null : '_blank', rel: 'noopener', download: action.download || null}));
    else node.append(el('button', {text: action.label, onclick: () => { node.remove(); action.run() }}));
  }
  node.append(el('button', {class: 'x', 'aria-label': 'Dismiss', text: '×', onclick: () => node.remove()}));
  $('toasts').append(node);
  while ($('toasts').children.length > 2) $('toasts').firstChild.remove();
  if (!sticky) setTimeout(() => node.remove(), error ? 9000 : 7000);
  return node;
}
function snapshot(item) {
  return {asset: item.asset, transform: {...item.transform}, animation: item.animation, skin: item.skin, loop: item.loop, time: item.time, index: current().items.indexOf(item), mode};
}
function applySnapshot(snap) {
  const engine = current();
  engine.transform(snap.transform);
  if (snap.animation !== engine.active.animation) engine.setAnimation(snap.animation, snap.loop); else engine.setLoop(snap.loop);
  if (snap.skin !== engine.active.skin) engine.setExpression(snap.skin);
  if (snap.time) engine.seek(snap.time);
  engine.moveTo(snap.index);
}
function pushUndo(text, run, extra = []) {
  undoStack.push(run); if (undoStack.length > 20) undoStack.shift();
  toast(text, {key: 'undo', actions: [...extra, {label: 'Undo', run: undo}]});
}
function outOfView() {
  const box = current()?.screenBounds(); if (!box) return false;
  return box.x < 0 || box.y < 0 || box.x + box.width > stage.clientWidth || box.y + box.height > stage.clientHeight;
}
async function undo() {
  const run = undoStack.pop();
  $('toasts').querySelector('[data-key="undo"]')?.remove();
  if (run) await run(); else toast('Nothing to undo.', {key: 'undo'});
}

/* ---------- Scene sync ---------- */
// voice lines (voices.js): an animation's linked line starts with it, and again each time it loops
const voice = createVoicePlayer(); voice.on = store.get('voice', '1') === '1';
let voiceData = {}, lastElapsed = 0;
const voiceKey = item => item.asset?.id + '/' + item.animation;
const voiceLines = item => mode === 'model' && item ? linesFor(voiceData, item.asset?.id, item.animation) : [];
function speak(item) { startCutin(item); const lines = voiceLines(item); if (lines.length) voice.play(voiceKey(item), lines); renderVoice() }
function renderVoice() {
  const item = current()?.active, lines = voiceLines(item), has = mode === 'model' && !!voiceData[item?.asset?.id];
  $('voice-dock').hidden = !has; $('voice-dock').setAttribute('aria-pressed', String(voice.on));
  $('voice-icon').setAttribute('href', voice.on ? '#i-voice' : '#i-voice-off');
  $('voice-line').hidden = !has || !voice.on || lines.length < 2;
  if (lines.length > 1) { const i = voice.last(voiceKey(item)); $('voice-line').textContent = (i == null ? 1 : i + 1) + '/' + lines.length }
}
function setVoice(on) {
  voice.on = on; store.set('voice', on ? '1' : '');
  toast(on ? 'Voice lines on' : 'Voice lines off', {key: 'voice'}); renderVoice();
}
loadVoices().then(d => { voiceData = d || {}; renderVoice() });

// The Dominion declaration: the battle's cut-in starts with the Dominion_Start voice line and fades out while the
// motion goes on. Here dominion.html?overlay plays it over the 3D view when that animation starts (with its line, see
// speak), loaded as soon as a magician with a Dominion is shown. Dominion_Start timelines are the ones with the type 2
// notification (tools/build_vfx.py notify). It follows pause and speed; with reduced flashes it holds on the title,
// then fades out.
let cutin = null, cutinFor = '', cutinFade = 0, cutinWant = false, noteT = null;
const cutinWin = () => { try { return cutin?.contentWindow } catch { return null } };
const hasDominion = fx => !!fx?.enabled && Object.values(fx.def.notify || {}).some(ns => ns.some(n => n[1] === 2));
const isDominionStart = item => { const fx = item?.fx, [tl] = fx ? fx.timeline(item.animation, 0) : []; return hasDominion(fx) && !!fx.def.notify?.[tl]?.some(n => n[1] === 2) };
function stopCutin() { clearTimeout(cutinFade); if (cutin?.classList.contains('on')) { cutin.classList.remove('on', 'out'); cutinWin()?.dominionStop?.() } }
function startCutin(item) { if (mode === 'model' && isDominionStart(item)) { stopCutin(); cutinWant = true } }      // played by dominionCue
function dominionCue(engine) {
  const item = mode === 'model' ? engine?.active : null;
  if (!hasDominion(item?.fx)) { cutinWant = false; noteT = null; stopCutin(); return }
  const cid = (item.asset?.id || '').slice(0, 7);
  if (cutinFor !== cid) {
    cutinFor = cid; stopCutin();
    if (!cutin) {
      cutin = Object.assign(document.createElement('iframe'), {className: 'cutin', title: 'Dominion cut-in', tabIndex: -1});
      cutin.setAttribute('aria-hidden', 'true'); stage.append(cutin);
    }
    cutin.src = 'dominion.html?embed&overlay&v=10&c=' + encodeURIComponent(cid);
  }
  if (!isDominionStart(item)) { cutinWant = false; noteT = null; stopCutin(); return }      // another animation
  const w = cutinWin(), t = item.time || 0;
  if (cutinWant && w?.dominionPlay) {
    cutinWant = false;
    w.dominionSound?.(voice.on); w.dominionRate?.(speed);
    if (playing && t < 1 && w.dominionPlay()) { clearTimeout(cutinFade); cutin.classList.remove('out'); cutin.classList.add('on') }
  } else if (!playing && noteT != null && Math.abs(t - noteT) > 1e-3) stopCutin();      // scrubbed
  // paused, it waits; at the animation's end it plays out, as the battle goes on
  const ended = !item.loop && item.duration && t >= item.duration - 1e-3;
  w?.dominionRate?.(playing || ended ? speed : 0);
  noteT = t;
}
addEventListener('message', e => {
  if (!cutin || e.source !== cutinWin() || !e.data?.dominion) return;
  if (e.data.dominion === 'end') stopCutin();
  else if (e.data.dominion === 'hold') { clearTimeout(cutinFade); cutinFade = setTimeout(() => { cutin.classList.add('out'); cutinFade = setTimeout(stopCutin, 200) }, 100) }
});
function setPlaying(value) {
  playing = value; if (!playing) voice.stop();
  $('play').setAttribute('aria-label', playing ? 'Pause all' : 'Play all'); $('play').title = playing ? 'Pause all (Space)' : 'Play all (Space)';
  $('play-icon').setAttribute('href', playing ? '#i-pause' : '#i-play');
}
function setTool(value) {
  tool = value; spineView?.setTool(value); threeView?.setTool(value);
  for (const name of ['view', 'move', 'rotate', 'scale']) $('tool-' + name).setAttribute('aria-pressed', String(tool === name));
  stage.classList.remove('tool-move', 'tool-rotate', 'tool-scale'); if (value !== 'view') stage.classList.add('tool-' + value);
  stageHint();
}
function stageHint() {
  // short, and in touch words on touch screens (no keys, pinch instead of scroll, tap instead of click)
  const touch = matchMedia('(pointer: coarse)').matches, camera = mode === 'spine' ? 'Drag to pan' : 'Drag to orbit';
  $('stagehint').textContent = tool === 'move' && mode === 'model' ? (touch ? 'Drag an arrow or the character to move' : 'Drag an arrow or the character to move · G: snap to ground')
    : tool === 'move' ? 'Drag to move' : tool === 'rotate' ? 'Drag sideways to turn' : tool === 'scale' ? 'Drag up or down to resize'
    : camera + (touch ? ' · Pinch to zoom · Tap a character' : ' · Scroll to zoom · Click a character');
  if (tool !== 'view') $('stagehint').hidden = false;
  $('help-drag').textContent = mode === 'spine' ? 'Pan the camera' : 'Orbit the camera';
}
function selectInView(item) {
  showSelection = !!item;
  if (!item) setTool('view');
  syncScene();
}
function prettyNames(names) {
  // Hide the prefix every clip shares (for example "CH10001_01_"); the full name stays in the tooltip.
  if (names.length < 2) return names.map(n => [n, n]);
  let prefix = names[0];
  for (const n of names) while (!n.startsWith(prefix)) prefix = prefix.slice(0, -1);
  prefix = prefix.slice(0, prefix.lastIndexOf('_') + 1);
  return names.map(n => [n, n.slice(prefix.length) || n]);
}
function renderAnimations() {
  const item = current()?.active, list = $('animlist'), filter = $('anim-filter').value.toLowerCase().trim(), keepScroll = list.scrollTop;
  list.replaceChildren(); animOrder = [];
  const animations = item?.animations || [];
  $('anim-count').textContent = animations.length ? String(animations.length) : '';
  $('anim-filter-box').hidden = animations.length < 9;
  if (!item) { $('animname-text').textContent = 'No animation'; return }
  const row = (name, text, seconds, extra = '') => {
    const active = item.animation === name;
    const button = el('button', {class: 'anim' + extra, role: 'option', 'aria-selected': String(active), title: name || text, onclick: () => chooseAnimation(name)}, el('span', {text}));
    if (seconds) button.append(el('span', {class: 'dur', text: seconds.toFixed(1) + ' s'}));
    return button;
  };
  if (!filter) list.append(row('', mode === 'spine' ? 'Setup pose' : 'Rest pose', 0, ' rest'));
  const pretty = prettyNames(animations.map(a => a.name));
  const order = animations.map((a, i) => i).sort((a, b) => pretty[a][1].localeCompare(pretty[b][1], 'en', {numeric: true}));
  animOrder = ['', ...order.map(i => animations[i].name)];
  let shown = 0;
  for (const i of order) { const a = animations[i]; if (!filter || a.name.toLowerCase().includes(filter)) { list.append(row(a.name, pretty[i][1], a.duration)); shown++ } }
  if (!shown && filter) list.append(el('p', {class: 'hint', text: 'No animation matches that filter.'}));
  const now = animations.findIndex(a => a.name === item.animation);
  $('animname-text').textContent = now >= 0 ? pretty[now][1] : (mode === 'spine' ? 'Setup pose' : 'Rest pose');
  $('animname').title = (now >= 0 ? animations[now].name : 'No animation') + ' · click for the list, scroll to step (' + (animOrder.indexOf(item.animation) + 1) + ' of ' + animOrder.length + ')';
  list.scrollTop = keepScroll;
}
function renderSkins() {
  const item = current()?.active, root = $('skinlist'); root.replaceChildren();
  const names = item?.expressions || [], usable = mode === 'spine' ? names.length > 1 : names.length > 0;
  $('skinname').hidden = !usable; skinOptions = [];
  if (!usable) { closeDockPops('skin-pop'); return }
  const title = mode === 'spine' ? 'Skin' : 'Expression';
  $('skin-title').textContent = title;
  const options = mode === 'spine' ? names.map(n => [n, n]) : [['', item.faces ? 'From the animation' : 'Default'], ...names.map(n => [n, n])];
  skinOptions = options.map(o => o[0]);
  const now = options.find(o => o[0] === item.skin);
  $('skinname-text').textContent = title + ': ' + (now ? now[1] : item.faces ? 'From the animation' : 'Default');
  $('skinname').title = title + ' · click for the list, scroll to step';
  for (const [value, text] of options)
    root.append(el('button', {class: 'chip', 'aria-pressed': String(item.skin === value), text, onclick: () => { current()?.setExpression(value); renderSkins() }}));
}
function renderLayers() {
  const engine = current(), root = $('layers'); root.replaceChildren();
  for (const item of engine?.items || []) {
    const active = item.id === engine.active?.id;
    root.append(el('button', {class: 'layer', 'aria-pressed': String(active), title: label(item.asset), onclick: () => { engine.select(item.id); showSelection = true; syncScene() }}, thumb(item.asset), el('span', {text: label(item.asset)})));
  }
  root.append(el('button', {class: 'layer addlayer', 'aria-pressed': String(adding), title: 'Add another character to the scene', onclick: () => { setAdding(!adding); if (adding) $('search').focus({preventScroll: true}) }}, icon('plus'), el('span', {text: 'Add'})));
}
function syncTransform() {
  const t = current()?.active?.transform;
  for (const [id, key, mult] of [['layer-x', 'x', 100], ['layer-y', 'y', 100], ['layer-z', 'z', 100], ['layer-size', 'scale', 100], ['layer-turn', 'rotation', 1]]) {
    $(id).disabled = !t; if (t && document.activeElement !== $(id)) $(id).value = String(Math.round(t[key] * mult));
  }
  if (mode === 'model' && threeView?.snap) $('layer-y').disabled = true;
}
function renderProfile(asset) {
  // The full profile (stats, skills, lines, dates) lives in the Library; the Studio only links to it.
  const has = !!(asset && asset.character && (profiles.chars[asset.character] || characterNames.has(asset.character)));
  for (const id of ['profile-link', 'info-profile']) { const a = $(id); if (!a) continue; a.hidden = !has; if (has) a.href = '../index.html#character=' + encodeURIComponent(asset.character) }
}
function renderInfo(item) {
  const a = item?.asset, facts = $('info-facts'); facts.replaceChildren();
  if (!a) return;
  $('info-title').textContent = label(a);
  const rows = [
    ['Character', (characterNames.get(a.character) ? characterNames.get(a.character) + ' · ' : '') + (a.character || '—')],
    ['Set', a.label], ['Type', kindOf(a)], ['Costume', costumeName(a)],
    ['Animations', String(item.animations?.length || 0)],
    [mode === 'spine' ? 'Skins' : 'Expressions', String(item.expressions?.length || 0)],
    ['Model parts', item.parts?.length ? String(item.parts.length) : ''],
  ];
  for (const [k, v] of rows) if (v) facts.append(el('div', {}, el('dt', {text: k}), el('dd', {text: v})));
  facts.append(el('a', {class: 'btn small', id: 'info-profile', title: 'Open this character’s profile in the Library'}, icon('user'), 'View profile'));
}
function syncScene() {
  const engine = current(), item = engine?.active, count = engine?.items.length || 0;
  selected = item?.asset || null; duration = item?.duration || 0; elapsed = item?.time || 0;
  $('emptyscene').hidden = count > 0;
  if (!item) showSelection = false;
  for (const id of ['play', 'restart', 'animname', 'loop', 'info-button']) $(id).disabled = !item;
  if (!item) closeDockPops();
  $('scrub').disabled = !duration; $('scrub').max = duration || 1; $('scrub').value = elapsed;
  if (item) $('loop').setAttribute('aria-pressed', String(item.loop));
  $('seltools').hidden = !showSelection; if (!showSelection) closeDockPops('adjust-pop');
  $('layer-forward').disabled = $('layer-backward').disabled = !item || (mode === 'spine' && count < 2);
  $('depth-control').hidden = mode !== 'model';
  // 3D: the placement reads as X / Y / Z (Y up); snapping to the ground holds Y
  const three = mode === 'model';
  $('label-x').textContent = three ? 'X %' : 'Horizontal %'; $('label-y').textContent = three ? 'Y (up) %' : 'Vertical %'; $('label-z').textContent = three ? 'Z %' : 'Depth %';
  $('snap-ground').hidden = !three;
  $('effects-toggle').hidden = $('effects-dock').hidden = !(three && item?.fx);
  $('gamecam-dock').hidden = !(three && threeView?.hasGameCamera(item)); $('gamecam-dock').setAttribute('aria-pressed', String(!!threeView?.gameCamera));
  renderVoice();
  $('effects').checked = !!threeView?.effects; $('effects-dock').setAttribute('aria-pressed', String(!!threeView?.effects)); $('snap-ground').setAttribute('aria-pressed', String(!!threeView?.snap));
  $('appearance3d').hidden = mode !== 'model' || !item;
  renderInfo(item); renderProfile(item ? selected : null);
  $('selname').textContent = item ? label(selected) : '';
  renderAnimations(); renderSkins(); renderLayers();
  $('modelparts').replaceChildren();
  for (const part of item?.parts || []) {
    const box = el('input', {type: 'checkbox'}); box.checked = part.visible; box.onchange = () => current()?.setPart(part.id, box.checked);
    $('modelparts').append(el('label', {class: 'check'}, box, part.name));
  }
  $('parts-details').hidden = !(item?.parts || []).length;
  $('sources').replaceChildren();
  if (selected) for (const file of selected.source_files || (selected.model ? [selected.model] : [])) $('sources').append(el('a', {href: selected.kind === 'spine' ? '../' + pathURL(file) : pathURL(file), target: '_blank', rel: 'noopener', text: file.split('/').pop()}));
  $('group-sources').hidden = !$('sources').children.length;
  syncTransform(); updateList(); setPlaying(playing);
  if (selected) history.replaceState(null, '', '#' + selected.kind + '/' + selected.id);
}

/* ---------- Loading ---------- */
async function ensureEngine(loadToken) {
  if (mode === 'spine') {
    if (!spineView) { spineView = createSpineViewer($('canvas2d')); spineView.onTransform = syncTransform; spineView.onSelect = selectInView }
  } else {
    threeModule ||= import('./three-composition.js?v=71');
    const module = await threeModule; if (loadToken !== token) return false;
    if (!threeView) {
      threeView = await module.createThreeViewer($('canvas3d')); threeView.onTransform = syncTransform; threeView.onSelect = selectInView;
      if (store.get('snap', '1') === '1') threeView.setSnap(true);
      threeView.setEffects(store.get('effects', '1') === '1'); threeView.onEffects = () => syncScene();
      threeView.setGameCamera(store.get('gamecam', '1') === '1');
      if (stageScene) threeView.setStage(stageScene).catch(error => toast('The stage could not be loaded. ' + error.message, {error: true, key: 'stage'}));
    }
  }
  return true;
}
// start the 3D view for a stage alone (no character in the scene yet)
async function showStage() {
  notice('Loading the stage…', true);
  try { await ensureEngine(token); threeView?.resize?.() } finally { ready(); syncScene() }
}
async function loadAsset(asset, {append = false, restore = null, quietUndo = false} = {}) {
  const loadToken = ++token, engineBefore = current(), first = !engineBefore?.items.length;
  append = append || first;
  const replaced = !append && engineBefore?.active ? snapshot(engineBefore.active) : null;
  notice((append && !first ? 'Adding ' : 'Loading ') + label(asset) + '…', !first);
  try {
    if (!await ensureEngine(loadToken)) return;
    const item = await current().load(asset, loadToken, () => token, append);
    if (loadToken !== token || !item) return;
    if (mode === 'model') { threeView.setShading($('shading-toon').getAttribute('aria-pressed') === 'true' ? 'toon' : 'base'); threeView.setOutlines($('outlines').checked) }
    current().setTool(tool); setAdding(false);
    if (restore) applySnapshot(restore); else if (append && !first) current().faceCamera();
    if (first) fitActive(true); else showSelection = true;
    $('anim-filter').value = '';
    syncScene(); ready();
    if (!quietUndo && !first) {
      const id = item.id;
      if (replaced && replaced.asset.id !== asset.id) pushUndo('Replaced ' + label(replaced.asset) + ' with ' + label(asset) + '.', async () => { if (replaced.mode !== mode) return; current().select(id); if (current().active?.id === id) await loadAsset(replaced.asset, {restore: replaced, quietUndo: true}); else await loadAsset(replaced.asset, {append: true, restore: replaced, quietUndo: true}) });
      else if (append) pushUndo('Added ' + label(asset) + ' to the scene.', async () => { if (current()?.items.some(i => i.id === id)) { current().select(id); ++token; current().remove(); syncScene() } }, outOfView() ? [{label: 'Fit all in view', run: fitActive}] : []);
    }
  } catch (error) {
    if (loadToken !== token) return;
    syncScene();
    if (current()?.items.length) { ready(); toast(label(asset) + ' could not be loaded. ' + error.message, {error: true, key: 'load', actions: [{label: 'Try again', run: () => loadAsset(asset, {append, restore, quietUndo})}]}) }
    else fail(label(asset) + ' could not be loaded. ' + error.message, () => loadAsset(asset, {append, restore, quietUndo}));
  }
}
function removeSelected() {
  const engine = current(), item = engine?.active; if (!item) return;
  const snap = snapshot(item); ++token; engine.remove(); setAdding(false); ready(); syncScene();
  pushUndo('Removed ' + label(snap.asset) + '.', async () => { if (snap.mode === mode) await loadAsset(snap.asset, {append: true, restore: snap, quietUndo: true}) });
}
function chooseAnimation(name) { current()?.setAnimation(name, $('loop').getAttribute('aria-pressed') === 'true'); if (!playing && name) setPlaying(true); syncScene(); lastElapsed = 0; speak(current()?.active) }
function switchMode(next) {
  if (mode === next) return;
  ++token; mode = next; kind = ''; showSelection = false; setTool('view'); setAdding(false); ready();
  if (mode !== 'model' && stageScene) setBackdrop(activeTheme() === 'dark' ? 'dark' : 'light', {remember: false});
  if (mode === 'model' && stageScene) { stage.dataset.backdrop = 'stage'; if (!threeView) showStage() }
  renderStages();
  $('mode2d').setAttribute('aria-pressed', String(mode === 'spine')); $('mode3d').setAttribute('aria-pressed', String(mode === 'model'));
  $('canvas2d').hidden = mode !== 'spine'; $('canvas3d').hidden = mode !== 'model';
  updateKinds();
  if (current()?.items.length) { current().resize(); syncScene() }
  else { selected = null; syncScene() }                     // an empty scene waits for a pick (no default character)
}

/* ---------- Selection frame and handles ---------- */
function updateSelectionFrame() {
  const frame = $('selection'), engine = current(), box = showSelection && $('loading').hidden || showSelection && $('loading').classList.contains('quiet') ? engine?.screenBounds() : null;
  if (!box || box.width < 2 || box.height < 2) { frame.hidden = true; return }
  const w = stage.clientWidth, h = stage.clientHeight;
  const left = clamp(box.x, -4000, w + 4000), top = clamp(box.y, -4000, h + 4000);
  frame.hidden = false;
  frame.style.left = left + 'px'; frame.style.top = top + 'px';
  frame.style.width = Math.min(box.width, 8000) + 'px'; frame.style.height = Math.min(box.height, 8000) + 'px';
  // Keep the handles reachable when the character is larger than the view.
  const visibleLeft = Math.max(left, 8), visibleRight = Math.min(left + box.width, w - 8), visibleTop = Math.max(top, 108), visibleBottom = Math.min(top + box.height, h - 80);
  const cx = clamp((visibleLeft + visibleRight) / 2, 24, w - 24) - left;
  $('handle-rotate').style.left = $('handle-move').style.left = cx + 'px';
  $('handle-rotate').style.top = (Math.max(top, 152) - top - 44) + 'px';
  $('handle-move').style.bottom = (top + box.height - visibleBottom - 15) + 'px';
  $('handle-scale').style.right = (left + box.width - visibleRight - 15) + 'px';
  $('handle-scale').style.top = (visibleTop - top - 15) + 'px';
  frame.classList.toggle('compact', box.width < 120);
}
function bindHandle(id, start, move) {
  const handle = $(id); let state = null;
  handle.addEventListener('pointerdown', e => { if (e.button > 0 || !current()?.active) return; e.preventDefault(); handle.setPointerCapture(e.pointerId); handle.classList.add('active'); state = start(e) || {} });
  handle.addEventListener('pointermove', e => { if (state) { move(e, state); syncTransform() } });
  for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) handle.addEventListener(name, () => { if (state) { state = null; handle.classList.remove('active'); current()?.moveEnd() } });
  handle.addEventListener('keydown', e => {
    const item = current()?.active; if (!item || !e.key.startsWith('Arrow')) return; e.preventDefault();
    const t = item.transform, dx = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0, dy = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
    if (id === 'handle-move') current().transform({x: t.x + dx * .05, y: t.y + dy * .05});
    if (id === 'handle-rotate') current().transform({rotation: t.rotation + (dx - dy) * 5});
    if (id === 'handle-scale') current().transform({scale: clamp(t.scale + (dx + dy) * .05, .1, 4)});
    syncTransform();
  });
}
const stagePoint = e => { const r = stage.getBoundingClientRect(); return {x: e.clientX - r.left, y: e.clientY - r.top} };
bindHandle('handle-move', e => { current().moveStart(e) }, e => current().moveDrag(e));
bindHandle('handle-rotate', e => {
  const box = current().screenBounds(), p = stagePoint(e), centre = {x: box.x + box.width / 2, y: box.y + box.height / 2};
  return {centre, angle: Math.atan2(p.y - centre.y, p.x - centre.x), x: e.clientX, rotation: current().active.transform.rotation};
}, (e, s) => {
  if (mode === 'model') { current().transform({rotation: s.rotation + (e.clientX - s.x) * .6}); return }
  const p = stagePoint(e), delta = (Math.atan2(p.y - s.centre.y, p.x - s.centre.x) - s.angle) * 180 / Math.PI;
  current().transform({rotation: Math.round(s.rotation - delta)});
});
bindHandle('handle-scale', e => {
  const box = current().screenBounds(), p = stagePoint(e), anchor = box.anchor;
  return {anchor, distance: Math.max(20, Math.hypot(p.x - anchor.x, p.y - anchor.y)), scale: current().active.transform.scale};
}, (e, s) => {
  const p = stagePoint(e);
  current().transform({scale: clamp(s.scale * Math.hypot(p.x - s.anchor.x, p.y - s.anchor.y) / s.distance, .1, 4)});
});

/* ---------- Backdrop ---------- */
function layoutBackdropImage() {
  const img = $('backdrop-image'); if (img.hidden) return;
  // Game backgrounds are 4:3 pictures stored square: drawn at 4:3, covering the stage (as the game draws them).
  const w = stage.clientWidth, h = stage.clientHeight, s = Math.max(w / 4, h / 3);
  img.style.width = Math.ceil(4 * s) + 'px'; img.style.height = Math.ceil(3 * s) + 'px';
}
function setBackdrop(value, {image = null, color = null, remember = true} = {}) {
  if (value !== 'stage' && stageScene) { stageScene = null; store.set('stage', ''); threeView?.setStage(null); syncStagePicks() }
  stage.dataset.backdrop = value;
  const img = $('backdrop-image');
  if (value === 'image' && image) { backdropImage = image; img.src = '../' + pathURL(image.f); img.hidden = false; layoutBackdropImage() }
  else { backdropImage = null; img.hidden = true; img.removeAttribute('src') }
  if (value === 'color' && color) { stage.style.setProperty('--stage-color', color); $('sw-color').style.background = color; $('backdrop-color').value = color }
  for (const b of document.querySelectorAll('.swatch[data-backdrop]')) b.setAttribute('aria-pressed', String(b.dataset.backdrop === value));
  $('swatch-color').setAttribute('aria-pressed', String(value === 'color'));
  for (const b of document.querySelectorAll('.bgpick')) b.setAttribute('aria-pressed', String(value === 'image' && b.dataset.file === image?.f));
  if (remember) store.set('backdrop', JSON.stringify({value, image, color}));
}
function renderBackdrops() {
  if (!backgrounds) return;
  const words = $('backdrop-search').value.toLowerCase().trim().split(/\s+/).filter(Boolean), grid = $('backdrop-grid');
  const list = backgrounds.filter(b => words.every(w => b.n.toLowerCase().includes(w)));
  grid.replaceChildren();
  if (!list.length) { grid.append(el('p', {class: 'empty', text: 'No background matches that search.'})); return }
  for (const b of list) {
    const name = b.n.replace(/^BG_/, '').replace(/_/g, ' ');
    grid.append(el('button', {class: 'bgpick', title: name, 'aria-label': name, 'data-file': b.f, 'aria-pressed': String(backdropImage?.f === b.f), onclick: () => setBackdrop('image', {image: b})},
      el('img', {src: '../' + pathURL(b.t), alt: '', loading: 'lazy', decoding: 'async'})));
  }
}
function syncStagePicks() { for (const b of document.querySelectorAll('[data-stage]')) b.setAttribute('aria-pressed', String(b.dataset.stage === stageScene)) }
function renderStages() {
  $('stage-library').hidden = !stages?.length || mode !== 'model';
  if (!stages?.length || $('stage-grid').children.length) { syncStagePicks(); return }
  $('stage-grid').replaceChildren(...stages.map(s => el('button', {class: 'bgpick', 'data-stage': s.scene, title: s.place + ' · ' + s.variant, 'aria-label': s.place + ' · ' + s.variant,
    'aria-pressed': String(stageScene === s.scene), onclick: () => chooseStage(s.scene)}, el('img', {src: 'assets/stages/thumbs/' + encodeURIComponent(s.scene) + '.webp', alt: '', loading: 'lazy', decoding: 'async'}))));
}
async function chooseStage(name) {
  stageScene = name; store.set('stage', name || ''); syncStagePicks();
  for (const b of document.querySelectorAll('.swatch[data-backdrop]')) b.setAttribute('aria-pressed', 'false');
  $('swatch-color').setAttribute('aria-pressed', 'false');
  for (const b of document.querySelectorAll('.bgpick[data-file]')) b.setAttribute('aria-pressed', 'false');
  stage.dataset.backdrop = 'stage'; $('backdrop-image').hidden = true;
  if (mode !== 'model') { switchMode('model'); return }
  if (!threeView) { await showStage(); return }      // the 3D view starts on the stage (ensureEngine applies it)
  notice('Loading the stage…', true);
  try { await threeView.setStage(name); ready() } catch (error) { ready(); toast('The stage could not be loaded. ' + error.message, {error: true, key: 'stage'}) }
}
function togglePop(pop, button, open = pop.hidden) {
  pop.hidden = !open; button.setAttribute('aria-expanded', String(open));
}
$('backdrop-button').onclick = () => { togglePop($('backdrop-pop'), $('backdrop-button')); if (!$('backdrop-pop').hidden) { renderStages(); if (backgrounds && !$('backdrop-grid').children.length) renderBackdrops() } };
for (const b of document.querySelectorAll('.swatch[data-backdrop]')) b.onclick = () => setBackdrop(b.dataset.backdrop);
$('backdrop-color').oninput = () => setBackdrop('color', {color: $('backdrop-color').value});
$('backdrop-color').onclick = () => setBackdrop('color', {color: $('backdrop-color').value});
$('backdrop-search').oninput = renderBackdrops;
$('help-button').onclick = () => togglePop($('help'), $('help-button'));
document.addEventListener('pointerdown', e => {
  if (!$('backdrop-pop').hidden && !e.target.closest('#backdrop-pop,#backdrop-button')) togglePop($('backdrop-pop'), $('backdrop-button'), false);
  if (!$('help').hidden && !e.target.closest('#help,#help-button')) togglePop($('help'), $('help-button'), false);
  for (const [pop, button] of Object.entries(DOCK_POPS)) if (!$(pop).hidden && !e.target.closest('#' + pop + ',#' + button)) closeDockPops(pop);
});

/* ---------- Dock pop-overs (animation, skin, details) ---------- */
const DOCK_POPS = {'anim-pop': 'animname', 'skin-pop': 'skinname', 'info-pop': 'info-button', 'adjust-pop': 'adjust-button'};
function closeDockPops(only = null) {
  for (const [pop, button] of Object.entries(DOCK_POPS)) if (!only || only === pop) { $(pop).hidden = true; $(button).setAttribute('aria-expanded', 'false') }
}
function revealSelectedAnimation(centre = false) {
  const list = $('animlist'), row = list.querySelector('[aria-selected="true"]'); if (!row) return;
  const top = row.offsetTop, bottom = top + row.offsetHeight;
  if (centre) list.scrollTop = top - (list.clientHeight - row.offsetHeight) / 2;
  else if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}
function toggleDockPop(id, open = $(id).hidden) {
  closeDockPops(); if (!open) return;
  const pop = $(id), button = $(DOCK_POPS[id]); pop.hidden = false; button.setAttribute('aria-expanded', 'true');
  // Sit just above the playback bar (or just below the selection toolbar), lined up with the button that opened it.
  const s = stage.getBoundingClientRect(), b = button.getBoundingClientRect(), dock = document.querySelector('.dock').getBoundingClientRect();
  if (id === 'adjust-pop') { pop.style.top = (b.bottom - s.top + 10) + 'px'; pop.style.bottom = 'auto' }
  else pop.style.bottom = (s.bottom - dock.top + 8) + 'px';
  pop.style.left = clamp(b.left - s.left, 8, Math.max(8, s.width - pop.offsetWidth - 8)) + 'px';
  if (id === 'anim-pop') { revealSelectedAnimation(true); ($('anim-filter-box').hidden ? $('animlist').querySelector('[aria-selected="true"]') : $('anim-filter'))?.focus({preventScroll: true}) }
}
// Scrolling over a picker steps through its list (one notch, one step; trackpads add up their small deltas).
function wheelStepper(button, step) {
  let sum = 0, last = 0;
  button.addEventListener('wheel', e => {
    if (button.disabled || button.hidden) return;
    e.preventDefault();
    const now = performance.now(); if (now - last > 250) sum = 0; last = now;
    sum += (Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX) * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? 400 : 1);
    if (Math.abs(sum) >= 40) { step(Math.sign(sum)); sum = 0 }
  }, {passive: false});
}
const stepIn = (list, now, dir) => list.length ? list[(Math.max(0, list.indexOf(now)) + dir + list.length) % list.length] : now;
wheelStepper($('animname'), dir => { const item = current()?.active; if (!item || animOrder.length < 2) return; chooseAnimation(stepIn(animOrder, item.animation, dir)); if (!$('anim-pop').hidden) revealSelectedAnimation() });
wheelStepper($('skinname'), dir => { const item = current()?.active; if (!item || skinOptions.length < 2) return; current().setExpression(stepIn(skinOptions, item.skin, dir)); renderSkins() });
$('animname').onclick = () => toggleDockPop('anim-pop');
$('skinname').onclick = () => toggleDockPop('skin-pop');
$('info-button').onclick = () => toggleDockPop('info-pop');
$('adjust-button').onclick = () => toggleDockPop('adjust-pop');

/* ---------- Shots ---------- */
function loadImage(src) { return new Promise((resolve, reject) => { const i = new Image(); i.onload = () => resolve(i); i.onerror = () => reject(Error('The background could not be drawn')); i.src = src }) }
async function saveShot() {
  if (!selected || (!$('loading').hidden && !$('loading').classList.contains('quiet'))) { toast('Wait for the character to finish loading, then save.', {key: 'shot'}); return }
  $('save-shot').disabled = true;
  try {
    const source = $(mode === 'spine' ? 'canvas2d' : 'canvas3d'), shot = document.createElement('canvas');
    shot.width = source.width; shot.height = source.height;
    const ctx = shot.getContext('2d'), w = shot.width, h = shot.height, backdrop = stage.dataset.backdrop;
    if (backdrop === 'image' && backdropImage) {
      const image = await loadImage($('backdrop-image').src), s = Math.max(w / 4, h / 3);
      ctx.drawImage(image, (w - 4 * s) / 2, (h - 3 * s) / 2, 4 * s, 3 * s);
    } else if (backdrop === 'color') { ctx.fillStyle = getComputedStyle(stage).getPropertyValue('--stage-color') || '#b4233c'; ctx.fillRect(0, 0, w, h) }
    else if (backdrop !== 'clear') {
      const dark = backdrop === 'dark', rx = w * .5 * Math.SQRT2, ry = h * .7 * Math.SQRT2;
      ctx.save(); ctx.translate(w * .5, h * .7); ctx.scale(rx, ry);
      const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      gradient.addColorStop(0, dark ? '#1d1e23' : '#ffffff'); gradient.addColorStop(dark ? .8 : .63, dark ? '#09090b' : '#eef1f6'); gradient.addColorStop(1, dark ? '#09090b' : '#e2e7f0');
      ctx.fillStyle = gradient; ctx.fillRect(-w * .5 / rx, -h * .7 / ry, w / rx, h / ry); ctx.restore();
    }
    if (mode === 'model') threeView?.renderClean();          // without the move gizmo
    ctx.drawImage(source, 0, 0);
    const blob = await new Promise(resolve => shot.toBlob(resolve, 'image/png'));
    if (!blob) throw Error('The image could not be created');
    const stamp = new Date().toISOString().replace(/[:.]/g, '-'), count = current()?.items.length || 1;
    const name = (selected.label + (count > 1 ? '_scene-' + count : '') + '_' + (current().active.animation || 'pose')).replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 170) + '_' + stamp + '.png';
    let url = URL.createObjectURL(blob), saved = false;
    try {
      const response = await fetch('../api/shots?name=' + encodeURIComponent(name), {method: 'POST', headers: {'Content-Type': 'image/png'}, body: blob, signal: AbortSignal.timeout(5000)});
      if (response.ok) { const result = await response.json(); URL.revokeObjectURL(url); url = '../' + pathURL(result.path); saved = true }
    } catch {}
    // The launcher keeps a copy in shots/. Without it, hand the PNG to the browser as a download.
    if (!saved) el('a', {href: url, download: name}).click();
    toast((saved ? 'Saved in the shots folder' : 'Image downloaded') + ' · ' + w + ' × ' + h + (backdrop === 'clear' ? ' · transparent' : ''), {key: 'shot', image: url, sticky: true, actions: [{label: 'Open', href: url}, {label: 'Download', href: url, download: name}]});
  } catch (error) { toast('The image could not be saved. ' + error.message, {error: true, key: 'shot', actions: [{label: 'Try again', run: saveShot}]}) }
  finally { $('save-shot').disabled = false }
}

/* ---------- View, panels, full screen ---------- */
function resizeViews() { requestAnimationFrame(() => { spineView?.resize(); threeView?.resize(); layoutBackdropImage() }) }
function fitActive(front = false) {
  // Leave room for the controls that float over the top and bottom of the stage.
  const h = stage.clientHeight, overlays = stage.classList.contains('hide-controls') ? 0 : h < 480 ? 96 : 150;
  current()?.fit(Math.max(1.06, h / Math.max(h - overlays, h * .5) * (mode === 'model' ? 1.24 : 1.03)), front === true);
}
function syncPanelsButton() { const hidden = document.body.classList.contains('panels-hidden'); $('panels-button').setAttribute('aria-pressed', String(hidden)); $('panels-button').title = hidden ? 'Show the library' : 'Hide the library'; $('panels-button').setAttribute('aria-label', $('panels-button').title) }
const isFull = () => document.fullscreenElement === stage || stage.classList.contains('is-focused');
function setControlsHidden(hide) {
  stage.classList.toggle('hide-controls', hide); if (hide) closeDockPops();
  const b = $('hide-controls'), text = hide ? 'Show controls (H)' : 'Hide controls (H)';
  b.setAttribute('aria-pressed', String(hide)); b.title = text; b.setAttribute('aria-label', text.replace(' (H)', ''));
  $('hide-icon').setAttribute('href', hide ? '#i-eye' : '#i-eye-off');
}
function focusState() {
  const active = isFull();
  $('fulltools').hidden = !active; $('fullscreen-icon').setAttribute('href', active ? '#i-unfull' : '#i-full');
  if (!active) setControlsHidden(false);
  resizeViews(); if (active) $(mode === 'spine' ? 'canvas2d' : 'canvas3d').focus();
}
async function toggleFullScreen() {
  if (isFull()) { if (document.fullscreenElement === stage) await document.exitFullscreen(); stage.classList.remove('is-focused'); setControlsHidden(false); focusState(); return }
  try { if (!stage.requestFullscreen) throw Error('Fullscreen unavailable'); await stage.requestFullscreen() } catch { stage.classList.add('is-focused'); focusState() }
}
function setTheme(theme, remember = true) {
  document.documentElement.dataset.theme = theme; if (remember) store.set('theme', theme);
  $('theme-icon').setAttribute('href', theme === 'dark' ? '#i-sun' : '#i-moon');
}
const activeTheme = () => document.documentElement.dataset.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');

/* ---------- Events ---------- */
$('mode2d').onclick = () => switchMode('spine'); $('mode3d').onclick = () => switchMode('model');
$('search').oninput = updateList; $('adding-cancel').onclick = () => setAdding(false);
$('play').onclick = () => setPlaying(!playing);
function replay() { const item = current()?.active; if (item) { current().setAnimation(item.animation, item.loop); if (!playing) setPlaying(true); lastElapsed = 0; speak(item) } }
$('restart').onclick = replay;
$('voice-dock').onclick = () => setVoice(!voice.on);
$('voice-line').onclick = replay;     // the next variant plays with the animation from the start
$('anim-filter').oninput = renderAnimations;
$('loop').onclick = () => { const value = $('loop').getAttribute('aria-pressed') !== 'true'; $('loop').setAttribute('aria-pressed', String(value)); current()?.setLoop(value) };
$('speed').onchange = () => speed = Number($('speed').value);
$('scrub').oninput = () => { setPlaying(false); elapsed = Number($('scrub').value); current()?.seek(elapsed) };
$('fit').onclick = () => fitActive(); $('fullscreen').onclick = toggleFullScreen; $('save-shot').onclick = saveShot;
$('hide-controls').onclick = () => setControlsHidden(!stage.classList.contains('hide-controls'));
$('panels-button').onclick = () => { document.body.classList.toggle('panels-hidden'); syncPanelsButton(); resizeViews() };
$('theme-button').onclick = () => setTheme(activeTheme() === 'dark' ? 'light' : 'dark');
$('retry').onclick = () => lastFailed ? lastFailed() : location.reload();
$('remove-character').onclick = removeSelected;
$('layer-forward').onclick = () => { current()?.order(1); syncScene() }; $('layer-backward').onclick = () => { current()?.order(-1); syncScene() };
$('layer-reset').onclick = $('placement-reset').onclick = () => { current()?.transform({x: 0, y: 0, z: 0, scale: 1, rotation: 0}); syncTransform() };
for (const name of ['view', 'move', 'rotate', 'scale']) $('tool-' + name).onclick = () => setTool(name);
function setSnap(on) {
  store.set('snap', on ? '1' : ''); threeView?.setSnap(on); $('snap-ground').setAttribute('aria-pressed', String(on)); syncTransform();
  toast(on ? 'Snap to ground on' : 'Snap to ground off', {key: 'snap'});
}
$('snap-ground').onclick = () => setSnap(!threeView?.snap);
function setGameCamera(on) {
  threeView?.setGameCamera(on); store.set('gamecam', on ? '1' : '');
  $('gamecam-dock').setAttribute('aria-pressed', String(on));
  toast(on ? 'Game camera on' : 'Game camera off', {key: 'gamecam'});
}
$('gamecam-dock').onclick = () => setGameCamera(!threeView?.gameCamera);
function setEffects(on) {
  threeView?.setEffects(on); store.set('effects', on ? '1' : '');
  $('effects').checked = on; $('effects-dock').setAttribute('aria-pressed', String(on));
  toast(on ? 'Battle effects on' : 'Battle effects off', {key: 'effects'});
}
$('effects').onchange = () => setEffects($('effects').checked);
$('effects-dock').onclick = () => setEffects(!threeView?.effects);
for (const [id, key, mult] of [['layer-x', 'x', 100], ['layer-y', 'y', 100], ['layer-z', 'z', 100], ['layer-size', 'scale', 100], ['layer-turn', 'rotation', 1]]) {
  $(id).oninput = () => { const value = Number($(id).value); if (!$(id).value || !Number.isFinite(value)) return; current()?.transform({[key]: key === 'scale' ? clamp(value / mult, .1, 4) : value / mult}) };
  $(id).onchange = syncTransform;
}
for (const name of ['toon', 'base']) $('shading-' + name).onclick = () => { $('shading-toon').setAttribute('aria-pressed', String(name === 'toon')); $('shading-base').setAttribute('aria-pressed', String(name === 'base')); threeView?.setShading(name) };
$('outlines').onchange = () => threeView?.setOutlines($('outlines').checked);

for (const canvas of [$('canvas2d'), $('canvas3d')]) canvas.onkeydown = e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '+', '=', '-'].includes(e.key)) e.preventDefault(); else return;
  const engine = current();
  if (tool !== 'view' && engine?.active && e.key.startsWith('Arrow')) {
    const t = engine.active.transform;
    engine.transform({x: t.x + (e.key === 'ArrowRight' ? .05 : e.key === 'ArrowLeft' ? -.05 : 0), y: t.y + (e.key === 'ArrowUp' ? .05 : e.key === 'ArrowDown' ? -.05 : 0)}); syncTransform();
  } else engine?.key(e.key);
};
document.addEventListener('fullscreenchange', focusState);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    const openPop = Object.keys(DOCK_POPS).find(id => !$(id).hidden);
    if (openPop) { closeDockPops(); $(DOCK_POPS[openPop]).focus({preventScroll: true}); return }
    if (!$('help').hidden) { togglePop($('help'), $('help-button'), false); return }
    if (!$('backdrop-pop').hidden) { togglePop($('backdrop-pop'), $('backdrop-button'), false); return }
    if (adding) { setAdding(false); return }
    if (stage.classList.contains('is-focused')) { toggleFullScreen(); return }
    if (showSelection && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { selectInView(null); return }
  }
  if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.altKey) return;
  const key = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && key === 'z') { e.preventDefault(); undo(); return }
  if (e.ctrlKey || e.metaKey) return;
  const onButton = e.target.closest('button,a,summary');
  if (e.key === ' ' && !onButton) { e.preventDefault(); if (current()?.active) setPlaying(!playing) }
  else if (e.key === '0') fitActive();
  else if (e.key === '?') togglePop($('help'), $('help-button'));
  else if (e.key === '/') { e.preventDefault(); document.body.classList.remove('panels-hidden'); syncPanelsButton(); resizeViews(); $('search').focus() }
  else if (key === 'f') toggleFullScreen();
  else if (key === 's') { e.preventDefault(); saveShot() }
  else if (key === 'h' && isFull()) setControlsHidden(!stage.classList.contains('hide-controls'));
  else if (key === 'a' && current()?.active) toggleDockPop('anim-pop');
  else if (key === 'g' && mode === 'model' && threeView) setSnap(!threeView.snap);
  else if (key === 'b' && mode === 'model' && threeView && current()?.active?.fx) setEffects(!threeView.effects);
  else if (key === 'n' && !$('voice-dock').hidden) setVoice(!voice.on);
  else if (key === 'c' && !$('gamecam-dock').hidden) setGameCamera(!threeView.gameCamera);
  else if ((e.key === 'Delete' || e.key === 'Backspace') && showSelection && !onButton) removeSelected();
  else if (current()?.active && {v: 'view', m: 'move', r: 'rotate', e: 'scale'}[key]) { showSelection = true; setTool({v: 'view', m: 'move', r: 'rotate', e: 'scale'}[key]); syncScene() }
});
for (const canvas of [$('canvas2d'), $('canvas3d')]) canvas.addEventListener('pointerdown', () => { $('stagehint').hidden = true });
new ResizeObserver(() => { spineView?.resize(); threeView?.resize(); layoutBackdropImage() }).observe(stage);

function render(now) {
  requestAnimationFrame(render);
  const dt = Math.min(.05, (now - lastTime) / 1000); lastTime = now;
  const engine = current();
  if (engine && ($('loading').hidden || $('loading').classList.contains('quiet'))) {
    elapsed = engine.update(playing ? dt * speed : 0); duration = engine.active?.duration || 0;
    if (playing && engine.active?.loop && elapsed + .05 < lastElapsed) speak(engine.active);      // looped back to the start
    lastElapsed = elapsed;
    dominionCue(engine);
    if (playing && engine.items.some(i => i.duration) && engine.items.every(i => !i.duration || (!i.loop && i.time >= i.duration))) setPlaying(false);
    if (document.activeElement !== $('scrub') || playing) $('scrub').value = String(elapsed);
    $('time').textContent = elapsed.toFixed(1) + ' / ' + duration.toFixed(1) + ' s';
  }
  updateSelectionFrame();
}

/* ---------- Library cards for the 3D models ---------- */
// viewer/index.html?modelthumbs renders every model's card (three-composition.js portrait()) at its idle pose and
// hands each PNG to the launcher (serve_viewer.py, /api/shots); tools/build_model_thumbs.py makes thumbs/model-*.webp.
async function captureModelThumbs() {
  if (mode !== 'model') switchMode('model');
  setPlaying(false);
  const list = manifest.models.filter(m => m.available);
  for (const [n, m] of list.entries()) {
    await loadAsset(m);
    current()?.seek(0);
    await new Promise(r => setTimeout(r, 250));
    const blob = await threeView.portrait();
    if (blob) await fetch('../api/shots?name=' + encodeURIComponent('modelthumb_' + m.id + '.png'), {method: 'POST', headers: {'Content-Type': 'image/png'}, body: blob});
    notice('Saved card ' + (n + 1) + ' of ' + list.length + ' · ' + m.id, true);
  }
  notice('Model cards done: ' + list.length, true);
  document.title = 'model cards done';
}

/* ---------- Start ---------- */
async function start() {
  notice('Loading the character library…');
  const response = await fetch('manifest.json', {cache: 'no-cache'});
  if (!response.ok) throw Error('The character list could not be loaded.');
  manifest = await response.json();
  try {
    const database = await fetch('character_database.json').then(r => r.json());
    for (const c of database.characters) if (c.name) characterNames.set(c.id, c.name);
    profiles = await fetch('game_profiles.json').then(r => r.ok ? r.json() : profiles).catch(() => profiles);
    for (const a of [...manifest.spine, ...manifest.models]) if (characterNames.has(a.character)) a.name = characterNames.get(a.character) + ' · ' + a.label;
    if (characterNames.size) $('namesnote').textContent = 'Names come from the game’s own data. Characters without a confirmed name keep their ID.';
  } catch {}
  fetch('stages.json').then(r => r.ok ? r.json() : null).then(list => { stages = list || []; renderStages() }).catch(() => {});
  fetch('backgrounds.json').then(r => r.ok ? r.json() : null).then(list => {
    if (!list?.length) return; backgrounds = list; $('backdrop-library').hidden = false;
    // The catalog can hand over a background: viewer/index.html?backdrop=<file>
    const wanted = new URLSearchParams(location.search).get('backdrop'), match = wanted && list.find(b => b.f === wanted);
    if (match) setBackdrop('image', {image: match});
    if (!$('backdrop-pop').hidden) renderBackdrops();
  }).catch(() => {});
  const hash = decodeURIComponent(location.hash.slice(1)).split('/');
  const requested = [...manifest.spine, ...manifest.models.filter(m => m.available)].find(a => a.kind === hash[0] && a.id === hash[1]);
  if (requested) mode = requested.kind;
  // a stage asked for by link opens the 3D view on it; a remembered one waits until the 3D view is used
  const linkedStage = new URLSearchParams(location.search).get('stage'), wantedStage = linkedStage || (requested?.kind !== 'spine' ? store.get('stage', '') : '');
  if (wantedStage) { stageScene = wantedStage; if (!requested && linkedStage) mode = 'model'; if (mode === 'model') stage.dataset.backdrop = 'stage' }
  $('mode2d').setAttribute('aria-pressed', String(mode === 'spine')); $('mode3d').setAttribute('aria-pressed', String(mode === 'model'));
  $('canvas2d').hidden = mode !== 'spine'; $('canvas3d').hidden = mode !== 'model';
  setTool('view'); updateKinds(); updateList(); syncScene();
  requestAnimationFrame(render);
  if (new URLSearchParams(location.search).has('modelthumbs')) { await captureModelThumbs(); return }
  // The studio starts blank: a character loads only when one is asked for (a link to it, or a pick from the list).
  if (requested) await loadAsset(requested); else { ready(); syncScene(); if (mode === 'model' && stageScene) await showStage() }
}
setTheme(activeTheme(), false);
try {
  const saved = JSON.parse(store.get('backdrop', 'null'));
  if (saved?.value) setBackdrop(saved.value, {image: saved.image, color: saved.color, remember: false}); else setBackdrop(activeTheme() === 'dark' ? 'dark' : 'light', {remember: false});
} catch { setBackdrop('light', {remember: false}) }
syncPanelsButton();
start().catch(error => fail(error.message + ' Open the studio with “Open Character Studio.cmd” so it can read its files.', () => location.reload()));
