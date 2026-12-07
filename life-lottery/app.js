// Life Lottery web shell: rendering, storage, the clip player, and claude.ai capabilities.
// Game rules live in engine.js; clip sources live in clips.js.
import * as E from './engine.js';
import {pickClip, parseYouTube, youtube, local, CLIP_MAX} from './clips.js';

const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const money = n => '$' + (Math.round(n * 100) / 100).toFixed(2);
const now = () => new Date();
const todayKey = () => E.keyOf(now());
const nice = k => new Date(E.num(k) * 864e5).toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC'});
const clock = t => new Date(t).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const KEY = 'lifeLottery.v1', YTKEY = 'lifeLottery.ytKey', SOUND = 'lifeLottery.sound';
const ls = {get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} }};

// claude.ai blocks outside video and scripts; YouTube needs a real web origin.
const hosted = !!window.claude?.use;
const embedOK = !hosted && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname));

/* ---------- storage ---------- */
let S;
try { S = E.migrate(JSON.parse(ls.get(KEY))); } catch (e) { S = E.fresh(); }
let cloud = null, cloudBusy = false, cloudAgain = false, cloudTimer = 0;
function save() {
  S.savedAt = Date.now();
  ls.set(KEY, JSON.stringify(S));
  if (cloud) { clearTimeout(cloudTimer); cloudTimer = setTimeout(push, 700); }
}
async function push() {
  if (cloudBusy) { cloudAgain = true; return; }
  cloudBusy = true;
  try { await cloud.set({json: JSON.stringify(S), savedAt: S.savedAt}); $('#sync').textContent = 'Synced to your Claude account ' + clock(Date.now()); }
  catch (e) { $('#sync').textContent = 'Saved in this browser (sync paused)'; }
  cloudBusy = false;
  if (cloudAgain) { cloudAgain = false; push(); }
}

/* ---------- toasts ---------- */
let toastT = 0, queue = [];
function toast(m) {
  queue.push(m);
  if (queue.length === 1) showNext();
}
function showNext() {
  const t = $('#toast'); if (!queue.length) { t.classList.remove('on'); return; }
  t.textContent = queue[0]; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => { queue.shift(); showNext(); }, 2600);
}
const toasts = ev => ev.forEach(toast);

/* ---------- actions ---------- */
function toggle(id) { const r = E.toggleBlock(S, id, now()); toasts(r.events); if (r.ok) { save(); render(); } }
let pulling = false;
function pull() {
  if (pulling) return;
  const e = E.pull(S, now()); if (!e) return;
  save(); reveal(e, true); render();
}
function claim(id) { const w = E.claim(S, id, now()); if (w) { toast(`Claimed ${w.name}. Go buy it, guilt-free.`); save(); render(); } }

/* ---------- ticket reveal ---------- */
const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
const rewardHTML = r => (r.head ? `<b>${esc(r.head)}:</b> ` : '') + esc(r.text);
function reveal(e, animate) {
  const tk = $('#tk'), T = E.TIERS[e.t];
  const ser = n => 'No ' + String(n).padStart(6, '0');
  tk.className = 'ticket t-' + T.k;
  $('#tkTier').textContent = T.name;
  $('#tkAmt').innerHTML = `+${money(e.amt)} <small>to the Wish Jar</small>`;
  $('#tkRw').innerHTML = rewardHTML(e.reward) + (e.clip && animate ? ' <small>+ a clip</small>' : '')
    + (e.forced ? '<br><small>Pity timer paid out: 5 Quick Hits in a row guarantee a bigger tier.</small>' : '');
  $('#tkStamp').textContent = e.t === 3 ? 'Paid in full' : 'Winner';
  $('#tkMeta').textContent = `Pull ${e.n} · ${clock(e.at)}`;
  if (!animate || reduce) {
    $('#tkSerial').textContent = ser(e.n); tk.classList.add('stamped');
    if (animate && e.clip) setTimeout(playClip, 500);
    return;
  }
  pulling = true; $('#pull').disabled = true;
  tk.classList.add('rolling');
  void tk.offsetWidth; tk.classList.add('feed');
  const spin = setInterval(() => { $('#tkSerial').textContent = ser(Math.floor(Math.random() * 999999)); }, 45);
  setTimeout(() => {
    clearInterval(spin); $('#tkSerial').textContent = ser(e.n);
    tk.classList.remove('rolling'); tk.classList.add('stamped', 'anim');
    if (navigator.vibrate) try { navigator.vibrate(e.t ? [30, 40, 60] : 25); } catch (x) {}
    pulling = false; render();
    if (e.clip) setTimeout(playClip, 700);
  }, 1150);
}

/* ---------- clip player ---------- */
const sheet = $('#clip');
let ytApi = null, player = null, vid = null, vidUrl = '', clipTimer = 0, curClip = null;
let soundOn = ls.get(SOUND) === '1';
function loadYT() {
  if (ytApi) return ytApi;
  ytApi = new Promise((res, rej) => {
    if (window.YT?.Player) return res(window.YT);
    window.onYouTubeIframeAPIReady = () => res(window.YT);
    const s = document.createElement('script');
    s.src = 'https://www.youtube.com/iframe_api'; s.onerror = () => { ytApi = null; rej(new Error('YouTube player did not load.')); };
    document.head.append(s);
  });
  return ytApi;
}
const playableView = () => ({pool: S.clips.pool.filter(x => x.src === 'file' || embedOK), blocked: S.clips.blocked, favs: S.clips.favs, recent: S.clips.recent});
async function playClip() {
  let view = playableView();
  if (!view.pool.length && embedOK && ls.get(YTKEY)) { await refreshPool(true); view = playableView(); }
  const p = pickClip(view);
  S.clips.recent = view.recent; save();
  if (!p) { toast(hosted ? 'Add video files under Clips to see one here.' : 'No clips yet. Set up YouTube or add files under Clips.'); return; }
  curClip = p;
  $('#cTitle').textContent = p.item.title || 'Clip';
  $('#cBy').textContent = (p.item.channel ? p.item.channel + ' · ' : '') + p.win.len + ' sec';
  $('#cFav').setAttribute('aria-pressed', S.clips.favs.includes(p.item.id));
  $('#cSound').textContent = soundOn ? 'Sound off' : 'Sound on';
  const bar = $('#cBar'); bar.style.animation = 'none';
  sheet.hidden = false; requestAnimationFrame(() => sheet.classList.add('on'));
  const stage = $('#cStage');
  clipTimer = setTimeout(closeClip, (p.win.len + 10) * 1000);
  const startBar = () => { bar.style.animation = 'none'; void bar.offsetWidth; bar.style.animation = `cbar ${p.win.len}s linear forwards`; };
  try {
    if (p.item.src === 'file') {
      const blob = await local.get(p.item.id);
      if (!blob) throw new Error('That file is saved on another device.');
      vidUrl = URL.createObjectURL(blob);
      stage.innerHTML = '<video playsinline></video>';
      vid = stage.firstChild; vid.muted = !soundOn; vid.src = vidUrl;
      vid.addEventListener('loadedmetadata', () => { vid.currentTime = p.win.start; vid.play().catch(() => { vid.muted = true; vid.play(); }); }, {once: true});
      vid.addEventListener('playing', startBar, {once: true});
      vid.addEventListener('timeupdate', () => { if (vid && vid.currentTime >= p.win.end) closeClip(); });
      vid.addEventListener('ended', closeClip);
    } else {
      stage.innerHTML = '<div id="ytp"></div>';
      const YT = await loadYT();
      player = new YT.Player('ytp', {width: '100%', height: '100%', videoId: p.item.id,
        playerVars: {start: p.win.start, end: p.win.end, autoplay: 1, mute: 1, playsinline: 1, controls: 0, rel: 0, iv_load_policy: 3, fs: 0, disablekb: 1},
        events: {
          onReady: ev => { ev.target.playVideo(); if (soundOn) ev.target.unMute(); },
          onStateChange: ev => { if (ev.data === 1) startBar(); if (ev.data === 0) closeClip(); },
          onError: () => { if (!S.clips.blocked.includes(p.item.id)) S.clips.blocked.push(p.item.id); save(); closeClip(); toast('That clip is unavailable. Skipped it for good.'); }}});
    }
  } catch (err) { closeClip(); toast(err.message || 'The clip could not play.'); }
}
function closeClip() {
  clearTimeout(clipTimer);
  if (player) { try { player.destroy(); } catch (e) {} player = null; }
  if (vid) { vid.pause(); vid = null; }
  if (vidUrl) { URL.revokeObjectURL(vidUrl); vidUrl = ''; }
  $('#cStage').innerHTML = '';
  sheet.classList.remove('on'); sheet.hidden = true; curClip = null;
  $('#pull').focus({preventScroll: true});
}
$('#cSkip').addEventListener('click', closeClip);
$('#cHide').addEventListener('click', () => { if (curClip) { S.clips.blocked.push(curClip.item.id); save(); toast('Hidden. It will not come up again.'); } closeClip(); });
$('#cFav').addEventListener('click', e => {
  if (!curClip) return;
  const f = S.clips.favs, id = curClip.item.id, i = f.indexOf(id);
  if (i >= 0) f.splice(i, 1); else f.push(id);
  e.currentTarget.setAttribute('aria-pressed', i < 0); save();
});
$('#cSound').addEventListener('click', e => {
  soundOn = !soundOn; ls.set(SOUND, soundOn ? '1' : '0');
  e.currentTarget.textContent = soundOn ? 'Sound off' : 'Sound on';
  if (player) soundOn ? player.unMute() : player.mute();
  if (vid) vid.muted = !soundOn;
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !sheet.hidden) closeClip(); });

let refreshing = false;
async function refreshPool(quiet) {
  const key = ls.get(YTKEY);
  if (!embedOK || !key || refreshing) return;
  refreshing = true; if (dlg.open) paneRender();
  try {
    const got = await youtube.refresh({key, queries: S.clips.queries});
    const c = S.clips, have = new Set(c.pool.map(x => x.id));
    const add = got.filter(x => !have.has(x.id) && !c.blocked.includes(x.id));
    c.pool.push(...add);
    const yt = c.pool.filter(x => x.src === 'yt' && x.dur);
    if (yt.length > 150) { const drop = new Set(yt.slice(0, yt.length - 150).filter(x => !c.favs.includes(x.id)).map(x => x.id)); c.pool = c.pool.filter(x => !drop.has(x.id)); }
    c.fetchedAt = Date.now(); save();
    if (!quiet) toast(`Pulled ${plural(add.length, 'new clip')} from YouTube.`);
  } catch (e) { if (!quiet) toast(e.message || 'YouTube refresh failed.'); }
  refreshing = false; if (dlg.open) paneRender();
}

/* ---------- render ---------- */
const ring = (f, done) => `<svg viewBox="0 0 34 34" aria-hidden="true"><circle class="trk" cx="17" cy="17" r="14" fill="none" stroke-width="3"/><circle class="arc" cx="17" cy="17" r="14" fill="none" stroke-width="3" stroke-linecap="round" stroke-dasharray="87.96" stroke-dashoffset="${(87.96 * (1 - f)).toFixed(2)}"/><circle class="ctr" cx="17" cy="17" r="${done ? 8 : 5}"/></svg>`;
function render() {
  const n = now(), t = E.keyOf(n), eve = E.isEve(n), morn = E.isMorning(n);
  $('#mJar').textContent = money(S.jar);
  $('#mStreak').textContent = plural(S.streak.count, 'day');
  $('#mFreeze').textContent = S.streak.freezes;
  $('#mTix').textContent = S.tickets;
  $('#dayPill').textContent = nice(t);
  const v = $('#vault');
  v.className = 'pill ' + (eve ? 'eve' : 'on');
  v.textContent = eve ? 'Cozy vault until 4:00 AM' : 'Day vault until 7:00 PM';
  $('#housing').classList.toggle('eve', eve);
  $('#tCount').textContent = S.tickets;
  $('#pullN').textContent = S.tickets;
  $('#pull').disabled = pulling || S.tickets < 1;
  $('#pull').firstChild.textContent = S.tickets < 1 ? 'Tear a stub to earn a ticket ' : 'Pull a ticket ';
  $('#pips').innerHTML = [0, 1, 2, 3, 4].map(i => `<i class="${i < S.pity ? 'on' : ''}"></i>`).join('');
  $('#pityTxt').textContent = S.pity >= E.PITY ? 'Next pull is guaranteed big' : `Quick Hits in a row: ${S.pity} of 5`;
  $('#stubs').innerHTML = S.history.slice(1, 9).map(e => `<div class="mini bg-${E.TIERS[e.t].k}"><b>${money(e.amt)}</b>${esc(E.TIERS[e.t].name)}</div>`).join('');

  $('#blocks').innerHTML = ['mind', 'body', 'shield'].map(c => {
    const list = S.blocks.filter(b => b.cat === c);
    if (!list.length) return '';
    return `<div class="grp">${E.CATS[c]}${c === 'mind' ? ' · rings fill toward graduation' : ''}</div>` + list.map(b => {
      const done = E.day(S, E.creditKey(S, b, n)).done.includes(b.id), st = E.stats(S, b, n);
      const note = (b.cat === 'shield' && morn) ? '<span class="note">Counts for last night until noon</span>' : '';
      const flag = st.ready ? '<span class="flag">Solid habit, ready to graduate</span>' : '';
      return `<button class="blk c-${b.cat}${done ? ' done' : ''}" data-id="${esc(b.id)}" aria-pressed="${done}"><span class="ico" title="${st.total} of 14 toward graduation">${ring(Math.min(1, st.total / 14), done)}</span><span><span class="nm">${esc(b.name)}</span>${note}${flag}</span><span class="st">${done ? 'Torn +1' : 'Tear'}</span></button>`;
    }).join('');
  }).join('') || '<p class="empty">No active blocks. Add one under Blocks.</p>';

  const d = E.day(S, t), done = S.blocks.filter(b => d.done.includes(b.id)), need = E.sweepNeed(S);
  $('#bookCount').textContent = `${done.length}/${S.blocks.length}`;
  const yes = (c, txt) => `<span class="${c ? 'ok' : ''}">${txt}</span>`;
  const mind = done.some(b => b.cat === 'mind'), body = done.some(b => b.cat !== 'mind');
  $('#rules').innerHTML = `
    <div><span>Streak needs 3 blocks</span>${yes(done.length >= 3, `<span class="mono">${Math.min(done.length, 3)}/3</span>`)}</div>
    <div><span>At least 1 Mind block</span>${yes(mind, mind ? 'yes' : 'not yet')}</div>
    <div><span>At least 1 Body or Shield block</span>${yes(body, body ? 'yes' : 'not yet')}</div>
    <div><span>Sweep bonus ticket</span>${yes(d.sweep, `<span class="mono">${done.length}/${need}</span>`)}</div>`;

  $('#jarBig').textContent = money(S.jar);
  $('#jarNote').textContent = `About ${money(E.expectedPerPull(S))} lands here per pull. When the jar covers an item, claim it and buy it.`;
  $('#wl').innerHTML = S.wish.length ? S.wish.slice().sort((a, b) => a.price - b.price).map(w => {
    const p = Math.min(1, S.jar / w.price);
    return `<div class="wi"><span>${esc(w.name)}</span><span class="mono">${money(Math.min(S.jar, w.price))} / ${money(w.price)}</span>
      <div class="bar"><i class="${p >= 1 ? 'full' : ''}" style="width:${(p * 100).toFixed(1)}%"></i></div>
      ${p >= 1 ? `<button class="btn blue claim" data-claim="${esc(w.id)}">Claim and buy</button>` : ''}</div>`;
  }).join('') : '<p class="empty">No wishlist items yet. Add real items with real prices.</p>';
  if (dlg.open) paneRender();
}

/* ---------- drawer ---------- */
const dlg = $('#drawer');
const TABS = {blocks: 'Blocks', clips: 'Clips', wish: 'Wishlist', rewards: 'Reward vaults', grad: 'Graduated', odds: 'Odds and backup'};
let tab = 'blocks', gradFor = null, gradOpts = [], gradPick = null, aiState = '', resetArm = false;
function openDrawer(t) { tab = t; gradFor = null; resetArm = false; paneRender(); if (!dlg.open) dlg.showModal(); }
function paneRender() {
  // Re-rendering while typing would drop focus; skip if a text field in the pane is active.
  const a = document.activeElement;
  if (a && $('#pane').contains(a) && /^(INPUT|TEXTAREA)$/.test(a.tagName) && a.type !== 'checkbox' && a.type !== 'file') return;
  $('#dTitle').textContent = gradFor ? 'Graduate a habit' : TABS[tab];
  $('#tabs').innerHTML = Object.entries(TABS).map(([k, n]) => `<button class="btn" role="tab" data-tab="${k}" aria-selected="${k === tab && !gradFor}">${n}</button>`).join('');
  const p = $('#pane');
  if (gradFor) { p.innerHTML = gradPane(); return; }
  const nn = now();
  if (tab === 'blocks') p.innerHTML = `
    <h3>Add a block</h3>
    <form class="form" id="addBlock"><div class="f" style="flex:1 1 200px"><label for="nb">Name</label><input type="text" id="nb" required maxlength="80" placeholder="Walk 20 min outside"></div>
      <div class="f"><label for="nc">Category</label><select id="nc"><option value="mind">Mind</option><option value="body">Body</option><option value="shield">Shield</option></select></div>
      <button class="btn solid">Add</button></form>
    <h3>Active blocks</h3>
    <p>A block is flagged ready at 14 completions, or 85% or better over the last 14 to 21 days.</p>
    ${S.blocks.map(b => { const s = E.stats(S, b, nn); return `<div class="row"><div class="grow">${esc(b.name)}<small>${esc(E.CATS[b.cat])} · <span class="mono">${s.total}</span> done · <span class="mono">${Math.round(s.rate * 100)}%</span> over ${plural(s.win, 'day')}</small></div>
      <button class="btn${s.ready ? ' blue' : ''}" data-grad="${esc(b.id)}">Graduate</button><button class="btn" data-del="${esc(b.id)}">Delete</button></div>`; }).join('') || '<p>No active blocks.</p>'}`;
  if (tab === 'clips') p.innerHTML = clipsPane();
  if (tab === 'wish') p.innerHTML = `
    <h3>Add an item</h3>
    <form class="form" id="addWish"><div class="f" style="flex:1 1 200px"><label for="wn">Item</label><input type="text" id="wn" required maxlength="80"></div>
      <div class="f" style="width:8em"><label for="wp">Price ($)</label><input type="number" id="wp" required min="1" step="0.01"></div>
      <button class="btn solid">Add</button></form>
    <h3>On the list</h3>
    ${S.wish.map(w => `<div class="row"><div class="grow">${esc(w.name)}</div><span class="mono">${money(w.price)}</span><button class="btn" data-wdel="${esc(w.id)}">Remove</button></div>`).join('') || '<p>Nothing yet.</p>'}
    <h3>Bought</h3>
    ${S.bought.map(w => `<div class="row"><div class="grow">${esc(w.name)}<small>Claimed ${esc(nice(w.on))}</small></div><span class="mono">${money(w.price)}</span></div>`).join('') || '<p>Claimed items land here.</p>'}`;
  if (tab === 'rewards') p.innerHTML = `<p>One reward per line. Changes save as you type. Keep food and drink treats no-sugar friendly.</p>` +
    [['day', 'Day vault (Quick Hit before 7 PM)'], ['cozy', 'Evening cozy vault (Quick Hit after 7 PM)'], ['pass', 'Micro-privilege passes (Double Drop)'], ['treat', 'Cheap treats, $3 to $8'], ['glow', 'Glow upgrades (Jackpot)']]
      .map(([k, n]) => `<h3><label for="v-${k}" style="font-size:14px;color:var(--ink)">${n}</label></h3><textarea id="v-${k}" data-vault="${k}">${esc(S.vault[k].join('\n'))}</textarea>`).join('');
  if (tab === 'grad') p.innerHTML = `<h3>Permanent baseline</h3><p>Graduated habits leave the lottery. You keep doing them without a ticket.</p>` +
    (S.graduated.map(g => `<div class="row"><div class="grow">${esc(g.name)}<small>Graduated ${esc(nice(g.on))} after ${plural(g.total, 'completion')}${g.into ? ' · replaced by ' + esc(g.into) : ''}</small></div></div>`).join('') || '<p>None yet. Your first graduation shows up here.</p>');
  if (tab === 'odds') p.innerHTML = `
    <h3>Tier odds (%)</h3>
    <div class="odds">${E.TIERS.map((T, i) => `<div class="f"><label for="o${i}">${T.name}, ${money(T.jar * S.scale)}</label><input type="number" id="o${i}" data-odd="${i}" min="0" max="100" value="${S.odds[i]}"></div>`).join('')}</div>
    <p>Sum: <span class="mono">${S.odds.reduce((a, b) => a + Number(b), 0)}%</span>. Odds are weighted, so any sum works. Expected Wish Jar per pull: <span class="mono">${money(E.expectedPerPull(S))}</span>.</p>
    <h3>Dollar scale</h3>
    <p>Match the jar to your real monthly fun budget without changing the odds.</p>
    <select id="scale" aria-label="Dollar scale">${[0.5, 1, 1.5, 2, 3, 5].map(x => `<option value="${x}" ${x == S.scale ? 'selected' : ''}>${x}x · Jackpot ${money(25 * x)}</option>`).join('')}</select>
    <h3>Backup</h3>
    <p>Your data saves automatically. Export a JSON copy to keep your own backup. Video files and your YouTube key are not included.</p>
    <div class="form"><button class="btn solid" id="exDl">Download JSON</button><button class="btn" id="exCp">Copy JSON</button><label class="btn" for="imFile" style="display:inline-flex;align-items:center">Import file</label><input type="file" id="imFile" accept=".json,application/json" hidden></div>
    <h3>Or paste a backup</h3>
    <textarea id="imTxt" aria-label="Paste a backup" placeholder='{"v":1, ...}'></textarea>
    <div class="form" style="margin-top:8px"><button class="btn" id="imGo">Replace my data with this backup</button></div>
    <h3>Start over</h3>
    <button class="btn" id="reset">${resetArm ? 'Tap again to erase everything' : 'Erase all data'}</button>`;
}

function clipsPane() {
  const c = S.clips, key = ls.get(YTKEY) || '';
  const yt = c.pool.filter(x => x.src === 'yt'), files = c.pool.filter(x => x.src === 'file');
  const when = c.fetchedAt ? 'refreshed ' + new Date(c.fetchedAt).toLocaleString([], {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : 'never refreshed';
  return `
    <h3>When clips play</h3>
    <label class="chk"><input type="checkbox" id="cOn" ${c.enabled ? 'checked' : ''}> Play a 15 to 30 second clip after Quick Hit and Double Drop pulls</label>
    <label class="chk"><input type="checkbox" id="cNight" ${c.pauseAtNight ? 'checked' : ''}> Pause clips after 7 PM</label>
    <h3>YouTube auto-pull</h3>
    ${embedOK ? '' : `<p class="warn">${hosted ? 'claude.ai blocks outside video, so YouTube clips play in the standalone version (your own site, served over https). Your files below play here.' : 'YouTube clips need the page served over https or localhost.'}</p>`}
    <p>Searches YouTube with SafeSearch on, keeps short embeddable videos, and plays a random 15 to 30 second window through YouTube's own player. Each refresh uses about 2% of the free daily quota.</p>
    <div class="f"><label for="ytKey">YouTube Data API key</label><input type="text" id="ytKey" autocomplete="off" spellcheck="false" value="${esc(key)}" placeholder="AIza..."></div>
    <p>Kept in this browser only. Never synced or exported. Get one in Google Cloud: enable YouTube Data API v3, create an API key, and restrict it to your site's address.</p>
    <div class="f" style="margin-top:10px"><label for="cQ">Search terms, one per line</label><textarea id="cQ">${esc(c.queries.join('\n'))}</textarea></div>
    <div class="form" style="margin-top:8px"><button class="btn solid" id="cRefresh" ${embedOK && key && !refreshing ? '' : 'disabled'}>${refreshing ? 'Pulling clips...' : 'Pull clips now'}</button><span class="mono" style="font-size:13px;color:var(--muted)">${yt.length} in pool · ${esc(when)}</span></div>
    <h3>Add a specific YouTube link</h3>
    <form class="form" id="addLink"><div class="f" style="flex:1 1 240px"><label for="cUrl">Link (a timestamp like ?t=42 sets the start)</label><input type="text" id="cUrl" placeholder="https://youtube.com/shorts/..."></div><button class="btn solid">Add</button></form>
    <h3>Your video files</h3>
    <p>Saved in this browser. These also play inside claude.ai.</p>
    <label class="btn" for="cFiles" style="display:inline-flex;align-items:center">Add video files</label><input type="file" id="cFiles" accept="video/*" multiple hidden>
    ${files.map(f => `<div class="row"><div class="grow">${esc(f.title)}<small><span class="mono">${Math.round(f.dur)}s</span></small></div><button class="btn" data-fdel="${esc(f.id)}">Remove</button></div>`).join('')}
    <h3>Your taste</h3>
    <p><span class="mono">${c.favs.length}</span> hearted (they come up twice as often) · <span class="mono">${c.blocked.length}</span> hidden</p>
    <div class="form"><button class="btn" id="cTest" ${c.pool.length ? '' : 'disabled'}>Play a test clip</button><button class="btn" id="cUnhide" ${c.blocked.length ? '' : 'disabled'}>Unhide all</button></div>`;
}

function gradPane() {
  const b = S.blocks.find(x => x.id === gradFor); if (!b) { gradFor = null; return ''; }
  const s = E.stats(S, b, now()), path = E.PATHS[b.name.toLowerCase()];
  const opts = (path ? [{name: path, why: 'From your upgrade path'}] : []).concat(gradOpts);
  return `<h3>${esc(b.name)}</h3>
    <p>${plural(s.total, 'completion')}, <span class="mono">${Math.round(s.rate * 100)}%</span> over the last ${plural(s.win, 'day')}. It moves to your permanent baseline, and its replacement takes its place in the lottery. Graduation pays 1 bonus ticket.</p>
    <h3>Pick the harder version</h3>
    ${opts.map((o, i) => `<button class="opt" data-pick="${i}" aria-pressed="${gradPick === o.name}">${esc(o.name)}<small>${esc(o.why)}</small></button>`).join('') || '<p>No preset path for this block. Ask Claude or write your own.</p>'}
    <div class="form" style="margin:10px 0"><button class="btn" id="askAI" ${sample ? '' : 'disabled'}>${aiState === 'busy' ? 'Asking Claude...' : 'Ask Claude for 3 options'}</button></div>
    <p>${sample ? (aiState === 'err' ? 'Claude could not answer just now. Try again in a minute, or write your own.' : 'Claude sees this block, its stats and your other blocks.') : 'Claude suggestions run when this page is opened on claude.ai.'}</p>
    <div class="f"><label for="own">Or write your own</label><input type="text" id="own" maxlength="80" value="${gradPick && !opts.some(o => o.name === gradPick) ? esc(gradPick) : ''}"></div>
    <div class="form" style="margin-top:14px"><button class="btn blue" id="doGrad">Graduate and replace</button><button class="btn" id="gradOnly">Graduate without replacing</button><button class="btn" id="gradBack">Back</button></div>`;
}
function doGraduate(replace) {
  const own = ($('#own')?.value || '').trim(), into = replace ? (own || gradPick) : null;
  if (replace && !into) { toast('Pick an option or write your own first.'); return; }
  const b = E.graduate(S, gradFor, into, now()); if (!b) return;
  toast(`${b.name} graduated. +1 bonus ticket.`);
  gradFor = null; gradOpts = []; gradPick = null; tab = 'grad'; save(); render();
}
async function askClaude() {
  const b = S.blocks.find(x => x.id === gradFor); if (!b || !sample || aiState === 'busy') return;
  aiState = 'busy'; paneRender();
  const prompt = E.gradPrompt(S, b, now());
  try {
    let v = sample.json ? await sample.json(prompt, {modelTier: 'default'}) : null;
    if (!v) { const r = await sample(prompt, {modelTier: 'default'}); const m = (r.text || '').match(/\{[\s\S]*\}/); v = m ? JSON.parse(m[0]) : null; }
    const list = Array.isArray(v?.options) ? v.options : [];
    gradOpts = list.filter(o => o && typeof o.name === 'string').slice(0, 3).map(o => ({name: String(o.name).slice(0, 90), why: String(o.why || 'Suggested by Claude').slice(0, 160)}));
    aiState = gradOpts.length ? '' : 'err';
  } catch (e) { aiState = 'err'; }
  paneRender();
}

/* ---------- import/export ---------- */
const exportText = () => JSON.stringify(S, null, 2);
async function download() {
  const name = `life-lottery-${todayKey()}.json`;
  if (downloads) { try { await downloads.save({filename: name, data: exportText()}); } catch (e) { toast('Download declined. Use Copy JSON instead.'); } return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([exportText()], {type: 'application/json'})); a.download = name;
  document.body.append(a); a.click(); a.remove();
}
function importText(txt) {
  try {
    const v = JSON.parse(txt);
    if (!v || v.v !== 1 || !Array.isArray(v.blocks)) throw 0;
    S = E.migrate(v); save(); render(); toast('Backup restored.');
  } catch (e) { toast('That file is not a Life Lottery backup.'); }
}

/* ---------- events ---------- */
$('#pull').addEventListener('click', pull);
$('#blocks').addEventListener('click', e => { const b = e.target.closest('[data-id]'); if (b) toggle(b.dataset.id); });
$('#wl').addEventListener('click', e => { const b = e.target.closest('[data-claim]'); if (b) claim(b.dataset.claim); });
document.querySelectorAll('[data-open]').forEach(b => b.addEventListener('click', () => openDrawer(b.dataset.open)));
$('#dClose').addEventListener('click', () => dlg.close());
dlg.addEventListener('click', e => { if (e.target === dlg) dlg.close(); });
$('#tabs').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; gradFor = null; resetArm = false; document.activeElement?.blur(); paneRender(); } });
const pane = $('#pane');
pane.addEventListener('submit', e => {
  e.preventDefault();
  if (e.target.id === 'addBlock') { const n = $('#nb').value.trim(); if (!n) return; S.blocks.push({id: E.uid(), name: n, cat: $('#nc').value, created: todayKey()}); toast(`Added ${n}.`); }
  if (e.target.id === 'addWish') { const n = $('#wn').value.trim(), pr = Number($('#wp').value); if (!n || !(pr > 0)) return; S.wish.push({id: E.uid(), name: n, price: Math.round(pr * 100) / 100}); }
  if (e.target.id === 'addLink') {
    const y = parseYouTube($('#cUrl').value);
    if (!y) { toast('That is not a YouTube video link.'); return; }
    if (!S.clips.pool.some(x => x.id === y.id)) S.clips.pool.push({src: 'yt', id: y.id, title: 'Saved link', channel: '', dur: 0, t: y.t});
    S.clips.blocked = S.clips.blocked.filter(i => i !== y.id);
    toast('Link added to your clip pool.');
  }
  document.activeElement?.blur();
  save(); render();
});
pane.addEventListener('click', e => {
  const t = e.target.closest('button'); if (!t) return;
  const d = t.dataset;
  if (d.del) { if (d.arm) { S.blocks = S.blocks.filter(x => x.id !== d.del); save(); render(); } else { d.arm = 1; t.textContent = 'Tap to confirm'; t.classList.add('solid'); } return; }
  if (d.grad) { gradFor = d.grad; gradOpts = []; gradPick = null; aiState = ''; paneRender(); return; }
  if (d.wdel) { S.wish = S.wish.filter(x => x.id !== d.wdel); save(); render(); return; }
  if (d.fdel) { local.del(d.fdel).catch(() => {}); S.clips.pool = S.clips.pool.filter(x => x.id !== d.fdel); save(); render(); return; }
  if (d.pick !== undefined) { const b = S.blocks.find(x => x.id === gradFor), path = b && E.PATHS[b.name.toLowerCase()]; gradPick = (path ? [{name: path}] : []).concat(gradOpts)[+d.pick].name; paneRender(); return; }
  if (t.id === 'askAI') askClaude();
  if (t.id === 'doGrad') doGraduate(true);
  if (t.id === 'gradOnly') doGraduate(false);
  if (t.id === 'gradBack') { gradFor = null; paneRender(); }
  if (t.id === 'cRefresh') refreshPool(false);
  if (t.id === 'cTest') { dlg.close(); playClip(); }
  if (t.id === 'cUnhide') { S.clips.blocked = []; save(); render(); }
  if (t.id === 'exDl') download();
  if (t.id === 'exCp') navigator.clipboard.writeText(exportText()).then(() => toast('Backup copied.'), () => toast('Copy was blocked by the browser.'));
  if (t.id === 'imGo') importText($('#imTxt').value);
  if (t.id === 'reset') { if (resetArm) { S = E.fresh(); resetArm = false; save(); render(); toast('All data erased.'); } else { resetArm = true; paneRender(); } }
});
let vt = 0;
pane.addEventListener('input', e => {
  const el = e.target;
  if (el.dataset.vault) { clearTimeout(vt); vt = setTimeout(() => { S.vault[el.dataset.vault] = el.value.split('\n').map(x => x.trim()).filter(Boolean); save(); }, 400); }
  if (el.dataset.odd !== undefined) { S.odds[+el.dataset.odd] = Math.max(0, Math.min(100, Number(el.value) || 0)); save(); render(); }
  if (el.id === 'own') gradPick = el.value.trim() || null;
  if (el.id === 'cQ') { clearTimeout(vt); vt = setTimeout(() => { S.clips.queries = el.value.split('\n').map(x => x.trim()).filter(Boolean); save(); }, 400); }
  if (el.id === 'ytKey') { ls.set(YTKEY, el.value.trim()); const b = $('#cRefresh'); if (b) b.disabled = !(embedOK && el.value.trim()); }
});
pane.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'scale') { S.scale = Number(el.value); save(); render(); }
  if (el.id === 'cOn') { S.clips.enabled = el.checked; save(); }
  if (el.id === 'cNight') { S.clips.pauseAtNight = el.checked; save(); }
  if (el.id === 'imFile' && el.files[0]) el.files[0].text().then(importText);
  if (el.id === 'cFiles' && el.files.length) {
    let added = 0;
    for (const f of el.files) {
      try {
        const id = 'f' + E.uid();
        await local.put(id, f);
        S.clips.pool.push({src: 'file', id, title: f.name.slice(0, 80), channel: 'Your file', dur: await local.duration(f) || CLIP_MAX});
        added++;
      } catch (x) { toast('This browser could not store that video.'); break; }
    }
    if (added) toast(`Added ${plural(added, 'video')}.`);
    el.blur(); save(); render();
  }
});

/* ---------- boot ---------- */
// Settling only saves when it changed something, so an old device never looks newer than the cloud copy.
function tick() { const before = JSON.stringify(S.streak); toasts(E.settle(S, now())); if (JSON.stringify(S.streak) !== before) save(); }
tick();
if (S.history[0]) reveal(S.history[0], false);
render();
setInterval(() => { tick(); if (!pulling && !dlg.open) render(); }, 60000);
if (embedOK && ls.get(YTKEY)) {
  const yt = S.clips.pool.filter(x => x.src === 'yt').length;
  if (yt < 15 || Date.now() - S.clips.fetchedAt > 864e5) refreshPool(true);
}

let sample = null, downloads = null;
(async () => {
  if (!hosted) return;
  try { sample = await claude.use('sample'); } catch (e) {}
  try { downloads = await claude.use('downloads'); } catch (e) {}
  if (dlg.open) paneRender();
  try {
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    const id = db && user ? await user.id() : null;
    if (!id) return;
    const ref = db.doc('data/users/' + id + '/lottery');
    const snap = await Promise.race([ref.get(), new Promise((_, r) => setTimeout(() => r(new Error('timeout')), 10000))]);
    cloud = ref;
    const remote = snap.exists ? snap.data() : null;
    if (remote && remote.savedAt > S.savedAt) {
      S = E.migrate(JSON.parse(remote.json)); ls.set(KEY, JSON.stringify(S));
      toasts(E.settle(S, now())); if (S.history[0]) reveal(S.history[0], false); render();
      $('#sync').textContent = 'Synced to your Claude account';
    } else push();
  } catch (e) { $('#sync').textContent = 'Saved in this browser'; }
})();
