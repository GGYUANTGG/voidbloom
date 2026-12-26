// Keyboard, mouse, touch and gamepad state, read by the player and the screen
// router. Keys are stored by code (KeyW, ArrowUp, ...) so layout never matters,
// and every press is also queued once so menus can react to a tap, not a hold.

import { getSettings } from './settings.js?v=20261226m';

export const GAMEPAD_DEADZONE = 0.18;

const LOGICAL_W = 1280;
const LOGICAL_H = 720;

/**
 * Compute non-overlapping logical-space coordinates for fixed twin sticks
 * and touch action buttons (Dash, Bloom/Overload) across all stickRadius
 * settings (45..90) and both handedness modes.
 */
export function computeTouchLayout(settings = {}) {
  const stickR = Math.max(40, Math.min(100, Number(settings.stickRadius) || 60));
  const leftHanded = Boolean(settings.leftHanded);
  const anchorInsetX = Math.max(114, stickR + 30);
  const anchorInsetY = Math.max(118, stickR + 30);

  const leftStick = { x: anchorInsetX, y: LOGICAL_H - anchorInsetY, r: stickR };
  const rightStick = { x: LOGICAL_W - anchorInsetX, y: LOGICAL_H - anchorInsetY, r: stickR };
  const aimAnchor = leftHanded ? leftStick : rightStick;
  const moveAnchor = leftHanded ? rightStick : leftStick;
  const dir = leftHanded ? -1 : 1; // +1 when aim stick is on the right

  const dashR = 38;
  const dashHitR = 44;
  const overloadR = 34;
  const overloadHitR = 40;

  const clampX = (v) => Math.max(56, Math.min(LOGICAL_W - 56, v));
  const clampY = (v) => Math.max(132, Math.min(LOGICAL_H - 80, v));

  // Place Dash inward along the natural thumb arc, clear of stick rim + weapon slots.
  const dashX = clampX(aimAnchor.x - dir * (stickR + dashHitR + 34));
  const dashY = clampY(aimAnchor.y - 24);

  // Place Bloom (Overload) cleanly above the aim stick, clear of stick rim + HUD top-right buttons.
  const overloadX = clampX(aimAnchor.x + dir * 24);
  const overloadY = clampY(aimAnchor.y - (stickR + overloadHitR + 36));

  return {
    leftStick,
    rightStick,
    aimAnchor,
    moveAnchor,
    dashX,
    dashY,
    dashR,
    dashHitR,
    overloadX,
    overloadY,
    overloadR,
    overloadHitR,
  };
}

function traceOctagon(ctx, cx, cy, r) {
  const cut = r * 0.42;
  ctx.beginPath();
  ctx.moveTo(cx - cut, cy - r);
  ctx.lineTo(cx + cut, cy - r);
  ctx.lineTo(cx + r, cy - cut);
  ctx.lineTo(cx + r, cy + cut);
  ctx.lineTo(cx + cut, cy + r);
  ctx.lineTo(cx - cut, cy + r);
  ctx.lineTo(cx - r, cy + cut);
  ctx.lineTo(cx - r, cy - cut);
  ctx.closePath();
}

/** Read standard-mapped gamepad state with radial deadzone applied. */
export function readGamepadState(pad, deadzone = GAMEPAD_DEADZONE) {
  if (!pad || pad.connected === false) {
    return { move: null, aim: null, fire: false, dash: false, pause: false, choices: [false, false, false] };
  }
  const axes = pad.axes || [];
  const buttons = pad.buttons || [];

  const lx = axes[0] ?? 0;
  const ly = axes[1] ?? 0;
  const lMag = Math.hypot(lx, ly);
  let move = null;
  if (lMag > deadzone) {
    const clamped = Math.min(1, lMag);
    const scaled = (clamped - deadzone) / (1 - deadzone);
    move = { x: (lx / lMag) * scaled, y: (ly / lMag) * scaled, active: true };
  }

  const rx = axes[2] ?? 0;
  const ry = axes[3] ?? 0;
  const rMag = Math.hypot(rx, ry);
  let aim = null;
  if (rMag > deadzone) {
    aim = { x: rx / rMag, y: ry / rMag };
  }

  const rtBtn = buttons[7];
  const rt = Boolean(rtBtn && (rtBtn.pressed || rtBtn.value > 0.25));
  const dash = Boolean(buttons[0]?.pressed);
  const overload = Boolean(buttons[4]?.pressed);
  const pause = Boolean(buttons[9]?.pressed);
  // X / Y / B pick the three level-up cards, left to right.
  const choices = [Boolean(buttons[2]?.pressed), Boolean(buttons[3]?.pressed), Boolean(buttons[1]?.pressed)];

  return { move, aim, fire: rMag > 0.4 || rt, dash, pause, choices, overload };
}

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.viewScale = 1; this.viewOffX = 0; this.viewOffY = 0;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseDown = false;
    this.pointerDown = false;
    this.mouseAimActive = false; // true once a real mouse has aimed (touch-only keeps last aim)
    this.clicks = [];
    this.activeTouchButtons = new Map();
    this.gamepadMove = null;
    this.gamepadAim = null;
    this.gamepadFire = false;
    this.prevPadButtons = { dash: false, pause: false, choices: [false, false, false] };

    window.addEventListener('keydown', (event) => {
      if (!event.repeat) this.pressed.add(event.code);
      this.keys.add(event.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
        event.preventDefault();
      }
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    const resetAll = () => {
      this.keys.clear();
      this.mouseDown = false;
      this.pointerDown = false;
      this.gamepadFire = false;
      this.activeTouchButtons.clear();
      for (const stick of [this.touchMove, this.touchAim]) {
        if (stick) { stick.id = null; stick.dx = 0; stick.dy = 0; }
      }
    };
    window.addEventListener('blur', resetAll);
    document.addEventListener('visibilitychange', () => { if (document.hidden) resetAll(); });
    const toLogical = (clientX, clientY) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: (clientX - rect.left - this.viewOffX) / this.viewScale,
        y: (clientY - rect.top - this.viewOffY) / this.viewScale,
      };
    };
    this._toLogical = toLogical;
    canvas.addEventListener('mousemove', (event) => {
      const pos = toLogical(event.clientX, event.clientY);
      this.mouseX = pos.x; this.mouseY = pos.y;
      this.mouseAimActive = true;
    });
    canvas.addEventListener('mousedown', (event) => {
      const pos = toLogical(event.clientX, event.clientY);
      this.mouseX = pos.x; this.mouseY = pos.y;
      this.mouseAimActive = true;
      this.mouseDown = true;
      this.pointerDown = true;
      this.clicks.push(pos);
    });
    window.addEventListener('mouseup', () => {
      this.mouseDown = false;
      this.pointerDown = false;
    });

    // Touch: twin virtual sticks. The left half of the screen is the move
    // stick, the right half the aim stick (deflect it to aim and fire). A
    // short tap anywhere becomes a click, so menus and upgrade cards work
    // unchanged, and a double-tap on the left half dashes.
    this.touchMove = { id: null, ox: 0, oy: 0, dx: 0, dy: 0, t0: 0, sx: 0, sy: 0 };
    this.touchAim = { id: null, ox: 0, oy: 0, dx: 0, dy: 0, t0: 0, sx: 0, sy: 0 };
    this.lastLeftTap = 0;
    const touchPos = (touch) => {
      const pos = this._toLogical(touch.clientX, touch.clientY);
      return { x: pos.x, y: pos.y, w: LOGICAL_W };
    };
    const touchBtnLayout = (_rect, s) => computeTouchLayout(s);
    this._touchBtnLayout = touchBtnLayout;

    canvas.addEventListener('touchstart', (event) => {
      event.preventDefault();
      const s = getSettings();
      const rect = canvas.getBoundingClientRect();
      const layout = touchBtnLayout(rect, s);
      for (const touch of event.changedTouches) {
        const { x, y, w } = touchPos(touch);
        this.touchUsed = true;

        // Non-playing states (menus, upgrade draft, settings): track pointer for
        // touch press/focus feedback and synthesize taps cleanly on release.
        if (!this.playing) {
          this.mouseX = x;
          this.mouseY = y;
          this.pointerDown = true;
        }

        // Priority 1: dedicated gameplay action buttons (disjoint from fixed sticks).
        if (this.playing) {
          const dOverload = Math.hypot(x - layout.overloadX, y - layout.overloadY);
          const dDash = Math.hypot(x - layout.dashX, y - layout.dashY);
          if (dOverload <= layout.overloadHitR && dOverload <= dDash) {
            this.activeTouchButtons.set(touch.identifier, 'overload');
            this.pressed.add('KeyQ');
            continue;
          }
          if (dDash <= layout.dashHitR) {
            this.activeTouchButtons.set(touch.identifier, 'dash');
            this.pressed.add('Space');
            continue;
          }
        }

        // Priority 2: fixed-stick anchor hit-test takes precedence inside anchor zone,
        // otherwise route by screen half.
        let moveSide = s.leftHanded ? x >= w / 2 : x < w / 2;
        if (s.fixedSticks && this.playing) {
          const dMove = Math.hypot(x - layout.moveAnchor.x, y - layout.moveAnchor.y);
          const dAim = Math.hypot(x - layout.aimAnchor.x, y - layout.aimAnchor.y);
          const captureR = layout.moveAnchor.r + 24;
          if (dMove <= captureR && dMove <= dAim) moveSide = true;
          else if (dAim <= captureR) moveSide = false;
        }

        const stick = moveSide
          ? (this.touchMove.id === null ? this.touchMove : null)
          : (this.touchAim.id === null ? this.touchAim : null);
        if (stick === null) continue;
        if (stick === this.touchMove && this.playing) {
          const now = performance.now();
          if (now - this.lastLeftTap < 320) this.pressed.add('Space');
          this.lastLeftTap = now;
        }
        stick.id = touch.identifier;
        if (s.fixedSticks) {
          const anchor = stick === this.touchMove ? layout.moveAnchor : layout.aimAnchor;
          stick.ox = anchor.x;
          stick.oy = anchor.y;
          // Relative capture: deflection starts at zero and follows the
          // drag from the touch point, so grabbing a fixed stick never
          // jumps the character.
          stick.gx = x; stick.gy = y;
          stick.dx = 0; stick.dy = 0;
        } else {
          stick.ox = x; stick.oy = y; stick.gx = x; stick.gy = y; stick.dx = 0; stick.dy = 0;
        }
        stick.t0 = performance.now(); stick.sx = x; stick.sy = y;
      }
    }, { passive: false });
    canvas.addEventListener('touchmove', (event) => {
      event.preventDefault();
      for (const touch of event.changedTouches) {
        const { x, y } = touchPos(touch);
        if (!this.playing) {
          this.mouseX = x;
          this.mouseY = y;
        }
        if (this.activeTouchButtons.has(touch.identifier)) continue;
        for (const stick of [this.touchMove, this.touchAim]) {
          if (stick.id === touch.identifier) {
            stick.dx = x - (stick.gx ?? stick.ox);
            stick.dy = y - (stick.gy ?? stick.oy);
          }
        }
      }
      const aim = this.touchAimVector();
      if (this.touchAim.id !== null) this.mouseDown = aim !== null;
    }, { passive: false });
    const releaseTouch = (event) => {
      event.preventDefault();
      for (const touch of event.changedTouches) {
        if (this.activeTouchButtons.has(touch.identifier)) {
          this.activeTouchButtons.delete(touch.identifier);
          continue;
        }
        const { x, y } = touchPos(touch);
        for (const stick of [this.touchMove, this.touchAim]) {
          if (stick.id === touch.identifier) {
            const quick = performance.now() - stick.t0 < 280;
            const still = Math.hypot(x - stick.sx, y - stick.sy) < 18;
            if (quick && still) this.clicks.push({ x, y });
            stick.id = null; stick.dx = 0; stick.dy = 0;
          }
        }
      }
      if (this.touchAim.id === null) this.mouseDown = false;
      if (event.touches.length === 0) this.pointerDown = false;
    };
    canvas.addEventListener('touchend', releaseTouch, { passive: false });
    canvas.addEventListener('touchcancel', releaseTouch, { passive: false });
  }

  setViewTransform(scale, offX, offY) {
    this.viewScale = scale || 1; this.viewOffX = offX || 0; this.viewOffY = offY || 0;
  }

  /** Poll the first connected gamepad (standard mapping) once per simulation step. */
  pollGamepad(pads = null) {
    let list = pads;
    if (!list) {
      if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return;
      try {
        list = navigator.getGamepads();
      } catch {
        return;
      }
    }
    let pad = null;
    if (list) {
      for (const candidate of list) {
        if (candidate && candidate.connected !== false) { pad = candidate; break; }
      }
    }
    const state = readGamepadState(pad);
    this.gamepadMove = state.move;
    this.gamepadAim = state.aim;
    this.gamepadFire = state.fire;
    if (state.dash && !this.prevPadButtons.dash) this.pressed.add('Space');
    if (state.overload && !this.prevPadButtons.overload) this.pressed.add('KeyQ');
    this.prevPadButtons.overload = state.overload;
    if (state.pause && !this.prevPadButtons.pause) this.pressed.add('KeyP');
    state.choices.forEach((down, i) => {
      if (down && !this.prevPadButtons.choices[i]) this.pressed.add(`Digit${i + 1}`);
    });
    this.prevPadButtons.dash = state.dash;
    this.prevPadButtons.pause = state.pause;
    this.prevPadButtons.choices = state.choices;
  }

  /** Whether the player is firing via mouse, touch aim stick, or gamepad. */
  isFiring() {
    return this.mouseDown || this.gamepadFire;
  }

  /** The aim stick's direction while it is pushed past its deadzone, else null. */
  touchAimVector() {
    const stick = this.touchAim;
    if (stick.id === null) return null;
    const length = Math.hypot(stick.dx, stick.dy);
    if (length < 14) return null;
    return { x: stick.dx / length, y: stick.dy / length };
  }

  /** Unified aim vector (touch > gamepad), or null to fall back to mouse aim. */
  aimVector() {
    return this.touchAimVector() || this.gamepadAim;
  }

  /** Draw the two virtual sticks while a touch holds them (screen space). */
  drawSticks(ctx) {
    const s = getSettings();
    const rect = this.canvas.getBoundingClientRect();
    if (this.touchUsed) {
      const layout = this._touchBtnLayout(rect, s);
      const { dashX, dashY, dashR, overloadX, overloadY, overloadR, leftStick, rightStick } = layout;
      let dashHeld = false;
      let overloadHeld = false;
      for (const kind of this.activeTouchButtons.values()) {
        if (kind === 'dash') dashHeld = true;
        if (kind === 'overload') overloadHeld = true;
      }
      ctx.save();

      // Chamfered crystal Dash button
      const dr = dashHeld ? dashR * 0.93 : dashR;
      traceOctagon(ctx, dashX, dashY, dr);
      ctx.fillStyle = dashHeld
        ? `rgba(125, 211, 252, ${Math.min(0.95, s.stickOpacity * 0.95)})`
        : `rgba(14, 34, 58, ${Math.min(0.88, s.stickOpacity * 0.85)})`;
      ctx.fill();
      ctx.strokeStyle = dashHeld ? '#ffffff' : 'rgba(125, 211, 252, 0.88)';
      ctx.lineWidth = dashHeld ? 2.6 : 1.8;
      ctx.stroke();
      traceOctagon(ctx, dashX, dashY, dr - 5);
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.32)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = dashHeld ? '#071525' : '#e0f2fe';
      ctx.font = '800 13px system-ui, sans-serif';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.language === 'en' ? 'DASH' : '冲刺', dashX, dashY);

      // Chamfered crystal Bloom (Overload) button
      const or = overloadHeld ? overloadR * 0.93 : overloadR;
      traceOctagon(ctx, overloadX, overloadY, or);
      ctx.fillStyle = overloadHeld
        ? `rgba(216, 180, 254, ${Math.min(0.95, s.stickOpacity * 0.95)})`
        : `rgba(34, 16, 58, ${Math.min(0.88, s.stickOpacity * 0.85)})`;
      ctx.fill();
      ctx.strokeStyle = overloadHeld ? '#fef08a' : 'rgba(216, 180, 254, 0.88)';
      ctx.lineWidth = overloadHeld ? 2.6 : 1.8;
      ctx.stroke();
      traceOctagon(ctx, overloadX, overloadY, or - 5);
      ctx.strokeStyle = 'rgba(233, 213, 255, 0.32)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = overloadHeld ? '#140826' : '#faf5ff';
      ctx.font = '800 12.5px system-ui, sans-serif';
      ctx.fillText(s.language === 'en' ? 'BLOOM' : '绽放', overloadX, overloadY);

      if (s.fixedSticks) {
        // Always show faint fixed-stick anchors at exact layout positions so players know where to rest thumbs.
        for (const anchor of [leftStick, rightStick]) {
          ctx.beginPath();
          ctx.arc(anchor.x, anchor.y, anchor.r, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(167, 139, 250, ${s.stickOpacity * 0.38})`;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(anchor.x, anchor.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(196, 181, 253, ${s.stickOpacity * 0.3})`;
          ctx.fill();
        }
      }
      ctx.restore();
    }
    for (const stick of [this.touchMove, this.touchAim]) {
      if (stick.id === null) continue;
      const length = Math.hypot(stick.dx, stick.dy);
      const scale = length > s.stickRadius ? s.stickRadius / length : 1;
      ctx.save();
      ctx.beginPath();
      ctx.arc(stick.ox, stick.oy, s.stickRadius, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(167, 139, 250, ${s.stickOpacity})`;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(stick.ox + stick.dx * scale, stick.oy + stick.dy * scale, 26, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(167, 139, 250, ${s.stickOpacity})`;
      ctx.fill();
      ctx.restore();
    }
  }

  down(...codes) {
    return codes.some((code) => this.keys.has(code));
  }

  tapped(...codes) {
    return codes.some((code) => this.pressed.has(code));
  }

  moveAxis() {
    const stick = this.touchMove;
    if (stick.id !== null) {
      const length = Math.hypot(stick.dx, stick.dy);
      if (length > 8) {
        const st = getSettings();
        const magnitude = Math.min(1, (length / st.stickRadius) * st.stickSensitivity);
        return { x: (stick.dx / length) * magnitude, y: (stick.dy / length) * magnitude, active: true };
      }
      return { x: 0, y: 0, active: false };
    }
    if (this.gamepadMove) {
      return { x: this.gamepadMove.x, y: this.gamepadMove.y, active: true };
    }
    const x = (this.down('KeyD', 'ArrowRight') ? 1 : 0) - (this.down('KeyA', 'ArrowLeft') ? 1 : 0);
    const y = (this.down('KeyS', 'ArrowDown') ? 1 : 0) - (this.down('KeyW', 'ArrowUp') ? 1 : 0);
    const length = Math.hypot(x, y) || 1;
    return { x: x / length, y: y / length, active: x !== 0 || y !== 0 };
  }

  takeClicks() {
    const clicks = this.clicks;
    this.clicks = [];
    return clicks;
  }

  endFrame() {
    this.pressed.clear();
  }
}
