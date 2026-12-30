// Painted sprite assets (generated, chroma-keyed, trimmed). Procedural art in
// art.js remains the fallback until each image loads, so the game never waits
// on the network to start.
// Assets load lazily AFTER first paint/idle so the 1.49MB assets-data module
// does not block cold-start menu rendering. Once data arrives, image decodes
// stagger across idle slices (prioritizing player, title sprites, and first
// biome backdrop), and white hit-flash silhouettes are generated lazily on
// first need rather than synchronously in every onload handler.

export const SPRITE_NAMES = [
  'player', 'drifter', 'weaver', 'darter',
  'spitter', 'brute', 'rooter', 'boss-eye',
  'splitter', 'siphon', 'boss-mother',
  'prism', 'shieldbearer', 'healer', 'sniper',
  'boss-magma', 'boss',
];

export const BG_NAMES = ['bg-violet', 'bg-azure', 'bg-crimson', 'bg-garden'];

// Cold-start priority: player + first biome backdrop + perimeter title enemies
// load first; remaining enemies and later biome backdrops follow in wave order.
export const ASSET_PRIORITY_ORDER = [
  'player', 'bg-violet', 'drifter', 'weaver', 'darter',
  'spitter', 'brute', 'rooter', 'boss-eye', 'bg-azure',
  'splitter', 'siphon', 'boss-mother', 'bg-crimson',
  'prism', 'shieldbearer', 'healer', 'sniper', 'boss-magma',
  'bg-garden', 'boss',
];

const BG_SET = new Set(BG_NAMES);

export function isShotModeUrl(search = null) {
  try {
    const raw = search !== null
      ? String(search)
      : (typeof window !== 'undefined' && window.location ? window.location.search : '');
    return Boolean(raw && new URLSearchParams(raw).has('shot'));
  } catch {
    return false;
  }
}

export function buildAssetLoadQueue(availableKeys) {
  const present = availableKeys ? new Set(availableKeys) : null;
  const out = [];
  const seen = new Set();
  for (const key of ASSET_PRIORITY_ORDER) {
    if (present && !present.has(key)) continue;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(key);
  }
  if (present) {
    for (const key of present) {
      if (!seen.has(key)) {
        seen.add(key);
        out.push(key);
      }
    }
  }
  return out;
}

export function scheduleDeferredTask(fn, {
  timeoutMs = 450,
  fallbackDelayMs = 120,
  frames = 1,
  requestFrame = null,
  scheduleIdle = null,
} = {}) {
  let cancelled = false;
  let idleId = null;
  let timerId = null;
  let rafId = null;

  const run = () => {
    if (cancelled) return;
    fn();
  };

  const enqueueIdle = () => {
    if (cancelled) return;
    if (typeof scheduleIdle === 'function') {
      scheduleIdle(run, timeoutMs);
      return;
    }
    if (typeof requestIdleCallback === 'function') {
      idleId = requestIdleCallback(() => run(), { timeout: timeoutMs });
    } else {
      timerId = setTimeout(run, fallbackDelayMs);
    }
  };

  const waitFrames = Math.max(0, Math.floor(frames || 0));
  const stepFrame = (remaining) => {
    if (cancelled) return;
    if (remaining <= 0) {
      enqueueIdle();
      return;
    }
    if (typeof requestFrame === 'function') {
      requestFrame(() => stepFrame(remaining - 1));
    } else if (typeof requestAnimationFrame === 'function') {
      rafId = requestAnimationFrame(() => stepFrame(remaining - 1));
    } else {
      enqueueIdle();
    }
  };

  stepFrame(waitFrames);

  return {
    cancel() {
      cancelled = true;
      if (rafId !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
      if (idleId !== null && typeof cancelIdleCallback === 'function') cancelIdleCallback(idleId);
      if (timerId !== null) clearTimeout(timerId);
    },
  };
}

export function createStaggeredAssetLoader(keys, loadOne, {
  batchSize = 2,
  budgetMs = 4,
  timeoutMs = 250,
  scheduleIdle = null,
  now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now()),
  onComplete = null,
} = {}) {
  const queue = Array.isArray(keys) ? keys.slice() : [];
  let index = 0;
  let done = queue.length === 0;
  let cancelled = false;
  const started = new Set();

  const defaultSchedule = (cb) => {
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback((deadline) => cb(deadline), { timeout: timeoutMs });
    } else {
      setTimeout(() => cb(null), 16);
    }
  };
  const sched = typeof scheduleIdle === 'function' ? scheduleIdle : defaultSchedule;

  const runSlice = (deadline = null) => {
    if (cancelled || done) return { ran: 0, remaining: 0, done: true };
    const limit = Math.max(1, Math.floor(batchSize || 1));
    const start = now();
    let ran = 0;
    while (index < queue.length && ran < limit) {
      if (ran > 0) {
        if (deadline && typeof deadline.timeRemaining === 'function' && deadline.timeRemaining() <= 1) break;
        if (budgetMs > 0 && (now() - start) >= budgetMs) break;
      }
      const key = queue[index++];
      if (started.has(key)) continue;
      started.add(key);
      try { loadOne(key); } catch { /* fallback art covers */ }
      ran += 1;
    }
    while (index < queue.length && started.has(queue[index])) index++;
    const remaining = Math.max(0, queue.length - index);
    done = remaining === 0;
    return { ran, remaining, done };
  };

  const step = (deadline) => {
    if (cancelled || done) return;
    const res = runSlice(deadline);
    if (!res.done && !cancelled) sched(step);
    else if (res.done && !cancelled) onComplete?.();
  };

  return {
    start() {
      if (done) { onComplete?.(); return; }
      sched(step);
    },
    runSlice,
    markStarted(key) { started.add(key); },
    isDone() { return done; },
    cancel() { cancelled = true; done = true; },
  };
}

export function buildWhiteSilhouette(img, canvasFactory = null) {
  if (!img) return null;
  const w = img.naturalWidth || img.width || 0;
  const h = img.naturalHeight || img.height || 0;
  if (!(w > 0) || !(h > 0)) return null;
  let c = null;
  if (typeof canvasFactory === 'function') {
    c = canvasFactory(w, h);
  } else if (typeof document !== 'undefined' && typeof document.createElement === 'function') {
    c = document.createElement('canvas');
    c.width = w;
    c.height = h;
  }
  if (!c) return null;
  const g = c.getContext('2d');
  if (!g) return null;
  g.drawImage(img, 0, 0);
  g.globalCompositeOperation = 'source-in';
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, w, h);
  return c;
}

let ASSET_DATA = {};
export let assetsReady = false;
const cache = new Map();
const bgImgs = new Map();
let loadState = 'idle'; // 'idle' | 'scheduled' | 'loading' | 'loaded' | 'failed'
let eagerDecodeRequested = false;
let deferredHandle = null;
let staggerHandle = null;
let loadPromise = null;

function loadSprite(name) {
  if (cache.has(name)) return cache.get(name);
  if (!ASSET_DATA[name]) return { img: null, white: null };
  const entry = { img: null, white: null };
  cache.set(name, entry);
  staggerHandle?.markStarted(name);
  if (typeof Image === 'undefined') return entry;
  const img = new Image();
  if ('decoding' in img) img.decoding = 'async';
  img.onload = () => {
    // Do NOT build white silhouette synchronously here: build lazily in
    // spriteWhite(name) on first hit flash or codex silhouette draw.
    entry.img = img;
  };
  img.src = ASSET_DATA[name];
  return entry;
}

function loadBackground(key) {
  if (bgImgs.has(key)) return bgImgs.get(key);
  if (!ASSET_DATA[key] || typeof Image === 'undefined') return null;
  staggerHandle?.markStarted(key);
  const img = new Image();
  if ('decoding' in img) img.decoding = 'async';
  img.src = ASSET_DATA[key];
  bgImgs.set(key, img);
  return img;
}

function loadAssetByKey(key) {
  if (BG_SET.has(key)) loadBackground(key);
  else loadSprite(key);
}

function startDecodeQueue(immediate) {
  const keys = buildAssetLoadQueue(Object.keys(ASSET_DATA));
  if (immediate || eagerDecodeRequested) {
    staggerHandle?.cancel();
    staggerHandle = null;
    for (const key of keys) loadAssetByKey(key);
    return;
  }
  if (staggerHandle) return;
  staggerHandle = createStaggeredAssetLoader(keys, loadAssetByKey, {
    batchSize: 2,
    budgetMs: 4,
    timeoutMs: 250,
  });
  staggerHandle.start();
}

function beginAssetsImport() {
  if (loadPromise) return loadPromise;
  loadState = 'loading';
  loadPromise = import('./assets-data.js?v=20261230d').then((m) => {
    ASSET_DATA = m.ASSET_DATA || {};
    assetsReady = true;
    loadState = 'loaded';
    cache.clear();
    startDecodeQueue(eagerDecodeRequested);
    return true;
  }).catch((err) => {
    loadState = 'failed';
    console.error('voidbloom assets failed to load', err);
    if (typeof document !== 'undefined' && document.body) {
      const note = document.createElement('div');
      note.textContent = '素材加载失败，已切换程序化画面 / Art assets failed, using fallback art';
      note.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:rgba(10,8,28,.88);color:#fde68a;padding:8px 14px;border-radius:8px;font:600 13px system-ui;z-index:99';
      document.body.appendChild(note);
      setTimeout(() => note.remove(), 6000);
    }
    return false;
  });
  return loadPromise;
}

export function ensureAssetsLoading({ immediate = false, frames = 2 } = {}) {
  if (immediate) {
    eagerDecodeRequested = true;
    if (deferredHandle) { deferredHandle.cancel(); deferredHandle = null; }
    if (loadState === 'loaded') {
      startDecodeQueue(true);
      return loadPromise || Promise.resolve(true);
    }
    return beginAssetsImport();
  }
  if (loadState === 'loaded' || loadState === 'loading' || loadState === 'scheduled') {
    return loadPromise;
  }
  loadState = 'scheduled';
  deferredHandle = scheduleDeferredTask(() => {
    deferredHandle = null;
    beginAssetsImport();
  }, { timeoutMs: 450, fallbackDelayMs: 120, frames });
  return null;
}

// Browser self-bootstrap fallback: shot mode starts immediately for
// deterministic screenshots; normal mode defers until after first paint/idle
// so menu cold start is never blocked by parsing the 1.49MB assets module.
// Skipped in headless Node unit tests (typeof window === 'undefined').
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  ensureAssetsLoading({ immediate: isShotModeUrl() });
}

export function sprite(name) { return loadSprite(name).img; }

export function spriteWhite(name) {
  const entry = loadSprite(name);
  if (!entry.img) return null;
  if (!entry.white) entry.white = buildWhiteSilhouette(entry.img);
  return entry.white;
}

export function backgroundImage(biome) {
  const key = biome?.bg;
  if (key && ASSET_DATA[key] && !bgImgs.has(key)) loadBackground(key);
  if (ASSET_DATA['bg-violet'] && !bgImgs.has('bg-violet')) loadBackground('bg-violet');
  const img = bgImgs.get(key) || bgImgs.get('bg-violet');
  return img && img.complete && img.naturalWidth ? img : null;
}
