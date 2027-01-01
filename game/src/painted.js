// Painted sprite assets (generated, chroma-keyed, trimmed). Procedural art in
// art.js remains the fallback until each image loads, so the game never waits
// on the network to start.
// Assets are split into three priority chunks (core/mid/late) and imported
// sequentially across separate idle slices AFTER first paint so no single
// parse longtask blocks cold-start menu rendering. Once each chunk arrives,
// image decodes stagger across idle slices (prioritizing player, title sprites,
// and first biome backdrop), and white hit-flash silhouettes are generated
// lazily on first need rather than synchronously in every onload handler.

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

// Three embedded base64 chunks partitioned strictly by cold-start/wave priority.
export const ASSET_CHUNKS = {
  core: ['player', 'bg-violet', 'drifter', 'weaver', 'darter', 'spitter', 'brute', 'rooter', 'boss-eye'],
  mid: ['bg-azure', 'splitter', 'siphon', 'boss-mother', 'bg-crimson', 'prism', 'shieldbearer', 'healer'],
  late: ['sniper', 'boss-magma', 'bg-garden', 'boss'],
};

const CHUNK_ORDER = ['core', 'mid', 'late'];
const CHUNK_MODULES = {
  core: './assets-data.js?v=20270101c',
  mid: './assets-data-mid.js?v=20270101c',
  late: './assets-data-late.js?v=20270101c',
};

const BG_SET = new Set(BG_NAMES);

export function chunksRequiredForWave(wave) {
  const w = Number(wave) || 0;
  if (w >= 8) return ['core', 'mid', 'late'];
  if (w >= 4) return ['core', 'mid'];
  return ['core'];
}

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
// Flips true once the first chunk (core) finishes importing so callers know
// painted sprites are becoming available while mid/late continue in idle slices.
export let assetsReady = false;
const cache = new Map();
const bgImgs = new Map();
const decodeStartedKeys = new Set();
const decodedKeys = new Set();
const decodePromises = new Map();
const chunkImported = { core: false, mid: false, late: false };
const chunkPromises = { core: null, mid: null, late: null };
const chunkDeferredHandles = { core: null, mid: null, late: null };
const eagerChunks = new Set();
let eagerDecodeRequested = false;
let staggerHandle = null;
let failureToastShown = false;

function markKeyDecoded(key, resolve) {
  decodedKeys.add(key);
  resolve?.();
}

function loadSprite(name) {
  if (cache.has(name)) return cache.get(name);
  if (!ASSET_DATA[name]) return { img: null, white: null };
  const entry = { img: null, white: null };
  cache.set(name, entry);
  decodeStartedKeys.add(name);
  staggerHandle?.markStarted(name);
  if (typeof Image === 'undefined') {
    decodePromises.set(name, Promise.resolve());
    return entry;
  }
  let resolveDecode;
  decodePromises.set(name, new Promise((r) => { resolveDecode = r; }));
  const img = new Image();
  if ('decoding' in img) img.decoding = 'async';
  img.onload = () => {
    // Do NOT build white silhouette synchronously here: build lazily in
    // spriteWhite(name) on first hit flash or codex silhouette draw.
    entry.img = img;
    markKeyDecoded(name, resolveDecode);
  };
  img.onerror = () => {
    markKeyDecoded(name, resolveDecode);
  };
  img.src = ASSET_DATA[name];
  return entry;
}

function loadBackground(key) {
  if (bgImgs.has(key)) return bgImgs.get(key);
  if (!ASSET_DATA[key]) return null;
  decodeStartedKeys.add(key);
  staggerHandle?.markStarted(key);
  if (typeof Image === 'undefined') {
    decodePromises.set(key, Promise.resolve());
    return null;
  }
  let resolveDecode;
  decodePromises.set(key, new Promise((r) => { resolveDecode = r; }));
  const img = new Image();
  if ('decoding' in img) img.decoding = 'async';
  img.onload = () => { markKeyDecoded(key, resolveDecode); };
  img.onerror = () => { markKeyDecoded(key, resolveDecode); };
  img.src = ASSET_DATA[key];
  bgImgs.set(key, img);
  return img;
}

function loadAssetByKey(key) {
  if (BG_SET.has(key)) loadBackground(key);
  else loadSprite(key);
}

function enqueueKeysForDecode(keys, immediate) {
  const ordered = buildAssetLoadQueue(keys).filter((k) => ASSET_DATA[k] && !decodeStartedKeys.has(k));
  if (immediate || eagerDecodeRequested) {
    for (const key of ordered) loadAssetByKey(key);
    return;
  }
  if (ordered.length === 0) return;
  if (staggerHandle) {
    staggerHandle.cancel();
    staggerHandle = null;
  }
  const allRemaining = buildAssetLoadQueue(Object.keys(ASSET_DATA))
    .filter((k) => ASSET_DATA[k] && !decodeStartedKeys.has(k));
  if (allRemaining.length === 0) return;
  staggerHandle = createStaggeredAssetLoader(allRemaining, loadAssetByKey, {
    batchSize: 2,
    budgetMs: 4,
    timeoutMs: 250,
    onComplete: () => { staggerHandle = null; },
  });
  staggerHandle.start();
}

function cancelDeferredChunk(chunkName) {
  if (chunkDeferredHandles[chunkName]) {
    chunkDeferredHandles[chunkName].cancel();
    chunkDeferredHandles[chunkName] = null;
  }
}

function scheduleNextIdleChunk(afterChunk) {
  const idx = CHUNK_ORDER.indexOf(afterChunk);
  if (idx < 0 || idx + 1 >= CHUNK_ORDER.length) return;
  const next = CHUNK_ORDER[idx + 1];
  if (chunkImported[next] || chunkPromises[next] || chunkDeferredHandles[next]) return;
  chunkDeferredHandles[next] = scheduleDeferredTask(() => {
    chunkDeferredHandles[next] = null;
    importChunk(next, { immediateDecode: false, chainIdle: true });
  }, { timeoutMs: 600, fallbackDelayMs: 120, frames: 0 });
}

function importChunk(chunkName, { immediateDecode = false, chainIdle = false } = {}) {
  cancelDeferredChunk(chunkName);
  if (immediateDecode) eagerChunks.add(chunkName);
  if (chunkPromises[chunkName]) {
    if (chunkImported[chunkName] && (immediateDecode || eagerDecodeRequested)) {
      enqueueKeysForDecode(ASSET_CHUNKS[chunkName], true);
    }
    return chunkPromises[chunkName];
  }
  const spec = CHUNK_MODULES[chunkName];
  if (!spec) return Promise.resolve(false);
  chunkPromises[chunkName] = import(spec).then((m) => {
    Object.assign(ASSET_DATA, m.ASSET_DATA || {});
    chunkImported[chunkName] = true;
    assetsReady = true;
    const decodeNow = immediateDecode || eagerDecodeRequested || eagerChunks.has(chunkName);
    enqueueKeysForDecode(ASSET_CHUNKS[chunkName], decodeNow);
    if (chainIdle && !eagerDecodeRequested) {
      scheduleNextIdleChunk(chunkName);
    }
    return true;
  }).catch((err) => {
    console.error(`voidbloom assets chunk (${chunkName}) failed to load`, err);
    if (chunkName === 'core' && !failureToastShown && typeof document !== 'undefined' && document.body) {
      failureToastShown = true;
      const note = document.createElement('div');
      note.textContent = '素材加载失败，已切换程序化画面 / Art assets failed, using fallback art';
      note.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);background:rgba(10,8,28,.88);color:#fde68a;padding:8px 14px;border-radius:8px;font:600 13px system-ui;z-index:99';
      document.body.appendChild(note);
      setTimeout(() => note.remove(), 6000);
    }
    return false;
  });
  return chunkPromises[chunkName];
}

function isChunkReady(chunkName) {
  if (!chunkImported[chunkName]) return false;
  if (typeof Image === 'undefined') return true;
  const keys = ASSET_CHUNKS[chunkName] || [];
  for (const key of keys) {
    if (ASSET_DATA[key] && !decodedKeys.has(key)) return false;
  }
  return true;
}

export function getAssetsGate() {
  const core = isChunkReady('core');
  const mid = isChunkReady('mid');
  const late = isChunkReady('late');
  return {
    core,
    mid,
    late,
    all: core && mid && late,
    decodedCount: decodedKeys.size,
    totalKnown: Math.max(ASSET_PRIORITY_ORDER.length, Object.keys(ASSET_DATA).length),
  };
}

export function ensureAssetsLoading({ immediate = false, frames = 2 } = {}) {
  if (immediate) {
    eagerDecodeRequested = true;
    for (const chunkName of CHUNK_ORDER) cancelDeferredChunk(chunkName);
    if (staggerHandle) {
      staggerHandle.cancel();
      staggerHandle = null;
    }
    return Promise.all(
      CHUNK_ORDER.map((chunkName) => importChunk(chunkName, { immediateDecode: true, chainIdle: false })),
    ).then((results) => results.every(Boolean));
  }
  if (chunkImported.core || chunkPromises.core || chunkDeferredHandles.core) {
    return chunkPromises.core;
  }
  chunkDeferredHandles.core = scheduleDeferredTask(() => {
    chunkDeferredHandles.core = null;
    importChunk('core', { immediateDecode: false, chainIdle: true });
  }, { timeoutMs: 450, fallbackDelayMs: 120, frames });
  return null;
}

export function ensureAssetsForWave(wave) {
  const required = chunksRequiredForWave(wave);
  const forceImmediate = (Number(wave) || 0) >= 4;
  const imports = required.map((chunkName) =>
    importChunk(chunkName, { immediateDecode: forceImmediate, chainIdle: !forceImmediate }),
  );
  return Promise.all(imports).then(() => {
    if (!forceImmediate) return getAssetsGate();
    const waitDecodes = [];
    for (const chunkName of required) {
      for (const key of ASSET_CHUNKS[chunkName]) {
        if (ASSET_DATA[key] && !decodeStartedKeys.has(key)) loadAssetByKey(key);
        const p = decodePromises.get(key);
        if (p) waitDecodes.push(p);
      }
    }
    return Promise.all(waitDecodes).then(() => getAssetsGate());
  });
}

// Browser self-bootstrap fallback: shot mode starts immediately for
// deterministic screenshots; normal mode defers until after first paint/idle
// so menu cold start is never blocked by parsing embedded asset chunks.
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
