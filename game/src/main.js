// Voidbloom entry point: canvas setup, the fixed-step loop, and the state
// machine that routes input between the title, the run, the level-up draft,
// pause, game over and victory. Simulation runs at a fixed 60 Hz step so a
// run plays the same on every display.

import { VIEW, RUN } from './config.js?v=20270101c';
import { Input } from './input.js?v=20270101c';
import { sound } from './sound-lazy.js?v=20270101c';
import { createWorld, startRun, beginWave, updateWorld, updateAmbient, seedAmbient, updateCamera, clearTransientCombatState, biomeForWave } from './world.js?v=20270101c';
import { summarizeAimStats, FORMS } from './weapons.js?v=20270101c';
import { spawnEnemy, applyBossPhaseJump } from './enemies.js?v=20270101c';
import { createFrameRecorder } from './perf.js?v=20270101c';
import { drawWorld } from './render.js?v=20270101c';
import {
  setQuality, getQuality, isQualityLocked, QualityMonitor, prewarmBackdrop,
  createBackdropPrewarmTasks, scheduleIdlePrewarm, getBackdropBuildStats,
  RENDER_CAPS, WARMUP_DURATION_SEC, WARMUP_CAP_IDX,
  hudLogicalCap,
  resolveInitialPerfConfig, createAdaptiveCapState, stepAdaptiveCap,
  loadSettledCap, saveSettledCap,
} from './backdrop.js?v=20270101c';
import { prewarmSprites, createSpritePrewarmTasks } from './sprites.js?v=20270101c';
import { createRiggedPrewarmTasks } from './rigged.js?v=20270101c';
import { ensureAssetsLoading, ensureAssetsForWave, getAssetsGate } from './painted.js?v=20270101c';
import { drawHud } from './hud.js?v=20270101c';
import { toggleFullscreen, bindFullscreenSync } from './fullscreen.js?v=20270101c';
import { drawTitle, drawPause, drawLevelUp, drawGameOver, drawVictory, drawSettings, drawCodex } from './screens.js?v=20270101c';
import { loadSettings, getSettings, updateSettings } from './settings.js?v=20270101c';
loadSettings();
import { skipTutorial, updateTutorial } from './tutorial-lazy.js?v=20270101c';
import { createPreloadGate } from './preload.js?v=20270101c';
import { rng } from './random.js?v=20270101c';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
// HUD overlay canvas: HUD/text render at their own (higher) scale so the
// world render cap can drop without the HUD going soft with it.
const hudCanvas = document.createElement('canvas');
hudCanvas.id = 'hud';
hudCanvas.style.cssText = 'position:fixed;inset:0;display:block;pointer-events:none;';
canvas.after(hudCanvas);
const hudCtx = hudCanvas.getContext('2d');
const status = document.getElementById('status');
const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');
const shotSeed = Number(params.get('seed') || 1);
const qualityParam = params.get('quality');
// ?hud=0 draws HUD on the world canvas instead (A/B for HUD layer cost).
const hudLayerEnabled = params.get('hud') !== '0';
const perfInit = resolveInitialPerfConfig({
  capParam: params.get('cap'),
  qualityParam,
  shotMode: Boolean(shotName),
  settledCap: loadSettledCap(),
});
setQuality(perfInit.quality, { lock: perfInit.qualityLocked });
// ?fps=1: frame-time overlay (avg FPS, 1% low, worst ms, first3s avg FPS, cap).
// Recorder always runs cheaply in rAF so telemetry is available via __voidbloomFrameStats.
const fpsEnabled = params.get('fps') === '1';
const frameRecorder = createFrameRecorder();
frameRecorder.reset(performance.now());
function drawFpsOverlay(ctx) {
  if (!fpsEnabled) return;
  const stats = frameRecorder.summary();
  if (stats.count < 1) return;
  const aim = world.aimStats;
  const showAim = Boolean(aim && (aim.on.shots > 0 || aim.off.shots > 0));
  const lines = showAim ? 3 : 2;
  const boxH = lines * 18 + 8;
  const boxY = VIEW.height - 34 - boxH;
  const boxW = 356;
  ctx.save();
  ctx.fillStyle = 'rgba(5,2,16,0.72)';
  ctx.fillRect(10, boxY, boxW, boxH);
  ctx.font = '700 12px ui-monospace, monospace';
  ctx.fillStyle = '#a5f3fc';
  ctx.textAlign = 'left';
  ctx.fillText(
    `avg ${stats.avgFps.toFixed(0)} fps · 1% ${stats.onePercentLowFps.toFixed(0)} · worst ${stats.worstMs.toFixed(1)}ms`,
    16, boxY + 16,
  );
  ctx.fillStyle = '#c4b5fd';
  const f3 = stats.first3s.count > 0 ? stats.first3s.avgFps.toFixed(0) : '--';
  ctx.fillText(`first3s ${f3} fps · cap ${RENDER_CAPS[renderCapIdx]}`, 16, boxY + 34);
  if (showAim) {
    const fmt = (b) => `${b.hits}/${b.shots}${b.shots ? `(${Math.round((b.hits / b.shots) * 100)}%)` : ''}`;
    ctx.fillStyle = '#fde68a';
    ctx.fillText(`aim on ${fmt(aim.on)} · off ${fmt(aim.off)}`, 16, boxY + 52);
  }
  ctx.restore();
}

const world = createWorld(VIEW.width, VIEW.height);
function applyVisualSettings() {
  const st = getSettings();
  world.fxOff = params.get('fx') === 'off' || Boolean(st.fxOff);
  world.greyBg = params.get('grey') === '1' || Boolean(st.greyBg);
}
applyVisualSettings();
const bossPhaseParam = Number(params.get('bossphase'));
if (bossPhaseParam === 2 || bossPhaseParam === 3) {
  world.debugBossPhase = bossPhaseParam;
}
const formParam = params.get('form');
if (formParam && FORMS[formParam]) {
  world.selectedForm = formParam;
}
const input = new Input(canvas);

const preloadLoaders = {
  audio: () => sound.load(),
  upgrades: () => import('./upgrades.js?v=20270101c'),
  tutorial: () => import('./tutorial.js?v=20270101c').then((mod) => {
    if (world.state === 'playing' && world._wantTutorial && !world._tutorialSkipped && !world.tutorial) {
      world.tutorial = mod.createTutorialState(world);
    } else if (world._tutorialSkipped) {
      mod.skipTutorial(world.tutorial);
    }
    return mod;
  }),
};
if (shotName) {
  preloadLoaders.shots = () => import('./shots.js?v=20270101c');
}
const preloadGate = createPreloadGate(preloadLoaders);

function requestLevelUpChoices() {
  const upgradesMod = preloadGate.get('upgrades');
  if (upgradesMod) {
    world.choices = upgradesMod.rollChoices(world.player, world.challengeSchool, world);
    return;
  }
  world.choices = [];
  preloadGate.ensure('upgrades').then((loaded) => {
    if (world.state === 'levelup' && world.choices.length === 0 && world.pendingLevels > 0) {
      world.choices = loaded.rollChoices(world.player, world.challengeSchool, world);
      world.choiceLockUntil = performance.now() + 300;
    }
  }).catch(() => {});
}

// A small handle for automated playtests and debugging in dev tools.
window.__voidbloom = {
  world,
  startRun,
  setQuality,
  getQuality,
  preload: () => ({
    modules: preloadGate.snapshot(),
    assets: getAssetsGate(),
    backdrop: getBackdropBuildStats(),
  }),
  getAssetsGate,
  getBackdropBuildStats,
  frameStats: () => frameRecorder.summary(),
  resetFrameStats: () => frameRecorder.reset(performance.now()),
  jumpBossPhase: (n) => applyBossPhaseJump(world, n),
};
Object.defineProperty(window, '__voidbloomAimStats', {
  configurable: true,
  enumerable: true,
  get: () => summarizeAimStats(world.aimStats),
});
Object.defineProperty(window, '__voidbloomFrameStats', {
  configurable: true,
  enumerable: true,
  get: () => frameRecorder.summary(),
});

let dpr = 1;
let hudDpr = 1;
let viewScale = 1, viewOffX = 0, viewOffY = 0;
// Dynamic resolution: cap the effective render scale (dpr * viewScale).
// Starts conservatively at 1.0 (and quality 'medium') during the first 30s
// warmup unless locked via ?cap/?quality or running in ?shot mode, stepping
// down quickly if slow and only stepping up to 1.25/1.5 with headroom after
// warmup. The 0.7 floor engages when fill-bound machines cannot hold 60fps.
let capState = createAdaptiveCapState(perfInit.renderCapIdx);
let renderCapIdx = capState.capIdx;
const capLocked = perfInit.capLocked;
function fitCanvas() {
  // Fixed logical view (1280x720) letterboxed into any window: layout and
  // difficulty no longer depend on screen size.
  const rawDpr = shotName ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  const vs = shotName ? 1 : Math.min(window.innerWidth / VIEW.width, window.innerHeight / VIEW.height);
  dpr = shotName ? 1 : Math.min(rawDpr, RENDER_CAPS[renderCapIdx] / Math.max(vs, 0.01));
  const vw = shotName ? VIEW.width : window.innerWidth;
  const vh = shotName ? VIEW.height : window.innerHeight;
  const newW = Math.round(vw * dpr), newH = Math.round(vh * dpr);
  if (canvas.width !== newW) canvas.width = newW;
  if (canvas.height !== newH) canvas.height = newH;
  canvas.style.width = vw + 'px';
  canvas.style.height = vh + 'px';
  // Tie HUD logical scale to the adaptive world render cap (1.15x..1.6x) so
  // slow machines that drop world cap also shrink transparent HUD overlay
  // clear+composite cost while keeping small Chinese HUD text crisp (>=1.15x).
  hudDpr = shotName ? 1 : Math.min(rawDpr, hudLogicalCap(RENDER_CAPS[renderCapIdx]) / Math.max(vs, 0.01));
  const hudW = Math.round(vw * hudDpr), hudH = Math.round(vh * hudDpr);
  if (hudCanvas.width !== hudW) hudCanvas.width = hudW;
  if (hudCanvas.height !== hudH) hudCanvas.height = hudH;
  hudCanvas.style.width = vw + 'px';
  hudCanvas.style.height = vh + 'px';
  viewScale = Math.min(vw / VIEW.width, vh / VIEW.height);
  viewOffX = (vw - VIEW.width * viewScale) / 2;
  viewOffY = (vh - VIEW.height * viewScale) / 2;
  world.width = VIEW.width;
  world.height = VIEW.height;
  input.setViewTransform(viewScale, viewOffX, viewOffY);
  if (world.state === 'title' || world.state === 'codex') {
    world.player.x = world.width / 2;
    world.player.y = Math.max(58, world.height * 0.105);
  }
}

function updateTitleEnemies(world, dt) {
  const rx = world.width * 0.455;
  const ry = world.height * 0.435;
  const cx = world.width / 2;
  const cy = world.height / 2;
  for (const enemy of world.enemies) {
    enemy.wobble += dt * 2.2;
    if (enemy.titleOrbitAngle === undefined) {
      enemy.titleOrbitAngle = Math.atan2(enemy.y - cy, enemy.x - cx);
      enemy.titleOrbitSpeed = rng.pick([-1, 1]) * rng.range(0.08, 0.16);
    }
    const prevX = enemy.x;
    const prevY = enemy.y;
    enemy.titleOrbitAngle += enemy.titleOrbitSpeed * dt;
    enemy.x = Math.max(36, Math.min(world.width - 36, cx + Math.cos(enemy.titleOrbitAngle) * rx));
    enemy.y = Math.max(36, Math.min(world.height - 36, cy + Math.sin(enemy.titleOrbitAngle) * ry));
    enemy.vx = (enemy.x - prevX) / Math.max(dt, 0.001);
    enemy.vy = (enemy.y - prevY) / Math.max(dt, 0.001);
  }
}

function resetTitleScene() {
  world.state = 'title';
  world.showHelp = false;
  world.enemies = [];
  world.shards = [];
  world.pickups = [];
  world.boss = null;
  world.choices = [];
  world.lockedChoice = null;
  world.graftGuarantee = false;
  clearTransientCombatState(world);
  world.camX = 0; world.camY = 0;
  world.wave = 0;
  if (world.player) {
    world.player.dead = false;
    world.player.hp = world.player.maxHp;
    world.player.vx = 0;
    world.player.vy = 0;
    world.player.aimAngle = -Math.PI / 2;
    world.player.x = world.width / 2;
    world.player.y = Math.max(58, world.height * 0.105);
  }
  // Keep outer perimeter atmospheric enemies only on wide screens so nothing
  // ever piles behind title typography or menu buttons.
  if (world.width >= 760) {
    const kinds = ['drifter', 'weaver', 'darter', 'drifter', 'weaver', 'darter'];
    const rx = world.width * 0.455;
    const ry = world.height * 0.435;
    const cx = world.width / 2;
    const cy = world.height / 2;
    kinds.forEach((kind, i) => {
      const a = (i / kinds.length) * Math.PI * 2 + 0.35;
      const e = spawnEnemy(
        world, kind,
        Math.max(36, Math.min(world.width - 36, cx + Math.cos(a) * rx)),
        Math.max(36, Math.min(world.height - 36, cy + Math.sin(a) * ry)),
        1,
      );
      e.titleOrbitAngle = a;
      e.titleOrbitSpeed = (i % 2 === 0 ? 1 : -1) * 0.11;
    });
  }
}

function announce(text) {
  if (status) status.textContent = text;
}

function handleAction(action) {
  sound.ensure();
  if (action === 'start' || action === 'restart') {
    frameRecorder.reset(performance.now());
    world.showHelp = false;
    const mode = action === 'restart'
      ? (world.mode || world.selectedMode || 'standard')
      : (world.selectedMode || 'standard');
    const form = action === 'restart'
      ? (world.player?.form || world.selectedForm || 'pulse')
      : (world.selectedForm || 'pulse');
    startRun(world, { mode, form, practiceWave: world.practiceWave || 1 });
    ensureAssetsForWave(world.wave);
    if (!capLocked && !shotName) {
      const clampedIdx = Math.max(capState.capIdx, WARMUP_CAP_IDX);
      capState.cooldown = 0.5;
      capState.slowTime = 0;
      capState.fastTime = 0;
      capState.drop26Time = 0;
      capState.drop30Time = 0;
      capState.menuDrop26Time = 0;
      capState.menuDrop30Time = 0;
      if (clampedIdx !== capState.capIdx) {
        capState.capIdx = clampedIdx;
        renderCapIdx = clampedIdx;
        fitCanvas();
      }
    }
    announce(`Run started (${mode}). Wave ${world.wave}.`);
  } else if (action.startsWith('form-')) {
    const form = action.slice('form-'.length);
    if (FORMS[form]) world.selectedForm = form;
  } else if (action.startsWith('mode-')) {
    const mode = action.slice('mode-'.length);
    if (['standard', 'endless', 'challenge', 'practice'].includes(mode)) {
      world.selectedMode = mode;
    }
  } else if (action.startsWith('practice-wave-')) {
    const wave = Number(action.slice('practice-wave-'.length));
    if ([1, 3, 5, 8, 10].includes(wave)) world.practiceWave = wave;
  } else if (action === 'codex') {
    world.showHelp = false;
    world.state = 'codex';
  } else if (action === 'codex-close') {
    world.state = 'title';
  } else if (action.startsWith('codex-tab-')) {
    const tab = action.slice('codex-tab-'.length);
    if (['enemies', 'achievements', 'stats'].includes(tab)) world.codexTab = tab;
  } else if (action === 'tutorial-skip') {
    world._tutorialSkipped = true;
    skipTutorial(world.tutorial);
    preloadGate.ensure('tutorial').catch(() => {});
  } else if (action === 'endless') {
    world.endless = true;
    world.mode = 'endless';
    world.challengeSchool = null; // unlock drafts: endless is not school-locked
    world.runRecorded = false;
    world._endlessContinuation = true;
    world.enemies = [];
    world.shards = [];
    world.pickups = [];
    world.boss = null;
    world.choices = [];
    world.lockedChoice = null;
    clearTransientCombatState(world);
    world.state = 'playing';
    beginWave(world, RUN.finalWave + 1);
    ensureAssetsForWave(world.wave);
    announce(`Endless mode started. Wave ${world.wave}.`);
  } else if (action === 'help') {
    world.showHelp = true;
  } else if (action === 'help-close') {
    world.showHelp = false;
  } else if (action === 'sound') {
    world.soundOn = !world.soundOn;
    sound.setMuted(!world.soundOn);
  } else if (action === 'fullscreen') {
    if (performance.now() - lastFullscreenGestureAt > 150) {
      toggleFullscreen(document);
    }
  } else if (action === 'settings') {
    world.settingsReturn = world.state;
    world.state = 'settings';
  } else if (action === 'settings-close') {
    world.state = world.settingsReturn === 'paused' ? 'paused' : 'title';
  } else if (action.startsWith('set-')) {
    const key = action.slice(4);
    const st = getSettings();
    const cycle = (v, steps) => steps[(steps.findIndex((x) => Math.abs(x - v) < 0.01) + 1) % steps.length];
    const patches = {
      stickRadius: cycle(st.stickRadius, [45, 60, 75, 90]),
      stickOpacity: cycle(st.stickOpacity, [0.25, 0.45, 0.7, 0.9]),
      stickSensitivity: cycle(st.stickSensitivity, [0.7, 1, 1.3, 1.6]),
      leftHanded: !st.leftHanded,
      fixedSticks: !st.fixedSticks,
      shake: cycle(st.shake, [0, 0.5, 1, 1.5]),
      flash: cycle(st.flash, [0, 0.5, 1, 1.5]),
      particles: cycle(st.particles, [0.3, 0.6, 1, 1.5]),
      vibration: !st.vibration,
      autoFire: !st.autoFire,
      aimAssist: !st.aimAssist,
      musicVolume: cycle(st.musicVolume, [0, 0.4, 0.7, 1]),
      sfxVolume: cycle(st.sfxVolume, [0, 0.4, 0.7, 1]),
      language: st.language === 'zh' ? 'en' : 'zh',
      greyBg: !st.greyBg,
      fxOff: !st.fxOff,
    };
    if (key in patches) { updateSettings({ [key]: patches[key] }); applyVisualSettings(); sound.refreshVolumes?.(); }
  } else if (action === 'pause') {
    if (world.state === 'playing') world.state = 'paused';
  } else if (action === 'resume') {
    world.state = 'playing';
  } else if (action === 'title') {
    resetTitleScene();
  } else if (action.startsWith('lock-')) {
    if (world.state !== 'levelup') return;
    const index = Number(action.slice('lock-'.length));
    if (Number.isInteger(index) && index >= 0 && index < (world.choices?.length || 0)) {
      world.lockedChoice = world.lockedChoice === index ? null : index;
      sound.confirm?.();
    }
  } else if (action === 'reroll') {
    if (world.state !== 'levelup' || (world.rerolls || 0) <= 0) return;
    if (performance.now() < (world.choiceLockUntil || 0)) return;
    const upgradesMod = preloadGate.get('upgrades');
    if (!upgradesMod) { preloadGate.ensure('upgrades').catch(() => {}); return; }
    world.rerolls -= 1;
    world.choices = upgradesMod.rerollChoices(world.player, world.challengeSchool, world.choices, world.lockedChoice);
    world.lockedChoice = null;
    world.choiceLockUntil = performance.now() + 300;
    sound.confirm?.();
  } else if (action.startsWith('choice-')) {
    if (world.state !== 'levelup') return;
    if (performance.now() < (world.choiceLockUntil || 0)) return;
    const index = Number(action.slice('choice-'.length));
    const choice = world.choices[index];
    const upgradesMod = preloadGate.get('upgrades');
    if (choice && upgradesMod) {
      world.lockedChoice = null;
      upgradesMod.applyChoice(world.player, choice);
      updateTutorial(world, 0, 'levelup');
      if (choice.kind === 'fusion') sound.fusion?.();
      else sound.confirm?.();
      world.pendingLevels = Math.max(0, world.pendingLevels - 1);
      if (world.pendingLevels > 0) {
        world.choices = upgradesMod.rollChoices(world.player, world.challengeSchool, world);
        world.choiceLockUntil = performance.now() + 300;
      } else {
        world.choices = [];
        world.state = 'playing';
        world.player.invulnerable = Math.max(world.player.invulnerable, 0.5);
      }
    }
  }
}

function handleKeys() {
  if (world.state === 'settings' && input.tapped('Escape', 'KeyP')) { handleAction('settings-close'); return; }
  if (world.state === 'codex' && input.tapped('Escape', 'KeyP')) { handleAction('codex-close'); return; }
  if (world.showHelp) {
    if (input.tapped('Escape', 'Enter', 'Space')) world.showHelp = false;
    return;
  }
  if (input.tapped('KeyM')) handleAction('sound');
  if (world.state === 'title') {
    if (input.tapped('Digit1')) handleAction('form-pulse');
    if (input.tapped('Digit2')) handleAction('form-prism');
    if (input.tapped('Digit3')) handleAction('form-ring');
    if (input.tapped('Enter', 'Space')) handleAction('start');
  } else if (world.state === 'playing') {
    if (input.tapped('KeyP', 'Escape')) world.state = 'paused';
    if (input.tapped('KeyQ')) world.releaseOverload();
  } else if (world.state === 'paused') {
    if (input.tapped('KeyP', 'Escape')) world.state = 'playing';
  } else if (world.state === 'levelup') {
    if (input.tapped('Digit1')) handleAction('choice-0');
    if (input.tapped('Digit2')) handleAction('choice-1');
    if (input.tapped('Digit3')) handleAction('choice-2');
    if (input.tapped('KeyQ')) handleAction('lock-0');
    if (input.tapped('KeyW')) handleAction('lock-1');
    if (input.tapped('KeyE')) handleAction('lock-2');
    if (input.tapped('KeyR')) handleAction('reroll');
  } else if (world.state === 'win') {
    // Space is gamepad A, Digit3 is gamepad B: a pad-only player can
    // reach Endless and Play Again without touching mouse or keyboard.
    if (world.mode !== 'practice' && input.tapped('Space', 'KeyE')) handleAction('endless');
    else if (input.tapped('Enter', 'KeyR', 'Digit3')) handleAction('restart');
  } else if (world.state === 'over') {
    if (input.tapped('Enter', 'KeyR', 'Space')) handleAction('restart');
  }
}

function handleClicks() {
  for (const click of input.takeClicks()) {
    sound.ensure();
    // Check lock- buttons first so clicking a card's lock toggle never triggers the card pick underneath.
    const hit = world.buttons.find((b) =>
      b.action?.startsWith('lock-')
      && click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h
    ) || world.buttons.find((b) =>
      click.x >= b.x && click.x <= b.x + b.w && click.y >= b.y && click.y <= b.y + b.h
    );
    if (hit) handleAction(hit.action);
  }
}

let lastWave = 0;
function update(dt) {
  input.pollGamepad();
  input.playing = world.state === 'playing';
  world.mouseX = input.mouseX;
  world.mouseY = input.mouseY;
  handleClicks();
  handleKeys();

  if (world.state === 'title' || world.state === 'codex') {
    world.time += dt;
    updateAmbient(world, dt);
    updateTitleEnemies(world, dt);
    world.particles.update(dt);
  } else if (world.state === 'playing') {
    updateWorld(world, input, dt);
    updateCamera(world, dt);
    if (world.wave !== lastWave) {
      lastWave = world.wave;
      ensureAssetsForWave(world.wave);
      announce(`Wave ${world.wave}. Score ${world.score}.`);
    }
    if (world.state === 'playing' && world.pendingLevels > 0) {
      world.state = 'levelup';
      world.lockedChoice = null;
      world.choiceLockUntil = performance.now() + 300;
      requestLevelUpChoices();
      sound.levelUp();
      announce(`Level ${world.player.level}. Choose an upgrade.`);
    }
    if (world.state === 'over') announce(`Game over. Score ${world.score}.`);
    if (world.state === 'win') announce(`Victory. Score ${world.score}.`);
  } else if (world.state === 'over' || world.state === 'win') {
    world.time += dt;
    updateAmbient(world, dt);
    world.particles.update(dt);
  }
  input.endFrame();
}

let bootMarked = false;
function draw() {
  if (!bootMarked) { bootMarked = true; window.__voidbloomBoot = 'ok'; document.getElementById('loading')?.remove(); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Letterbox bars only: the clipped view region is fully covered by the
  // opaque backdrop every frame, so filling the whole window first was a
  // full-screen overdraw pass (the priciest kind on fill-bound machines).
  // At an exact 16:9 window there are no bars and nothing is filled.
  const winW = canvas.width / dpr, winH = canvas.height / dpr;
  if (viewOffX > 0.5 || viewOffY > 0.5) {
    ctx.fillStyle = '#05030f';
    if (viewOffY > 0.5) {
      ctx.fillRect(0, 0, winW, viewOffY);
      ctx.fillRect(0, winH - viewOffY, winW, viewOffY);
    }
    if (viewOffX > 0.5) {
      ctx.fillRect(0, 0, viewOffX, winH);
      ctx.fillRect(winW - viewOffX, 0, viewOffX, winH);
    }
  }
  ctx.setTransform(dpr * viewScale, 0, 0, dpr * viewScale, dpr * viewOffX, dpr * viewOffY);
  const needsLetterboxClip = viewOffX > 0.5 || viewOffY > 0.5;
  if (needsLetterboxClip) {
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, VIEW.width, VIEW.height); ctx.clip();
  }
  world.buttons = [];
  drawWorld(ctx, world);
  world.touchUsed = Boolean(input.touchUsed);
  const uiCtx = hudLayerEnabled ? hudCtx : ctx;
  if (hudLayerEnabled) {
    hudCtx.setTransform(hudDpr, 0, 0, hudDpr, 0, 0);
    hudCtx.clearRect(0, 0, hudCanvas.width / hudDpr, hudCanvas.height / hudDpr);
    hudCtx.setTransform(hudDpr * viewScale, 0, 0, hudDpr * viewScale, hudDpr * viewOffX, hudDpr * viewOffY);
    if (needsLetterboxClip) {
      hudCtx.save();
      hudCtx.beginPath(); hudCtx.rect(0, 0, VIEW.width, VIEW.height); hudCtx.clip();
    }
  }
  if (world.state === 'playing' || world.state === 'levelup' || world.state === 'paused') drawHud(uiCtx, world);
  if (world.state === 'playing') input.drawSticks(uiCtx);
  if (world.state === 'title') drawTitle(uiCtx, world);
  else if (world.state === 'codex') drawCodex(uiCtx, world);
  else if (world.state === 'paused') drawPause(uiCtx, world);
  else if (world.state === 'levelup') drawLevelUp(uiCtx, world);
  else if (world.state === 'over') drawGameOver(uiCtx, world);
  else if (world.state === 'win') drawVictory(uiCtx, world);
  else if (world.state === 'settings') drawSettings(uiCtx, world);
  drawFpsOverlay(uiCtx);
  if (hudLayerEnabled && needsLetterboxClip) hudCtx.restore();
  if (needsLetterboxClip) ctx.restore();
}

fitCanvas();
window.addEventListener('resize', fitCanvas);
bindFullscreenSync(document, (active) => {
  world.isFullscreen = active;
  fitCanvas();
});

// Fullscreen requests require a live user gesture on mobile/tablet browsers,
// so handle hits on the fullscreen HUD button directly inside pointer/touch events.
let lastFullscreenGestureAt = -Infinity;
function tryFullscreenGesture(clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const x = (clientX - rect.left - viewOffX) / viewScale;
  const y = (clientY - rect.top - viewOffY) / viewScale;
  for (const button of world.buttons) {
    if (button.action === 'fullscreen'
      && x >= button.x && x <= button.x + button.w
      && y >= button.y && y <= button.y + button.h) {
      lastFullscreenGestureAt = performance.now();
      toggleFullscreen(document);
      break;
    }
  }
}
canvas.addEventListener('mousedown', (event) => tryFullscreenGesture(event.clientX, event.clientY));
canvas.addEventListener('touchend', (event) => {
  for (const touch of event.changedTouches) tryFullscreenGesture(touch.clientX, touch.clientY);
});
// Browsers only unlock audio inside a real gesture handler, so create the
// context here instead of waiting for the next animation frame.
for (const type of ['pointerdown', 'touchstart', 'keydown']) {
  window.addEventListener(type, () => sound.ensure(), { passive: true });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (world.state === 'playing') world.state = 'paused';
    sound.suspend();
  }
});
seedAmbient(world);

if (shotName) {
  world.backdropSyncBuild = true;
  ensureAssetsLoading({ immediate: true });
  (async () => {
    const { setupShot } = await preloadGate.ensure('shots');
    setupShot(world, shotName, shotSeed);
    prewarmBackdrop(biomeForWave(Math.max(1, world.wave)), VIEW.width, VIEW.height, { quality: getQuality(), fxOff: world.fxOff });
    prewarmSprites();
    // Shot mode: build rigged atlases synchronously too (title shot has static
    // world.time, so the one-atlas-per-frame title throttle would never let
    // the second atlas build and screenshots would show the fallback crop).
    for (const task of createRiggedPrewarmTasks()) task();
    draw();
    let redraws = 0;
    const timer = setInterval(() => { draw(); if (++redraws > 50) clearInterval(timer); }, 100);
    window.__shotReady = true;
  })();
} else {
  world.player.x = world.width / 2;
  world.player.y = world.height / 2;
  resetTitleScene();
  announce('Voidbloom. Press Enter or click Start Run.');

  const STEP = 1 / 60;
  const qualityMonitor = new QualityMonitor({ initial: getQuality() });
  let accumulator = 0;
  let lastTime = performance.now();
  let prewarmScheduled = false;
  function frame(now) {
    const frameMs = now - lastTime;
    lastTime = now;
    frameRecorder.record(frameMs, now);
    if (!isQualityLocked() && !world.quality) {
      const allowQualityUpgrade = world.state === 'playing' && (world.runTime || 0) >= WARMUP_DURATION_SEC;
      const nextQuality = qualityMonitor.sample(frameMs, { allowUpgrade: allowQualityUpgrade });
      if (nextQuality) setQuality(nextQuality);
    }
    // Adaptive resolution with first-30s warmup, direct-drop on slow frames
    // (including title cold spikes via isolated menuEma), and localStorage
    // persistence of the settled cap (never persisting ?cap/?shot locks).
    capState = stepAdaptiveCap(capState, frameMs, {
      playing: world.state === 'playing',
      menu: world.state === 'title',
      runTime: world.runTime || 0,
      capLocked,
      shotMode: false,
    });
    if (capState.changed) {
      renderCapIdx = capState.capIdx;
      fitCanvas();
      saveSettledCap(RENDER_CAPS[renderCapIdx], { capLocked, shotMode: false });
    }
    world.renderDt = Math.min(0.05, Math.max(0, frameMs / 1000));
    accumulator += Math.min(0.25, frameMs / 1000);
    while (accumulator >= STEP) {
      update(STEP);
      accumulator -= STEP;
    }
    draw();
    if (!prewarmScheduled) {
      prewarmScheduled = true;
      ensureAssetsLoading({ immediate: false });
      // Spread heavy cache prewarming and deferred module preloads across
      // idle slices AFTER first paint (backdrop first, then sprites, rigged
      // atlases, and audio/upgrades/tutorial) so title renders immediately
      // and instant-start never waits on preload completion.
      scheduleIdlePrewarm([
        ...createBackdropPrewarmTasks(biomeForWave(1), VIEW.width, VIEW.height, { quality: getQuality(), fxOff: world.fxOff }),
        () => { preloadGate.ensure('audio').catch(() => {}); },
        () => { preloadGate.ensure('upgrades').catch(() => {}); },
        () => { preloadGate.ensure('tutorial').catch(() => {}); },
        ...createSpritePrewarmTasks(4),
        ...createRiggedPrewarmTasks(),
      ], { maxTasksPerSlice: 2, budgetMs: 5 });
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}
