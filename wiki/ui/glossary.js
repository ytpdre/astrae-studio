// Combat glossary for the Library: short explanations of the game's battle terms, shown as a small card when a
// marked term is hovered, focused or tapped, and as a searchable sheet (the ⓘ beside Stats and Skills).
// Every explanation follows the game's own text (see the note above the list).
'use strict';
(() => {
  // Each entry follows the game's own text (Localize_* tables: effect tooltips, tutorials, item descriptions).
  // Attack → HP and Strike → BP are also borne out by the stat tables: Breakers carry about six times the
  // Strike-to-Attack ratio of Attackers.
  const G = [
    // [id, group, title, explanation, words that mark it in English game text]
    ['attack', 'Stats', 'Attack', 'Damage to HP.', ['Attack']],
    ['strike', 'Stats', 'Strike', 'Damage to BP. Breaks enemies.', ['Strike']],
    ['hp', 'Stats', 'HP', 'Health.', ['HP', 'Max HP']],
    ['bp', 'Stats', 'BP', 'Break gauge. At zero, the target is in Break.', ['BP', 'Max BP']],
    ['defense', 'Stats', 'Defense', 'Reduces damage taken.', ['Defense']],
    ['defpen', 'Stats', 'Defense penetration', 'Ignores part of the target’s Defense.', ['Defense Penetration']],
    ['critrate', 'Stats', 'Critical rate', 'Chance of a critical hit.', ['Critical Rate']],
    ['critdmg', 'Stats', 'Critical damage', 'Bonus damage on a critical hit.', ['Critical Damage']],
    ['critrateres', 'Stats', 'Critical rate resistance', 'Lowers enemies’ chance to crit you.', ['Critical Rate Resistance']],
    ['critdmgres', 'Stats', 'Critical damage resistance', 'Lowers critical damage taken.', ['Critical Damage Resistance']],
    ['skillcap', 'Stats', 'Skill damage cap', 'Damage limit for non-ultimate skills (Max Skill Attack).', ['Max Skill Attack']],
    ['ultcap', 'Stats', 'Ultimate damage cap', 'Damage limit for Ultimate Skills (Max US Attack).', ['Max US Attack']],
    ['initialus', 'Stats', 'Starting ultimate gauge', 'US Points at the start of battle.', ['Initial US Points']],
    ['usregen', 'Stats', 'Ultimate gauge charge', 'US Points recovered each round.', ['US Point Recovery']],
    ['types', 'Stats', 'Types', 'Caelum, Terra, Homines, Nox, Lux, Chaos. Every magician has one; every target is weak, normal, resistant or immune to each.', ['Type', 'Weakness', 'Resistance', 'Immunity']],
    ['dtr', 'Stats', 'Damage Taken Reduction', 'Cuts damage taken by a percentage.', ['Damage Taken Reduction']],

    ['round', 'Battle', 'Round', 'One Action Phase, then one Engage Phase.', ['Round']],
    ['actionphase', 'Battle', 'Action Phase', 'Choose each ally’s action. Skills cost AP.', ['Action Phase']],
    ['engagephase', 'Battle', 'Engage Phase', 'Chosen actions clash. Win to act; lose and the enemy’s action lands.', ['Engage Phase']],
    ['normalaction', 'Battle', 'Normal Action', 'Enemy attack beaten by a Basic, Normal or Ultimate Skill.', ['Normal Action']],
    ['specialaction', 'Battle', 'Special Action', 'Enemy action only a Tag Special Skill beats.', ['Special Action']],
    ['break', 'Battle', 'Break', 'Takes increased damage. Breakers cause it; tag in an Attacker to follow up.', ['Break']],
    ['uspoints', 'Battle', 'US Points', 'Fill the ultimate gauge; full means the Ultimate Skill is ready.', ['US Points', 'US Point']],
    ['ap', 'Battle', 'AP', 'Spent to keep attacking after winning an Engagement.', ['AP']],
    ['engagement', 'Battle', 'Engagement', 'When actions collide. Win it to keep attacking.', ['Engagement']],
    ['bs', 'Battle', 'Basic Skill', 'Lowers the Normal Skill’s cooldown.', ['Basic Skill']],
    ['ns', 'Battle', 'Normal Skill', 'Main active skill, with a cooldown.', ['Normal Skill']],
    ['us', 'Battle', 'Ultimate Skill', 'Needs full US Points.', ['Ultimate Skill']],
    ['cs', 'Battle', 'Counter Skill', 'Timed answer to a Preemptive Attack.', ['Counter Skill']],
    ['preemptive', 'Battle', 'Preemptive Attack', 'Neutralised by a well-timed Counter Skill.', ['Preemptive Attack']],
    ['ss', 'Battle', 'Tag Special Skill', 'Stops an enemy Special Action; usable from the back row.', ['Tag Special Skill']],
    ['tagdef', 'Battle', 'Tag Defense Skill', 'Blocks an attack while tagging in.', ['Tag Defense Skill']],
    ['uninterruptible', 'Battle', 'Uninterruptible Action', 'Can’t be won in an Engagement. Mitigate it with Tag Defense or a sturdy tag-in.', ['Uninterruptible Action']],
    ['dominion', 'Battle', 'Dominion Skill', 'Declaration of Dominion (領地宣言). Usable once its conditions are met; resets the caster’s cooldowns and adds buffs.', ['Dominion Skill', 'Declaration of Dominion']],

    // roles: the game's own role descriptions (Localize_UI), shortened
    ['attacker', 'Roles', 'Attacker', 'Heavy damage to one target.', ['Attacker']],
    ['sweeper', 'Roles', 'Sweeper', 'Damage to several enemies.', ['Sweeper']],
    ['breaker', 'Roles', 'Breaker', 'Puts enemies into Break; can stop powerful Special Actions.', ['Breaker']],
    ['defender', 'Roles', 'Defender', 'Blocks enemy attacks and protects allies.', ['Defender']],
    ['supporter', 'Roles', 'Support', 'Buffs allies and debuffs enemies.', ['Supporter', 'Support']],
    ['anchor', 'Roles', 'Anchor', 'Shapes the battlefield with a unique Dominion Skill effect.', ['Anchor']],

    // growth: the game's help pages (Information: Kleis, Magic Node, Artifact, Vignette Formation)
    ['kleis', 'Growth', 'Kleis', 'A magician’s key. Runes go into its slots by shape; sets open at Lv 10, 30 and 50.', ['Kleis']],
    ['rune', 'Growth', 'Rune', 'Enchanted onto a Kleis. Adds Star Points to its effects.', ['Rune', 'Runes']],
    ['starpoints', 'Growth', 'Star Points', 'Rune points per effect; each threshold adds a bonus.', ['Star Points', 'Star Point']],
    ['magicnode', 'Growth', 'Magic Node', 'Unlocked with Magician Cards; each enhances the magician.', ['Magic Node', 'Magic Nodes']],
    ['magiciancard', 'Growth', 'Magician Card', 'Earned as the bond deepens; unlocks Magic Nodes.', ['Magician Card', 'Magician Cards']],
    ['artifact', 'Growth', 'Artifact', 'Equipment that enhances a magician. Signature ones work the same.', ['Artifact', 'Artifacts']],
    ['vignette', 'Growth', 'Vignette', 'Up to 3 per party; effects apply to every magician.', ['Vignette', 'Vignettes']],

    ['fracture', 'Effects', 'Fracture', '−1% Defense per stack (max 5). +500% damage when consumed.', ['Fracture']],
    ['curse', 'Effects', 'Curse', '−0.1% Attack and Strike per stack (max 99).', ['Curse']],
    ['burn', 'Effects', 'Burn', '25% damage each round end (max tier 30).', ['Burn']],
    ['scorch', 'Effects', 'Scorch', '150% of the Burn damage × remaining rounds at once, then clears Burn.', ['Scorch']],
    ['chain', 'Effects', 'Chain', 'At 4 stacks: +750% damage, then clears.', ['Chain']],
    ['magicchain', 'Effects', 'Magic Chain', 'Each time the holder attacks: +100% damage from the caster’s stats, using a stack (max 50).', ['Magic Chain']],
    ['shield', 'Effects', 'Shield', 'Absorbs HP and BP damage.', ['Shield']],
    ['guard', 'Effects', 'Guard', '+50% Damage Taken Reduction.', ['Guard']],
    ['focus', 'Effects', 'Focus', 'Readies a strong attack; less damage taken meanwhile.', ['Focus']],
    ['assault', 'Effects', 'Assault', 'A Special Action normal means can’t block.', ['Assault']],
    ['assaultblock', 'Effects', 'Assault Block', 'Blocks Assault and wins the clash.', ['Assault Block']],
    ['protection', 'Effects', 'Protection', 'Lets the skill answer an Uninterruptible Action; stays active for the round.', ['Protection']],
    ['plunder', 'Effects', 'Plunder', 'Lowers the target’s stats, raises the caster’s.', ['Plunder']],
    ['leech', 'Effects', 'Vitality Leech', 'Lowers Attack, Strike and Defense.', ['Vitality Leech']],
    ['frozenforest', 'Effects', 'Frozen Forest', 'Extra damage whenever the target uses a skill.', ['Frozen Forest']],
    ['manarelease', 'Effects', 'Mana Release', '+1 base AP per 2 stacks (max 4).', ['Mana Release']],
    ['partdestruction', 'Effects', 'Part Destruction', 'A boss part breaks once enough BP damage builds up on it.', ['Part Destruction']],
    ['atletria', 'Effects', 'Atletria’s Will', '+200% damage per Lodged Spear, then removes them.', ["Atletria's Will", 'Atletria’s Will']],

    ['lodgedspear', 'Character resources', 'Lodged Spear', 'Mai’s resource (max 20).', ['Lodged Spear']],
    ['greekfire', 'Character resources', 'Greek Fire', 'Akina’s resource (max 3).', ['Greek Fire']],
    ['plush', 'Character resources', 'Plush Doll', 'Shion’s resource (max 4); her Normal Skill 1 turns it into ally US Points.', ['Plush Doll']],
    ['temporal', 'Character resources', 'Temporal Trace', 'Souka’s resource (max 10); her ultimate spends it for extra AP.', ['Temporal Trace']],
    ['theurgist', 'Character resources', 'Theurgist’s Light', 'Nono’s resource (max 10).', ["Theurgist's Light", 'Theurgist’s Light']],
    ['ritual', 'Character resources', 'Ancient Shrine Maiden’s Ritual', 'Riria’s resource (max 60).', ["Ancient Shrine Maiden's Ritual", 'Ancient Shrine Maiden’s Ritual']],
    ['cherry', 'Character resources', 'Cherry Blossom Mark', 'Kanon’s resource (max 1); removes a Curse stack.', ['Cherry Blossom Mark']],
    ['callingcard', 'Character resources', 'Phantom Thief’s Calling Card', 'Moa’s resource.', ["Phantom Thief's Calling Card", 'Phantom Thief’s Calling Card']],
    ['jewels', 'Character resources', 'Mayoi’s jewels', 'Ruby +Attack, Emerald +Strike, Topaz +Critical rate. Diamond gives all three.', ['Ruby', 'Emerald', 'Topaz', 'Diamond']],
  ];
  const TYPES = ['Caelum', 'Terra', 'Homines', 'Nox', 'Lux', 'Chaos'], CH = window.ASTRAE_TEXT?.chars || {};
  for (const type of TYPES) {
    const who = Object.values(CH).filter(c => c.playable && c.costumes?.length && !/^2029/.test(c.release || '') && (c.element === type || (type === 'Nox' && c.element === 'NoX')))
      // given name: Japanese names put it last ("Tanaka Erin"); names written with ・ in Japanese put it first ("Sigrid Ulvhern")
      .map(c => { const n = Array.isArray(c.names) ? c.names : [c.names?.kr, c.names?.jp, c.names?.en], en = n[2] || c.name || ''; return /・/.test(n[1] || '') ? en.split(' ')[0] : en.split(' ').pop() });
    G.splice(G.findIndex(g => g[1] === 'Growth'), 0, [type.toLowerCase(), 'Types', type, type + '-type magic.' + (who.length ? ' Magicians: ' + who.join(', ') + '.' : ''), [type]]);
  }
  const BY_ID = Object.fromEntries(G.map(([id, group, title, text]) => [id, {id, group, title, text}]));
  // Stat keys (CharacterStat) to entries, for the Stats panel's labels.
  const STAT_TERM = {AttackPower: 'attack', StrikePower: 'strike', MaxHP: 'hp', MaxBP: 'bp', DefensePoint: 'defense', DefensePenetrationRate: 'defpen',
    MaxGeneralDamage: 'skillcap', MaxUltimateDamage: 'ultcap', InitialUSCost: 'initialus', USCostRegenPoint: 'usregen', CriticalChanceRate: 'critrate',
    CriticalResistRate: 'critrateres', CriticalDamageRate: 'critdmg', CriticalDamageResistRate: 'critdmgres'};
  // English game text: longest words first so "Magic Chain" wins over "Chain"; whole words only.
  const WORDS = G.flatMap(([id, , , , words]) => words.map(w => [w, id])).sort((a, b) => b[0].length - a[0].length);
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const PATTERN = new RegExp('(?<![\\w-])(' + WORDS.map(([w]) => esc(w)).join('|') + ')(?![\\w-])', 'g');
  const WORD_ID = new Map(WORDS);

  function term(label, id) {
    if (!BY_ID[id]) return document.createTextNode(label);
    const s = document.createElement('span');
    s.className = 'gterm'; s.tabIndex = 0; s.dataset.term = id; s.textContent = label;
    s.setAttribute('role', 'button'); s.setAttribute('aria-label', label + ': what it means');
    return s;
  }
  // Mark the first mention of each term in a block of English game text.
  function decorate(root) {
    if (!root || (root.closest?.('[lang]')?.lang || root.lang) !== 'en' || root.matches?.('b,h3,h4,h5')) return root;   // names explain themselves
    const seen = new Set(), walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: n => n.parentElement.closest('.gterm,button,a,select,option,h3,h4,h5') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT});
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const node of nodes) {
      const text = node.nodeValue; let last = 0, out = null; PATTERN.lastIndex = 0; let m;
      while ((m = PATTERN.exec(text))) {
        const id = WORD_ID.get(m[1]);
        if (!id || seen.has(id)) continue;
        seen.add(id); out ||= document.createDocumentFragment();
        out.append(text.slice(last, m.index), term(m[1], id)); last = m.index + m[1].length;
      }
      if (out) { out.append(text.slice(last)); node.replaceWith(out) }
    }
    return root;
  }

  /* ---------- the card ---------- */
  const card = document.createElement('div');
  card.className = 'glcard'; card.setAttribute('role', 'tooltip'); card.id = 'glcard'; card.hidden = true;
  let current = null, timer = 0;
  function show(t) {
    const e = BY_ID[t.dataset.term]; if (!e) return;
    if (!card.isConnected) document.body.append(card);
    // Inside an open <dialog> the card must live in the dialog's top layer to be seen.
    const host = t.closest('dialog[open]') || document.body; if (card.parentNode !== host) host.append(card);
    card.replaceChildren(Object.assign(document.createElement('b'), {textContent: e.title}), Object.assign(document.createElement('span'), {textContent: e.text}));
    card.hidden = false; current = t; t.setAttribute('aria-describedby', 'glcard');
    const r = t.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
    const left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const above = r.top - h - 8 > 8;
    card.style.left = left + 'px'; card.style.top = (above ? r.top - h - 8 : r.bottom + 8) + 'px';
    card.style.setProperty('--ax', (r.left + r.width / 2 - left) + 'px'); card.classList.toggle('below', !above);
  }
  function hide() { if (current) current.removeAttribute('aria-describedby'); card.hidden = true; current = null }
  const fine = matchMedia('(hover: hover)');
  document.addEventListener('mouseover', e => { const t = e.target.closest?.('[data-term]'); if (!t || !fine.matches) return; clearTimeout(timer); timer = setTimeout(() => show(t), 120) });
  document.addEventListener('mouseout', e => { if (e.target.closest?.('[data-term]')) { clearTimeout(timer); timer = setTimeout(hide, 80) } });
  document.addEventListener('focusin', e => { const t = e.target.closest?.('[data-term]'); if (t) show(t) });
  document.addEventListener('focusout', e => { if (e.target.closest?.('[data-term]')) hide() });
  document.addEventListener('click', e => {      // touch: tap a term to open, tap elsewhere to close
    const t = e.target.closest?.('[data-term]');
    if (t) { e.preventDefault(); e.stopPropagation(); current === t ? hide() : show(t) } else if (current) hide();
  }, true);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && current) { e.stopPropagation(); hide() } }, true);
  addEventListener('scroll', hide, true); addEventListener('resize', hide);

  /* ---------- the sheet ---------- */
  let sheet = null;
  function openSheet(focusId) {
    if (!sheet) {
      sheet = document.createElement('dialog'); sheet.className = 'gsheet'; sheet.setAttribute('aria-label', 'Combat glossary');
      const search = Object.assign(document.createElement('input'), {type: 'search', placeholder: 'Search terms', className: 'input'});
      const close = Object.assign(document.createElement('button'), {type: 'button', className: 'btn ghost small', textContent: 'Close', onclick: () => sheet.close()});
      const head = document.createElement('header'); head.append(Object.assign(document.createElement('h3'), {textContent: 'Combat glossary'}), close);
      const list = document.createElement('div'); list.className = 'glist';
      const render = () => {
        const q = search.value.trim().toLowerCase(); list.replaceChildren();
        for (const group of [...new Set(G.map(g => g[1]))]) {
          const items = G.filter(g => g[1] === group && (!q || (g[2] + ' ' + g[3]).toLowerCase().includes(q)));
          if (!items.length) continue;
          const dl = document.createElement('dl');
          for (const [id, , title, text] of items) {
            const row = document.createElement('div'); row.dataset.id = id;
            row.append(Object.assign(document.createElement('dt'), {textContent: title}), Object.assign(document.createElement('dd'), {textContent: text}));
            dl.append(row);
          }
          list.append(Object.assign(document.createElement('h4'), {textContent: group}), dl);
        }
        if (!list.children.length) list.append(Object.assign(document.createElement('p'), {className: 'gnone', textContent: 'No term matches.'}));
      };
      search.oninput = render; render();
      sheet.append(head, search, list);
      sheet.addEventListener('click', e => { if (e.target === sheet) sheet.close() });
      (document.querySelector('dialog[open]') || document.body).append(sheet);
    }
    const host = document.querySelector('dialog[open]:not(.gsheet)') || document.body; if (sheet.parentNode !== host) host.append(sheet);
    sheet.showModal();
    if (focusId) sheet.querySelector(`[data-id="${focusId}"]`)?.scrollIntoView({block: 'center'});
  }
  // The small ⓘ for section headings: opens the sheet without toggling the section.
  function button(focusId) {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'ginfo'; b.title = 'Combat glossary'; b.setAttribute('aria-label', 'Combat glossary'); b.textContent = 'i';
    b.onclick = e => { e.preventDefault(); e.stopPropagation(); openSheet(focusId) };
    return b;
  }

  window.AstraeGlossary = {term, decorate, button, open: openSheet, statTerm: k => STAT_TERM[k]};
})();
