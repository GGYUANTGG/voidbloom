// Pure-ish idle preload state machine for deferred ES modules (audio,
// upgrades, tutorial, and shots in shot mode).
// Tracks per-key states ('idle' | 'loading' | 'ready' | 'failed') with
// idempotent ensure(key) promises so instant-start runs never block on
// deferred modules; only features that actually need a module wait for it.

export function createPreloadGate(loaders = {}) {
  const entries = new Map();
  for (const [key, loader] of Object.entries(loaders || {})) {
    if (typeof loader !== 'function') continue;
    entries.set(key, {
      loader,
      state: 'idle',
      value: null,
      error: null,
      promise: null,
    });
  }

  function ensure(key, { retry = false } = {}) {
    const entry = entries.get(key);
    if (!entry) {
      return Promise.reject(new Error(`Unknown preload key: ${key}`));
    }
    if (entry.state === 'ready' || entry.state === 'loading') {
      return entry.promise;
    }
    if (entry.state === 'failed' && !retry) {
      return entry.promise;
    }
    entry.state = 'loading';
    entry.error = null;
    let raw;
    try {
      raw = entry.loader();
    } catch (err) {
      raw = Promise.reject(err);
    }
    const p = Promise.resolve(raw).then(
      (value) => {
        entry.state = 'ready';
        entry.value = value;
        return value;
      },
      (err) => {
        entry.state = 'failed';
        entry.error = err;
        throw err;
      },
    );
    entry.promise = p;
    return p;
  }

  function isReady(key) {
    if (key !== undefined) {
      return entries.get(key)?.state === 'ready';
    }
    for (const entry of entries.values()) {
      if (entry.state !== 'ready') return false;
    }
    return true;
  }

  function stateOf(key) {
    return entries.get(key)?.state ?? 'unknown';
  }

  function get(key) {
    const entry = entries.get(key);
    return entry && entry.state === 'ready' ? entry.value : null;
  }

  function keys() {
    return Array.from(entries.keys());
  }

  function canStartRun() {
    // Instant-start is always permitted regardless of preload completion;
    // only level-up draft choice rolling awaits the 'upgrades' module.
    return true;
  }

  function snapshot() {
    const states = {};
    let readyCount = 0;
    for (const [key, entry] of entries.entries()) {
      states[key] = entry.state;
      if (entry.state === 'ready') readyCount += 1;
    }
    const total = entries.size;
    return {
      states,
      ready: readyCount === total,
      readyCount,
      total,
    };
  }

  return {
    ensure,
    isReady,
    stateOf,
    get,
    keys,
    canStartRun,
    snapshot,
  };
}
