// Animation lab: grey background, no particles/glow by default, 3x zoom.
// States loop continuous movement patterns (no teleports) with per-character
// phase offsets in all-mode so part motion, inertia, recoil, attack phases,
// and directional hit squash can be judged cleanly.
import {
  drawRiggedPlayer, drawRiggedDrifter, drawRiggedDarter,
  drawRiggedSpitter, drawRiggedWeaver, drawRiggedBrute, drawRiggedBoss,
  DARTER_CYCLE, evalDarterAttack, MASS_TIER, lerp, angLerp,
} from './rigged.js?v=20270101d';

const canvas = document.getElementById('c');
// Keep the loading overlay until painted sprites arrive (or 10s pass),
// so reviewers never stare at an unexplained grey rectangle.
import('./painted.js?v=20270101d').then((m) => {
  m.ensureAssetsLoading?.({ immediate: true });
  const t0 = Date.now();
  const poll = setInterval(() => {
    if (m.assetsReady || Date.now() - t0 > 10000) {
      clearInterval(poll);
      window.__voidbloomBoot = 'ok';
      document.getElementById('loading')?.remove();
    }
  }, 120);
}).catch(() => { window.__voidbloomBoot = 'ok'; document.getElementById('loading')?.remove(); });
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);

const state = {
  character: params.get('char') || 'all',
  mode: params.get('mode') || 'turn-stop',
  speed: Number(params.get('speed') || 1),
  paused: false,
  skeleton: params.get('skeleton') === '1',
  fx: params.get('fx') === '1',
  zoom: Number(params.get('zoom') || 3),
  t: 0,
};

// FPS overlay: small fixed pill, on by default (?fps=0 starts hidden),
// toggled by the bar button or the F key. Samples real rAF intervals over a
// rolling ~240-frame window; text refreshes twice a second so the overlay
// itself adds no per-frame layout work. 1% low = 1000 / p99 frame ms.
state.fps = params.get('fps') !== '0';
const fpsEl = document.getElementById('fps');
const fpsSamples = [];
let fpsLastShown = 0;
let fpsBtn = null;
function setFpsVisible(on) {
  if (on && !state.fps) { fpsSamples.length = 0; fpsLastShown = 0; }
  state.fps = on;
  if (fpsEl) fpsEl.hidden = !on;
  fpsBtn?.classList.toggle('on', on);
}
function sampleFps(now, frameMs) {
  if (!state.fps || !(frameMs > 0) || frameMs > 250) return; // skip tab-switch gaps
  fpsSamples.push(frameMs);
  if (fpsSamples.length > 240) fpsSamples.shift();
  if (!fpsEl || fpsSamples.length < 10 || now - fpsLastShown < 500) return;
  fpsLastShown = now;
  const sorted = [...fpsSamples].sort((a, b) => a - b);
  const avgMs = fpsSamples.reduce((s, v) => s + v, 0) / fpsSamples.length;
  const p99Ms = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.99))];
  const stats = { avgFps: 1000 / avgMs, low1Fps: 1000 / p99Ms, avgMs, frames: fpsSamples.length };
  window.__animFps = stats;
  fpsEl.textContent = `${stats.avgFps.toFixed(0)} fps avg · 1% low ${stats.low1Fps.toFixed(0)} · ${avgMs.toFixed(1)} ms`;
}
setFpsVisible(state.fps);

// Distinct phase offsets and slight tempo spreads keep all-mode groups desynced.
const chars = {
  player:  { kind: 'player',  massTier: MASS_TIER.player,  x: 230,  y: 205, radius: 14, aimAngle: 0, dashTimer: 0, seed: 0.17, phaseOffset: 0.00, timeScale: 1.00 },
  drifter: { kind: 'drifter', massTier: MASS_TIER.drifter, x: 610,  y: 205, radius: 15, seed: 0.43, phaseOffset: 1.37, timeScale: 0.94 },
  darter:  { kind: 'darter',  massTier: MASS_TIER.darter,  x: 990,  y: 205, radius: 11, seed: 0.71, phaseOffset: 2.63, timeScale: 1.05 },
  spitter: { kind: 'spitter', massTier: MASS_TIER.spitter, x: 185,  y: 505, radius: 14, seed: 0.29, fireTimer: 1, phaseOffset: 0.71, timeScale: 0.97 },
  weaver:  { kind: 'weaver',  massTier: MASS_TIER.weaver,  x: 475,  y: 505, radius: 13, seed: 0.58, phaseOffset: 3.41, timeScale: 1.06 },
  brute:   { kind: 'brute',   massTier: MASS_TIER.brute,   x: 775,  y: 505, radius: 26, seed: 0.11, phaseOffset: 1.94, timeScale: 0.92 },
  boss:    { kind: 'boss',    isBoss: true, massTier: MASS_TIER.boss, x: 1085, y: 505, radius: 54, seed: 0.86, hp: 60, maxHp: 100, fireTimer: 1, phaseOffset: 4.18, timeScale: 0.96 },
};

// Two balanced rows with fixed label anchors so characters and labels never collide.
const LAYOUT = {
  player:  { home: [230,  205], labelY: 342, allScale: 0.85, soloScale: 1.00 },
  drifter: { home: [610,  205], labelY: 342, allScale: 0.82, soloScale: 1.00 },
  darter:  { home: [990,  205], labelY: 342, allScale: 0.86, soloScale: 1.00 },
  spitter: { home: [185,  505], labelY: 676, allScale: 0.82, soloScale: 1.00 },
  weaver:  { home: [475,  505], labelY: 676, allScale: 0.82, soloScale: 1.00 },
  brute:   { home: [775,  505], labelY: 676, allScale: 0.66, soloScale: 0.84 },
  boss:    { home: [1085, 505], labelY: 676, allScale: 0.35, soloScale: 0.50 },
};

const HIT_ANGLES = [0, Math.PI, Math.PI * 0.35, -Math.PI * 0.72];

function smoothstep(u) {
  const c = Math.max(0, Math.min(1, u));
  return c * c * (3 - 2 * c);
}

// Continuous 4-phase darter attack trajectory (charge -> dash -> brake -> curved return).
function darterAttackPose(hx, hy, cycleT, span) {
  const { charge, dash, brake, recover, total } = DARTER_CYCLE;
  const t = ((cycleT % total) + total) % total;
  const startX = hx - span * 0.45;
  const pullX = hx - span * 0.78;
  const endX = hx + span * 0.85;
  const skidX = hx + span * 1.0;

  if (t < charge) {
    const u = t / charge;
    return { x: lerp(startX, pullX, smoothstep(u)), y: hy, heading: 0 };
  }
  if (t < charge + dash) {
    const u = (t - charge) / dash;
    const e = 1 - Math.pow(1 - u, 2.2);
    return { x: lerp(pullX, endX, e), y: hy, heading: 0 };
  }
  if (t < charge + dash + brake) {
    const u = (t - charge - dash) / brake;
    const e = 1 - Math.pow(1 - u, 2.8);
    return { x: lerp(endX, skidX, e), y: hy, heading: 0 };
  }
  // Recover: smooth zero-velocity curved return arc back to startX with clean heading bank.
  const u = (t - charge - dash - brake) / recover;
  const e = smoothstep(u);
  const x = lerp(skidX, startX, e);
  const y = hy + Math.sin(u * Math.PI) * span * 0.34;
  // Bank softly along return arc, then align back to 0 before next charge.
  let heading = 0;
  if (u < 0.18) heading = angLerp(0, Math.PI * 0.55, u / 0.18);
  else if (u < 0.74) heading = angLerp(Math.PI * 0.55, Math.PI * 1.15, (u - 0.18) / 0.56);
  else heading = angLerp(Math.PI * 1.15, Math.PI * 2, smoothstep((u - 0.74) / 0.26));
  return { x, y, heading };
}

function pattern(name, e, home, t, prevT, mode, isAll) {
  const [hx, hy] = home;
  const amp = isAll ? 0.46 : 1.0;
  e._flash = 0;
  e._hit = false;
  e._hitAngle = 0;
  e._fired = false;
  e._firing = false;
  e._darterAttack = null;
  e._heading = undefined;
  e.dashTimer = 0;

  if (mode === 'idle') {
    e.x = hx;
    e.y = hy;
    if (name === 'darter') e._heading = 0;
  } else if (mode === 'move') {
    e.x = hx + Math.cos(t * 0.95) * 125 * amp;
    e.y = hy + Math.sin(t * 0.95) * 95 * amp;
  } else if (mode === 'turn-stop') {
    // Closed continuous 3-leg sprint + hard stop triangle (zero jumps at any segment boundary).
    const cyc = ((t % 6) + 6) % 6;
    const seg = (a, b, u) => a + (b - a) * (u < 0.52 ? smoothstep(u / 0.52) : 1);
    const rx = 135 * amp, ryTop = -85 * amp, ryBot = 55 * amp;
    if (cyc < 2) {
      e.x = seg(hx - rx, hx + rx, cyc / 2);
      e.y = hy + ryBot;
    } else if (cyc < 4) {
      e.x = hx + rx;
      e.y = seg(hy + ryBot, hy + ryTop, (cyc - 2) / 2);
    } else {
      const u = (cyc - 4) / 2;
      e.x = seg(hx + rx, hx - rx, u);
      e.y = seg(hy + ryTop, hy + ryBot, u);
    }
  } else if (mode === 'attack') {
    e._firing = true;
    if (name === 'darter') {
      const span = isAll ? 82 : 165;
      const pose = darterAttackPose(hx, hy, t, span);
      e.x = pose.x;
      e.y = pose.y;
      e._heading = pose.heading;
      e._darterAttack = evalDarterAttack(t);
    } else if (name === 'player') {
      // Poised firing stance (no sine horizontal rock) so asymmetric recoil reads crisply.
      e.x = hx;
      e.y = hy + Math.sin(t * 1.8) * 5;
      e.aimAngle = Math.sin(t * 0.65) * 0.28;
      const period = 0.5;
      e._fired = Math.floor(t / period) !== Math.floor(prevT / period);
    } else if (name === 'spitter') {
      e.x = hx;
      e.y = hy + Math.sin(t * 2.1) * 4;
      e.fireTimer = 1.4 - (((t % 1.4) + 1.4) % 1.4);
    } else if (name === 'boss') {
      e.x = hx;
      e.y = hy + Math.sin(t * 1.4) * 6;
      e.fireTimer = 1.8 - (((t % 1.8) + 1.8) % 1.8);
    } else {
      // Continuous forward lunge & smooth ease back.
      const cyc = ((t % 1.6) + 1.6) % 1.6;
      const lunge = cyc < 0.45 ? smoothstep(cyc / 0.45) : 1 - smoothstep((cyc - 0.45) / 1.15);
      e.x = hx + (lunge - 0.35) * 70 * amp;
      e.y = hy;
    }
  } else if (mode === 'hurt') {
    // Rhythmic directional hits cycling impact angles; continuous squash+rebound, no freeze.
    e.x = hx;
    e.y = hy;
    const period = 1.15;
    const idx = Math.floor(t / period);
    const prevIdx = Math.floor(prevT / period);
    const since = t - idx * period;
    e._hitAngle = HIT_ANGLES[((idx % HIT_ANGLES.length) + HIT_ANGLES.length) % HIT_ANGLES.length];
    e._hit = idx !== prevIdx;
    e._flash = Math.max(0, 1 - since / 0.24);
  } else if (mode === 'dash') {
    // Continuous alternating right/left dash with settle (zero teleport reset).
    const cyc = ((t % 2.4) + 2.4) % 2.4;
    const span = 145 * amp;
    if (cyc < 0.45) {
      const u = cyc / 0.45;
      e.x = lerp(hx - span, hx + span, 1 - Math.pow(1 - u, 2.2));
      e.dashTimer = 0.16;
    } else if (cyc < 1.2) {
      e.x = hx + span;
    } else if (cyc < 1.65) {
      const u = (cyc - 1.2) / 0.45;
      e.x = lerp(hx + span, hx - span, 1 - Math.pow(1 - u, 2.2));
      e.dashTimer = 0.16;
    } else {
      e.x = hx - span;
    }
    e.y = hy;
  }

  if (name === 'player' && mode !== 'attack') {
    e.aimAngle = Math.atan2(Math.sin(t * 1.2), Math.cos(t * 0.65));
  }
}

function resetRigs() {
  const isAll = state.character === 'all';
  for (const [name, e] of Object.entries(chars)) {
    delete e._rig;
    const home = isAll ? LAYOUT[name].home : [640, 355];
    const localT = isAll ? state.t * e.timeScale + e.phaseOffset : state.t;
    pattern(name, e, home, localT, localT, state.mode, isAll);
  }
}

// Snap initial positions before first frame so there is no initial velocity spike.
resetRigs();

let last = performance.now();
let stepOnce = false;
function frame(now) {
  requestAnimationFrame(frame);
  sampleFps(now, now - last);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.paused && !stepOnce) dt = 0;
  stepOnce = false;
  dt *= state.speed;
  const prevStateT = state.t;
  state.t += dt;

  ctx.fillStyle = state.fx ? '#120a24' : '#808080';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const isAll = state.character === 'all';
  const world = { time: state.t };
  const names = isAll ? Object.keys(chars) : [state.character];

  for (const name of names) {
    const e = chars[name];
    const cfg = LAYOUT[name];
    const home = isAll ? cfg.home : [640, 355];
    const scaleMul = isAll ? cfg.allScale : cfg.soloScale;
    const localScale = (isAll ? 1 : state.zoom / 1.6) * scaleMul; // all-mode fixed layout, zoom applies solo

    const localDt = isAll ? dt * e.timeScale : dt;
    const localT = isAll ? state.t * e.timeScale + e.phaseOffset : state.t;
    const prevLocalT = isAll ? prevStateT * e.timeScale + e.phaseOffset : prevStateT;

    pattern(name, e, home, localT, prevLocalT, state.mode, isAll);

    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.scale(localScale, localScale);
    ctx.translate(-e.x, -e.y);
    const opts = {
      skeleton: state.skeleton,
      // Lab hurt mode: enlarged/brightened hit-direction arc (readable on grey).
      hitArcBoost: state.mode === 'hurt' ? 1.45 : 1,
      flash: e._flash || 0,
      hit: e._hit,
      hitAngle: e._hitAngle,
      firing: e._firing,
      fired: e._fired,
      darterAttack: e._darterAttack,
      heading: e._heading,
    };
    if (name === 'player') drawRiggedPlayer(ctx, world, e, localDt, opts);
    else if (name === 'drifter') drawRiggedDrifter(ctx, world, e, localDt, opts);
    else if (name === 'darter') {
      // Direction-dash telegraph during charge (mirrors the in-game warning
      // in art.js) so the lab shows where the lunge will go, fx on or off.
      const atk = e._darterAttack;
      if (atk && atk.phase === 'charge') {
        const heading = e._heading ?? 0;
        ctx.save();
        ctx.translate(e.x, e.y);
        ctx.rotate(heading);
        ctx.strokeStyle = `rgba(255, 70, 90, ${0.45 + atk.u * 0.45})`;
        ctx.lineWidth = 3 / localScale;
        ctx.lineCap = 'round';
        ctx.setLineDash([16 / localScale, 11 / localScale]);
        ctx.lineDashOffset = -state.t * 90 / localScale;
        ctx.beginPath();
        ctx.moveTo(42, 0);
        ctx.lineTo(42 + 150 * (0.35 + 0.65 * atk.u), 0);
        ctx.stroke();
        ctx.setLineDash([]);
        const tipX = 42 + 150 * (0.35 + 0.65 * atk.u);
        ctx.fillStyle = `rgba(255, 70, 90, ${0.55 + atk.u * 0.4})`;
        ctx.beginPath();
        ctx.moveTo(tipX + 14, 0);
        ctx.lineTo(tipX, -7);
        ctx.lineTo(tipX, 7);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      drawRiggedDarter(ctx, world, e, localDt, opts);
    }
    else if (name === 'spitter') {
      if (state.mode !== 'attack') e.fireTimer = 1.4 - (((localT % 1.4) + 1.4) % 1.4);
      drawRiggedSpitter(ctx, world, e, localDt, opts);
    }
    else if (name === 'weaver') drawRiggedWeaver(ctx, world, e, localDt, opts);
    else if (name === 'brute') drawRiggedBrute(ctx, world, e, localDt, opts);
    else if (name === 'boss') drawRiggedBoss(ctx, { ...world, player: chars.player }, e, localDt, opts);
    if (state.skeleton) {
      ctx.strokeStyle = 'rgba(255,60,80,0.9)'; ctx.lineWidth = 1.5 / localScale;
      ctx.beginPath(); ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.restore();

    // Fixed, cleanly aligned cell labels.
    ctx.fillStyle = state.fx ? '#ddd6f3' : '#1e1e1e';
    ctx.font = '600 15px system-ui';
    ctx.textAlign = 'center';
    const labelX = home[0];
    const labelY = isAll ? cfg.labelY : 676;
    const phaseNote = name === 'darter' && e._darterAttack ? ` [${e._darterAttack.phase}]` : '';
    ctx.fillText(name + phaseNote, labelX, labelY);
  }

  ctx.fillStyle = state.fx ? '#ddd6f3' : '#1e1e1e';
  ctx.font = '600 14px system-ui';
  ctx.textAlign = 'left';
  ctx.fillText(`${state.mode} · ${state.speed}x · zoom ${state.zoom} · fx ${state.fx ? 'on' : 'off'}`, 14, 24);
}
requestAnimationFrame(frame);

// Controls (group-scoped active highlighting).
const bar = document.getElementById('bar');
function group(label, values, key, fmt = (v) => v) {
  const span = document.createElement('span');
  span.textContent = label;
  bar.append(span);
  const buttons = [];
  for (const v of values) {
    const b = document.createElement('button');
    b.textContent = fmt(v);
    b.className = state[key] === v ? 'on' : '';
    b.onclick = () => {
      state[key] = v;
      buttons.forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      if (key === 'character' || key === 'mode') resetRigs();
    };
    buttons.push(b);
    bar.append(b);
  }
  const sep = document.createElement('span'); sep.className = 'sep'; bar.append(sep);
}
group('char', ['all', 'player', 'drifter', 'darter', 'spitter', 'weaver', 'brute', 'boss'], 'character');
group('state', ['idle', 'move', 'turn-stop', 'attack', 'hurt', 'dash'], 'mode');
group('speed', [0.25, 0.5, 1], 'speed', (v) => `${v}x`);
group('zoom', [1.6, 3, 4.5], 'zoom', (v) => `${v}x`);
const pause = document.createElement('button');
pause.textContent = 'pause';
pause.onclick = () => { state.paused = !state.paused; pause.classList.toggle('on', state.paused); };
const step = document.createElement('button');
step.textContent = 'step frame';
step.onclick = () => { state.paused = true; pause.classList.add('on'); stepOnce = true; };
const skel = document.createElement('button');
skel.textContent = 'skeleton';
skel.className = state.skeleton ? 'on' : '';
skel.onclick = () => { state.skeleton = !state.skeleton; skel.classList.toggle('on', state.skeleton); };
const fx = document.createElement('button');
fx.textContent = 'fx/bg';
fx.className = state.fx ? 'on' : '';
fx.onclick = () => { state.fx = !state.fx; fx.classList.toggle('on', state.fx); };
fpsBtn = document.createElement('button');
fpsBtn.textContent = 'fps (F)';
fpsBtn.className = state.fps ? 'on' : '';
fpsBtn.onclick = () => setFpsVisible(!state.fps);
window.addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey && !e.altKey) setFpsVisible(!state.fps);
});
bar.append(pause, step, skel, fx, fpsBtn);
