// First-run sequential tutorial hints driven by real player actions.
// Persists a seen flag in localStorage once finished or skipped so returning
// players are never nagged.

const TUTORIAL_KEY = 'voidbloom-tutorial-v1';

export const TUTORIAL_STEPS = [
  {
    id: 'move',
    zh: '移动：WASD / 方向键 或 拖动左侧摇杆移动',
    en: 'Move: WASD / Arrows or drag left stick',
  },
  {
    id: 'fire',
    zh: '射击：鼠标瞄准按住左键 或 拖动右侧摇杆开火',
    en: 'Fire: Aim with mouse & hold click, or drag right stick',
  },
  {
    id: 'dash',
    zh: '冲刺：按 Shift / 空格 或 双击左屏无敌冲刺',
    en: 'Dash: Press Shift / Space or double-tap left to dash',
  },
  {
    id: 'levelup',
    zh: '升级：吸收掉落光晶升级，挑选流派或通用强化',
    en: 'Level Up: Gather shards to level up and draft an upgrade',
  },
  {
    id: 'overload',
    zh: '过载绽放：击杀/擦弹充能满 100% 后按 Q 清弹爆发',
    en: 'Overload: Fill bloom bar via kills/grazes, then press Q',
  },
];

export function isTutorialSeen(storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    return store?.getItem(TUTORIAL_KEY) === '1';
  } catch {
    return false;
  }
}

export function markTutorialSeen(storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(TUTORIAL_KEY, '1');
  } catch { /* storage blocked: still dismissed for this session */ }
}

export function createTutorialState(world, storage = null) {
  if (isTutorialSeen(storage)) return null;
  return {
    active: true,
    stepIndex: 0,
    movedDist: 0,
    lastX: world?.player?.x ?? 0,
    lastY: world?.player?.y ?? 0,
    shotsBaseline: world?.stats?.shotsFired ?? 0,
    levelBaseline: world?.player?.level ?? 1,
    completedFlash: 0,
  };
}

export function currentTutorialStep(tutorial) {
  if (!tutorial || !tutorial.active) return null;
  return TUTORIAL_STEPS[tutorial.stepIndex] || null;
}

function advanceTutorial(tutorial, world, storage = null) {
  tutorial.stepIndex += 1;
  tutorial.completedFlash = 0.55;
  tutorial.shotsBaseline = world?.stats?.shotsFired ?? 0;
  tutorial.levelBaseline = world?.player?.level ?? 1;
  if (tutorial.stepIndex >= TUTORIAL_STEPS.length) {
    tutorial.active = false;
    markTutorialSeen(storage);
  }
}

export function skipTutorial(tutorial, storage = null) {
  if (tutorial) tutorial.active = false;
  markTutorialSeen(storage);
}

/** Called from updateWorld / action hooks to advance steps on real player actions. */
export function updateTutorial(world, dt, event = null, storage = null) {
  const tut = world?.tutorial;
  if (!tut || !tut.active) return;
  if (tut.completedFlash > 0) tut.completedFlash = Math.max(0, tut.completedFlash - dt);

  const step = currentTutorialStep(tut);
  if (!step) {
    tut.active = false;
    markTutorialSeen(storage);
    return;
  }

  const player = world.player;
  if (step.id === 'move') {
    const dx = player.x - tut.lastX;
    const dy = player.y - tut.lastY;
    tut.lastX = player.x;
    tut.lastY = player.y;
    tut.movedDist += Math.hypot(dx, dy);
    if (tut.movedDist >= 48) advanceTutorial(tut, world, storage);
  } else if (step.id === 'fire') {
    if (event === 'fire' || world.justFired || (world.stats?.shotsFired ?? 0) > tut.shotsBaseline) {
      advanceTutorial(tut, world, storage);
    }
  } else if (step.id === 'dash') {
    if (event === 'dash' || player.dashTime > 0) {
      advanceTutorial(tut, world, storage);
    }
  } else if (step.id === 'levelup') {
    if (event === 'levelup' || player.level > tut.levelBaseline) {
      advanceTutorial(tut, world, storage);
    }
  } else if (step.id === 'overload') {
    if (event === 'overload' || world.overloadActive > 0) {
      advanceTutorial(tut, world, storage);
    }
  }
}
