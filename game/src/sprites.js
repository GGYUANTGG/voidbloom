// Glow sprites are pre-rendered once onto small offscreen canvases, so the
// render loop can stamp hundreds of soft shapes with drawImage instead of
// paying for shadowBlur on every frame.

function makeCanvas(size) {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return canvas;
}

function glowOrb(color, coreColor = '#ffffff') {
  const size = 64;
  const canvas = makeCanvas(size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
  gradient.addColorStop(0, coreColor);
  gradient.addColorStop(0.25, color);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, size, size);
  return canvas;
}

function petalSprite(color) {
  const size = 32;
  const canvas = makeCanvas(size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  ctx.translate(16, 16);
  ctx.rotate(0.7);
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.75;
  ctx.beginPath();
  ctx.moveTo(0, -11);
  ctx.bezierCurveTo(8, -4, 8, 6, 0, 12);
  ctx.bezierCurveTo(-8, 6, -8, -4, 0, -11);
  ctx.fill();
  return canvas;
}

function shardSprite(color) {
  const size = 32;
  const canvas = makeCanvas(size);
  if (!canvas) return null;
  const ctx = canvas.getContext('2d');
  const gradient = ctx.createRadialGradient(16, 16, 1, 16, 16, 16);
  gradient.addColorStop(0, '#ffffff');
  gradient.addColorStop(0.4, color);
  gradient.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = gradient;
  ctx.beginPath();
  ctx.moveTo(16, 3);
  ctx.lineTo(24, 16);
  ctx.lineTo(16, 29);
  ctx.lineTo(8, 16);
  ctx.closePath();
  ctx.fill();
  return canvas;
}

const SPRITE_BUILDERS = {
  player: () => glowOrb('#7dd3fc', '#e0f2fe'),
  drifter: () => glowOrb('#c084fc', '#f5d0fe'),
  darter: () => glowOrb('#fb7185', '#ffe4e6'),
  spitter: () => glowOrb('#4ade80', '#dcfce7'),
  brute: () => glowOrb('#f97316', '#ffedd5'),
  weaver: () => glowOrb('#38bdf8', '#e0f2fe'),
  boss: () => glowOrb('#e879f9', '#fae8ff'),
  bullet: () => glowOrb('#fde68a', '#fefce8'),
  enemyBullet: () => glowOrb('#fda4af', '#fff1f2'),
  shard: () => shardSprite('#67e8f9'),
  shardBig: () => shardSprite('#f0abfc'),
  heart: () => glowOrb('#fb7185', '#fff1f2'),
  petalViolet: () => petalSprite('#8b5cf6'),
  petalTeal: () => petalSprite('#2dd4bf'),
  petalAmber: () => petalSprite('#f59e0b'),
  petalRose: () => petalSprite('#fb7185'),
};

const spriteCache = {};
export const sprites = new Proxy(spriteCache, {
  get(target, prop) {
    if (typeof prop === 'string' && prop in SPRITE_BUILDERS) {
      if (!(prop in target)) target[prop] = SPRITE_BUILDERS[prop]();
      return target[prop];
    }
    return target[prop];
  },
});

export const PETAL_BY_BIOME = ['petalViolet', 'petalTeal', 'petalAmber', 'petalRose'];

export function createSpritePrewarmTasks(batchSize = 4) {
  const keys = Object.keys(SPRITE_BUILDERS);
  const step = Math.max(1, Math.floor(batchSize || 1));
  const tasks = [];
  for (let i = 0; i < keys.length; i += step) {
    const slice = keys.slice(i, i + step);
    tasks.push(() => {
      for (const key of slice) {
        if (!(key in spriteCache)) spriteCache[key] = SPRITE_BUILDERS[key]();
      }
    });
  }
  return tasks;
}

export function prewarmSprites() {
  for (const key of Object.keys(SPRITE_BUILDERS)) {
    if (!(key in spriteCache)) spriteCache[key] = SPRITE_BUILDERS[key]();
  }
}
