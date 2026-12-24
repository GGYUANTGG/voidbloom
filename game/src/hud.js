// The heads-up display: health, experience, wave and score, the boss bar,
// the dash cooldown, carried weapons and the wave banner. Drawn on canvas so
// screenshots show the full game, chrome and all.

import { WEAPONS } from './weapons.js';
import { biomeForWave } from './world.js';

function bar(ctx, x, y, w, h, fraction, fill, back = 'rgba(255,255,255,0.14)') {
  ctx.fillStyle = back;
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w * Math.max(0, Math.min(1, fraction)), h);
}

function formatTime(seconds) {
  const minutes = Math.floor(seconds / 60);
  const rest = Math.floor(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, '0')}`;
}

export function drawHud(ctx, world) {
  const { width } = world;
  const player = world.player;
  ctx.save();
  ctx.textAlign = 'left';
  ctx.font = '600 13px system-ui, sans-serif';

  bar(ctx, 22, 20, 240, 14, player.hp / player.maxHp, player.hp / player.maxHp > 0.3 ? '#4ade80' : '#fb7185');
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`HP ${Math.ceil(player.hp)} / ${player.maxHp}`, 22, 50);

  bar(ctx, 22, world.height - 18, width - 44, 8, player.xp / player.xpNext, '#67e8f9', 'rgba(255,255,255,0.10)');
  ctx.fillStyle = '#a5f3fc';
  ctx.fillText(`Lv ${player.level}`, 22, world.height - 26);

  ctx.textAlign = 'center';
  ctx.font = '800 21px system-ui, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText(world.endless ? `Wave ${world.wave} ∞` : `Wave ${Math.max(1, world.wave)}`, width / 2, 34);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = biomeForWave(Math.max(1, world.wave)).petal;
  ctx.fillText(biomeForWave(Math.max(1, world.wave)).name, width / 2, 52);

  ctx.textAlign = 'right';
  ctx.font = '800 19px system-ui, sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText(`${world.score}`, width - 22, 32);
  ctx.font = '600 12px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`${world.kills} kills · ${formatTime(world.runTime)}`, width - 22, 50);

  if (world.boss && world.boss.hp > 0) {
    const boss = world.boss;
    ctx.textAlign = 'center';
    ctx.font = '700 13px system-ui, sans-serif';
    ctx.fillStyle = '#f0abfc';
    ctx.fillText('THE HOLLOW BLOOM', (width - 110) / 2, 74);
    const bossW = Math.min(420, width - 190);
    bar(ctx, (width - 110) / 2 - bossW / 2, 82, bossW, 10, boss.hp / boss.maxHp, '#e879f9');
  }

  const dashFraction = 1 - Math.max(0, world.player.dashCooldown) / 1.6;
  ctx.textAlign = 'left';
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.fillStyle = '#94a3b8';
  ctx.fillText('DASH', 22, 74);
  bar(ctx, 58, 66, 64, 7, dashFraction, '#7dd3fc');

  let wx = width - 22;
  ctx.textAlign = 'center';
  for (const weapon of [...player.weapons].reverse()) {
    wx -= 40;
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(wx, world.height - 58, 34, 34);
    ctx.fillStyle = WEAPONS[weapon.id].color;
    ctx.fillRect(wx + 4, world.height - 54, 26, 5);
    ctx.font = '700 11px system-ui, sans-serif';
    ctx.fillStyle = '#e2e8f0';
    ctx.fillText(`${weapon.id.slice(0, 2).toUpperCase()} ${weapon.level}`, wx + 17, world.height - 32);
  }

  if (world.state === 'playing') {
    // Touch players have no P or M key, so pause and mute live on screen.
    for (const [i, label, action] of [[0, '❚❚', 'pause'], [1, world.soundOn ? '♪' : '✕', 'sound']]) {
      const bx = width - 58 - i * 48;
      const by = 62;
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(bx, by, 40, 36, 8);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(label, bx + 20, by + 24);
      world.buttons.push({ x: bx, y: by, w: 40, h: 36, action });
    }
  }

  if (player.hp / player.maxHp < 0.28 && world.state === 'playing') {
    ctx.fillStyle = `rgba(190, 18, 60, ${0.10 + 0.06 * Math.sin(world.time * 7)})`;
    ctx.fillRect(0, 0, width, world.height);
  }

  if (world.banner) {
    const alpha = Math.min(1, world.banner.life);
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.font = '900 44px system-ui, sans-serif';
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(world.banner.text, width / 2, world.height * 0.3);
    ctx.font = '600 17px system-ui, sans-serif';
    ctx.fillStyle = biomeForWave(Math.max(1, world.wave)).petal;
    ctx.fillText(world.banner.sub, width / 2, world.height * 0.3 + 30);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}
