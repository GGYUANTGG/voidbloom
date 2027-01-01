// Original vector icon library for Voidbloom HUD.
// Unified visual grammar: 2dp geometric linework on a 24x24 grid,
// 45-degree chamfered diamond motif, bone-white (#E8E3D5) primary stroke.

export const ICON_COLOR = '#E8E3D5';

/** Trace a 45-degree chamfered rectangle path. */
export function traceCutRect(ctx, x, y, w, h, cut) {
  const c = Math.max(0, Math.min(cut, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + c, y);
  ctx.lineTo(x + w - c, y);
  ctx.lineTo(x + w, y + c);
  ctx.lineTo(x + w, y + h - c);
  ctx.lineTo(x + w - c, y + h);
  ctx.lineTo(x + c, y + h);
  ctx.lineTo(x, y + h - c);
  ctx.lineTo(x, y + c);
  ctx.closePath();
}

/** Trace a chamfered diamond (octagon rotated 45 deg) centered at (cx, cy). */
export function traceCutDiamond(ctx, cx, cy, r, cut = r * 0.22) {
  const c = Math.max(0, Math.min(cut, r * 0.45));
  ctx.beginPath();
  ctx.moveTo(cx - c, cy - r + c);
  ctx.lineTo(cx + c, cy - r + c);
  ctx.lineTo(cx + r - c, cy - c);
  ctx.lineTo(cx + r - c, cy + c);
  ctx.lineTo(cx + c, cy + r - c);
  ctx.lineTo(cx - c, cy + r - c);
  ctx.lineTo(cx - r + c, cy + c);
  ctx.lineTo(cx - r + c, cy - c);
  ctx.closePath();
}

function diamondPip(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.moveTo(x, y - r);
  ctx.lineTo(x + r, y);
  ctx.lineTo(x, y + r);
  ctx.lineTo(x - r, y);
  ctx.closePath();
  if (fill) ctx.fill();
  else ctx.stroke();
}

// Each icon draws in a normalized 24x24 space centered at (0, 0),
// with ctx.lineWidth already set to 2 (2dp at size = 24).
export const ICONS = {
  // Twin faceted pillars with angled bevel tips.
  pause(ctx) {
    ctx.beginPath();
    ctx.moveTo(-5.5, -6);
    ctx.lineTo(-4, -7.5);
    ctx.lineTo(-2.5, -6);
    ctx.lineTo(-2.5, 6);
    ctx.lineTo(-4, 7.5);
    ctx.lineTo(-5.5, 6);
    ctx.closePath();
    ctx.moveTo(2.5, -6);
    ctx.lineTo(4, -7.5);
    ctx.lineTo(5.5, -6);
    ctx.lineTo(5.5, 6);
    ctx.lineTo(4, 7.5);
    ctx.lineTo(2.5, 6);
    ctx.closePath();
    ctx.stroke();
  },

  // Faceted speaker housing + angular diamond-arc sound waves.
  'sound-on'(ctx, accent) {
    ctx.beginPath();
    ctx.moveTo(-9, -3);
    ctx.lineTo(-5.5, -3);
    ctx.lineTo(-1, -7.5);
    ctx.lineTo(-1, 7.5);
    ctx.lineTo(-5.5, 3);
    ctx.lineTo(-9, 3);
    ctx.closePath();
    ctx.stroke();

    // Inner & outer geometric wave chevrons
    ctx.beginPath();
    ctx.moveTo(2.5, -3.5);
    ctx.lineTo(5, 0);
    ctx.lineTo(2.5, 3.5);
    ctx.moveTo(5.8, -6.5);
    ctx.lineTo(9.5, 0);
    ctx.lineTo(5.8, 6.5);
    if (accent) {
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.stroke();
    }
  },

  // Faceted speaker housing + crisp geometric mute cross.
  'sound-off'(ctx, accent) {
    ctx.beginPath();
    ctx.moveTo(-9, -3);
    ctx.lineTo(-5.5, -3);
    ctx.lineTo(-1, -7.5);
    ctx.lineTo(-1, 7.5);
    ctx.lineTo(-5.5, 3);
    ctx.lineTo(-9, 3);
    ctx.closePath();
    ctx.stroke();

    ctx.save();
    if (accent) ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(2.5, -4);
    ctx.lineTo(9, 4);
    ctx.moveTo(9, -4);
    ctx.lineTo(2.5, 4);
    ctx.stroke();
    ctx.restore();
  },

  // Four outward corner brackets framing a central diamond pip.
  'fullscreen-enter'(ctx, accent) {
    ctx.beginPath();
    // Top-left
    ctx.moveTo(-8.5, -3.5);
    ctx.lineTo(-8.5, -7);
    ctx.lineTo(-7, -8.5);
    ctx.lineTo(-3.5, -8.5);
    // Top-right
    ctx.moveTo(3.5, -8.5);
    ctx.lineTo(7, -8.5);
    ctx.lineTo(8.5, -7);
    ctx.lineTo(8.5, -3.5);
    // Bottom-right
    ctx.moveTo(8.5, 3.5);
    ctx.lineTo(8.5, 7);
    ctx.lineTo(7, 8.5);
    ctx.lineTo(3.5, 8.5);
    // Bottom-left
    ctx.moveTo(-3.5, 8.5);
    ctx.lineTo(-7, 8.5);
    ctx.lineTo(-8.5, 7);
    ctx.lineTo(-8.5, 3.5);
    ctx.stroke();

    ctx.save();
    ctx.fillStyle = accent || ctx.strokeStyle;
    diamondPip(ctx, 0, 0, 2.4, true);
    ctx.restore();
  },

  // Four inward corner brackets converging on a hollow diamond.
  'fullscreen-exit'(ctx, accent) {
    ctx.beginPath();
    // Top-left inward
    ctx.moveTo(-8.5, -3.5);
    ctx.lineTo(-4.5, -3.5);
    ctx.lineTo(-3.5, -4.5);
    ctx.lineTo(-3.5, -8.5);
    // Top-right inward
    ctx.moveTo(3.5, -8.5);
    ctx.lineTo(3.5, -4.5);
    ctx.lineTo(4.5, -3.5);
    ctx.lineTo(8.5, -3.5);
    // Bottom-right inward
    ctx.moveTo(8.5, 3.5);
    ctx.lineTo(4.5, 3.5);
    ctx.lineTo(3.5, 4.5);
    ctx.lineTo(3.5, 8.5);
    // Bottom-left inward
    ctx.moveTo(-3.5, 8.5);
    ctx.lineTo(-3.5, 4.5);
    ctx.lineTo(-4.5, 3.5);
    ctx.lineTo(-8.5, 3.5);
    ctx.stroke();

    ctx.save();
    ctx.strokeStyle = accent || ctx.strokeStyle;
    ctx.lineWidth = 1.6;
    diamondPip(ctx, 0, 0, 2.2, false);
    ctx.restore();
  },

  // Weapon: Pulse Blaster — diamond emitter + directional beam + twin pulse chevrons.
  pulse(ctx, accent) {
    // Diamond emitter core on left
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.lineTo(-5, -4.5);
    ctx.lineTo(-1, 0);
    ctx.lineTo(-5, 4.5);
    ctx.closePath();
    ctx.stroke();

    // Forward beam axis
    ctx.beginPath();
    ctx.moveTo(-1, 0);
    ctx.lineTo(9.5, 0);
    ctx.stroke();

    // Twin pulse wave chevrons
    ctx.save();
    if (accent) ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(1.8, -4.5);
    ctx.lineTo(5.2, 0);
    ctx.lineTo(1.8, 4.5);
    ctx.moveTo(5.8, -6.2);
    ctx.lineTo(9.5, 0);
    ctx.lineTo(5.8, 6.2);
    ctx.stroke();
    ctx.restore();
  },

  // Weapon: Prism Bud — faceted crystal prism emitting a piercing beam + refraction rays.
  prismbud(ctx, accent) {
    // Triangular prism crystal on left
    ctx.beginPath();
    ctx.moveTo(-8.5, 5.5);
    ctx.lineTo(-3.5, -6.5);
    ctx.lineTo(1.5, 5.5);
    ctx.closePath();
    ctx.stroke();

    // Piercing laser beam + angled refraction ray
    ctx.save();
    if (accent) ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-1, -0.5);
    ctx.lineTo(9.5, -0.5);
    ctx.moveTo(1.5, -0.5);
    ctx.lineTo(8, -6.2);
    ctx.moveTo(1.5, -0.5);
    ctx.lineTo(8, 5.2);
    ctx.stroke();
    ctx.fillStyle = accent || ctx.strokeStyle;
    diamondPip(ctx, -3.5, 1, 2, true);
    ctx.restore();
  },

  // Weapon: Ring Seed — orbital ring + 3 seed blades around a central core.
  ringseed(ctx, accent) {
    // Outer orbital ring
    ctx.save();
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(0, 0, 7.2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Three orbital seed blades
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3 - Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(3.2, -5.8);
      ctx.lineTo(0, -4);
      ctx.lineTo(-3.2, -5.8);
      ctx.closePath();
      ctx.fillStyle = accent || ctx.strokeStyle;
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = accent || ctx.strokeStyle;
    diamondPip(ctx, 0, 0, 2.3, true);
    ctx.restore();
  },

  // Weapon: Arc Coil — geometric lightning chain linking twin diamond nodes.
  arc(ctx, accent) {
    // Lightning bolt
    ctx.beginPath();
    ctx.moveTo(-5.5, -7.5);
    ctx.lineTo(2.5, -1.5);
    ctx.lineTo(-2.5, 1.5);
    ctx.lineTo(5.5, 7.5);
    ctx.stroke();

    // Twin diamond coil terminals
    ctx.save();
    ctx.fillStyle = accent || ctx.strokeStyle;
    diamondPip(ctx, -6.5, -7.5, 2.4, true);
    diamondPip(ctx, 6.5, 7.5, 2.4, true);
    // Subtle spark side-ticks
    ctx.strokeStyle = accent || ctx.strokeStyle;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(5.5, -5.5);
    ctx.lineTo(8, -3);
    ctx.moveTo(-8, 3);
    ctx.lineTo(-5.5, 5.5);
    ctx.stroke();
    ctx.restore();
  },

  // Weapon: Wraith Blades — three faceted orbiting blades around a diamond core.
  blades(ctx, accent) {
    for (let i = 0; i < 3; i++) {
      ctx.save();
      ctx.rotate((i * Math.PI * 2) / 3 - Math.PI / 2);
      ctx.beginPath();
      ctx.moveTo(0, -9.5);
      ctx.lineTo(4.2, -5.2);
      ctx.lineTo(2.2, -2.5);
      ctx.lineTo(-1.2, -5.8);
      ctx.closePath();
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.fillStyle = accent || ctx.strokeStyle;
    diamondPip(ctx, 0, 0, 2.6, true);
    ctx.restore();
  },

  // Weapon: Nova Missiles — 4-point faceted diamond star + diagonal flare ticks.
  nova(ctx, accent) {
    // Primary 4-point star
    ctx.beginPath();
    ctx.moveTo(0, -9.5);
    ctx.lineTo(2.6, -2.6);
    ctx.lineTo(9.5, 0);
    ctx.lineTo(2.6, 2.6);
    ctx.lineTo(0, 9.5);
    ctx.lineTo(-2.6, 2.6);
    ctx.lineTo(-9.5, 0);
    ctx.lineTo(-2.6, -2.6);
    ctx.closePath();
    ctx.stroke();

    // Diagonal flare ticks + core pip
    ctx.save();
    ctx.strokeStyle = accent || ctx.strokeStyle;
    ctx.fillStyle = accent || ctx.strokeStyle;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-6.2, -6.2);
    ctx.lineTo(-4, -4);
    ctx.moveTo(6.2, -6.2);
    ctx.lineTo(4, -4);
    ctx.moveTo(6.2, 6.2);
    ctx.lineTo(4, 4);
    ctx.moveTo(-6.2, 6.2);
    ctx.lineTo(-4, 4);
    ctx.stroke();
    diamondPip(ctx, 0, 0, 2.1, true);
    ctx.restore();
  },
};

/**
 * Draw a named icon centered at (x, y) inside a `size x size` box.
 * Returns true if the icon exists and was drawn, false otherwise.
 */
export function drawIcon(ctx, name, x, y, size = 20, { color = ICON_COLOR, accent = null, lineWidth = 2 } = {}) {
  const fn = ICONS[name];
  if (!fn) return false;
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 24;
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = lineWidth;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';
  ctx.miterLimit = 3;
  fn(ctx, accent);
  ctx.restore();
  return true;
}
