// Painted sprite assets (generated, chroma-keyed, trimmed). Procedural art in
// art.js remains the fallback until each image loads, so the game never waits
// on the network to start.
import { ASSET_DATA } from './assets-data.js?v=20261225n';

const NAMES = ['player', 'drifter', 'darter', 'spitter', 'weaver', 'brute', 'boss', 'boss-eye', 'boss-magma', 'boss-mother', 'rooter', 'prism', 'siphon', 'splitter', 'shieldbearer', 'healer', 'sniper'];
const cache = new Map();

function load(name) {
  if (cache.has(name)) return cache.get(name);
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
if (typeof Image !== 'undefined') {
  for (const key of ['bg-violet', 'bg-azure', 'bg-crimson', 'bg-garden']) {
    if (!ASSET_DATA[key]) continue;
    const img = new Image();
    img.src = ASSET_DATA[key];
    bgImgs.set(key, img);
  }
}
export function backgroundImage(biome) {
  const img = bgImgs.get(biome?.bg) || bgImgs.get('bg-violet');
  return img && img.complete && img.naturalWidth ? img : null;
}
