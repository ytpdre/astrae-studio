// Battle voice lines for the 3D Studio's animations (tools/build_voices.py -> assets/voices.json: each costume's voice
// events and their variants). The battle code, not the tables, decides which event an action fires, so animations are
// linked by the game's own names: skills to their skill events (NS01 -> Battle_NormalSkill01 ...), and the rest as
// Voice_EventTrigger pairs them (break -> groan, retire -> death, hit -> damage, victory, Dominion). A line starts with
// its animation; in the game one variant is picked at random, here they are played in turn.
const RULES = [
  [/^Skill_NS0(\d)_Attack/, m => ['Battle_NormalSkill0' + m[1]]],
  [/^Skill_US01_(CutScene01|Attack01)$/, () => ['Battle_UltimateSkill01']],
  [/^Skill_SSE01_Attack/, () => ['Battle_SSE01']],
  [/^Dominion_Start01$/, () => ['Battle_Dominion01']],
  [/^Break_Start01$/, () => ['Battle_Groan01']],
  [/^Retire01$/, () => ['Battle_Death01']],
  [/^Reaction_(Break)?Damaged_Start/, () => ['Battle_DamageWeak01', 'Battle_DamageNormal01']],
  [/^Reaction_(Airborne|Thrust)_Start/, () => ['Battle_DamageStrong01']],
  [/^Victory01_Start01$/, () => ['Battle_Victory01']],
  [/^IntroReady01$/, () => ['Battle_Intro01']],
  [/^Costume_Intro01$/, () => ['CostumeRoom_Intro_001']],
];

let data = null;
export function loadVoices() {
  data ||= fetch('assets/voices.json?v=1').then(r => r.ok ? r.json() : {}).catch(() => ({}));
  return data;
}
// the lines an animation of a model variant plays: [file, ...] (variants of all its events), or []
export function linesFor(all, variant, clip) {
  const events = all?.[variant];
  if (!events || !clip) return [];
  const name = clip.startsWith(variant + '_') ? clip.slice(variant.length + 1) : clip;
  for (const [re, pick] of RULES) {
    const m = name.match(re);
    if (m) return pick(m).flatMap(e => events[e] || []);
  }
  return [];
}

// One voice at a time, as the game's voice channel; each play of an animation takes its next variant
export function createVoicePlayer() {
  let audio = null, on = true;
  const turn = new Map(), played = new Map();     // animation -> index of the variant to play next / last played
  return {
    get on() { return on },
    set on(value) { on = !!value; if (!on) this.stop() },
    // the variant that plays next for this animation (0-based) and how many there are
    position(key, count) { return count ? (turn.get(key) || 0) % count : 0 },
    last(key) { return played.get(key) },
    play(key, lines, volume = 1) {
      this.stop();
      if (!on || !lines.length) return;
      const i = this.position(key, lines.length);
      audio = new Audio(lines[i].split('/').map((p, n) => n ? encodeURIComponent(p) : p).join('/'));
      audio.volume = volume; audio.play().catch(() => {});
      played.set(key, i); turn.set(key, (i + 1) % lines.length);
    },
    stop() { if (audio) { audio.pause(); audio = null } },
  };
}
