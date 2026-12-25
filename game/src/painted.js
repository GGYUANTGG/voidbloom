// Painted sprite assets (generated, chroma-keyed, trimmed). Procedural art in
// art.js remains the fallback until each image loads, so the game never waits
// on the network to start.
import { ASSET_DATA } from './assets-data.js?v=20261225i';

const NAMES = ['player', 'drifter', 'darter', 'spitter', 'weaver', 'brute', 'boss', 'rooter', 'prism', 'siphon', 'splitter', 'shieldbearer', 'healer', 'sniper'];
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

// Background painting per biome (violet first; others reuse with hue shift
// until their own paintings land).
let bgImg = null;
if (typeof Image !== 'undefined') {
  bgImg = new Image();
  bgImg.src = ASSET_DATA['bg-violet'];
}
export function backgroundImage() {
  return bgImg && bgImg.complete && bgImg.naturalWidth ? bgImg : null;
}
