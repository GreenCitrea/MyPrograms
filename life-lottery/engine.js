// Life Lottery game engine.
// Pure logic: no DOM, no storage, no network. Every function takes the state
// object, mutates it in place, and returns events for the UI to show.
// Time and randomness are injected so the same module runs in the browser,
// in tests, and later inside the React Native app.

export const ROLL = 4;     // a day rolls over at 4:00 AM
export const NOON = 12;    // Shield blocks credit last night until noon
export const CUTOFF = 19;  // 7:00 PM soft-reward cutoff
export const PITY = 5;     // Quick Hits in a row before a guaranteed bigger tier

export const TIERS = [
  {k: 'qh', name: 'Quick Hit', jar: 2},
  {k: 'dd', name: 'Double Drop', jar: 5},
  {k: 'ct', name: 'Cheap Treat', jar: 3},
  {k: 'jp', name: 'Jackpot', jar: 25}];

export const CATS = {mind: 'Mind and career', body: 'Body and vitality', shield: 'Evening shield'};

export const PATHS = {
  'morning set priority': 'Ship #1 priority before 11 AM, no phone first',
  'study block': '90-min deep work + publish 1 tangible artifact',
  'reading block': 'Read 30 min + write a 3-bullet synthesis',
  'gym': 'Progressive overload: log +1 rep or more weight',
  'skincare': 'Full AM/PM barrier routine + retinoid + SPF reapply',
  'take vitamins & creatine': 'Hit 100g+ protein + creatine + vitamins',
  'no sugar day': 'Whole-food clean day, zero ultra-processed',
  'bedtime': 'Phone outside the bedroom by 10 PM + 8h sleep',
  'no dating apps': 'Attend 1 recurring offline social or fitness group'};

/* ---------- dates ---------- */
const pad = n => String(n).padStart(2, '0');
export const keyOf = d => { const x = new Date(d.getTime() - ROLL * 36e5); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; };
export const num = k => { const [y, m, d] = k.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / 864e5); };
export const keyNum = n => { const d = new Date(n * 864e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`; };
export const isMorning = now => { const h = now.getHours(); return h >= ROLL && h < NOON; };
export const isEve = now => { const h = now.getHours(); return h >= CUTOFF || h < ROLL; };
export const uid = () => Math.random().toString(36).slice(2, 9);
const round2 = n => Math.round(n * 100) / 100;
const pickFrom = (a, rng) => a.length ? a[Math.floor(rng() * a.length)] : '';

/* ---------- state ---------- */
export const CLIP_QUERIES = ['thirst trap', 'male model', 'hot guy edit', 'male model runway', 'fitness model men'];

export function fresh(now = new Date()) {
  const t = keyOf(now);
  const b = (name, cat) => ({id: uid(), name, cat, created: t});
  return {v: 1, savedAt: 0,
    blocks: [b('Morning set priority', 'mind'), b('Study block', 'mind'), b('Reading block', 'mind'),
      b('Gym', 'body'), b('Skincare', 'body'), b('Take vitamins & creatine', 'body'), b('No sugar day', 'body'),
      b('Bedtime', 'shield'), b('No dating apps', 'shield')],
    graduated: [], tickets: 1, jar: 0, pity: 0, serial: 0,
    streak: {count: 0, last: null, freezes: 0}, days: {}, history: [],
    wish: [{id: uid(), name: '[PLACEHOLDER: small wishlist item]', price: 40},
      {id: uid(), name: '[PLACEHOLDER: mid wishlist item]', price: 120},
      {id: uid(), name: '[PLACEHOLDER: big wishlist item]', price: 350}],
    bought: [],
    vault: {
      day: ['10 min guilt-free free time', '1 saved clip from your day vault', '1 hype video, then back to work', '10 min scroll with a timer on'],
      cozy: ['15 min of your locked comfort show', 'Hot shower + a cup of tea', '15 min wishlist browsing', 'Audiobook in bed, 15 min'],
      pass: ['15-min guilt-free bed or couch rot', 'Skip 1 minor chore today', 'Work from your favorite cafe', '20-min guilt-free power nap', 'You pick the playlist all day'],
      treat: ['Unsweetened iced matcha or fancy latte', 'Hydrating sheet mask', '$5 fresh flowers', 'Fancy sparkling water or tea', 'Savory gourmet snack', 'Bath bomb', 'Lip balm or beauty mini'],
      glow: ['Nails', 'Massage', 'Facial', 'Salon appointment']},
    odds: [55, 25, 15, 5], scale: 1,
    clips: {enabled: true, pauseAtNight: false, tiers: [0, 1], queries: CLIP_QUERIES.slice(),
      pool: [], fetchedAt: 0, blocked: [], recent: [], favs: []}};
}

// Accepts anything (saved JSON, an import, an older version) and returns valid state.
export function migrate(raw, now = new Date()) {
  if (!raw || raw.v !== 1 || !Array.isArray(raw.blocks)) return fresh(now);
  const base = fresh(now);
  for (const k of Object.keys(base)) if (raw[k] === undefined) raw[k] = base[k];
  for (const k of Object.keys(base.clips)) if (raw.clips[k] === undefined) raw.clips[k] = base.clips[k];
  for (const e of raw.history) if (!e.reward) e.reward = {head: '', text: String(e.rw || '').replace(/<[^>]+>/g, '')};
  return raw;
}

/* ---------- days, streaks, sweeps ---------- */
export const day = (S, k) => (S.days[k] ||= {done: [], sweep: false, streak: false});
export const creditKey = (S, b, now) => (b.cat === 'shield' && isMorning(now)) ? keyNum(num(keyOf(now)) - 1) : keyOf(now);

// Run on open and once a minute: spends freezes on missed days, or resets the streak.
export function settle(S, now = new Date()) {
  const s = S.streak, ev = [];
  if (!s.last) return ev;
  const open = isMorning(now) ? num(keyOf(now)) - 1 : num(keyOf(now));
  const gap = open - num(s.last) - 1;
  if (gap <= 0 || s.count === 0) return ev;
  if (s.freezes >= gap) { s.freezes -= gap; s.last = keyNum(open - 1); ev.push(`Streak freeze used for ${gap} missed day${gap > 1 ? 's' : ''}. Streak kept at ${s.count}.`); }
  else s.count = 0;
  return ev;
}

function streakAdd(S, k, ev) {
  const s = S.streak, n = num(k);
  if (!s.last) s.count = 1;
  else {
    const L = num(s.last); if (n <= L) return;
    const gap = n - L - 1;
    if (gap === 0) s.count++;
    else if (s.freezes >= gap) { s.freezes -= gap; s.count++; }
    else s.count = 1;
  }
  s.last = k;
  if (s.count % 5 === 0) { s.freezes++; S.tickets++; ev.push(`${s.count}-day streak. +1 Streak Freeze and +1 bonus ticket.`); }
  else ev.push(`Streak day ${s.count} locked in.`);
}

// Streak credit is sticky: undoing a block never takes back a counted day.
function evaluate(S, k, ev) {
  const d = day(S, k), done = S.blocks.filter(b => d.done.includes(b.id));
  const qual = done.length >= 3 && done.some(b => b.cat === 'mind') && done.some(b => b.cat !== 'mind');
  if (qual && !d.streak) { d.streak = true; streakAdd(S, k, ev); }
  if (done.length >= sweepNeed(S) && !d.sweep) { d.sweep = true; S.tickets++; ev.push('Daily sweep. +1 bonus ticket.'); }
}
export const sweepNeed = S => Math.max(3, S.blocks.length - 1);

export function toggleBlock(S, id, now = new Date()) {
  const b = S.blocks.find(x => x.id === id); if (!b) return {ok: false, events: []};
  const k = creditKey(S, b, now), d = day(S, k), i = d.done.indexOf(id), ev = [];
  if (i >= 0) {
    if (S.tickets < 1) return {ok: false, events: ['That ticket is already pulled, so this stub stays torn.']};
    d.done.splice(i, 1); S.tickets--; ev.push(`Undid ${b.name}. Ticket returned.`);
  } else { d.done.push(id); S.tickets++; evaluate(S, k, ev); }
  return {ok: true, events: ev};
}

export function stats(S, b, now = new Date()) {
  const keys = Object.keys(S.days).filter(k => S.days[k].done.includes(b.id));
  const t = num(keyOf(now)), age = t - num(b.created) + 1, win = Math.max(1, Math.min(21, age));
  const rate = keys.filter(k => t - num(k) < win).length / win;
  return {total: keys.length, rate, win, ready: keys.length >= 14 || (age >= 14 && rate >= .85)};
}

/* ---------- the lottery ---------- */
export function rollTier(S, rng = Math.random) {
  const o = S.odds.map(Number), pool = S.pity >= PITY ? [1, 2, 3] : [0, 1, 2, 3];
  const tot = pool.reduce((a, i) => a + o[i], 0) || 1;
  let r = rng() * tot;
  for (const i of pool) { r -= o[i]; if (r < 0) return i; }
  return pool[pool.length - 1];
}

// Returns plain text; the UI decides how to style it.
export function rewardFor(S, t, now = new Date(), rng = Math.random) {
  const v = S.vault, eve = isEve(now);
  if (t === 0) return eve ? {head: '15 min cozy', text: pickFrom(v.cozy, rng)} : {head: 'Day vault', text: pickFrom(v.day, rng)};
  if (t === 1) return {head: eve ? '15 min cozy break' : '15 min guilt-free break', text: 'pass: ' + pickFrom(v.pass, rng)};
  if (t === 2) return {head: 'Cheap treat, $3 to $8', text: pickFrom(v.treat, rng)};
  const funded = S.wish.filter(w => w.price <= S.jar).sort((a, b) => a.price - b.price)[0];
  return funded ? {head: 'Buy it today', text: `${funded.name} ($${funded.price.toFixed(2)}). Claim it in the Wish Jar.`}
    : {head: 'Book a glow upgrade', text: pickFrom(v.glow, rng)};
}

export const clipDue = (S, t, now = new Date()) =>
  !!S.clips.enabled && S.clips.tiers.includes(t) && !(S.clips.pauseAtNight && isEve(now));

export function pull(S, now = new Date(), rng = Math.random) {
  if (S.tickets < 1) return null;
  const forced = S.pity >= PITY, t = rollTier(S, rng);
  S.tickets--; S.pity = t === 0 ? S.pity + 1 : 0;
  const amt = round2(TIERS[t].jar * S.scale);
  S.jar = round2(S.jar + amt);
  S.serial++;
  const e = {n: S.serial, t, amt, reward: rewardFor(S, t, now, rng), at: now.getTime(), forced, clip: clipDue(S, t, now)};
  S.history.unshift(e); S.history.length = Math.min(S.history.length, 200);
  return e;
}

export const expectedPerPull = S => {
  const tot = S.odds.reduce((a, b) => a + Number(b), 0) || 1;
  return S.odds.reduce((a, o, i) => a + o / tot * TIERS[i].jar * S.scale, 0);
};

/* ---------- wishlist + graduation ---------- */
export function claim(S, id, now = new Date()) {
  const w = S.wish.find(x => x.id === id); if (!w || S.jar < w.price) return null;
  S.jar = round2(S.jar - w.price);
  S.wish = S.wish.filter(x => x !== w);
  S.bought.unshift({...w, on: keyOf(now)});
  return w;
}

export function graduate(S, id, into, now = new Date()) {
  const b = S.blocks.find(x => x.id === id); if (!b) return null;
  const s = stats(S, b, now), t = keyOf(now);
  S.graduated.unshift({name: b.name, cat: b.cat, on: t, total: s.total, into: into || null});
  S.blocks.splice(S.blocks.indexOf(b), 1, ...(into ? [{id: uid(), name: into, cat: b.cat, created: t, from: b.name}] : []));
  S.tickets++;
  return b;
}

export function gradPrompt(S, b, now = new Date()) {
  const s = stats(S, b, now);
  return `You design harder replacement habits for a daily habit game. The habit "${b.name}" (category: ${CATS[b.cat]}) is now automatic: ${s.total} completions, ${Math.round(s.rate * 100)}% over the last ${s.win} days.
Other active habits: ${S.blocks.filter(x => x !== b).map(x => x.name).join('; ')}.
Already graduated: ${S.graduated.map(g => g.name).join('; ') || 'none'}.
Example upgrade paths the player likes: ${Object.entries(PATHS).map(([k, v]) => k + ' -> ' + v).join('; ')}.
Propose 3 harder, higher-impact replacements in the same category. Each must be a clear yes/no checked once a day with one tap, take under 2 hours, avoid sugar, and be written in under 70 characters. Do not repeat any existing habit.
Reply with only JSON: {"options":[{"name":"...","why":"one short sentence"}]}`;
}
