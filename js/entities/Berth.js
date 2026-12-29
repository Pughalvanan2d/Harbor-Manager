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
    this.isBlocked = false;
    this.warningTimer = 0;
    this.restrictionTimer = 0;
    this.crane = new Crane(this);
  }

  updateRestrictionTimers(dt) {
    if (this.warningTimer > 0) {
      this.warningTimer = Math.max(0, this.warningTimer - dt);
      if (this.warningTimer === 0 && this.occupiedBy === null) {
        this.restrictionTimer = 10.0;
        this.isBlocked = true;
      }
    } else if (this.restrictionTimer > 0) {
      this.restrictionTimer = Math.max(0, this.restrictionTimer - dt);
      if (this.restrictionTimer === 0) {
        this.isBlocked = false;
      }
    }
  }

  updateLayout(canvasWidth, canvasHeight) {
    this.x = this.nx * canvasWidth;
    this.y = this.ny * canvasHeight;
  }

  isAvailable() {
    return this.occupiedBy === null && !this.isBlocked;
  }

  /**
   * Checks whether the berth slip is physically clear of other vessels
   * so a docking ship never enters a blocked or occupied docking area.
   */
  isDockingAreaClear(ships = [], requestingShip = null) {
    if (this.isBlocked) return false;
    if (this.occupiedBy !== null && this.occupiedBy !== requestingShip) {
      return false;
    }

    for (const other of ships) {
      if (other === requestingShip) continue;
      const dist = Math.hypot(other.x - this.x, other.y - this.y);
      if (dist < Math.max(this.width, this.height) * 0.72) {
        return false;
      }
    }
    return true;
  }

  getDockStatus(ships = []) {
    if (this.isBlocked) return 'BLOCKED';
    if (this.occupiedBy) {
      return this.occupiedBy.state === 'UNLOADING' ? 'OCCUPIED' : 'RESERVED';
    }
    if (!this.isDockingAreaClear(ships, null)) return 'BLOCKED';
    return 'OPEN';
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
