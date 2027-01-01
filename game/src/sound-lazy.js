// Lazy facade for WebAudio synthesis (audio.js). Keeps audio.js out of the
// initial static module graph of main.js/world.js/combat modules while
// preserving the exact `sound` method surface. Calls before audio.js loads
// no-op safely (or queue mute/volume/biome/ensure/suspend state) and forward
// synchronously once loaded.

const SFX_METHODS = [
  'confirm', 'shoot', 'missile', 'arc', 'blade', 'hit', 'hitMaterial',
  'shieldBreak', 'lowHp', 'evolve', 'fusion', 'explode', 'pickup', 'pollen', 'hurt',
  'dash', 'levelUp', 'bossRoar', 'bossPhase', 'victory', 'defeat',
  'tone', 'noise', 'canPlay', 'startMusic',
];

export function createLazySound(loader = () => import('./audio.js?v=20270101c')) {
  let real = null;
  let loadPromise = null;
  let pendingEnsure = false;
  let pendingMuted = null;
  let pendingRefreshVolumes = false;
  let pendingSuspend = false;
  let pendingBiome = null;

  function applyPending(target) {
    if (!target) return;
    if (pendingBiome !== null) {
      target.setBiome?.(pendingBiome);
    }
    if (pendingMuted !== null) {
      target.setMuted?.(pendingMuted);
    }
    if (pendingRefreshVolumes) {
      target.refreshVolumes?.();
      pendingRefreshVolumes = false;
    }
    if (pendingEnsure && !pendingSuspend) {
      target.ensure?.();
      pendingEnsure = false;
    }
    if (pendingSuspend) {
      target.suspend?.();
      pendingSuspend = false;
    }
  }

  function load() {
    if (real) return Promise.resolve(real);
    if (loadPromise) return loadPromise;
    let raw;
    try {
      raw = loader();
    } catch (err) {
      raw = Promise.reject(err);
    }
    loadPromise = Promise.resolve(raw)
      .then((mod) => {
        real = mod?.sound ?? mod ?? null;
        applyPending(real);
        return real;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
    return loadPromise;
  }

  const facade = {
    get muted() {
      return real ? Boolean(real.muted) : Boolean(pendingMuted);
    },

    isLoaded() {
      return Boolean(real);
    },

    load,

    ensure() {
      pendingEnsure = true;
      pendingSuspend = false;
      if (real) {
        real.ensure?.();
        pendingEnsure = false;
        return;
      }
      load().catch(() => {});
    },

    suspend() {
      pendingSuspend = true;
      pendingEnsure = false;
      if (real) {
        real.suspend?.();
        pendingSuspend = false;
      }
    },

    setMuted(muted) {
      pendingMuted = Boolean(muted);
      if (real) real.setMuted?.(pendingMuted);
    },

    refreshVolumes() {
      if (real) {
        real.refreshVolumes?.();
        pendingRefreshVolumes = false;
      } else {
        pendingRefreshVolumes = true;
      }
    },

    setBiome(index) {
      pendingBiome = index;
      if (real) real.setBiome?.(index);
    },
  };

  for (const method of SFX_METHODS) {
    facade[method] = (...args) => {
      if (real && typeof real[method] === 'function') {
        return real[method](...args);
      }
      if (method === 'tone' || method === 'noise' || method === 'canPlay') return false;
      return undefined;
    };
  }

  return facade;
}

export const sound = createLazySound();
export function preloadSound() {
  return sound.load();
}
