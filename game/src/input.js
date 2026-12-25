// Keyboard, mouse, touch and gamepad state, read by the player and the screen
// router. Keys are stored by code (KeyW, ArrowUp, ...) so layout never matters,
// and every press is also queued once so menus can react to a tap, not a hold.

import { getSettings } from './settings.js?v=20261225p';

export const GAMEPAD_DEADZONE = 0.18;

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
    this.clicks = [];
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
      this.gamepadFire = false;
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
    });
    canvas.addEventListener('mousedown', (event) => {
      this.mouseDown = true;
      this.clicks.push(toLogical(event.clientX, event.clientY));
    });
    window.addEventListener('mouseup', () => {
      this.mouseDown = false;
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
      return { x: pos.x, y: pos.y, w: 1280 };
    };
    const touchBtnLayout = (rect, s) => {
      const dashX = s.leftHanded ? 66 : 1280 - 66;
      const dashY = 720 - 196;
      const overloadX = dashX;
      const overloadY = 720 - 296;
      return { dashX, dashY, overloadX, overloadY };
    };
    this._touchBtnLayout = touchBtnLayout;

    canvas.addEventListener('touchstart', (event) => {
      event.preventDefault();
      for (const touch of event.changedTouches) {
        const { x, y, w } = touchPos(touch);
        this.touchUsed = true;
        const s = getSettings();
        const rect = canvas.getBoundingClientRect();
        const { dashX, dashY, overloadX, overloadY } = touchBtnLayout(rect, s);
        if (this.playing && Math.hypot(x - overloadX, y - overloadY) < 42) {
          this.pressed.add('KeyQ');
          continue;
        }
        if (this.playing && Math.hypot(x - dashX, y - dashY) < 46) {
          this.pressed.add('Space');
          continue;
        }
        const moveSide = s.leftHanded ? x >= w / 2 : x < w / 2;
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
          const left = (stick === this.touchMove) !== s.leftHanded;
          stick.ox = left ? 105 : 1280 - 105;
          stick.oy = 720 - 105;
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
        const { x, y } = touchPos(touch);
        for (const stick of [this.touchMove, this.touchAim]) {
          if (stick.id === touch.identifier) {
            const quick = performance.now() - stick.t0 < 260;
            const still = Math.hypot(x - stick.sx, y - stick.sy) < 14;
            if (quick && still) this.clicks.push({ x, y });
            stick.id = null; stick.dx = 0; stick.dy = 0;
          }
        }
      }
      if (this.touchAim.id === null) this.mouseDown = false;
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
      const { dashX, dashY, overloadX, overloadY } = this._touchBtnLayout(rect, s);
      ctx.save();
      ctx.beginPath(); ctx.arc(dashX, dashY, 40, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(125, 211, 252, ${s.stickOpacity * 0.7})`; ctx.fill();
      ctx.strokeStyle = 'rgba(186, 230, 253, 0.8)'; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#e0f2fe'; ctx.font = '700 14px system-ui';
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(s.language === 'en' ? 'Dash' : '冲刺', dashX, dashY);
      ctx.beginPath(); ctx.arc(overloadX, overloadY, 36, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(192, 132, 252, ${s.stickOpacity * 0.7})`; ctx.fill();
      ctx.strokeStyle = 'rgba(233, 213, 255, 0.8)'; ctx.stroke();
      ctx.fillStyle = '#faf5ff';
      ctx.fillText(s.language === 'en' ? 'Bloom' : '绽放', overloadX, overloadY);
      if (s.fixedSticks) {
        // Always show faint fixed-stick anchors so players know where to rest thumbs.
        for (const anchorX of [105, 1280 - 105]) {
          ctx.beginPath();
          ctx.arc(anchorX, 720 - 105, s.stickRadius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(167, 139, 250, ${s.stickOpacity * 0.35})`;
          ctx.lineWidth = 1.5;
          ctx.stroke();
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
