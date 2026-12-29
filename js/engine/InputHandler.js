export class InputHandler {
  constructor(canvas, callbacks = {}) {
    this.canvas = canvas;
    this.callbacks = callbacks;
    this.hoverPos = null;

    this.#bindEvents();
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
      this.callbacks.onPointerDown?.(pos.x, pos.y);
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
      this.callbacks.onKeyDown?.(e.key, e);
    });
  }
}
