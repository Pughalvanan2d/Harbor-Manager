import { SHIP_STATES } from './Ship.js';

export const CRANE_STATES = {
  IDLE: 'IDLE',
  MOVING: 'MOVING',
  PICKUP: 'PICKUP',
  TRANSFER: 'TRANSFER',
  PLACING: 'PLACING',
};

const CONTAINER_PALETTE = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#06b6d4'];

export class Crane {
  constructor(berth) {
    this.berth = berth;
    this.id = `CR-${berth.id}`;

    // Strict movement limits along the berth's dock rail (local X axis)
    this.minRailOffset = -36;
    this.maxRailOffset = 36;
    this.railOffset = 0;
    this.targetRailOffset = 0;
    this.railSpeed = 72;

    // Trolley position along boom: 0 = dock drop pad, 1 = ship deck pickup
    this.trolleyPos = 0.25;
    this.hoistDepth = 0; // 0 = raised, 1 = lowered
    this.cyclePhase = 0;

    this.state = CRANE_STATES.IDLE;
    this.assignedShip = null;
    this.carryingContainer = false;
    this.containerColor = CONTAINER_PALETTE[0];
    this.placedContainers = 0;
    this.placementFlash = 0;
  }

  isAvailable() {
    return this.assignedShip === null;
  }

  canServiceBerth(berth) {
    return berth === this.berth;
  }

  assignShip(ship) {
    this.assignedShip = ship;
    if (ship) {
      ship.assignedCrane = this;
    }
  }

  releaseShip() {
    if (this.assignedShip) {
      this.assignedShip.assignedCrane = null;
      this.assignedShip = null;
    }
  }

  getTaskLabel() {
    if (!this.assignedShip) {
      return this.state === CRANE_STATES.MOVING ? 'POSITIONING' : 'AVAILABLE';
    }
    if (this.assignedShip.state === SHIP_STATES.DOCKING) {
      return `RESERVED → ${this.assignedShip.name}`;
    }
    if (this.assignedShip.state === SHIP_STATES.UNLOADING) {
      return `${this.assignedShip.operationType} (${this.state}) → ${this.assignedShip.name}`;
    }
    return this.state;
  }

  /**
   * Projects a world point onto the crane's local rail axis and clamps
   * it strictly inside [minRailOffset, maxRailOffset].
   */
  setTargetWorldPoint(px, py) {
    const local = this.#worldToLocal(px, py);
    const inZone = this.isLocalInWorkingZone(local.x, local.y);
    const clampedX = Math.max(
      this.minRailOffset,
      Math.min(this.maxRailOffset, local.x)
    );
    const wasClamped = Math.abs(clampedX - local.x) > 1;

    this.targetRailOffset = clampedX;
    if (this.state === CRANE_STATES.IDLE && Math.abs(this.targetRailOffset - this.railOffset) > 0.5) {
      this.state = CRANE_STATES.MOVING;
    }

    return { inZone, clamped: wasClamped, targetOffset: clampedX };
  }

  moveBy(delta) {
    const next = Math.max(
      this.minRailOffset,
      Math.min(this.maxRailOffset, this.targetRailOffset + delta)
    );
    const hitLimit = next === this.minRailOffset || next === this.maxRailOffset;
    this.targetRailOffset = next;
    if (this.state === CRANE_STATES.IDLE && Math.abs(this.targetRailOffset - this.railOffset) > 0.5) {
      this.state = CRANE_STATES.MOVING;
    }
    return { hitLimit };
  }

  update(dt) {
    if (this.placementFlash > 0) {
      this.placementFlash = Math.max(0, this.placementFlash - dt * 2.2);
    }

    // 1. Always enforce rail movement toward clamped target
    const diff = this.targetRailOffset - this.railOffset;
    if (Math.abs(diff) > 0.5) {
      const step = Math.sign(diff) * Math.min(Math.abs(diff), this.railSpeed * dt);
      this.railOffset = Math.max(
        this.minRailOffset,
        Math.min(this.maxRailOffset, this.railOffset + step)
      );
    } else {
      this.railOffset = this.targetRailOffset;
      if (this.state === CRANE_STATES.MOVING) {
        this.state = CRANE_STATES.IDLE;
      }
    }

    // 2. Check if assigned ship is actively unloading at this crane's berth
    const ship = this.assignedShip;
    if (ship && (ship.state === SHIP_STATES.CLEARED || ship.state === SHIP_STATES.FAILED || ship.state === SHIP_STATES.DEPARTING)) {
      this.releaseShip();
    }

    const shipUnloading =
      this.assignedShip &&
      this.assignedShip.state === SHIP_STATES.UNLOADING &&
      this.berth.occupiedBy === this.assignedShip;

    if (!shipUnloading) {
      // Return trolley safely if ship departed/finished
      if (
        this.state === CRANE_STATES.PICKUP ||
        this.state === CRANE_STATES.TRANSFER ||
        this.state === CRANE_STATES.PLACING
      ) {
        this.carryingContainer = false;
        this.hoistDepth = Math.max(0, this.hoistDepth - dt * 3);
        this.trolleyPos = Math.max(0.25, this.trolleyPos - dt * 1.5);
        if (this.hoistDepth === 0 && this.trolleyPos <= 0.26) {
          this.state = CRANE_STATES.IDLE;
        }
      }
      return;
    }

    // 3. Operational cargo cycle: PICKUP -> TRANSFER -> PLACING
    // Direction depends on ship.operationType ('UNLOAD': ship 1 -> dock 0; 'LOAD': dock 0 -> ship 1)
    const speed = (this.berth.craneSpeed || 1.0) * 1.35;
    const isLoad = this.assignedShip.operationType === 'LOAD';
    const pickupTrolley = isLoad ? 0 : 1;
    const dropTrolley = isLoad ? 1 : 0;

    if (this.state === CRANE_STATES.IDLE || this.state === CRANE_STATES.MOVING) {
      this.state = CRANE_STATES.PICKUP;
      this.cyclePhase = 0;
      this.containerColor =
        CONTAINER_PALETTE[this.placedContainers % CONTAINER_PALETTE.length];
    }

    if (this.state === CRANE_STATES.PICKUP) {
      const distToPickup = pickupTrolley - this.trolleyPos;
      if (Math.abs(distToPickup) > 0.02) {
        this.trolleyPos += Math.sign(distToPickup) * Math.min(Math.abs(distToPickup), dt * speed * 1.4);
      } else if (!this.carryingContainer) {
        this.trolleyPos = pickupTrolley;
        this.hoistDepth = Math.min(1, this.hoistDepth + dt * speed * 2.6);
        if (this.hoistDepth >= 1) {
          this.carryingContainer = true;
        }
      } else {
        this.hoistDepth = Math.max(0, this.hoistDepth - dt * speed * 2.6);
        if (this.hoistDepth <= 0) {
          this.state = CRANE_STATES.TRANSFER;
        }
      }
    } else if (this.state === CRANE_STATES.TRANSFER) {
      const distToDrop = dropTrolley - this.trolleyPos;
      if (Math.abs(distToDrop) > 0.02) {
        this.trolleyPos += Math.sign(distToDrop) * Math.min(Math.abs(distToDrop), dt * speed * 1.25);
      } else {
        this.trolleyPos = dropTrolley;
        this.state = CRANE_STATES.PLACING;
      }
    } else if (this.state === CRANE_STATES.PLACING) {
      if (this.carryingContainer) {
        this.hoistDepth = Math.min(1, this.hoistDepth + dt * speed * 2.8);
        if (this.hoistDepth >= 1) {
          this.carryingContainer = false;
          this.placedContainers += 1;
          this.placementFlash = 1.0;
        }
      } else {
        this.hoistDepth = Math.max(0, this.hoistDepth - dt * speed * 2.8);
        if (this.hoistDepth <= 0) {
          this.containerColor =
            CONTAINER_PALETTE[this.placedContainers % CONTAINER_PALETTE.length];
          this.state = CRANE_STATES.PICKUP;
        }
      }
    }
  }

  containsPoint(px, py) {
    const local = this.#worldToLocal(px, py);
    // Crane gantry sits on the dock side (-y) around railOffset
    const craneCenterY = -this.berth.height / 2 - 18;
    return (
      Math.abs(local.x - this.railOffset) <= 24 &&
      Math.abs(local.y - craneCenterY) <= 22
    );
  }

  isLocalInWorkingZone(lx, ly) {
    return (
      lx >= this.minRailOffset - 12 &&
      lx <= this.maxRailOffset + 12 &&
      ly >= -this.berth.height / 2 - 42 &&
      ly <= this.berth.height / 2 + 16
    );
  }

  getSummary() {
    const avail = this.isAvailable() ? 'AVAILABLE' : 'BUSY';
    return `Crane ${this.id} (${this.berth.label}) [${avail}] • Task: ${this.getTaskLabel()} • Rail: ${Math.round(this.railOffset)}/${this.maxRailOffset}px`;
  }

  #worldToLocal(px, py) {
    const dx = px - this.berth.x;
    const dy = py - this.berth.y;
    const cos = Math.cos(-this.berth.angle);
    const sin = Math.sin(-this.berth.angle);
    return {
      x: dx * cos - dy * sin,
      y: dx * sin + dy * cos,
    };
  }
}
