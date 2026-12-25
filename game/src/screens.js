// Full-screen states drawn over the world: title, how to play, pause, the
// level-up draft, game over and victory. Each returns its clickable buttons
// so main.js can route mouse clicks without knowing the layout.

import { ICON_COLOR, drawIcon, traceCutDiamond } from './icons.js?v=20261225j';
import { getSettings } from './settings.js?v=20261225j';

const RARITY_STYLES = {
  common:    { color: '#94a3b8', label: 'COMMON' },
  uncommon:  { color: '#4ade80', label: 'UNCOMMON' },
  rare:      { color: '#38bdf8', label: 'RARE' },
  epic:      { color: '#c084fc', label: 'EPIC' },
  legendary: { color: '#fbbf24', label: 'LEGENDARY' },
  mythic:    { color: '#f472b6', label: 'MYTHIC' },
  fusion:    { color: '#fde047', label: 'FUSION' },
};

// Frame-rate independent animation state for level-up draft (world.time pauses in levelup).
const draftAnim = {
  choicesRef: null,
  startMs: 0,
  lastMs: 0,
  hoverT: [],
};

function isScreenshotMode() {
  try {
    return typeof window !== 'undefined'
      && Boolean(window.location && new URLSearchParams(window.location.search).has('shot'));
  } catch {
    return false;
  }
}

function nowMs() {
  return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
}

function parseHexRgb(hex, fallback = [165, 180, 252]) {
  if (typeof hex !== 'string') return fallback;
  const clean = hex.trim().replace(/^#/, '');
  if (clean.length === 3) {
    return [
      parseInt(clean[0] + clean[0], 16) || fallback[0],
      parseInt(clean[1] + clean[1], 16) || fallback[1],
      parseInt(clean[2] + clean[2], 16) || fallback[2],
    ];
  }
  if (clean.length >= 6) {
    return [
      parseInt(clean.slice(0, 2), 16) || fallback[0],
      parseInt(clean.slice(2, 4), 16) || fallback[1],
      parseInt(clean.slice(4, 6), 16) || fallback[2],
    ];
  }
  return fallback;
}

function rgbaStr(rgb, a) {
  return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}

function easeOutCubic(t) {
  const u = 1 - Math.max(0, Math.min(1, t));
  return 1 - u * u * u;
}

function easeOutBack(t) {
  const x = Math.max(0, Math.min(1, t));
  const c1 = 1.35;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

function getFusionHint(choice) {
  if (!choice) return '';
  if (typeof choice.fusionHint === 'string' && choice.fusionHint.trim()) return choice.fusionHint.trim();
  if (typeof choice.fusionText === 'string' && choice.fusionText.trim()) return choice.fusionText.trim();
  if (typeof choice.fusion === 'string' && choice.fusion.trim()) return choice.fusion.trim();
  if (choice.fusion && typeof choice.fusion === 'object') {
    if (choice.fusion.text) return String(choice.fusion.text).trim();
    const partner = choice.fusion.with || choice.fusion.partner || choice.fusion.requires;
    const result = choice.fusion.result || choice.fusion.into || choice.fusion.name;
    if (partner && result) return `Fusion: + ${partner} → ${result}`;
    if (partner) return `Fuses with ${partner}`;
    if (result) return `Fusion → ${result}`;
  }
  if (typeof choice.synergy === 'string' && choice.synergy.trim()) return choice.synergy.trim();
  return '';
}

function resolveCardRarity(choice, fusionHint) {
  const raw = typeof choice?.rarity === 'string' ? choice.rarity.toLowerCase().trim() : '';
  if (raw && RARITY_STYLES[raw]) {
    return {
      color: RARITY_STYLES[raw].color,
      label: RARITY_STYLES[raw].label,
    };
  }
  const color = choice?.color || '#a5b4fc';
  if (fusionHint) return { color, label: 'FUSION' };
  if (choice?.kind === 'weapon') {
    if (/new/i.test(choice.text || '')) return { color, label: 'NEW RELIC' };
    if (/→\s*5/.test(choice.text || '')) return { color, label: 'ASCENDED' };
    return { color, label: 'RELIC' };
  }
  return { color, label: 'BOON' };
}

function panel(ctx, world, alpha = 0.66) {
  ctx.fillStyle = `rgba(5, 4, 14, ${alpha})`;
  ctx.fillRect(0, 0, world.width, world.height);
}

// Cut-corner octagon button: 45-degree clipped corners, dark glass fill,
// accent edge, small petal notch on the left when hovered. No web-button
// rounded rectangles anywhere in the menus.
function cutRect(ctx, x, y, w, h, cut) {
  ctx.beginPath();
  ctx.moveTo(x + cut, y);
  ctx.lineTo(x + w - cut, y);
  ctx.lineTo(x + w, y + cut);
  ctx.lineTo(x + w, y + h - cut);
  ctx.lineTo(x + w - cut, y + h);
  ctx.lineTo(x + cut, y + h);
  ctx.lineTo(x, y + h - cut);
  ctx.lineTo(x, y + cut);
  ctx.closePath();
}

// Dark crystal relic card silhouette: chamfered shoulders, subtle top crown
// facet and pointed lower keel.
function crystalCardPath(ctx, x, y, w, h, cut = 18, crown = 7) {
  const cx = x + w * 0.5;
  const cw = Math.min(w * 0.24, 38);
  ctx.beginPath();
  ctx.moveTo(x + cut, y + crown);
  ctx.lineTo(cx - cw, y + crown);
  ctx.lineTo(cx - cw + crown, y);
  ctx.lineTo(cx + cw - crown, y);
  ctx.lineTo(cx + cw, y + crown);
  ctx.lineTo(x + w - cut, y + crown);
  ctx.lineTo(x + w, y + crown + cut);
  ctx.lineTo(x + w, y + h - cut - crown * 0.6);
  ctx.lineTo(x + w - cut, y + h - crown * 0.6);
  ctx.lineTo(cx + cw * 0.55, y + h - crown * 0.6);
  ctx.lineTo(cx, y + h + crown * 0.55);
  ctx.lineTo(cx - cw * 0.55, y + h - crown * 0.6);
  ctx.lineTo(x + cut, y + h - crown * 0.6);
  ctx.lineTo(x, y + h - cut - crown * 0.6);
  ctx.lineTo(x, y + crown + cut);
  ctx.closePath();
}

// Passive boon 2dp geometric crystal icons (matching icons.js grammar).
function drawPassiveIcon(ctx, id, x, y, size, color, accent) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 24;
  ctx.scale(scale, scale);
  ctx.strokeStyle = color;
  ctx.fillStyle = accent;
  ctx.lineWidth = 2;
  ctx.lineCap = 'square';
  ctx.lineJoin = 'miter';

  if (id === 'swift') {
    // Twin wind chevrons + leading diamond
    ctx.beginPath();
    ctx.moveTo(-7.5, -5.5); ctx.lineTo(-1.5, 0); ctx.lineTo(-7.5, 5.5);
    ctx.moveTo(-1, -7); ctx.lineTo(6.5, 0); ctx.lineTo(-1, 7);
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(5.5, -4); ctx.lineTo(9.5, 0); ctx.lineTo(5.5, 4);
    ctx.stroke();
  } else if (id === 'magnet') {
    // Angular crystal horseshoe + pull pips
    ctx.beginPath();
    ctx.moveTo(-6.5, -7); ctx.lineTo(-6.5, 2.5); ctx.lineTo(-2.5, 7);
    ctx.lineTo(2.5, 7); ctx.lineTo(6.5, 2.5); ctx.lineTo(6.5, -7);
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-8.5, -7); ctx.lineTo(-4.5, -7);
    ctx.moveTo(4.5, -7); ctx.lineTo(8.5, -7);
    ctx.moveTo(0, -8.5); ctx.lineTo(0, -3.5);
    ctx.stroke();
  } else if (id === 'thorns') {
    // Faceted crystal armor shield
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(7.5, -5);
    ctx.lineTo(6.5, 3);
    ctx.lineTo(0, 9);
    ctx.lineTo(-6.5, 3);
    ctx.lineTo(-7.5, -5);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -5); ctx.lineTo(0, 5);
    ctx.moveTo(-3.8, -1); ctx.lineTo(3.8, -1);
    ctx.stroke();
  } else if (id === 'regen') {
    // Faceted sap droplet + rising cross glint
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6.5, 1.5);
    ctx.lineTo(3.5, 7.5);
    ctx.lineTo(-3.5, 7.5);
    ctx.lineTo(-6.5, 1.5);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -1.5); ctx.lineTo(0, 4.5);
    ctx.moveTo(-3, 1.5); ctx.lineTo(3, 1.5);
    ctx.stroke();
  } else if (id === 'power') {
    // Radiant crystal sun diamond + flare spikes
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(5.5, 0); ctx.lineTo(0, 8.5); ctx.lineTo(-5.5, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(-9, 0); ctx.lineTo(-6.5, 0);
    ctx.moveTo(6.5, 0); ctx.lineTo(9, 0);
    ctx.moveTo(-6.5, -6.5); ctx.lineTo(-4.2, -4.2);
    ctx.moveTo(6.5, -6.5); ctx.lineTo(4.2, -4.2);
    ctx.moveTo(-6.5, 6.5); ctx.lineTo(-4.2, 4.2);
    ctx.moveTo(6.5, 6.5); ctx.lineTo(4.2, 4.2);
    ctx.stroke();
  } else if (id === 'crit') {
    // Precision diamond reticle + sharp thorn strike
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(8.5, 0); ctx.lineTo(0, 8.5); ctx.lineTo(-8.5, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -10.5); ctx.lineTo(0, -5);
    ctx.moveTo(0, 5); ctx.lineTo(0, 10.5);
    ctx.moveTo(-10.5, 0); ctx.lineTo(-5, 0);
    ctx.moveTo(5, 0); ctx.lineTo(10.5, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -2.5); ctx.lineTo(2.5, 0); ctx.lineTo(0, 2.5); ctx.lineTo(-2.5, 0);
    ctx.closePath();
    ctx.fill();
  } else if (id === 'vitality') {
    // Faceted crystal heart-root
    ctx.beginPath();
    ctx.moveTo(0, 8.5);
    ctx.lineTo(-8, 0.5);
    ctx.lineTo(-7, -5.5);
    ctx.lineTo(-3, -7.5);
    ctx.lineTo(0, -4.2);
    ctx.lineTo(3, -7.5);
    ctx.lineTo(7, -5.5);
    ctx.lineTo(8, 0.5);
    ctx.closePath();
    ctx.stroke();
    ctx.strokeStyle = accent;
    ctx.beginPath();
    ctx.moveTo(0, -1.5); ctx.lineTo(0, 4.5);
    ctx.moveTo(-3, 1.5); ctx.lineTo(3, 1.5);
    ctx.stroke();
  } else {
    // Generic arcane crystal sigil fallback
    ctx.beginPath();
    ctx.moveTo(0, -8.5); ctx.lineTo(6.5, -2.5); ctx.lineTo(4.5, 7.5);
    ctx.lineTo(-4.5, 7.5); ctx.lineTo(-6.5, -2.5);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, -3.5); ctx.lineTo(3, 0); ctx.lineTo(0, 3.5); ctx.lineTo(-3, 0);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

function drawMedallion(ctx, choice, cx, cy, r, accentColor, accentRgb, hoverT, timeSec, fxOff) {
  ctx.save();
  ctx.translate(cx, cy);

  // Radial crystal aura behind medallion
  if (!fxOff) {
    const auraR = r * (1.75 + hoverT * 0.35);
    const aura = ctx.createRadialGradient(0, 0, r * 0.25, 0, 0, auraR);
    aura.addColorStop(0, rgbaStr(accentRgb, 0.32 + hoverT * 0.2));
    aura.addColorStop(0.55, rgbaStr(accentRgb, 0.10 + hoverT * 0.08));
    aura.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(0, 0, auraR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Subtle rotating outer arcane ring ticks on hover
  ctx.save();
  ctx.rotate(hoverT > 0.02 && !fxOff ? timeSec * 0.45 : 0);
  const ringR = r * 1.18;
  ctx.strokeStyle = rgbaStr(accentRgb, 0.38 + hoverT * 0.42);
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, a - 0.34, a + 0.34);
    ctx.stroke();
  }
  // Four cardinal diamond pips
  ctx.fillStyle = rgbaStr(accentRgb, 0.65 + hoverT * 0.35);
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const px = Math.cos(a) * (ringR + 1.5);
    const py = Math.sin(a) * (ringR + 1.5);
    ctx.beginPath();
    ctx.moveTo(px, py - 2.6);
    ctx.lineTo(px + 2.6, py);
    ctx.lineTo(px, py + 2.6);
    ctx.lineTo(px - 2.6, py);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // Outer chamfered crystal diamond bezel
  traceCutDiamond(ctx, 0, 0, r, r * 0.24);
  const bezelGrad = ctx.createLinearGradient(-r, -r, r, r);
  bezelGrad.addColorStop(0, '#1e1b38');
  bezelGrad.addColorStop(0.5, '#0b0a1c');
  bezelGrad.addColorStop(1, '#181432');
  ctx.fillStyle = bezelGrad;
  ctx.fill();
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 1.8 + hoverT * 0.7;
  ctx.stroke();

  // Inner recessed dark socket + top specular facet
  traceCutDiamond(ctx, 0, 0, r * 0.82, r * 0.19);
  ctx.fillStyle = 'rgba(5, 4, 14, 0.94)';
  ctx.fill();
  ctx.strokeStyle = rgbaStr(accentRgb, 0.32 + hoverT * 0.3);
  ctx.lineWidth = 1;
  ctx.stroke();

  // Draw crisp icon inside medallion
  const iconName = choice.icon || choice.id;
  const iconSize = Math.round(r * 0.92);
  const drawn = drawIcon(ctx, iconName, 0, 0, iconSize, {
    color: ICON_COLOR,
    accent: accentColor,
    lineWidth: 2,
  });
  if (!drawn) {
    drawPassiveIcon(ctx, iconName, 0, 0, iconSize, ICON_COLOR, accentColor);
  }

  ctx.restore();
}

function drawWrappedText(ctx, text, cx, y, maxWidth, lineHeight, maxLines = 2) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  if (!words.length) return 0;
  const lines = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxWidth) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
      if (lines.length >= maxLines - 1) {
        if (i + 1 < words.length) line = `${line} ${words.slice(i + 1).join(' ')}`;
        break;
      }
    }
  }
  lines.push(line);
  for (let i = 0; i < lines.length; i++) {
    ctx.fillText(lines[i], cx, y + i * lineHeight, maxWidth);
  }
  return lines.length;
}

function button(ctx, world, x, y, w, h, label, action, accent = '#8b7cff') {
  const hover = world.mouseX >= x && world.mouseX <= x + w && world.mouseY >= y && world.mouseY <= y + h;
  cutRect(ctx, x, y, w, h, 12);
  ctx.fillStyle = hover ? accent : 'rgba(14,22,38,0.88)';
  ctx.fill();
  ctx.strokeStyle = accent;
  ctx.lineWidth = hover ? 2.2 : 1.5;
  ctx.stroke();
  cutRect(ctx, x + 4, y + 4, w - 8, h - 8, 9);
  ctx.strokeStyle = hover ? 'rgba(255,255,255,0.55)' : 'rgba(196,181,253,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();
  if (hover) {
    ctx.save();
    ctx.translate(x + 18, y + h / 2);
    ctx.rotate(0.7);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -7);
    ctx.bezierCurveTo(5, -2, 5, 4, 0, 8);
    ctx.bezierCurveTo(-5, 4, -5, -2, 0, -7);
    ctx.fill();
    ctx.restore();
  }
  ctx.fillStyle = hover ? '#ffffff' : '#e8e3d5';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 6);
  world.buttons.push({ x, y, w, h, action });
}

function statsLine(ctx, world, cx, y) {
  ctx.font = '600 16px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.textAlign = 'center';
  ctx.fillText(
    `Score ${world.score} · Wave ${world.wave} · ${world.kills} kills · Level ${world.player.level} · Best ${world.best}`,
    cx, y,
  );
}

export function drawTitle(ctx, world) {
  if (world.showHelp) { drawHelp(ctx, world); return; }
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = `900 ${Math.min(84, Math.max(40, world.width / 9))}px system-ui, sans-serif`;
  ctx.fillStyle = '#f3e8ff';
  ctx.shadowColor = '#d946ef';
  ctx.shadowBlur = 34;
  ctx.fillText('VOIDBLOOM', cx, world.height * 0.3);
  ctx.shadowBlur = 0;
  ctx.font = '600 19px system-ui, sans-serif';
  ctx.fillStyle = '#c4b5fd';
  ctx.fillText('Arena of the Last Garden', cx, world.height * 0.3 + 36);
  ctx.font = '500 15px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('The garden is hollow and hungry. You are its last Warden.', cx, world.height * 0.3 + 66);
  ctx.fillText('Survive ten waves, draft new weapons, and cut down the Hollow Bloom.', cx, world.height * 0.3 + 88);

  button(ctx, world, cx - 120, world.height * 0.52, 240, 52, '▶  Start Run', 'start', '#8b7cff');
  button(ctx, world, cx - 120, world.height * 0.52 + 66, 240, 44, 'How to Play', 'help', '#475569');
  button(ctx, world, cx - 120, world.height * 0.52 + 122, 240, 44, world.soundOn ? '🔊  Sound: On' : '🔇  Sound: Off', 'sound', '#475569');
  button(ctx, world, cx - 120, world.height * 0.52 + 178, 240, 44, '设置 Settings', 'settings', '#475569');

  ctx.font = '600 14px system-ui, sans-serif';
  ctx.fillStyle = '#64748b';
  ctx.fillText(`Best score ${world.best} · WASD + mouse, or touch sticks · Shift dash · P pause`, cx, world.height * 0.9);
  ctx.restore();
}

export function drawHelp(ctx, world) {
  panel(ctx, world, 0.82);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('How to Play', cx, world.height * 0.2);
  const small = world.width < 640;
  ctx.font = `500 ${small ? 13 : 16}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  const lines = small ? [
    'Left thumb moves, right thumb aims and fires.',
    'Double-tap the left half to dash.',
    'Keyboard: WASD + mouse, Shift dashes, P pauses, M mutes.',
    'Pick up light shards to level up and draft weapons.',
    'The Hollow Bloom wakes on waves 5 and 10.',
    'Clear wave 10 to save the garden.',
  ] : [
    'Move with WASD or the arrow keys. Aim with the mouse and hold to fire.',
    'On touch screens: left thumb moves, right thumb aims and fires,',
    'and a double-tap on the left half dashes.',
    'Shift or Space dashes — you cannot be hurt mid-dash.',
    'Fallen foes drop light shards. Gather them to level up and draft',
    'new weapons: homing Nova Missiles, orbiting Wraith Blades, the Arc Coil.',
    'Drifters chase, Darters weave, Spitters keep their distance and shoot,',
    'Weavers orbit, Brutes split. On waves 5 and 10 the Hollow Bloom wakes.',
    'Clear wave 10 to save the garden. Hearts restore 22 health.',
  ];
  lines.forEach((line, i) => ctx.fillText(line, cx, world.height * 0.2 + 44 + i * (small ? 24 : 27)));
  button(ctx, world, cx - 90, world.height * 0.68, 180, 46, 'Back', 'help-close', '#475569');
  ctx.restore();
}

export function drawPause(ctx, world) {
  panel(ctx, world, 0.6);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '900 46px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('Paused', cx, world.height * 0.36);
  statsLine(ctx, world, cx, world.height * 0.36 + 40);
  button(ctx, world, cx - 110, world.height * 0.5, 220, 48, 'Resume', 'resume', '#7c3aed');
  button(ctx, world, cx - 110, world.height * 0.5 + 60, 220, 44, '设置 Settings', 'settings', '#475569');
  button(ctx, world, cx - 110, world.height * 0.5 + 116, 220, 44, 'Quit to Title', 'title', '#475569');
  ctx.restore();
}

export function drawLevelUp(ctx, world) {
  const choices = world.choices || [];
  const count = choices.length;
  const fxOff = Boolean(world.fxOff);
  const now = nowMs();

  // Reset entrance stagger when a fresh draft opens.
  const reopened = draftAnim.choicesRef !== choices || (now - draftAnim.lastMs > 350);
  if (reopened) {
    draftAnim.choicesRef = choices;
    draftAnim.startMs = (isScreenshotMode() || fxOff) ? now - 1500 : now;
    draftAnim.hoverT = choices.map(() => 0);
  }
  const dt = Math.min(0.05, Math.max(0.001, (now - (draftAnim.lastMs || now)) / 1000));
  draftAnim.lastMs = now;
  const elapsed = (now - draftAnim.startMs) / 1000;
  const timeSec = now / 1000;

  // Deep atmospheric veil with subtle radial center lift.
  const cx = world.width / 2;
  const veil = ctx.createRadialGradient(
    cx, world.height * 0.5, Math.min(world.width, world.height) * 0.1,
    cx, world.height * 0.5, Math.max(world.width, world.height) * 0.72,
  );
  veil.addColorStop(0, 'rgba(10, 7, 26, 0.64)');
  veil.addColorStop(1, 'rgba(3, 2, 10, 0.84)');
  ctx.fillStyle = veil;
  ctx.fillRect(0, 0, world.width, world.height);

  ctx.save();
  ctx.textAlign = 'center';

  // Header entrance animation.
  const headerT = fxOff ? 1 : easeOutCubic(elapsed / 0.24);
  const small = world.width < 640;
  const headerY = Math.max(82, world.height * 0.19);
  ctx.save();
  ctx.globalAlpha = headerT;
  ctx.translate(0, (1 - headerT) * -14);

  // Ornamental crystal crest line above header
  ctx.strokeStyle = 'rgba(253, 230, 138, 0.36)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 120, headerY - 38);
  ctx.lineTo(cx - 14, headerY - 38);
  ctx.moveTo(cx + 14, headerY - 38);
  ctx.lineTo(cx + 120, headerY - 38);
  ctx.stroke();
  ctx.fillStyle = '#fde68a';
  ctx.beginPath();
  ctx.moveTo(cx, headerY - 44);
  ctx.lineTo(cx + 6, headerY - 38);
  ctx.lineTo(cx, headerY - 32);
  ctx.lineTo(cx - 6, headerY - 38);
  ctx.closePath();
  ctx.fill();

  ctx.font = `900 ${small ? 24 : 34}px system-ui, sans-serif`;
  ctx.fillStyle = '#fef3c7';
  if (!fxOff) {
    ctx.shadowColor = 'rgba(245, 158, 11, 0.55)';
    ctx.shadowBlur = 18;
  }
  ctx.fillText('THE GARDEN GROWS', cx, headerY);
  ctx.shadowBlur = 0;

  ctx.font = `600 ${small ? 12 : 14}px system-ui, sans-serif`;
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`LEVEL ${world.player.level}  ·  CHOOSE A RELIC OR BOON (KEYS 1–${Math.max(1, count)})`, cx, headerY + 26);
  ctx.restore();

  if (count === 0) {
    ctx.restore();
    return;
  }

  // Responsive dark crystal slab dimensions.
  const gap = small ? 10 : 28;
  const maxCardW = small ? 190 : 254;
  const cardW = Math.min(maxCardW, (world.width - (small ? 24 : 64) - gap * (count - 1)) / count);
  const cardH = Math.min(small ? 236 : 272, Math.max(204, world.height - headerY - 82));
  const total = cardW * count + gap * (count - 1);
  const baseY = Math.min(
    Math.max(headerY + 50, world.height * 0.54 - cardH * 0.5),
    world.height - cardH - 30,
  );

  const hoverBlend = 1 - Math.exp(-dt * 15);

  choices.forEach((choice, i) => {
    const x = cx - total / 2 + i * (cardW + gap);
    const y = baseY;

    // Register clickable hitbox on settled card bounds.
    world.buttons.push({ x, y, w: cardW, h: cardH, action: `choice-${i}` });

    // Staggered entrance timeline (90ms stagger, 340ms duration).
    const delay = i * 0.09;
    const rawIn = fxOff ? 1 : Math.max(0, Math.min(1, (elapsed - delay) / 0.34));
    if (rawIn <= 0.001) return;
    const enterAlpha = easeOutCubic(Math.min(1, rawIn * 1.35));
    const enterMove = easeOutBack(rawIn);
    const enterOffsetY = (1 - enterMove) * 34;
    const enterScale = 0.9 + 0.1 * enterMove;
    const settleFlash = !fxOff && rawIn > 0.65 && rawIn < 1
      ? Math.sin(((rawIn - 0.65) / 0.35) * Math.PI) * 0.45
      : 0;

    // Hover / focus smooth lift (mouse hover OR world.focusedChoice / choice.focused).
    const pointerHover = world.mouseX >= x && world.mouseX <= x + cardW
      && world.mouseY >= y && world.mouseY <= y + cardH;
    const focused = pointerHover || world.focusedChoice === i || Boolean(choice.focused);
    const prevHover = draftAnim.hoverT[i] || 0;
    const targetHover = focused ? 1 : 0;
    const hoverT = fxOff ? targetHover : prevHover + (targetHover - prevHover) * hoverBlend;
    draftAnim.hoverT[i] = hoverT;

    const liftY = -11 * hoverT;
    const scale = enterScale * (1 + 0.032 * hoverT);
    const fusionHint = getFusionHint(choice);
    const rarity = resolveCardRarity(choice, fusionHint);
    const edgeColor = rarity.color;
    const edgeRgb = parseHexRgb(edgeColor);

    ctx.save();
    ctx.globalAlpha = enterAlpha;
    ctx.translate(x + cardW * 0.5, y + cardH * 0.5 + enterOffsetY + liftY);
    ctx.scale(scale, scale);
    ctx.translate(-cardW * 0.5, -cardH * 0.5);

    const cut = Math.min(18, cardW * 0.09);
    const crown = 7;

    // 1. Rarity-colored multi-layer outer edge glow.
    if (!fxOff) {
      const glowBoost = 1 + hoverT * 0.85 + settleFlash;
      ctx.save();
      crystalCardPath(ctx, 0, 0, cardW, cardH, cut, crown);
      ctx.strokeStyle = rgbaStr(edgeRgb, 0.11 * glowBoost);
      ctx.lineWidth = 14;
      ctx.stroke();
      ctx.strokeStyle = rgbaStr(edgeRgb, 0.22 * glowBoost);
      ctx.lineWidth = 6.5;
      ctx.stroke();
      ctx.restore();
    }

    // 2. Dark obsidian crystal body fill + clipped mineral facet planes.
    ctx.save();
    crystalCardPath(ctx, 0, 0, cardW, cardH, cut, crown);
    if (!fxOff && hoverT > 0.05) {
      ctx.shadowColor = rgbaStr(edgeRgb, 0.55 * hoverT);
      ctx.shadowBlur = 22 * hoverT;
    }
    const bodyGrad = ctx.createLinearGradient(0, 0, 0, cardH);
    bodyGrad.addColorStop(0, hoverT > 0.1 ? '#181636' : '#121029');
    bodyGrad.addColorStop(0.45, '#090919');
    bodyGrad.addColorStop(1, '#130e2a');
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    ctx.shadowBlur = 0;

    // Clip interior for crystal facet reflections & edge aura.
    ctx.clip();

    // Subtle rarity-tinted top & bottom inner crystal glow.
    const topGlow = ctx.createRadialGradient(cardW * 0.5, crown, 4, cardW * 0.5, crown, cardW * 0.78);
    topGlow.addColorStop(0, rgbaStr(edgeRgb, 0.22 + hoverT * 0.16 + settleFlash * 0.2));
    topGlow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = topGlow;
    ctx.fillRect(0, 0, cardW, cardH * 0.6);

    const botGlow = ctx.createLinearGradient(0, cardH * 0.65, 0, cardH);
    botGlow.addColorStop(0, 'rgba(0,0,0,0)');
    botGlow.addColorStop(1, rgbaStr(edgeRgb, 0.14 + hoverT * 0.12));
    ctx.fillStyle = botGlow;
    ctx.fillRect(0, cardH * 0.65, cardW, cardH * 0.4);

    // Cut-mineral facet catchlights (makes panel read as dark crystal, not flat box).
    ctx.fillStyle = `rgba(255,255,255,${(0.032 + hoverT * 0.025).toFixed(3)})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(cardW * 0.74, 0);
    ctx.lineTo(cardW * 0.22, cardH * 0.56);
    ctx.lineTo(0, cardH * 0.36);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = rgbaStr(edgeRgb, 0.055 + hoverT * 0.045);
    ctx.beginPath();
    ctx.moveTo(cardW, cardH * 0.28);
    ctx.lineTo(cardW, cardH);
    ctx.lineTo(cardW * 0.38, cardH);
    ctx.closePath();
    ctx.fill();

    // Subtle diagonal specular sheen sweep on hover/focus.
    if (!fxOff && hoverT > 0.04) {
      const sweep = ((timeSec * 0.65 + i * 0.33) % 1.8) - 0.4;
      const sx = sweep * cardW * 1.4;
      const sheen = ctx.createLinearGradient(sx - 35, 0, sx + 35, cardH * 0.7);
      sheen.addColorStop(0, 'rgba(255,255,255,0)');
      sheen.addColorStop(0.5, rgbaStr(edgeRgb, 0.12 * hoverT));
      sheen.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = sheen;
      ctx.fillRect(0, 0, cardW, cardH);
    }
    ctx.restore();

    // 3. Crisp rarity-colored crystal bevel stroke + inner etched filigree.
    crystalCardPath(ctx, 0, 0, cardW, cardH, cut, crown);
    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = 1.7 + hoverT * 1.1;
    ctx.stroke();

    crystalCardPath(ctx, 5, 5, cardW - 10, cardH - 10, Math.max(8, cut - 4), Math.max(4, crown - 2));
    ctx.strokeStyle = rgbaStr(edgeRgb, 0.24 + hoverT * 0.28);
    ctx.lineWidth = 0.95;
    ctx.stroke();

    // Bright top crown highlight bar.
    ctx.strokeStyle = `rgba(255,255,255,${(0.45 + hoverT * 0.45).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    const crownW = Math.min(cardW * 0.22, 34);
    ctx.beginPath();
    ctx.moveTo(cardW * 0.5 - crownW + crown, 1);
    ctx.lineTo(cardW * 0.5 + crownW - crown, 1);
    ctx.stroke();

    // 4. Rarity / category tag near crown.
    ctx.font = '800 10px system-ui, sans-serif';
    ctx.fillStyle = rgbaStr(edgeRgb, 0.92);
    ctx.fillText(rarity.label, cardW * 0.5, 25);

    // 5. Icon Medallion.
    const medR = small ? 24 : 29;
    const medY = small ? 64 : 74;
    drawMedallion(ctx, choice, cardW * 0.5, medY, medR, edgeColor, edgeRgb, hoverT, timeSec, fxOff);

    // 6. Title + ornamental divider + description text.
    const titleY = medY + medR + (small ? 26 : 30);
    ctx.font = `800 ${cardW < 185 ? 14 : 18}px system-ui, sans-serif`;
    ctx.fillStyle = '#f5f0e4';
    ctx.fillText(choice.title, cardW * 0.5, titleY, cardW - 22);

    // Etched crystal hairline divider under title
    const divY = titleY + 11;
    ctx.strokeStyle = rgbaStr(edgeRgb, 0.35 + hoverT * 0.25);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cardW * 0.22, divY);
    ctx.lineTo(cardW * 0.78, divY);
    ctx.stroke();

    ctx.font = `600 ${cardW < 185 ? 11.5 : 13.5}px system-ui, sans-serif`;
    ctx.fillStyle = '#cbd5e1';
    drawWrappedText(ctx, choice.text, cardW * 0.5, divY + 19, cardW - 26, small ? 15 : 17, 2);
    if (choice.detail) {
      ctx.font = `700 ${cardW < 185 ? 10 : 11.5}px system-ui, sans-serif`;
      ctx.fillStyle = 'rgba(165,243,252,0.92)';
      ctx.fillText(choice.detail, cardW * 0.5, divY + 19 + (small ? 34 : 40), cardW - 20);
    }

    // 7. Fusion hint line (rendered cleanly whenever present in choice data).
    const keyY = cardH - 25;
    if (fusionHint) {
      const hintY = keyY - 26;
      const hintPadX = 14;
      ctx.fillStyle = rgbaStr(edgeRgb, 0.12 + hoverT * 0.08);
      cutRect(ctx, hintPadX, hintY - 12, cardW - hintPadX * 2, 20, 5);
      ctx.fill();
      ctx.strokeStyle = rgbaStr(edgeRgb, 0.38);
      ctx.lineWidth = 0.9;
      ctx.stroke();

      ctx.font = `700 ${cardW < 185 ? 10 : 11}px system-ui, sans-serif`;
      ctx.fillStyle = '#fde68a';
      ctx.fillText(`✦ ${fusionHint}`, cardW * 0.5, hintY + 1, cardW - hintPadX * 2 - 10);
    }

    // 8. Inlaid crystal keycap sigil at bottom keel.
    const keyR = 13;
    traceCutDiamond(ctx, cardW * 0.5, keyY, keyR, 3);
    ctx.fillStyle = hoverT > 0.35 ? rgbaStr(edgeRgb, 0.28) : 'rgba(8, 6, 20, 0.95)';
    ctx.fill();
    ctx.strokeStyle = edgeColor;
    ctx.lineWidth = 1.4 + hoverT * 0.6;
    ctx.stroke();

    ctx.font = '800 13px system-ui, sans-serif';
    ctx.fillStyle = hoverT > 0.35 ? '#ffffff' : edgeColor;
    ctx.fillText(`${i + 1}`, cardW * 0.5, keyY + 4.5);

    ctx.restore();
  });

  ctx.restore();
}

export function drawGameOver(ctx, world) {
  panel(ctx, world, 0.68);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '900 52px system-ui, sans-serif';
  ctx.fillStyle = '#fb7185';
  ctx.fillText('The Garden Falls', cx, world.height * 0.32);
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('The Hollow Bloom feeds on another Warden.', cx, world.height * 0.32 + 34);
  statsLine(ctx, world, cx, world.height * 0.32 + 74);
  button(ctx, world, cx - 110, world.height * 0.55, 220, 50, '↻  Play Again', 'restart', '#7c3aed');
  button(ctx, world, cx - 110, world.height * 0.55 + 62, 220, 44, 'Title', 'title', '#475569');
  ctx.restore();
}

export function drawVictory(ctx, world) {
  panel(ctx, world, 0.62);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '900 52px system-ui, sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.shadowColor = '#f59e0b';
  ctx.shadowBlur = 26;
  ctx.fillText('The Garden Blooms Again', cx, world.height * 0.32);
  ctx.shadowBlur = 0;
  ctx.font = '600 17px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText('The Hollow Bloom is cut down. Dawn returns to the Last Garden.', cx, world.height * 0.32 + 34);
  statsLine(ctx, world, cx, world.height * 0.32 + 74);
  button(ctx, world, cx - 110, world.height * 0.52, 220, 50, '∞  Endless', 'endless', '#7c3aed');
  button(ctx, world, cx - 110, world.height * 0.52 + 62, 220, 46, '↻  Play Again', 'restart', '#b45309');
  button(ctx, world, cx - 110, world.height * 0.52 + 120, 220, 44, 'Title', 'title', '#475569');
  ctx.restore();
}


export function drawSettings(ctx, world) {
  panel(ctx, world, 0.78);
  const cx = world.width / 2;
  const st = getSettings();
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '800 30px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('设置 Settings', cx, world.height * 0.14);
  const rows = [
    ['摇杆大小', `${Math.round(st.stickRadius)}`, 'set-stickRadius'],
    ['摇杆透明度', st.stickOpacity.toFixed(2), 'set-stickOpacity'],
    ['摇杆灵敏度', st.stickSensitivity.toFixed(1), 'set-stickSensitivity'],
    ['左右手', st.leftHanded ? '左手' : '右手', 'set-leftHanded'],
    ['摇杆位置', st.fixedSticks ? '固定' : '浮动', 'set-fixedSticks'],
    ['震屏强度', st.shake.toFixed(1), 'set-shake'],
    ['闪光强度', st.flash.toFixed(1), 'set-flash'],
    ['粒子强度', st.particles.toFixed(1), 'set-particles'],
    ['震动', st.vibration ? '开' : '关', 'set-vibration'],
    ['音乐音量', st.musicVolume.toFixed(1), 'set-musicVolume'],
    ['音效音量', st.sfxVolume.toFixed(1), 'set-sfxVolume'],
    ['语言', st.language === 'zh' ? '中文' : 'English', 'set-language'],
  ];
  const rowH = Math.min(42, (world.height * 0.68) / rows.length);
  rows.forEach(([label, value, action], i) => {
    const bw = Math.min(380, world.width - 32);
    button(ctx, world, cx - bw / 2, world.height * 0.18 + i * rowH, bw, rowH - 6,
      `${label}：${value}`, action, '#334155');
  });
  button(ctx, world, cx - 90, world.height * 0.9, 180, 44, '返回 Back', 'settings-close', '#7c3aed');
  ctx.restore();
}
