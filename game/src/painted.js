// Painted sprite assets (generated, chroma-keyed, trimmed). Procedural art in
// art.js remains the fallback until each image loads, so the game never waits
// on the network to start.
// Assets load asynchronously: the 1.9MB data module must never block boot
// (a slow/failed fetch used to leave a silent black/grey page). Procedural
// art covers until paintings arrive.
let ASSET_DATA = {};
export let assetsReady = false;
import('./assets-data.js?v=20261225p').then((m) => {
  ASSET_DATA = m.ASSET_DATA || {};
  assetsReady = true;
  cache.clear();
  for (const n of NAMES) load(n);
  loadBackgrounds();
}).catch((err) => {
  console.error('voidbloom assets failed to load', err);
  const el = document.getElementById('loading-note');
  if (el) el.textContent = '素材加载失败，已切换程序化画面 / Art assets failed, using fallback art';
});

const NAMES = ['player', 'drifter', 'darter', 'spitter', 'weaver', 'brute', 'boss', 'boss-eye', 'boss-magma', 'boss-mother', 'rooter', 'prism', 'siphon', 'splitter', 'shieldbearer', 'healer', 'sniper'];
const cache = new Map();

function load(name) {
  if (cache.has(name)) return cache.get(name);
  if (!ASSET_DATA[name]) return { img: null, white: null };
  const entry = { img: null, white: null };
  cache.set(name, entry);
  if (typeof Image === 'undefined') return entry;
  const img = new Image();
  img.onload = () => {
    entry.img = img;
    // White silhouette for hit flash, rendered once.
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const g = c.getContext('2d');
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, c.width, c.height);
    entry.white = c;
  };
  img.src = ASSET_DATA[name];
  return entry;
}

export function sprite(name) { return load(name).img; }
export function spriteWhite(name) { return load(name).white; }
for (const n of NAMES) load(n);

// One painting per biome; no shared-image recoloring.
const bgImgs = new Map();
function loadBackgrounds() {
  if (typeof Image === 'undefined') return;
  for (const key of ['bg-violet', 'bg-azure', 'bg-crimson', 'bg-garden']) {
    if (!ASSET_DATA[key] || bgImgs.has(key)) continue;
    const img = new Image();
    img.src = ASSET_DATA[key];
    bgImgs.set(key, img);
  }
}
export function backgroundImage(biome) {
  const img = bgImgs.get(biome?.bg) || bgImgs.get('bg-violet');
  return img && img.complete && img.naturalWidth ? img : null;
}
