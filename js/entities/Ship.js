export const SHIP_STATES = {
  APPROACHING: 'APPROACHING',
  WAITING: 'WAITING',
  DOCKING: 'DOCKING',
  UNLOADING: 'UNLOADING',
  DEPARTING: 'DEPARTING',
  CLEARED: 'CLEARED',
  FAILED: 'FAILED',
};

let nextShipId = 1;

export class Ship {
  constructor(typeConfig, spawnX, spawnY, holdX, holdY) {
    this.id = nextShipId++;
    this.type = typeConfig;
    this.x = spawnX;
    this.y = spawnY;
    this.holdX = holdX;
    this.holdY = holdY;

    this.angle = Math.atan2(holdY - spawnY, holdX - spawnX);
    this.state = SHIP_STATES.APPROACHING;

    this.assignedBerth = null;
    this.patienceRemaining = typeConfig.patience;
    this.maxPatience = typeConfig.patience;
    this.unloadProgress = 0;

    this.exitX = spawnX;
    this.exitY = spawnY;

    this.wake = [];
    this.wakeTimer = 0;
    this.collisionCooldown = 0;
  }

  assignBerth(berth) {
    if (this.assignedBerth && this.assignedBerth !== berth) {
      this.assignedBerth.release();
    }
    this.assignedBerth = berth;
    berth.assignShip(this);
    this.state = SHIP_STATES.DOCKING;
  }

  update(dt, canvasWidth, canvasHeight, currentDrift = 0) {
    if (this.collisionCooldown > 0) {
      this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    }

    // Record wake trail for moving ships
    if (
      this.state === SHIP_STATES.APPROACHING ||
      this.state === SHIP_STATES.DOCKING ||
      this.state === SHIP_STATES.DEPARTING
    ) {
      this.wakeTimer += dt;
      if (this.wakeTimer >= 0.12) {
        this.wakeTimer = 0;
        this.wake.push({ x: this.x, y: this.y, alpha: 0.55 });
        if (this.wake.length > 14) this.wake.shift();
      }
    }
    for (const point of this.wake) {
      point.alpha = Math.max(0, point.alpha - dt * 0.45);
    }

    switch (this.state) {
      case SHIP_STATES.APPROACHING: {
        const arrived = this.#steerTowards(this.holdX, this.holdY, dt, 10);
        if (arrived) {
          this.state = SHIP_STATES.WAITING;
        }
        break;
      }

      case SHIP_STATES.WAITING: {
        // Subtle current drift in harder levels
        if (currentDrift > 0) {
          this.x += Math.sin(this.patienceRemaining * 1.3) * currentDrift * 0.25 * dt;
        }
        this.patienceRemaining -= dt;
        if (this.patienceRemaining <= 0) {
          this.patienceRemaining = 0;
          this.state = SHIP_STATES.FAILED;
        }
        break;
      }

      case SHIP_STATES.DOCKING: {
        if (!this.assignedBerth) {
          this.state = SHIP_STATES.WAITING;
          break;
        }
        // Patience still ticks slowly while docking so players must route early
        this.patienceRemaining -= dt * 0.35;
        if (this.patienceRemaining <= 0) {
          this.assignedBerth.release();
          this.assignedBerth = null;
          this.state = SHIP_STATES.FAILED;
          break;
        }

        const arrived = this.#steerTowards(
          this.assignedBerth.x,
          this.assignedBerth.y,
          dt,
          8
        );
        if (arrived) {
          this.x = this.assignedBerth.x;
          this.y = this.assignedBerth.y;
          this.angle = this.assignedBerth.angle;
          this.state = SHIP_STATES.UNLOADING;
        }
        break;
      }

      case SHIP_STATES.UNLOADING: {
        const craneRate = this.assignedBerth ? this.assignedBerth.craneSpeed : 1.0;
        this.unloadProgress += (dt * craneRate) / this.type.unloadTime;
        if (this.unloadProgress >= 1) {
          this.unloadProgress = 1;
          if (this.assignedBerth) {
            this.assignedBerth.release();
            this.assignedBerth = null;
          }
          // Depart through the Outbound Shipping Lane (right-center channel)
          this.exitX = canvasWidth * (0.57 + Math.random() * 0.12);
          this.exitY = canvasHeight + 60;
          this.state = SHIP_STATES.DEPARTING;
        }
        break;
      }

      case SHIP_STATES.DEPARTING: {
        const exited = this.#steerTowards(this.exitX, this.exitY, dt * 1.15, 14);
        if (exited || this.y > canvasHeight + 45) {
          this.state = SHIP_STATES.CLEARED;
        }
        break;
      }

      default:
        break;
    }
  }

  #steerTowards(targetX, targetY, dt, arrivalRadius) {
    const dx = targetX - this.x;
    const dy = targetY - this.y;
    const dist = Math.hypot(dx, dy);

    if (dist <= arrivalRadius) {
      return true;
    }

    const desiredAngle = Math.atan2(dy, dx);
    let angleDiff = desiredAngle - this.angle;
    while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
    while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;

    const turnRate = 3.2 * dt;
    if (Math.abs(angleDiff) <= turnRate) {
      this.angle = desiredAngle;
    } else {
      this.angle += Math.sign(angleDiff) * turnRate;
    }

    const step = Math.min(dist, this.type.speed * dt);
    this.x += (dx / dist) * step;
    this.y += (dy / dist) * step;
    return false;
  }

  containsPoint(px, py) {
    const radius = Math.max(this.type.length, this.type.width) * 0.65;
    return Math.hypot(px - this.x, py - this.y) <= radius;
  }
}
