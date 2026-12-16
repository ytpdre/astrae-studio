// Compendium: every item, farming node, rune, artifact and vignette the game lists, and its own guide pages.
// Data: ASTRAE_TEXT.gear (artifacts, vignettes) and ui/compendium.json (items, farming, runes, guide), both from
// tools/build_game_text.py. The compendium file loads the first time the dialog opens.
'use strict';
(() => {
  const L = window.AstraeLibrary, GEAR = window.ASTRAE_TEXT?.gear;
  if (!L || !GEAR?.artifacts) return;
  const {el, pick, richHTML, asset, href, who, LANG_TAGS, lang, openAsset} = L;
  const $ = id => document.getElementById(id);
  const CAST = new Map((window.ASTRAE_CAST || []).map(c => [c.id, c]));
  let C = null, loading = null;
  let tab = 'items', rarity = '', query = '', group = '';
  const rich = (tag, value, cls) => { const n = el(tag, {class: cls, lang: LANG_TAGS[lang()]}); n.innerHTML = richHTML(pick(value)); return window.AstraeGlossary ? window.AstraeGlossary.decorate(n) : n };
  const plain = v => (v ? pick(v) : '').replace(/\[[^\]]*\]|\{@\w+\}/g, ' ').toLowerCase();
  const stars = n => '★'.repeat(n) + '☆'.repeat(5 - n);
  const pct = p => (p >= 100 ? '100' : p >= 1 ? (+p.toFixed(1)).toString() : (+p.toFixed(2)).toString()) + '%';
  const close = () => $('gear').close();

  // a picture opens larger over the compendium (it stays open where it was)
  function image(id, cls) {
    const a = id && asset(id);
    if (!a) return el('span', {class: cls});
    const full = a.files?.find(f => /\.(png|jpe?g|webp)$/i.test(f)) || a.thumbnail;
    return el('button', {class: cls + ' gimg', type: 'button', title: 'View larger', onclick: () => lightbox(full)},
      el('img', {src: href((/\bg(shot|art)\b/.test(cls) ? full : a.thumbnail) || full || ''), alt: '', loading: 'lazy'}));   // guide shots and gear art at full size
  }
  function lightbox(file) {
    if (!file) return;
    const box = el('div', {class: 'glight', role: 'dialog', 'aria-label': 'Picture', tabindex: -1, onclick: () => box.remove(),
      onkeydown: e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); box.remove() } }}, el('img', {src: href(file), alt: ''}));
    $('gear').append(box); box.focus();
  }
  // small icons: the PNG itself (the JPG thumbnail turns transparency black)
  // catalog assets first; images shipped only for the UI (type icons and the like) are in ASTRAE_TEXT.pics
  const pic = (id, cls = 'gico') => {
    const a = id && asset(id), src = a ? a.files?.find(f => /\.png$/i.test(f)) || a.thumbnail : id && window.ASTRAE_TEXT?.pics?.[id];
    return src ? el('img', {class: cls, src: href(src), alt: '', loading: 'lazy'}) : el('span', {class: cls});
  };
  function face(cid) {
    const c = CAST.get(cid);
    return el('button', {class: 'gface', type: 'button', title: who(cid), onclick: () => { close(); L.showCharacter?.(cid) }},
      c?.img ? el('img', {src: href(c.img), alt: who(cid), loading: 'lazy'}) : el('span', {text: who(cid).slice(0, 2)}));
  }
  // shares in random pools are equal: the tables give no weights
  const chip = x => {
    if (x.pool) {          // a random rune: the chip opens its pool with each rune's chance (the drop's chance x its share)
      const p = x.p ?? 100;
      const list = el('div', {class: 'gpool', hidden: true}, ...x.pool.map(([name, share, icon]) => el('span', {class: 'gchip'}, icon ? pic(icon) : null,
        el('span', {class: 'gcn', lang: LANG_TAGS[lang()], text: pick(name)}), el('i', {text: pct(share * p / 100)}))));
      const b = el('button', {class: 'gchip gpoolbtn', type: 'button', 'aria-expanded': 'false', title: x.pool.length + ' runes',
        onclick: () => { list.hidden = !list.hidden; b.setAttribute('aria-expanded', String(!list.hidden)) }},
        pic(x.icon), el('span', {class: 'gcn', text: 'Random rune'}), el('i', {text: pct(p)}), el('span', {class: 'gcaret', text: '▾'}));
      const frag = document.createDocumentFragment(); frag.append(b, list); return frag;
    }
    return el('span', {class: 'gchip', title: pick(x.name)}, pic(x.icon), el('span', {class: 'gcn', lang: LANG_TAGS[lang()], text: pick(x.name)}),
      x.n > 1 ? el('b', {text: '×' + x.n.toLocaleString('en-US')}) : null, x.p != null && x.p < 100 ? el('i', {text: pct(x.p)}) : null);
  };
  const row = (label, ...content) => el('div', {class: 'grow'}, el('span', {class: 'glbl', text: label}), el('div', {class: 'gval'}, ...content));

  /* ---------- artifacts and vignettes ---------- */
  function statTable(stats) {
    const levels = stats[0]?.levels.map(l => l[0]) || [];
    return el('table', {class: 'gstats'},
      el('thead', {}, el('tr', {}, el('th', {text: 'Stat'}), ...levels.map(l => el('th', {class: 'num', text: 'Lv ' + l})))),
      el('tbody', {}, ...stats.map(s => el('tr', {class: s.special ? 'special' : ''},
        el('th', {lang: LANG_TAGS[lang()], text: pick(s.name) + (s.rate ? ' %' : '') + (s.special ? ' ★' : '')}),
        ...s.levels.map(([, v]) => el('td', {class: 'num', text: s.rate ? v.toFixed(1) + '%' : v.toLocaleString('en-US')}))))));
  }
  function skillList(skills) {
    const list = el('ol', {class: 'gskills'});
    for (const s of skills) list.append(el('li', {}, el('span', {class: 'gstar', title: s.star + ' star', text: stars(s.star)}), rich('div', s.desc, 'gdesc')));
    return list;
  }
  function gearCard(item, kind) {
    const tags = [item.rarity, item.role, item.element, item.category, kind === 'artifacts' && item.sign ? 'Signature' : ''].filter(Boolean);
    const body = el('div', {class: 'gbody'},
      rich('h3', item.name),
      el('p', {class: 'ptags'}, ...tags.map(t => el('span', {class: 'tag', text: t}))),
      item.owner ? el('p', {class: 'gowner'}, 'Signature of ', el('button', {class: 'linkbtn', type: 'button', text: who(item.owner), onclick: () => { close(); L.showCharacter?.(item.owner) }})) : null,
      item.desc ? rich('p', item.desc, 'gquote') : null);
    if (item.stats?.length) body.append(el('details', {class: 'pblock', open: true}, el('summary', {}, 'Stats by level', el('span', {class: 'n', text: 'max Lv ' + (item.max || 50)})), statTable(item.stats)));
    if (item.skills?.length) body.append(el('details', {class: 'pblock', open: true}, el('summary', {}, (kind === 'artifacts' ? 'Effect' : pick(item.skills[0].name) || 'Skill') + ' by star rank', el('span', {class: 'n', text: item.skills.length})), skillList(item.skills)));
    // artifacts are tall (574x924), vignettes wide (924x584): the card's picture column follows
    return el('article', {class: 'gcard g' + kind}, image(item.icon || item.art, 'gpic gart'), body);
  }

  /* ---------- items ---------- */
  const ITEM_GROUPS = ['Consumables', 'Chests', 'Gifts', 'Materials', 'Currencies', 'Other'];
  const MODE = {pick: 'Choose 1', random: '1 at random', all: 'Contains'};
  const nodeName = n => [pick(n.title), n.kind === 'Simulation Room' ? '' : n.kind.replace(/ quest$/, '')].filter(Boolean).join(' · ');
  function dropList(item) {
    const shown = item.drops.slice(0, 3), list = el('div', {class: 'gdrops'});
    const line = ([i, p, n]) => { const node = C.farming[i]; return el('button', {class: 'gdrop linkbtn', type: 'button', title: pick(node.chapter) + ' · ' + nodeName(node), onclick: () => { group = node.kind; query = plain(item.name); tab = 'farming'; render() }},
      el('b', {text: pct(p)}), el('span', {text: nodeName(node) + (n > 1 ? ' ×' + n : '')})) };
    list.append(...shown.map(line));
    if (item.drops.length > shown.length) list.append(el('button', {class: 'linkbtn gmore', type: 'button', text: '+' + (item.drops.length - shown.length) + ' more',
      onclick: e => { e.target.replaceWith(...item.drops.slice(shown.length).map(line)) }}));
    return list;
  }
  function itemCard(it) {
    const tags = [it.rarity, it.sub && it.sub !== 'Other' ? it.sub : ''].filter(Boolean);
    const body = el('div', {class: 'gbody'}, rich('h3', it.name), el('p', {class: 'ptags'}, ...tags.map(t => el('span', {class: 'tag', text: t}))));
    if (it.desc) { const d = rich('p', it.desc, 'gquote clamp'); d.onclick = () => d.classList.toggle('clamp'); body.append(d) }
    if (it.gives?.length) body.append(row(MODE[it.mode] || 'Contains', el('div', {class: 'gchips'}, ...it.gives.map(chip))));
    if (it.favor) body.append(row('Bond', el('span', {class: 'gnum', text: '+' + it.favor}), it.ideal ? el('span', {class: 'gsmall', text: 'only for'}) : null, it.ideal ? face(it.ideal) : null));
    if (it.liked?.length) body.append(row('Liked by', el('div', {class: 'gfaces'}, ...it.liked.map(face))));
    if (it.users?.length) body.append(row('Used by', el('div', {class: 'gfaces'}, ...it.users.map(face))));
    if (it.regen) body.append(row('Refill', el('span', {text: it.regen})));
    if (it.drops?.length) body.append(row('Drops', dropList(it)));
    const from = (it.from || []).filter(f => !(it.drops?.length && / quest\)$/.test(f[2] || '')));     // the drop list already names the quests
    if (from.length) body.append(row('Get', el('div', {class: 'gfrom'}, ...from.map(f => rich('span', f)))));
    return el('article', {class: 'gcard gitem', 'data-item': [it.id, ...(it.ids || [])].join(' ')}, image(it.icon, 'gpic'), body);
  }

  /* ---------- farming ---------- */
  // a node's enemies, wave by wave (bosses marked); an enemy opens its card: stats at that level and type affinities
  const STAT_LABEL = {MaxHP: 'HP', AttackPower: 'ATK', StrikePower: 'Strike', DefensePoint: 'DEF', MaxBP: 'BP'};
  const AFF = {Weakness: 'Weak', Resistance: 'Resist', Resist: 'Resist', Immune: 'Immune', Immunity: 'Immune'};
  function typeIcon(t) {
    const id = window.ASTRAE_TEXT?.types?.element?.[t === 'Nox' ? 'NoX' : t];
    return el('span', {class: 'gtype', title: t}, id ? pic(id, 'gtico') : null, el('span', {text: t}));
  }
  function enemyCard(e) {
    const boss = /boss/i.test(e.kind || '');
    const stats = Object.entries(e.stats || {}).map(([k, v]) => el('div', {}, el('dt', {text: STAT_LABEL[k] || k}),
      el('dd', {text: k === 'MaxBP' && v >= 999999 ? 'Unbreakable' : v.toLocaleString('en-US')})));
    const groups = {};
    for (const [t, a] of Object.entries(e.aff || {})) (groups[AFF[a] || a] ||= []).push(t);
    return el('div', {class: 'gecard'},
      el('header', {}, pic(e.icon, 'gebig'), el('div', {}, el('b', {lang: LANG_TAGS[lang()], text: pick(e.name)}),
        el('small', {text: ['Lv.' + (e.lv || '?'), e.role, boss ? 'Boss' : ''].filter(Boolean).join(' · ')}))),
      stats.length ? el('dl', {class: 'gestats'}, ...stats) : null,
      Object.keys(groups).length ? el('div', {class: 'geaff'}, ...Object.entries(groups).map(([label, types]) => el('div', {}, el('span', {class: 'glbl', text: label}), ...types.map(typeIcon)))) : null);
  }
  function enemyRows(waves) {
    const card = el('div', {class: 'gecardbox', hidden: true});
    let open = null;
    const one = e => {
      const b = el('button', {class: 'gchip genemy' + (/boss/i.test(e.kind || '') ? ' boss' : ''), type: 'button', 'aria-expanded': 'false', title: pick(e.name),
        onclick: () => {
          if (open === b) { card.hidden = true; b.setAttribute('aria-expanded', 'false'); open = null; return }
          open?.setAttribute('aria-expanded', 'false'); open = b; b.setAttribute('aria-expanded', 'true');
          card.replaceChildren(enemyCard(e)); card.hidden = false;
        }},
        pic(e.icon, 'geico'), el('span', {class: 'gcn', lang: LANG_TAGS[lang()], text: pick(e.name)}), e.lv ? el('b', {text: 'Lv.' + e.lv}) : null, e.n > 1 ? el('b', {text: '×' + e.n}) : null);
      return b;
    };
    return el('div', {class: 'gwaves'}, ...waves.map((w, i) => el('div', {class: 'gwave'}, el('span', {class: 'gwn', text: waves.length > 1 ? 'W' + (i + 1) : 'Enemy'}), el('div', {class: 'gchips'}, ...w.map(one)))), card);
  }
  // a node's drops in the enemies' box: chance drops (highest first), the rune (its pool opens with each rune's chance), every clear
  function dropRows(drops) {
    const line = (label, ...chips) => el('div', {class: 'gwave'}, el('span', {class: 'gwn', text: label}), el('div', {class: 'gchips'}, ...chips));
    const random = drops.filter(d => !d.pool && d.p < 100).sort((a, b) => b.p - a.p), runes = drops.filter(d => d.pool), sure = drops.filter(d => !d.pool && d.p >= 100);
    return el('div', {class: 'gwaves gdrops'},
      random.length ? line('Drops', ...random.map(chip)) : null,
      runes.length ? line('Rune', ...runes.map(chip)) : null,
      sure.length ? line('Always', ...sure.map(chip)) : null);
  }
  function farmList(nodes) {
    const out = [], chapters = new Map();
    for (const n of nodes) {
      const key = pick(n.chapter) || n.kind;
      if (!chapters.has(key)) chapters.set(key, []);
      chapters.get(key).push(n);
    }
    for (const [title, list] of chapters) {
      out.push(el('h3', {class: 'gsec', text: title}));
      out.push(el('div', {class: 'gfarm'}, ...list.map(n => {
        return el('article', {class: 'gnode'},
          el('header', {}, el('span', {class: 'gnn', text: n.n || ''}), el('div', {}, rich('h4', n.title), el('small', {text: [n.kind, n.cost ? pick(n.cost[0]) + ' ' + n.cost[1] : ''].filter(Boolean).join(' · ')}))),
          n.enemies?.length ? enemyRows(n.enemies) : null,
          dropRows(n.drops),
          n.first ? el('details', {class: 'gfirst'}, el('summary', {text: 'First clear'}),
            ...Object.entries(n.first).map(([rank, list]) => el('div', {class: 'grank'}, el('b', {text: rank}), el('div', {class: 'gchips'}, ...list.map(chip))))) : null);
      })));
    }
    return out;
  }

  /* ---------- runes ---------- */
  const SHAPE = {Triangle: '△', Rectangle: '▭', Pentagon: '⬠', Hexagon: '⬡', Octagon: '⯃', CrossStar: '✦'};
  const shapeName = s => s.replace('CrossStar', 'Cross star');
  // a rune's colour is its slot shape (Icon_RuneType_<Shape>)
  const COLOR = {Triangle: 'red', Rectangle: 'gold', Pentagon: 'purple', Hexagon: 'green', Octagon: 'blue', CrossStar: 'silver'};
  const shapeLabel = s => s ? (SHAPE[s] || '') + ' ' + shapeName(s) + (COLOR[s] ? ' · ' + COLOR[s] : '') : 'Any slot';
  // how each effect works in battle (read from the battle code; see WORKLOG)
  const EFFECT_NOTE = {
    1: '% of base Attack. Attack drives HP damage.',
    3: 'Adds to Crit Rate (most start at 10%). Crit chance = Crit Rate − target’s Crit Rate Resistance.',
    4: 'Adds to Crit Damage (most start at 50%). A crit deals ×(1 + Crit Damage − target’s Crit Damage Resistance).',
    5: 'Chance for each direct hit to land again as an exact copy: same damage, BP damage and crit. Every 100% is a sure extra hit. Rolls per hit and per target; not on Burn or other bonus damage.',
    6: 'Raises the damage caps for skills and Ultimates, not Attack. Matters only when hits are capped.',
    7: '% of base Strike. Strike drives BP damage.',
    8: '% more Ultimate gauge regained each round (most regain 200).',
    9: 'Adds Insight (base 0). Insight 1,000 = −1 Normal Skill cooldown; 3,000 −2, 6,000 −3, 10,000 −4, 15,000 −5. Runes reach 1,850 at most, so 13★ is the first step that counts. The cut applies once on use, not every turn.',
    1003: 'Subtracted from enemies’ Crit Rate and Crit Damage when they hit this magician.',
    1004: 'Crit Rate and Crit Damage. Not the Insight from Ability Haste.',
    1006: 'Attack % plus Additional Hit Chance (extra copies of direct hits).',
  };
  function runesView(runes) {
    const effects = new Map(C.effects.map(e => [e.id, e]));
    const effName = id => (pick(effects.get(id)?.name) || id).replace(/ Increase$/, '');
    // "Attack 3★, HP 3★" -> "Attack, HP · 3★" when the points match
    const effList = list => new Set(list.map(x => x[1])).size === 1 ? list.map(([id]) => effName(id)).join(', ') + ' · ' + list[0][1] + '★' : list.map(([id, n]) => effName(id) + ' ' + n + '★').join(', ');
    const stepText = s => s[0] + '★ ' + (s[1] != null ? '+' + s[1] + '%' : '+' + s[2]);
    const table = el('table', {class: 'gstats geff'},
      el('thead', {}, el('tr', {}, el('th', {text: 'Effect'}), el('th', {text: 'Star Points'}))),
      el('tbody', {}, ...C.effects.map(e => el('tr', {}, el('th', {}, el('span', {class: 'geffn'}, pic(e.icon, 'gico'), el('span', {lang: LANG_TAGS[lang()], text: pick(e.name)}))),
        el('td', {}, ...e.parts.map(part => el('div', {}, e.parts.length > 1 ? el('b', {lang: LANG_TAGS[lang()], text: pick(part.stat) + ' '}) : null, part.steps.map(stepText).join(' · '))),
          EFFECT_NOTE[e.id] ? el('p', {class: 'geffnote', text: EFFECT_NOTE[e.id]}) : null)))));
    const card = r => el('article', {class: 'gcard gitem grune', 'data-shape': r.shape || ''}, image(r.icon, 'gpic'), el('div', {class: 'gbody'},
      rich('h3', r.name),
      el('p', {class: 'ptags'}, el('span', {class: 'tag', text: r.rarity}), el('span', {class: 'tag', text: 'Tier ' + r.tier}), r.shape ? el('span', {class: 'tag', text: (SHAPE[r.shape] || '') + ' ' + shapeName(r.shape) + ' slot'}) : null),
      r.main?.length ? row('Main', el('span', {class: 'geffn'}, pic(effects.get(r.main[0][0])?.icon, 'gico'), el('span', {text: effList(r.main)}))) : null,
      r.extra?.length ? row('Plus 1 of', el('span', {class: 'gsmall2', text: effList(r.extra)})) : null));
    // one section per shape (= colour); inside, runes with the same glyph and effect sit together, highest tier first
    const sections = [];
    for (const shape of [...new Set(runes.map(r => r.shape || ''))]) {
      const part = runes.filter(r => (r.shape || '') === shape);
      sections.push(el('h3', {class: 'gsec grunek', 'data-shape': shape}, el('i'), shapeLabel(shape), el('span', {class: 'n', text: part.length})),
        el('div', {class: 'ggrid'}, ...part.map(card)));
    }
    return [el('details', {class: 'pblock', open: !query}, el('summary', {}, 'Effects', el('span', {class: 'n', text: C.effects.length})),
        el('p', {class: 'geffintro', text: 'Equipped runes give Star Points to effects. Each step reached stacks on the steps before it.'}), table),
      ...sections];
  }

  /* ---------- guide ---------- */
  const GUIDE_CAT = {PLAY: 'Battle', SYSTEM: 'Systems', CONTENT: 'Content'};
  // every page sits in the same grid cell; only the current one shows, so the card keeps its tallest page's height
  function guideCard(t) {
    let i = 0;
    const pages = t.pages.map(p => el('div', {class: 'gp'}, p.img ? image(p.img, 'gshot') : null,
      el('div', {}, p.t && plain(p.t) !== plain(t.title) ? rich('h4', p.t) : null, p.d ? rich('p', p.d, 'gtext') : null)));
    const box = el('div', {class: 'gpage'}, ...pages), count = el('span', {class: 'gpn'});
    const draw = () => { pages.forEach((p, n) => p.classList.toggle('on', n === i)); count.textContent = (i + 1) + ' / ' + t.pages.length };
    draw();
    const nav = t.pages.length > 1 ? el('div', {class: 'gpager'},
      el('button', {class: 'btn ghost icon small', type: 'button', 'aria-label': 'Previous page', onclick: () => { i = (i + t.pages.length - 1) % t.pages.length; draw() }}, '‹'), count,
      el('button', {class: 'btn ghost icon small', type: 'button', 'aria-label': 'Next page', onclick: () => { i = (i + 1) % t.pages.length; draw() }}, '›')) : null;
    return el('article', {class: 'gguide'}, el('header', {}, rich('h3', t.title), nav), box);
  }

  /* ---------- shell ---------- */
  const TABS = [['items', 'Items'], ['farming', 'Farming'], ['runes', 'Runes'], ['artifacts', 'Artifacts'], ['vignettes', 'Vignettes'], ['guide', 'Guide']];
  const GROUPS = {items: ITEM_GROUPS, farming: ['Normal quest', 'Hard quest', 'Very hard quest', 'Simulation Room'], runes: Object.keys(COLOR), guide: ['PLAY', 'SYSTEM', 'CONTENT']};
  const groupLabel = g => GUIDE_CAT[g] || (COLOR[g] ? shapeLabel(g) : '') || g.replace(/ quest$/, '');
  function renderBar() {
    const bar = $('geartabs'); bar.replaceChildren();
    for (const [id, label] of TABS)
      bar.append(el('button', {type: 'button', 'aria-pressed': String(tab === id), text: label, onclick: () => { tab = id; group = ''; query = ''; rarity = ''; render() }}));
    const filters = el('span', {class: 'gfilters'});
    if (GROUPS[tab]) {
      const sel = el('select', {'aria-label': 'Group', onchange: e => { group = e.target.value; renderList() }},
        el('option', {value: '', text: 'All'}), ...GROUPS[tab].map(g => el('option', {value: g, text: groupLabel(g)})));
      sel.value = group; filters.append(sel);
    }
    if (tab !== 'guide' && tab !== 'farming') {
      const r = el('select', {'aria-label': 'Rarity', onchange: e => { rarity = e.target.value; renderList() }}, ...['', 'SSR', 'SR', 'R', 'N'].map(x => el('option', {value: x, text: x || 'All rarities'})));
      r.value = rarity; filters.append(r);
    }
    let timer;
    filters.append(el('input', {type: 'search', placeholder: tab === 'farming' ? 'Find a drop' : 'Search', value: query, 'aria-label': 'Search',
      oninput: e => { query = e.target.value; clearTimeout(timer); timer = setTimeout(renderList, 180) }}));
    bar.append(filters);
  }
  function renderList() {
    const root = $('gearbody'); root.replaceChildren();
    const q = query.trim().toLowerCase(), has = (...parts) => !q || parts.join(' ').toLowerCase().includes(q);
    if (['items', 'farming', 'runes', 'guide'].includes(tab) && !C) { root.append(el('p', {class: 'meta', text: loading ? 'Loading…' : 'Could not load the compendium.'})); return }
    if (tab === 'items') {
      const list = C.items.filter(i => (!group || i.cat === group) && (!rarity || i.rarity === rarity) && has(plain(i.name), plain(i.desc), i.sub || ''));
      for (const g of ITEM_GROUPS) {
        const part = list.filter(i => i.cat === g);
        if (part.length) root.append(el('h3', {class: 'gsec', text: g}), el('div', {class: 'ggrid'}, ...part.map(itemCard)));
      }
    } else if (tab === 'farming') {
      const list = C.farming.filter(n => (!group || n.kind.toLowerCase() === group.toLowerCase()) && has(plain(n.title), ...n.drops.map(d => plain(d.name)), ...(n.enemies || []).flat().map(e => plain(e.name))));
      root.append(...farmList(list));
    } else if (tab === 'runes') {
      const list = C.runes.filter(r => (!group || r.shape === group) && (!rarity || r.rarity === rarity) && has(plain(r.name), r.shape || ''));
      root.append(...runesView(list));
    } else if (tab === 'guide') {
      const list = C.guide.filter(t => (!group || t.cat === group) && has(plain(t.title), ...t.pages.map(p => plain(p.t) + ' ' + plain(p.d))));
      for (const cat of GROUPS.guide) {
        const part = list.filter(t => t.cat === cat);
        if (part.length) root.append(el('h3', {class: 'gsec', text: GUIDE_CAT[cat]}), el('div', {class: 'ggrid gguides'}, ...part.map(guideCard)));
      }
    } else {
      const items = GEAR[tab].filter(i => (!rarity || i.rarity === rarity) && has(plain(i.name), plain(i.desc), ...(i.skills || []).map(s => plain(s.desc)), who(i.owner || '')));
      root.append(el('div', {class: 'ggrid'}, ...items.map(i => gearCard(i, tab))));
    }
  }
  function render() { renderBar(); renderList() }
  function load() {
    if (C || loading) return loading;
    loading = fetch('ui/compendium.json?v=7').then(r => r.ok ? r.json() : null).catch(() => null).then(d => { C = d; loading = null; if ($('gear').open) renderList() });
    return loading;
  }
  $('gear-button').hidden = false;
  $('gear-button').onclick = () => { load(); render(); $('gear').showModal() };
  $('gear-close').onclick = close;
  $('gear').addEventListener('click', e => { if (e.target === $('gear')) close() });
  L.onLanguage?.(() => { if ($('gear').open) render() });
  // Open the compendium on one item (profiles' gifts and upgrade materials link here)
  async function openItem(id) {
    tab = 'items'; group = ''; rarity = ''; query = '';
    if (!$('gear').open) $('gear').showModal();
    render(); await load(); renderList();
    const card = [...$('gearbody').querySelectorAll('[data-item]')].find(c => c.dataset.item.split(' ').includes(String(id)));
    if (card) { card.scrollIntoView({block: 'center'}); card.classList.remove('gflash'); void card.offsetWidth; card.classList.add('gflash') }
  }
  window.AstraeCompendium = {load, openItem, get data() { return C }};
})();
