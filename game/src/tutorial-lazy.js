// Lazy bridge for tutorial.js so tutorial logic is excluded from the initial
// static module graph of main.js/world.js/hud.js. When tutorial.js loads
// (either via idle preload in main.js or direct import in unit tests), it
// registers itself here and all calls forward identically.

let mod = null;
let pendingSkip = false;

export function registerTutorial(tutorialModule) {
  mod = tutorialModule || null;
  if (mod && pendingSkip) {
    pendingSkip = false;
    mod.skipTutorial?.(null);
  }
}

export function isTutorialLoaded() {
  return Boolean(mod);
}

export function tutorialStepCount() {
  return mod?.TUTORIAL_STEPS?.length || 0;
}

export function createTutorialState(world, storage = null) {
  if (!mod?.createTutorialState) return null;
  return mod.createTutorialState(world, storage);
}

export function currentTutorialStep(tutorial, form = 'pulse') {
  if (!mod?.currentTutorialStep) return null;
  return mod.currentTutorialStep(tutorial, form);
}

export function tutorialFireStepForForm(form = 'pulse') {
  if (!mod?.tutorialFireStepForForm) return null;
  return mod.tutorialFireStepForForm(form);
}

export function wrapTutorialText(measure, text, maxWidth, maxLines = 3) {
  if (!mod?.wrapTutorialText) return [''];
  return mod.wrapTutorialText(measure, text, maxWidth, maxLines);
}

export function skipTutorial(tutorial, storage = null) {
  if (tutorial) tutorial.active = false;
  if (mod?.skipTutorial) {
    mod.skipTutorial(tutorial, storage);
    return;
  }
  pendingSkip = true;
}

export function updateTutorial(world, dt, event = null, storage = null) {
  if (!mod?.updateTutorial) return;
  mod.updateTutorial(world, dt, event, storage);
}
