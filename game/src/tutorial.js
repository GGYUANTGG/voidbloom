// First-run sequential tutorial hints driven by real player actions.
// Persists a seen flag in localStorage once finished or skipped so returning
// players are never nagged.

import { registerTutorial } from './tutorial-lazy.js?v=20270101d';

const TUTORIAL_KEY = 'voidbloom-tutorial-v1';

export const TUTORIAL_FIRE_BY_FORM = {
  pulse: {
    zh: '射击：鼠标瞄准按住左键 或 拖动右侧摇杆（设置可开自动开火/瞄准辅助）',
    en: 'Fire: hold click / drag right stick (auto-fire & aim assist in Settings)',
  },
  prism: {
    zh: '棱镜光束：按住左键 / 右摇杆持续发射穿透激光，移动时伤害降低',
    en: 'Prism Beam: hold click / right stick to sustain piercing laser (moving weakens beam)',
  },
  ring: {
    zh: '环刃种：星环晶刃自动绕身切割敌人，击杀可叠加护盾',
    en: 'Ring Seed: blades orbit automatically to slice enemies; kills build shield',
  },
};

export function tutorialFireStepForForm(form = 'pulse') {
  return TUTORIAL_FIRE_BY_FORM[form] || TUTORIAL_FIRE_BY_FORM.pulse;
}

export const TUTORIAL_STEPS = [
  {
    id: 'move',
    zh: '移动：WASD / 方向键 或 拖动左侧摇杆移动',
    en: 'Move: WASD / Arrows or drag left stick',
  },
  {
    id: 'fire',
    zh: '射击：鼠标瞄准按住左键 或 拖动右侧摇杆（设置可开自动开火/瞄准辅助）',
    en: 'Fire: hold click / drag right stick (auto-fire & aim assist in Settings)',
  },
  {
    id: 'dash',
    zh: '冲刺：按 Shift / 空格，或点右下冲刺按钮',
    en: 'Dash: Shift / Space, or the dash button',
  },
  {
    id: 'resonance',
    zh: '生态共鸣：连杀不同物种集齐图标触发回血减速吸晶，重复物种只少量续时',
    en: 'Resonance: kill varied species to fill the icons — heal, slow, vacuum. Repeats barely extend the timer',
  },
  {
    id: 'levelup',
    zh: '升级：吸收掉落光晶升级，挑选流派或通用强化',
    en: 'Level Up: Gather shards to level up and draft an upgrade',
  },
  {
    id: 'overload',
    zh: '过载绽放：充能满后按 Q 或点绽放按钮清弹爆发',
    en: 'Overload: Fill bloom bar via kills/grazes, then press Q',
  },
  {
    id: 'pollen',
    zh: '花粉回路：每3次共鸣生成3处花粉光柱，7秒内集齐爆发回血，下次升级必出嫁接卡',
    en: 'Pollen Circuit: Every 3rd Resonance spawns 3 pollen pillars — collect all 3 in 7s for AoE blast, heal & a guaranteed Graft card',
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
    killsBaseline: world?.kills ?? 0,
    damageBaseline: world?.stats?.damageDealt ?? 0,
    levelBaseline: world?.player?.level ?? 1,
    completedFlash: 0,
  };
}

/**
 * Wrap hint copy to fit maxWidth, measuring with the caller's font metrics.
 * `measure(text)` returns the rendered width. Words wrap on spaces; a single
 * token wider than the line (long EN word, unspaced zh run) is broken by
 * character. Lines beyond maxLines are dropped and the last kept line is
 * ellipsized to fit, so the result never needs canvas maxWidth squishing.
 */
export function wrapTutorialText(measure, text, maxWidth, maxLines = 3) {
  const limit = Math.max(1, maxWidth);
  const lines = [];
  let line = '';
  const push = () => { if (line) { lines.push(line); line = ''; } };
  for (const word of String(text || '').split(/\s+/).filter(Boolean)) {
    const candidate = line ? `${line} ${word}` : word;
    if (measure(candidate) <= limit) { line = candidate; continue; }
    push();
    if (measure(word) <= limit) { line = word; continue; }
    // Over-wide token: fill lines character by character.
    for (const ch of word) {
      if (line && measure(line + ch) > limit) push();
      line += ch;
    }
  }
  push();
  if (!lines.length) return [''];
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  let last = kept[maxLines - 1];
  while (last && measure(`${last}…`) > limit) last = last.slice(0, -1).trimEnd();
  kept[maxLines - 1] = `${last}…`;
  return kept;
}

export function currentTutorialStep(tutorial, form = 'pulse') {
  if (!tutorial || !tutorial.active) return null;
  const step = TUTORIAL_STEPS[tutorial.stepIndex] || null;
  if (!step) return null;
  if (step.id === 'fire') {
    const copy = tutorialFireStepForForm(form);
    return { id: step.id, zh: copy.zh, en: copy.en };
  }
  return step;
}

function advanceTutorial(tutorial, world, storage = null) {
  tutorial.stepIndex += 1;
  tutorial.completedFlash = 0.55;
  tutorial.shotsBaseline = world?.stats?.shotsFired ?? 0;
  tutorial.killsBaseline = world?.kills ?? 0;
  tutorial.damageBaseline = world?.stats?.damageDealt ?? 0;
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

  const step = currentTutorialStep(tut, world.player?.form);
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
    const form = player?.form || 'pulse';
    const prismFired = form === 'prism' && Boolean(world.firing || world.laser);
    const ringActed = form === 'ring' && (
      (world.kills ?? 0) > (tut.killsBaseline ?? 0)
      || (world.stats?.damageDealt ?? 0) > (tut.damageBaseline ?? 0)
      || Boolean(world.firing)
    );
    if (event === 'fire' || world.justFired || (world.stats?.shotsFired ?? 0) > tut.shotsBaseline || prismFired || ringActed) {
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
  } else if (step.id === 'resonance') {
    if (event === 'resonance' || (world.resonanceBlooms ?? 0) > 0
      || (world.resonanceKinds?.length ?? 0) >= 2) {
      advanceTutorial(tut, world, storage);
    }
  } else if (step.id === 'overload') {
    if (event === 'overload' || world.overloadActive > 0) {
      advanceTutorial(tut, world, storage);
    }
  } else if (step.id === 'pollen') {
    if (event === 'pollen' || (world.pollenCircuitsCompleted ?? 0) > 0 || Boolean(world.graftGuarantee)) {
      advanceTutorial(tut, world, storage);
    }
  }
}

registerTutorial({
  TUTORIAL_STEPS,
  TUTORIAL_FIRE_BY_FORM,
  tutorialFireStepForForm,
  createTutorialState,
  currentTutorialStep,
  wrapTutorialText,
  skipTutorial,
  updateTutorial,
});
