export class InputHandler {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.hoverPos = null;
    this.keysDown = new Set();

    this.#bindEvents();
  }

  isKeyDown(key) {
    return this.keysDown.has(key.toLowerCase());
  }

  #getCanvasCoords(event) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    };
  }

  #bindEvents() {
    this.canvas.addEventListener('pointerdown', (e) => {
      const pos = this.#getCanvasCoords(e);
      if (e.button === 2) {
        this.callbacks.onRightClick?.(pos.x, pos.y);
      } else if (e.button === 0) {
        this.callbacks.onPointerDown?.(pos.x, pos.y);
      }
    });

    this.canvas.addEventListener('contextmenu', (e) => {
      e.preventDefault();
    });

    this.canvas.addEventListener('pointermove', (e) => {
      const pos = this.#getCanvasCoords(e);
      this.hoverPos = pos;
      this.callbacks.onPointerMove?.(pos.x, pos.y);
    });

    this.canvas.addEventListener('pointerleave', () => {
      this.hoverPos = null;
    });

    window.addEventListener('keydown', (e) => {
      this.keysDown.add(e.key.toLowerCase());
      this.callbacks.onKeyDown?.(e.key, e);
    });

    window.addEventListener('keyup', (e) => {
      this.keysDown.delete(e.key.toLowerCase());
    });

    window.addEventListener('blur', () => {
      this.keysDown.clear();
    });
  }
}
