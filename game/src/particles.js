// A pooled particle field: sparks, crystal shards, dissolving blobs, venom sac
// bursts, fluttering wing fragments, hit rings, muzzle flashes and explosion
// blooms. Particles are plain data in one array, recycled in place, and drawn
// with cheap vector primitives or pre-rendered glow sprites.

import { rng } from './random.js?v=20261226n';
import { sprites } from './sprites.js?v=20261226n';
import { getSettings } from './settings.js?v=20261226n';

const MAX_PARTICLES = 900;
const TAU = Math.PI * 2;

export class ParticleField {
  constructor() {
    this.items = [];
  }

  clear() {
    this.items.length = 0;
  }

  spawn({
    x, y,
    vx = 0, vy = 0,
    life = 0.5,
    size = 12,
    sprite = 'bullet',
    drag = 2.5,
    spin = 0,
    kind = 'sprite',
    color = '#fde68a',
    coreColor = '#ffffff',
    rotation = null,
    length = 0,
    width = 0,
    endSize = 0,
    flutter = 0,
    phase = null,
    additive = false,
  }) {
    if (this.items.length >= MAX_PARTICLES) this.items.shift();
    this.items.push({
      x, y, vx, vy,
      life, maxLife: Math.max(0.01, life),
      size, sprite, drag, spin,
      kind, color, coreColor,
      rotation: rotation !== null ? rotation : rng.angle(),
      length: length || size,
      width: width || Math.max(1.5, size * 0.28),
      endSize: endSize || size * 2.2,
      flutter,
      phase: phase !== null ? phase : rng.angle(),
      additive,
      age: 0,
    });
  }

  burst(x, y, { count = 12, color = 'bullet', speed = 220, life = 0.5, size = 13 } = {}) {
    count = Math.max(1, Math.round(count * getSettings().particles));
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

  // Crisp forward spark spray at petal tip on pulse fire.
  muzzleBurst(x, y, angle, { level = 1, color = '#fde68a' } = {}) {
    const scale = getSettings().particles;
    if (scale <= 0) return;
    const count = Math.max(1, Math.round((6 + Math.min(4, level)) * scale));
    for (let i = 0; i < count; i++) {
      // First 2 sparks stay tight and fast along barrel jet; rest fan wider.
      const tight = i < 2;
      const a = angle + rng.range(tight ? -0.14 : -0.44, tight ? 0.14 : 0.44);
      const speed = rng.range(tight ? 320 : 210, tight ? 480 : 410);
      this.spawn({
        x: x + Math.cos(a) * rng.range(0, 5),
        y: y + Math.sin(a) * rng.range(0, 5),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: rng.range(0.09, 0.19),
        size: rng.range(7, 13),
        length: rng.range(14, 24),
        width: rng.range(2.0, 3.1),
        drag: 8.2,
        kind: 'spark',
        color: i % 4 === 3 ? '#7dd3fc' : color,
        coreColor: '#ffffff',
        additive: true,
      });
    }
  }

  // Directional hit sparks sprayed along the bullet travel vector + ricochet,
  // with a crisp impact flash and shockwave ring (amplified on critical hits).
  hitSparks(x, y, angle, { crit = false, color = '#fde68a', accent = '#7dd3fc', count = null } = {}) {
    const scale = getSettings().particles;
    if (scale <= 0) return;
    const flashScale = getSettings().flash;
    const forwardCount = Math.max(1, Math.round((count !== null ? count : (crit ? 16 : 10)) * scale));
    const sparkColor = crit ? '#fef08a' : color;

    // Exit spray along bullet angle.
    for (let i = 0; i < forwardCount; i++) {
      const spread = crit ? 0.68 : 0.52;
      const a = angle + rng.range(-spread, spread);
      const speed = rng.range(crit ? 270 : 190, crit ? 560 : 390);
      this.spawn({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: rng.range(crit ? 0.19 : 0.13, crit ? 0.36 : 0.25),
        size: rng.range(crit ? 11 : 8, crit ? 20 : 15),
        length: rng.range(crit ? 22 : 14, crit ? 36 : 25),
        width: crit ? rng.range(2.6, 4.0) : rng.range(1.8, 2.9),
        drag: 6.0,
        kind: 'spark',
        color: i % 3 === 0 ? accent : sparkColor,
        coreColor: '#ffffff',
        additive: true,
      });
    }

    // Back-ricochet sparks opposite impact normal (respects particles setting).
    const backCount = Math.max(1, Math.round((crit ? 6 : 3) * scale));
    for (let i = 0; i < backCount; i++) {
      const a = angle + Math.PI + rng.range(-0.68, 0.68);
      const speed = rng.range(100, crit ? 260 : 185);
      this.spawn({
        x, y,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: rng.range(0.11, 0.21),
        length: rng.range(10, 18),
        width: crit ? 2.5 : 1.8,
        drag: 7.2,
        kind: 'spark',
        color: sparkColor,
        coreColor: '#ffffff',
        additive: true,
      });
    }

    // Impact star flash + shockwave ring (respects flash setting).
    if (flashScale > 0) {
      const fMul = Math.min(1.35, 0.55 + 0.45 * flashScale);
      this.spawn({
        x, y,
        vx: Math.cos(angle) * 20,
        vy: Math.sin(angle) * 20,
        life: crit ? 0.21 : 0.12,
        size: (crit ? 36 : 20) * fMul,
        rotation: angle,
        drag: 10,
        kind: 'flash',
        color: crit ? '#fde047' : sparkColor,
        coreColor: '#ffffff',
        additive: true,
      });

      this.spawn({
        x, y,
        life: crit ? 0.24 : 0.14,
        size: crit ? 8 : 4,
        endSize: (crit ? 48 : 22) * fMul,
        width: crit ? 3.4 : 2.1,
        kind: 'ring',
        color: crit ? '#fde68a' : sparkColor,
        coreColor: '#ffffff',
        additive: true,
      });
    }
  }

  // Material-specific enemy death burst:
  //   darter/brute -> crystal shards (rose needle shards / heavy molten armor shards)
  //   drifter      -> dissolving gelatinous blobs
  //   spitter      -> rupturing venom sac globs + mist ring
  //   weaver       -> fluttering crescent wing fragments + cyan scale dust
  //   boss         -> multi-layer crystalline nova + petal shatter
  deathByMaterial(x, y, kind, radius = 16, hitAngle = 0) {
    const pScale = getSettings().particles;
    if (pScale <= 0) return;
    if (kind === 'darter' || kind === 'brute') {
      const isBrute = kind === 'brute';
      const count = Math.max(2, Math.round((isBrute ? 18 : 11) * pScale));
      const palette = isBrute
        ? ['#f97316', '#fbbf24', '#ea580c', '#ffedd5']
        : ['#fb7185', '#f43f5e', '#fda4af', '#fff1f2'];
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + rng.range(-0.28, 0.28);
        const bias = Math.cos(a - hitAngle) * 0.25 + 1;
        const speed = rng.range(isBrute ? 120 : 140, isBrute ? 320 : 340) * bias;
        this.spawn({
          x: x + Math.cos(a) * rng.range(0, radius * 0.55),
          y: y + Math.sin(a) * rng.range(0, radius * 0.55),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rng.range(isBrute ? 0.45 : 0.34, isBrute ? 0.78 : 0.58),
          size: rng.range(isBrute ? 8 : 5, isBrute ? 16 : 10),
          drag: isBrute ? 3.2 : 3.8,
          spin: rng.range(-12, 12),
          kind: 'shard',
          color: palette[i % palette.length],
          coreColor: '#ffffff',
        });
      }
      // Crisp crystalline glint sparks + shatter ring.
      this.spawn({
        x, y,
        life: isBrute ? 0.32 : 0.2,
        size: radius * 0.5,
        endSize: radius * (isBrute ? 3.2 : 2.3),
        width: isBrute ? 3.4 : 2.0,
        kind: 'ring',
        color: isBrute ? '#fbbf24' : '#fda4af',
        additive: true,
      });
      const sparkCount = isBrute ? 12 : 6;
      for (let i = 0; i < sparkCount; i++) {
        const a = rng.angle();
        const spd = rng.range(180, isBrute ? 420 : 300);
        this.spawn({
          x, y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: rng.range(0.16, 0.3),
          length: rng.range(12, isBrute ? 26 : 18),
          width: isBrute ? 2.4 : 1.7,
          drag: 5.5,
          kind: 'spark',
          color: isBrute ? '#fde68a' : '#fda4af',
          coreColor: '#ffffff',
          additive: true,
        });
      }
      return;
    }

    if (kind === 'drifter') {
      const palette = ['#c084fc', '#e879f9', '#a855f7', '#f5d0fe'];
      const count = 13;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + rng.range(-0.35, 0.35);
        const speed = rng.range(35, 145);
        this.spawn({
          x: x + Math.cos(a) * rng.range(0, radius * 0.65),
          y: y + Math.sin(a) * rng.range(0, radius * 0.65),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rng.range(0.45, 0.85),
          size: rng.range(5, 11.5),
          drag: 3.6,
          spin: rng.range(-2, 2),
          flutter: rng.range(6, 12),
          kind: 'blob',
          color: palette[i % palette.length],
          coreColor: '#fae8ff',
        });
      }
      this.spawn({
        x, y,
        life: 0.28,
        size: radius * 0.45,
        endSize: radius * 2.1,
        width: 1.8,
        kind: 'ring',
        color: '#d8b4fe',
        additive: true,
      });
      return;
    }

    if (kind === 'spitter') {
      const palette = ['#4ade80', '#bef264', '#22c55e', '#dcfce7'];
      // Rupture burst ring
      this.spawn({
        x, y,
        life: 0.26,
        size: radius * 0.35,
        endSize: radius * 2.75,
        width: 3.0,
        kind: 'ring',
        color: '#bef264',
        additive: true,
      });
      // Acidic venom droplets spraying out and decelerating quickly
      const count = 16;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + rng.range(-0.26, 0.26);
        const speed = rng.range(90, 275);
        this.spawn({
          x: x + Math.cos(a) * rng.range(0, radius * 0.4),
          y: y + Math.sin(a) * rng.range(0, radius * 0.4),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rng.range(0.32, 0.66),
          size: rng.range(4.5, 9.5),
          drag: 4.8,
          kind: 'sac',
          color: palette[i % palette.length],
          coreColor: '#ecfccb',
        });
      }
      // Fine acid mist puff
      for (let i = 0; i < 5; i++) {
        const a = rng.angle();
        const speed = rng.range(20, 75);
        this.spawn({
          x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rng.range(0.45, 0.72),
          size: rng.range(16, 26),
          drag: 3.5,
          sprite: 'spitter',
        });
      }
      return;
    }

    if (kind === 'weaver') {
      const palette = ['#7dd3fc', '#38bdf8', '#bae6fd', '#0284c7'];
      const count = 10;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + rng.range(-0.32, 0.32);
        const speed = rng.range(70, 210);
        this.spawn({
          x: x + Math.cos(a) * rng.range(0, radius * 0.6),
          y: y + Math.sin(a) * rng.range(0, radius * 0.6),
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rng.range(0.5, 0.95),
          size: rng.range(7, 13),
          drag: 2.9,
          spin: rng.range(-6.5, 6.5),
          flutter: rng.range(8, 14),
          kind: 'wing',
          color: palette[i % palette.length],
          coreColor: '#e0f2fe',
        });
      }
      // Shimmering cyan scale dust
      for (let i = 0; i < 8; i++) {
        const a = rng.angle();
        const speed = rng.range(40, 140);
        this.spawn({
          x, y,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          life: rng.range(0.3, 0.55),
          length: rng.range(6, 12),
          width: 1.5,
          drag: 4.5,
          kind: 'spark',
          color: '#bae6fd',
          coreColor: '#ffffff',
          additive: true,
        });
      }
      return;
    }

    if (kind !== 'boss') {
      // Newer species: modest material burst, never the boss explosion.
      const palettes = { rooter: ['#65a30d', '#a3e635'], prism: ['#67e8f9', '#e0f2fe'], siphon: ['#f472b6', '#fbcfe8'], splitter: ['#4ade80', '#bbf7d0'], shieldbearer: ['#93c5fd', '#dbeafe'], healer: ['#6ee7b7', '#ecfdf5'], sniper: ['#fca5a5', '#fee2e2'] };
      const palette = palettes[kind] || ['#c4b5fd', '#ede9fe'];
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * TAU + rng.range(-0.3, 0.3);
        const speed = rng.range(60, 220);
        this.spawn({ x, y, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed, life: rng.range(0.3, 0.7), size: rng.range(4, 9), drag: 3, spin: rng.range(-8, 8), kind: 'shard', color: palette[i % palette.length], coreColor: '#ffffff' });
      }
      return;
    }

    // Boss (Hollow Bloom): grand crystalline + petal shatter
    const bossPalette = ['#e879f9', '#f0abfc', '#fb7185', '#fde68a'];
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * TAU + rng.range(-0.2, 0.2);
      const speed = rng.range(120, 420);
      this.spawn({
        x: x + Math.cos(a) * rng.range(0, radius * 0.6),
        y: y + Math.sin(a) * rng.range(0, radius * 0.6),
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        life: rng.range(0.55, 1.05),
        size: rng.range(9, 18),
        drag: 2.6,
        spin: rng.range(-10, 10),
        flutter: i % 2 === 0 ? 0 : 9,
        kind: i % 2 === 0 ? 'shard' : 'wing',
        color: bossPalette[i % bossPalette.length],
        coreColor: '#ffffff',
      });
    }
    this.spawn({
      x, y, life: 0.42, size: radius * 0.4, endSize: radius * 4.2, width: 4.2,
      kind: 'ring', color: '#f0abfc', additive: true,
    });
    this.spawn({
      x, y, life: 0.3, size: radius * 0.25, endSize: radius * 2.8, width: 3.0,
      kind: 'ring', color: '#fde68a', additive: true,
    });
    this.spawn({
      x, y, life: 0.24, size: radius * 1.35,
      kind: 'flash', color: '#f0abfc', coreColor: '#ffffff', additive: true,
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
      p.age += dt;
      // Frame-rate independent exponential damping.
      const dragFactor = p.drag > 0 ? Math.exp(-p.drag * dt) : 1;
      p.vx *= dragFactor;
      p.vy *= dragFactor;

      if (p.kind === 'wing' && p.flutter > 0) {
        const sway = Math.sin(p.age * p.flutter + p.phase) * 42;
        p.x += (p.vx + Math.cos(p.rotation + Math.PI / 2) * sway) * dt;
        p.y += (p.vy + Math.sin(p.rotation + Math.PI / 2) * sway) * dt;
      } else {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      p.rotation += p.spin * dt;
    }
  }

  draw(ctx, view = null) {
    const items = this.items;
    for (let i = 0; i < items.length; i++) {
      const p = items[i];
      if (view && (p.x < view.l - 48 || p.x > view.r + 48 || p.y < view.t - 48 || p.y > view.b + 48)) continue;
      const alpha = Math.max(0, Math.min(1, p.life / p.maxLife));

      if (p.kind === 'sprite') {
        ctx.globalAlpha = alpha;
        const sprite = sprites[p.sprite] || sprites.bullet;
        const size = p.size * (0.5 + alpha * 0.5);
        ctx.drawImage(sprite, p.x - size / 2, p.y - size / 2, size, size);
        continue;
      }

      ctx.save();
      if (p.additive) ctx.globalCompositeOperation = 'lighter';

      if (p.kind === 'spark') {
        const speed = Math.hypot(p.vx, p.vy);
        const angle = speed > 1 ? Math.atan2(p.vy, p.vx) : p.rotation;
        const len = Math.max(3, p.length * (0.35 + alpha * 0.65) * Math.min(1.4, 0.55 + speed / 260));
        const halfW = p.width * (0.35 + alpha * 0.65) * 0.5;
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.globalAlpha = alpha;
        // Colored tapered streak
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(len * 0.45, 0);
        ctx.lineTo(-len * 0.55, halfW);
        ctx.lineTo(-len, 0);
        ctx.lineTo(-len * 0.55, -halfW);
        ctx.closePath();
        ctx.fill();
        // Hot white leading core
        ctx.fillStyle = p.coreColor;
        ctx.beginPath();
        ctx.moveTo(len * 0.42, 0);
        ctx.lineTo(-len * 0.12, halfW * 0.52);
        ctx.lineTo(-len * 0.35, 0);
        ctx.lineTo(-len * 0.12, -halfW * 0.52);
        ctx.closePath();
        ctx.fill();
      } else if (p.kind === 'shard') {
        const sc = 0.45 + alpha * 0.55;
        const s = p.size * sc;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = Math.min(1, alpha * 1.45);
        // Faceted crystal polygon
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(s, 0);
        ctx.lineTo(s * 0.1, s * 0.48);
        ctx.lineTo(-s * 0.85, s * 0.22);
        ctx.lineTo(-s * 0.55, -s * 0.42);
        ctx.closePath();
        ctx.fill();
        // Specular crystal ridge glint
        ctx.strokeStyle = p.coreColor;
        ctx.globalAlpha = Math.min(1, alpha * 1.15);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(s, 0);
        ctx.lineTo(-s * 0.55, -s * 0.42);
        ctx.stroke();
      } else if (p.kind === 'blob') {
        const dissolve = 1 - alpha;
        const wobbleX = 1 + Math.sin(p.age * p.flutter + p.phase) * 0.18;
        const wobbleY = 1 / wobbleX;
        const r = p.size * (0.35 + alpha * 0.78);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(wobbleX, wobbleY);
        ctx.globalAlpha = alpha * 0.78;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fill();
        // Dissolving translucent inner highlight ring
        ctx.globalAlpha = alpha * 0.55;
        ctx.strokeStyle = p.coreColor;
        ctx.lineWidth = Math.max(0.8, 1.6 * (1 - dissolve * 0.5));
        ctx.beginPath();
        ctx.arc(-r * 0.2, -r * 0.2, r * 0.42, 0, TAU);
        ctx.stroke();
      } else if (p.kind === 'sac') {
        const speed = Math.hypot(p.vx, p.vy);
        const angle = speed > 1 ? Math.atan2(p.vy, p.vx) : p.rotation;
        const stretch = 1 + Math.min(0.85, speed / 220);
        const r = p.size * (0.38 + alpha * 0.65);
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.scale(stretch, 1 / Math.sqrt(stretch));
        ctx.globalAlpha = Math.min(1, alpha * 1.25);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, TAU);
        ctx.fill();
        ctx.fillStyle = p.coreColor;
        ctx.globalAlpha = alpha * 0.8;
        ctx.beginPath();
        ctx.arc(r * 0.25, -r * 0.2, r * 0.36, 0, TAU);
        ctx.fill();
      } else if (p.kind === 'wing') {
        const tumble = Math.cos(p.age * p.flutter + p.phase);
        const s = p.size * (0.55 + alpha * 0.45);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.scale(1, Math.max(0.22, Math.abs(tumble)));
        ctx.globalAlpha = Math.min(0.92, alpha * 1.3);
        ctx.fillStyle = p.color;
        // Crescent moth-wing fragment
        ctx.beginPath();
        ctx.moveTo(s, 0);
        ctx.quadraticCurveTo(s * 0.1, -s * 0.85, -s * 0.9, -s * 0.25);
        ctx.quadraticCurveTo(-s * 0.25, 0.05 * s, -s * 0.7, s * 0.48);
        ctx.quadraticCurveTo(s * 0.25, s * 0.32, s, 0);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = p.coreColor;
        ctx.lineWidth = 0.9;
        ctx.globalAlpha = alpha * 0.7;
        ctx.beginPath();
        ctx.moveTo(s * 0.8, 0);
        ctx.lineTo(-s * 0.55, -s * 0.12);
        ctx.stroke();
      } else if (p.kind === 'ring') {
        const progress = 1 - alpha;
        const ease = 1 - Math.pow(1 - progress, 2.2);
        const r = p.size + (p.endSize - p.size) * ease;
        ctx.globalAlpha = alpha * 0.85;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = Math.max(0.8, p.width * alpha);
        ctx.beginPath();
        ctx.arc(p.x, p.y, r, 0, TAU);
        ctx.stroke();
      } else if (p.kind === 'flash') {
        const s = p.size * (0.4 + alpha * 0.75);
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = alpha;
        // 4-point star flare
        ctx.fillStyle = p.color;
        ctx.beginPath();
        const waist = s * 0.2;
        ctx.moveTo(0, -s);
        ctx.lineTo(waist, -waist);
        ctx.lineTo(s * 1.15, 0);
        ctx.lineTo(waist, waist);
        ctx.lineTo(0, s);
        ctx.lineTo(-waist, waist);
        ctx.lineTo(-s * 0.85, 0);
        ctx.lineTo(-waist, -waist);
        ctx.closePath();
        ctx.fill();
        // Hot white core
        ctx.fillStyle = p.coreColor;
        ctx.beginPath();
        ctx.arc(0, 0, s * 0.28, 0, TAU);
        ctx.fill();
      }

      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }
}
