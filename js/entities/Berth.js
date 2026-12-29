import { Crane } from './Crane.js';

export class Berth {
  constructor({ id, label, nx, ny, angle = 0, craneSpeed = 1.0 }) {
    this.id = id;
    this.label = label;
    this.nx = nx;
    this.ny = ny;
    this.angle = angle;
    this.craneSpeed = craneSpeed;

    this.x = 0;
    this.y = 0;
    this.width = 76;
    this.height = 36;
    this.occupiedBy = null;
    this.crane = new Crane(this);
  }

  updateLayout(canvasWidth, canvasHeight) {
    this.x = this.nx * canvasWidth;
    this.y = this.ny * canvasHeight;
  }

  isAvailable() {
    return this.occupiedBy === null;
  }

  assignShip(ship) {
    this.occupiedBy = ship;
  }

  release() {
    this.occupiedBy = null;
  }

  containsPoint(px, py) {
    const dx = px - this.x;
    const dy = py - this.y;
    const cos = Math.cos(-this.angle);
    const sin = Math.sin(-this.angle);
    const localX = dx * cos - dy * sin;
    const localY = dx * sin + dy * cos;

    return (
      Math.abs(localX) <= this.width * 0.65 &&
      Math.abs(localY) <= this.height * 0.85
    );
  }
}
