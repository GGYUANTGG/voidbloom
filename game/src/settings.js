// Player settings, persisted in localStorage with versioned migration.
// Defaults preserve the original feel; every option is applied live.

const KEY = 'voidbloom-settings';
export const SETTINGS_VERSION = 1;

export const DEFAULT_SETTINGS = {
  version: SETTINGS_VERSION,
  stickRadius: 60,      // virtual stick travel radius, px (40..90)
  stickOpacity: 0.45,   // 0.15..0.9
  stickSensitivity: 1,  // move magnitude multiplier 0.6..1.6
  leftHanded: false,    // swap move/aim stick halves
  fixedSticks: false,   // sticks anchored at bottom corners instead of floating
  shake: 1,             // screen shake intensity 0..1.5
  flash: 1,             // hit flash intensity 0..1.5
  particles: 1,         // particle budget multiplier 0.3..1.5
  vibration: true,
  autoFire: false,      // pulse weapon fires continuously toward aim/last direction
  aimAssist: false,     // slight cone snap toward nearest enemy while aiming
  musicVolume: 0.7,
  sfxVolume: 0.9,
  language: 'zh',
  greyBg: false,
  fxOff: false,
};

let current = { ...DEFAULT_SETTINGS };

function clampSettings(s) {
  const num = (v, lo, hi, d) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
  return {
    version: SETTINGS_VERSION,
    stickRadius: num(s.stickRadius, 40, 90, 60),
    stickOpacity: num(s.stickOpacity, 0.15, 0.9, 0.45),
    stickSensitivity: num(s.stickSensitivity, 0.6, 1.6, 1),
    leftHanded: Boolean(s.leftHanded),
    fixedSticks: Boolean(s.fixedSticks),
    shake: num(s.shake, 0, 1.5, 1),
    flash: num(s.flash, 0, 1.5, 1),
    particles: num(s.particles, 0.3, 1.5, 1),
    vibration: s.vibration !== false,
    autoFire: Boolean(s.autoFire),
    aimAssist: Boolean(s.aimAssist),
    musicVolume: num(s.musicVolume, 0, 1, 0.7),
    sfxVolume: num(s.sfxVolume, 0, 1, 0.9),
    language: s.language === 'en' ? 'en' : 'zh',
    greyBg: Boolean(s.greyBg),
    fxOff: Boolean(s.fxOff),
  };
}

export function loadSettings(storage = null) {
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    const raw = store?.getItem(KEY);
    if (raw) current = clampSettings({ ...DEFAULT_SETTINGS, ...JSON.parse(raw) });
  } catch { current = { ...DEFAULT_SETTINGS }; }
  return current;
}

export function getSettings() { return current; }

export function updateSettings(patch, storage = null) {
  current = clampSettings({ ...current, ...patch });
  try {
    const store = storage || (typeof localStorage !== 'undefined' ? localStorage : null);
    store?.setItem(KEY, JSON.stringify(current));
  } catch { /* storage unavailable: settings still apply for the session */ }
  return current;
}

export function vibrate(pattern) {
  if (!current.vibration) return;
  try { navigator?.vibrate?.(pattern); } catch { /* unsupported */ }
}
