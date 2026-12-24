// Full-screen states drawn over the world: title, how to play, pause, the
// level-up draft, game over and victory. Each returns its clickable buttons
// so main.js can route mouse clicks without knowing the layout.

function panel(ctx, world, alpha = 0.66) {
  ctx.fillStyle = `rgba(5, 4, 14, ${alpha})`;
  ctx.fillRect(0, 0, world.width, world.height);
}

function button(ctx, world, x, y, w, h, label, action, accent = '#8b5cf6') {
  const hover = world.mouseX >= x && world.mouseX <= x + w && world.mouseY >= y && world.mouseY <= y + h;
  ctx.fillStyle = hover ? accent : 'rgba(255,255,255,0.10)';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#f8fafc';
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
  ctx.fillStyle = '#f5d0fe';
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

  button(ctx, world, cx - 120, world.height * 0.52, 240, 52, '▶  Start Run', 'start', '#7c3aed');
  button(ctx, world, cx - 120, world.height * 0.52 + 66, 240, 44, 'How to Play', 'help', '#475569');
  button(ctx, world, cx - 120, world.height * 0.52 + 122, 240, 44, world.soundOn ? '🔊  Sound: On' : '🔇  Sound: Off', 'sound', '#475569');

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
  button(ctx, world, cx - 110, world.height * 0.5 + 60, 220, 44, 'Quit to Title', 'title', '#475569');
  ctx.restore();
}

export function drawLevelUp(ctx, world) {
  panel(ctx, world, 0.55);
  const cx = world.width / 2;
  ctx.save();
  ctx.textAlign = 'center';
  ctx.font = '900 34px system-ui, sans-serif';
  ctx.fillStyle = '#fde68a';
  ctx.fillText('The Garden Grows — Choose', cx, world.height * 0.24);
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillStyle = '#cbd5e1';
  ctx.fillText(`Level ${world.player.level} · click a card or press 1, 2, 3`, cx, world.height * 0.24 + 30);

  const gap = world.width < 640 ? 10 : 26;
  const cardW = Math.min(250, (world.width - 32 - gap * (world.choices.length - 1)) / world.choices.length);
  const cardH = 168;
  const total = cardW * world.choices.length + gap * (world.choices.length - 1);
  world.choices.forEach((choice, i) => {
    const x = cx - total / 2 + i * (cardW + gap);
    const y = Math.min(world.height * 0.36, world.height - cardH - 14);
    const hover = world.mouseX >= x && world.mouseX <= x + cardW && world.mouseY >= y && world.mouseY <= y + cardH;
    ctx.fillStyle = hover ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.08)';
    ctx.strokeStyle = choice.color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 14);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = choice.color;
    ctx.fillRect(x, y, cardW, 8);
    ctx.font = `800 ${cardW < 160 ? 14 : 19}px system-ui, sans-serif`;
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(choice.title, x + cardW / 2, y + 58);
    ctx.font = `600 ${cardW < 160 ? 11 : 14}px system-ui, sans-serif`;
    ctx.fillStyle = '#cbd5e1';
    ctx.fillText(choice.text, x + cardW / 2, y + 88, cardW - 12);
    ctx.font = '700 22px system-ui, sans-serif';
    ctx.fillStyle = choice.color;
    ctx.fillText(`${i + 1}`, x + cardW / 2, y + 138);
    world.buttons.push({ x, y, w: cardW, h: cardH, action: `choice-${i}` });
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
