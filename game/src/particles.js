// A pooled particle field: sparks, petal bursts, dash trails and explosion
// blooms. Particles are plain data in one array, recycled in place, and drawn
// as pre-rendered glow sprites so big bursts stay cheap.

import { rng } from './random.js?v=20261225e';
import { sprites } from './sprites.js?v=20261225e';

const MAX_PARTICLES = 900;

export class ParticleField {
  constructor() {
    this.items = [];
  }

  clear() {
    this.items.length = 0;
  }

  spawn({ x, y, vx = 0, vy = 0, life = 0.5, size = 12, sprite = 'bullet', drag = 2.5, spin = 0 }) {
    if (this.items.length >= MAX_PARTICLES) this.items.shift();
    this.items.push({
      x, y, vx, vy,
      life, maxLife: life,
      size, sprite, drag, spin,
      rotation: rng.angle(),
    });
  }

  burst(x, y, { count = 12, color = 'bullet', speed = 220, life = 0.5, size = 13 } = {}) {
    for (let i = 0; i < count; i++) {
      const angle = rng.angle();
      const velocity = speed * rng.range(0.25, 1);
      this.spawn({
        x, y,
        vx: Math.cos(angle) * velocity,
        vy: Math.sin(angle) * velocity,
        life: life * rng.range(0.5, 1.15),
        size: size * rng.range(0.6, 1.3),
        sprite: color,
      });
    }
  }

  trail(x, y, sprite = 'player') {
    this.spawn({
      x: x + rng.range(-4, 4), y: y + rng.range(-4, 4),
      vx: rng.range(-16, 16), vy: rng.range(-16, 16),
      life: 0.32, size: 20, sprite, drag: 4,
    });
  }

  update(dt) {
    const items = this.items;
    for (let i = items.length - 1; i >= 0; i--) {
      const p = items[i];
      p.life -= dt;
      if (p.life <= 0) {
        items.splice(i, 1);
        continue;
      }
      const dragFactor = Math.max(0, 1 - p.drag * dt);
      p.vx *= dragFactor;
      p.vy *= dragFactor;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.rotation += p.spin * dt;
    }
  }

  draw(ctx) {
    for (const p of this.items) {
      const alpha = Math.max(0, p.life / p.maxLife);
      ctx.globalAlpha = alpha;
      const sprite = sprites[p.sprite] || sprites.bullet;
      const size = p.size * (0.5 + alpha * 0.5);
      ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
    }
    ctx.globalAlpha = 1;
  }
}
