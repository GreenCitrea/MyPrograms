// Clip sources for Life Lottery.
// Every source returns pool items: {src, id, title, channel, dur}.
// Picking a clip and its 15 to 30 second window is pure logic, shared with the future app.
// Sources only use official, terms-compliant APIs; see PLAN.md for the feeds roadmap.

export const CLIP_MIN = 15, CLIP_MAX = 30;

// A random window of 15 to 30 seconds inside a video of `dur` seconds.
export function clipWindow(dur, rng = Math.random) {
  const len = Math.min(CLIP_MIN + Math.floor(rng() * (CLIP_MAX - CLIP_MIN + 1)), Math.max(1, Math.floor(dur)));
  const start = dur > len + 2 ? Math.floor(rng() * (dur - len - 1)) : 0;
  return {start, end: start + len, len};
}

// "PT1M5S" -> 65
export function parseISODur(s) {
  const m = /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(s || '');
  return m ? (+m[1] || 0) * 3600 + (+m[2] || 0) * 60 + (+m[3] || 0) : 0;
}

// Accepts youtu.be, /shorts/, /embed/ and watch?v= links. Returns {id, t} or null.
export function parseYouTube(url) {
  try {
    const u = new URL(url.trim());
    if (!/(^|\.)youtube\.com$|(^|\.)youtu\.be$/.test(u.hostname)) return null;
    let id = u.hostname.endsWith('youtu.be') ? u.pathname.slice(1) : u.searchParams.get('v');
    if (!id) { const m = u.pathname.match(/\/(shorts|embed|live)\/([\w-]{11})/); id = m && m[2]; }
    if (!id || !/^[\w-]{11}$/.test(id)) return null;
    return {id, t: parseInt(u.searchParams.get('t') || u.searchParams.get('start') || '0', 10) || 0};
  } catch (e) { return null; }
}

// Pick a clip, skipping blocked ones and the last 15 shown. Favorites come up twice as often.
export function pickClip(c, rng = Math.random) {
  const ok = c.pool.filter(x => !c.blocked.includes(x.id));
  if (!ok.length) return null;
  const fresh = ok.filter(x => !c.recent.includes(x.id));
  const from = fresh.length ? fresh : ok;
  const weighted = from.flatMap(x => c.favs.includes(x.id) ? [x, x] : [x]);
  const item = weighted[Math.floor(rng() * weighted.length)];
  c.recent = [item.id, ...c.recent.filter(i => i !== item.id)].slice(0, 15);
  // A pasted link with no known length plays 20 seconds from its timestamp.
  const win = item.dur ? clipWindow(item.dur, rng) : {start: item.t || 0, end: (item.t || 0) + 20, len: 20};
  return {item, win};
}

/* ---------- YouTube Data API v3 (official) ---------- */
// Search: 100 quota units per call, 10,000 free units a day. Two queries per refresh.
export const youtube = {
  id: 'yt',
  label: 'YouTube',
  async refresh({key, queries}, rng = Math.random, fetchFn = fetch) {
    if (!key) throw new Error('Add a YouTube API key first.');
    const qs = queries.slice().sort(() => rng() - .5).slice(0, 2);
    const ids = new Set();
    for (const q of qs) {
      const p = new URLSearchParams({part: 'id', type: 'video', videoDuration: 'short', videoEmbeddable: 'true',
        safeSearch: 'strict', maxResults: '25', q, key});
      const r = await fetchFn('https://www.googleapis.com/youtube/v3/search?' + p);
      const j = await r.json();
      if (j.error) throw new Error(j.error.message || 'YouTube refused the search.');
      for (const it of j.items || []) if (it.id?.videoId) ids.add(it.id.videoId);
    }
    if (!ids.size) return [];
    const p = new URLSearchParams({part: 'contentDetails,snippet,status', id: [...ids].join(','), key});
    const j = await (await fetchFn('https://www.googleapis.com/youtube/v3/videos?' + p)).json();
    if (j.error) throw new Error(j.error.message || 'YouTube refused the lookup.');
    return (j.items || [])
      .filter(v => v.status?.embeddable !== false)
      .map(v => ({src: 'yt', id: v.id, title: String(v.snippet?.title || '').slice(0, 120),
        channel: String(v.snippet?.channelTitle || '').slice(0, 60), dur: parseISODur(v.contentDetails?.duration)}))
      .filter(v => v.dur >= CLIP_MIN && v.dur <= 240);
  }
};

/* ---------- local files (IndexedDB) ---------- */
// The only source that plays inside claude.ai, where outside video is blocked.
const DB = 'lifeLotteryClips';
function idb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files');
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}
const tx = (mode, fn) => idb().then(d => new Promise((res, rej) => {
  const t = d.transaction('files', mode), q = fn(t.objectStore('files'));
  t.oncomplete = () => res(q?.result); t.onerror = () => rej(t.error);
}));
export const local = {
  id: 'file',
  label: 'Your files',
  put: (id, blob) => tx('readwrite', s => s.put(blob, id)),
  get: id => tx('readonly', s => s.get(id)),
  del: id => tx('readwrite', s => s.delete(id)),
  // Reads duration from the file itself.
  duration: blob => new Promise(res => {
    const v = document.createElement('video'), u = URL.createObjectURL(blob);
    v.preload = 'metadata';
    v.onloadedmetadata = () => { res(v.duration || CLIP_MAX); URL.revokeObjectURL(u); };
    v.onerror = () => { res(CLIP_MAX); URL.revokeObjectURL(u); };
    v.src = u;
  })
};
