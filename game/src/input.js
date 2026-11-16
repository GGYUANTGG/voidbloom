// Keyboard and mouse state, read by the player and the screen router. Keys
// are stored by code (KeyW, ArrowUp, ...) so layout never matters, and every
// press is also queued once so menus can react to a tap, not a hold.

export class Input {
  constructor(canvas) {
    this.canvas = canvas;
    this.keys = new Set();
    this.pressed = new Set();
    this.mouseX = 0;
    this.mouseY = 0;
    this.mouseDown = false;
    this.clicks = [];

    window.addEventListener('keydown', (event) => {
      if (!event.repeat) this.pressed.add(event.code);
      this.keys.add(event.code);
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) {
        event.preventDefault();
      }
    });
    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouseDown = false;
    });
    canvas.addEventListener('mousemove', (event) => {
      const rect = canvas.getBoundingClientRect();
      this.mouseX = event.clientX - rect.left;
      this.mouseY = event.clientY - rect.top;
    });
    canvas.addEventListener('mousedown', (event) => {
      this.mouseDown = true;
      const rect = canvas.getBoundingClientRect();
      this.clicks.push({ x: event.clientX - rect.left, y: event.clientY - rect.top });
    });
    window.addEventListener('mouseup', () => {
      this.mouseDown = false;
    });
  }

  down(...codes) {
    return codes.some((code) => this.keys.has(code));
  }

  tapped(...codes) {
    return codes.some((code) => this.pressed.has(code));
  }

  moveAxis() {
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
