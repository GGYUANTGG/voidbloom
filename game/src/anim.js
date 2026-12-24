// Animation lab: grey background, no particles/glow by default, 3x zoom.
// States loop movement patterns so part motion, inertia and turning can be
// judged without the game around them.
import { drawRiggedPlayer, drawRiggedDrifter, drawRiggedDarter, drawRiggedSpitter, drawRiggedWeaver, drawRiggedBrute, drawRiggedBoss } from './rigged.js?v=20261225f';

const canvas = document.getElementById('c');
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

const chars = {
  player: { x: 320, y: 300, radius: 14, aimAngle: 0, dashTimer: 0, seed: 0.2 },
  drifter: { x: 640, y: 300, radius: 15, seed: 0.4 },
  darter: { x: 960, y: 300, radius: 11, seed: 0.7 },
  spitter: { x: 200, y: 560, radius: 14, seed: 0.3, fireTimer: 1 },
  weaver: { x: 480, y: 560, radius: 13, seed: 0.5 },
  brute: { x: 760, y: 560, radius: 26, seed: 0.1 },
  boss: { x: 1040, y: 560, radius: 54, seed: 0, hp: 60, maxHp: 100, fireTimer: 1 },
};
const homes = { player: [320, 300], drifter: [640, 300], darter: [960, 300], spitter: [200, 560], weaver: [480, 560], brute: [760, 560], boss: [1040, 540] };

function pattern(e, home, t, mode) {
  const [hx, hy] = home;
  if (mode === 'idle') { e.x = hx; e.y = hy; }
  else if (mode === 'move') {
    e.x = hx + Math.cos(t * 0.9) * 130;
    e.y = hy + Math.sin(t * 0.9) * 110;
  } else if (mode === 'turn-stop') {
    // sprint right, hard stop, sprint up, hard stop, sprint left-down, stop
    const cyc = t % 6;
    const seg = (a, b, u) => a + (b - a) * (u < 0.55 ? (u / 0.55) ** 2 * (3 - 2 * (u / 0.55)) : 1);
    if (cyc < 2) { e.x = seg(hx - 140, hx + 140, cyc / 2); e.y = hy; }
    else if (cyc < 4) { e.x = hx + 140; e.y = seg(hy + 120, hy - 120, (cyc - 2) / 2); }
    else { e.x = seg(hx + 140, hx - 140, (cyc - 4) / 2); e.y = seg(hy - 120, hy, (cyc - 4) / 2); }
  } else if (mode === 'attack') {
    e.x = hx + Math.sin(t * 2.2) * 40; e.y = hy;
  } else if (mode === 'hurt') {
    const k = Math.max(0, Math.sin(t * 3)) ** 8;
    e.x = hx - k * 26; e.y = hy;
    e._flash = k;
  } else if (mode === 'dash') {
    const cyc = t % 2.4;
    e.x = hx - 150 + (cyc < 0.5 ? (cyc / 0.5) ** 1.6 * 300 : 300);
    e.y = hy;
    e.dashTimer = cyc < 0.5 ? 0.16 : 0;
  }
  if (e.aimAngle !== undefined) e.aimAngle = Math.atan2(Math.sin(t * 1.4), Math.cos(t * 0.7));
}

let last = performance.now();
let stepOnce = false;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.paused && !stepOnce) dt = 0;
  stepOnce = false;
  dt *= state.speed;
  state.t += dt;

  ctx.fillStyle = state.fx ? '#120a24' : '#808080';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const world = { time: state.t };
  const names = state.character === 'all' ? Object.keys(chars) : [state.character];
  for (const name of names) {
    const e = chars[name];
    const home = state.character === 'all' ? homes[name] : [640, 360];
    pattern(e, home, state.t, state.mode);
    ctx.save();
    ctx.translate(e.x, e.y);
    ctx.scale(state.zoom / 1.6, state.zoom / 1.6);
    ctx.translate(-e.x, -e.y);
    const opts = {
      skeleton: state.skeleton,
      flash: e._flash || 0,
      firing: state.mode === 'attack',
      fired: state.mode === 'attack' && Math.floor(state.t * 6) !== Math.floor((state.t - dt) * 6),
    };
    if (name === 'player') drawRiggedPlayer(ctx, world, e, dt, opts);
    else if (name === 'drifter') drawRiggedDrifter(ctx, world, e, dt, opts);
    else if (name === 'darter') drawRiggedDarter(ctx, world, e, dt, opts);
    else if (name === 'spitter') { e.fireTimer = 1.2 - (state.t % 1.6); drawRiggedSpitter(ctx, world, e, dt, opts); }
    else if (name === 'weaver') drawRiggedWeaver(ctx, world, e, dt, opts);
    else if (name === 'brute') drawRiggedBrute(ctx, world, e, dt, opts);
    else if (name === 'boss') drawRiggedBoss(ctx, { ...world, player: chars.player }, e, dt, opts);
    ctx.restore();
    ctx.fillStyle = '#222';
    ctx.font = '600 15px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(name, e.x, 660);
  }
  ctx.fillStyle = '#222';
  ctx.textAlign = 'left';
  ctx.fillText(`${state.mode} · ${state.speed}x · zoom ${state.zoom} · fx ${state.fx ? 'on' : 'off'}`, 14, 24);
}
requestAnimationFrame(frame);

// controls
const bar = document.getElementById('bar');
function group(label, values, key, fmt = (v) => v) {
  const span = document.createElement('span');
  span.textContent = label;
  bar.append(span);
  for (const v of values) {
    const b = document.createElement('button');
    b.textContent = fmt(v);
    b.className = state[key] === v ? 'on' : '';
    b.onclick = () => {
      state[key] = v;
      [...bar.querySelectorAll('button')].forEach((x) => x.classList.remove('on'));
      b.classList.add('on');
      for (const e of Object.values(chars)) delete e._rig;
    };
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
step.onclick = () => { state.paused = true; stepOnce = true; };
const skel = document.createElement('button');
skel.textContent = 'skeleton';
skel.className = state.skeleton ? 'on' : '';
skel.onclick = () => { state.skeleton = !state.skeleton; skel.classList.toggle('on', state.skeleton); };
const fx = document.createElement('button');
fx.textContent = 'fx/bg';
fx.onclick = () => { state.fx = !state.fx; fx.classList.toggle('on', state.fx); };
bar.append(pause, step, skel, fx);
