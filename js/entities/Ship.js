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
  constructor(typeConfig, { spawnX, spawnY, route = [], destination = null } = {}) {
    this.id = nextShipId++;
    this.type = typeConfig;

    const pool = typeConfig.callsigns || [typeConfig.label];
    this.name = `${pool[(this.id - 1) % pool.length]} #${this.id}`;
    this.priority = typeConfig.priority || 'P3';
    this.priorityLabel = typeConfig.priorityLabel || 'Standard';
    this.sizeClass = typeConfig.sizeClass || 'Medium';
    this.cargoType = typeConfig.cargoType || 'General Cargo';
    this.operationType = Math.random() < 0.45 ? 'LOAD' : 'UNLOAD';
    this.cargoUnits = typeConfig.cargoUnits || 100;
    this.cargoRemaining = this.cargoUnits;

    this.x = spawnX;
    this.y = spawnY;
    this.angle = -Math.PI / 2;

    this.state = SHIP_STATES.APPROACHING;
    this.route = route;
    this.routeIndex = 0;

    // Designated destination metadata (can be overridden by player berth assignment)
    this.requestedDestination = destination;
    this.destinationLabel = destination ? destination.label : 'Any Open Berth';

    this.assignedBerth = null;
    this.assignedCrane = null;
    this.isHoldingShort = false;
    this.patienceRemaining = typeConfig.patience;
    this.maxPatience = typeConfig.patience;
    this.unloadProgress = 0;

    this.wake = [];
    this.wakeTimer = 0;
    this.collisionCooldown = 0;
  }

  setRoute(waypoints) {
    this.route = waypoints;
    this.routeIndex = 0;
  }

  assignBerth(berth) {
    if (this.assignedBerth && this.assignedBerth !== berth) {
      this.assignedBerth.release();
    }
    this.assignedBerth = berth;
    this.destinationLabel = berth.label;
    berth.assignShip(this);

    // Build a 2-step docking route: approach point in basin -> berth slip
    const approach = this.#computeBerthApproach(berth, 58);
    this.setRoute([approach, { x: berth.x, y: berth.y }]);
    this.state = SHIP_STATES.DOCKING;
  }

  beginDeparture(canvasWidth, canvasHeight) {
    const undock = this.assignedBerth
      ? this.#computeBerthApproach(this.assignedBerth, 62)
      : { x: this.x, y: Math.max(this.y + 50, canvasHeight * 0.42) };

    const outboundX = canvasWidth * (0.58 + Math.random() * 0.10);
    const outboundGateY = canvasHeight * 0.77;
    const exitY = canvasHeight + 60;

    this.setRoute([
      undock,
      { x: outboundX, y: outboundGateY },
      { x: outboundX, y: exitY },
    ]);
    this.state = SHIP_STATES.DEPARTING;
  }

  performCargoOperation(dt) {
    const craneRate = this.assignedBerth ? this.assignedBerth.craneSpeed : 1.0;
    this.unloadProgress = Math.min(
      1,
      this.unloadProgress + (dt * craneRate) / this.type.unloadTime
    );
    this.cargoRemaining = Math.max(
      0,
      Math.round(this.cargoUnits * (1 - this.unloadProgress))
    );
    return this.unloadProgress >= 1;
  }

  update(dt, canvasWidth, canvasHeight, currentDrift = 0, allShips = []) {
    if (this.collisionCooldown > 0) {
      this.collisionCooldown = Math.max(0, this.collisionCooldown - dt);
    }

    this.#updateWake(dt);

    switch (this.state) {
      case SHIP_STATES.APPROACHING: {
        const finishedRoute = this.#followRoute(dt, 10, 1.0);
        if (finishedRoute) {
          this.state = SHIP_STATES.WAITING;
        }
        break;
      }

      case SHIP_STATES.WAITING: {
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

        // Patience ticks slowly while docking
        this.patienceRemaining -= dt * 0.25;
        if (this.patienceRemaining <= 0) {
          this.assignedCrane?.releaseShip();
          this.assignedBerth.release();
          this.assignedBerth = null;
          this.state = SHIP_STATES.FAILED;
          break;
        }

        // Keep final waypoint synced in case of canvas resize
        if (this.route.length > 0) {
          this.route[this.route.length - 1] = {
            x: this.assignedBerth.x,
            y: this.assignedBerth.y,
          };
        }

        // Prevent entering a blocked or occupied docking area at the final slip entry
        const atFinalEntry = this.routeIndex >= this.route.length - 1;
        if (atFinalEntry && !this.assignedBerth.isDockingAreaClear(allShips, this)) {
          this.isHoldingShort = true;
          break;
        }
        this.isHoldingShort = false;

        const docked = this.#followRoute(dt, 8, 0.92);
        if (docked) {
          this.x = this.assignedBerth.x;
          this.y = this.assignedBerth.y;
          this.angle = this.assignedBerth.angle;
          this.route = [];
          this.state = SHIP_STATES.UNLOADING;
        }
        break;
      }

      case SHIP_STATES.UNLOADING: {
        // Cargo operations (LOAD or UNLOAD) require an assigned crane covering this berth
        if (!this.assignedCrane) {
          break;
        }
        const cargoDone = this.performCargoOperation(dt);
        if (cargoDone) {
          this.justCompletedCargo = true;
          this.assignedCrane.releaseShip();
          const prevBerth = this.assignedBerth;
          if (prevBerth) {
            prevBerth.release();
          }
          this.beginDeparture(canvasWidth, canvasHeight);
          this.assignedBerth = null;
        }
        break;
      }

      case SHIP_STATES.DEPARTING: {
        const exited = this.#followRoute(dt, 14, 1.15);
        if (exited || this.y > canvasHeight + 45) {
          this.state = SHIP_STATES.CLEARED;
        }
        break;
      }

      default:
        break;
    }
  }

  getSchedulingStatus() {
    const urgent =
      (this.state === SHIP_STATES.APPROACHING || this.state === SHIP_STATES.WAITING) &&
      this.patienceRemaining / this.maxPatience < 0.35;

    switch (this.state) {
      case SHIP_STATES.APPROACHING:
        return urgent ? 'URGENT' : 'ARRIVING';
      case SHIP_STATES.WAITING:
        return urgent ? 'URGENT' : 'UNSCHEDULED';
      case SHIP_STATES.DOCKING:
        if (this.isHoldingShort) return 'HOLD SHORT';
        return this.assignedCrane ? 'CRANE SET' : 'SCHEDULED';
      case SHIP_STATES.UNLOADING:
        return this.assignedCrane ? `${this.operationType}ING` : 'NEED CRANE';
      case SHIP_STATES.DEPARTING:
        return 'DEPARTING';
      case SHIP_STATES.CLEARED:
        return 'CLEARED';
      case SHIP_STATES.FAILED:
        return 'EXPIRED';
      default:
        return this.state;
    }
  }

  getSummary() {
    const pct = Math.round(this.unloadProgress * 100);
    return `${this.name} [${this.priority}] • ${this.operationType} ${pct}% • ${this.getSchedulingStatus()} • Dest: ${this.destinationLabel}`;
  }

  containsPoint(px, py) {
    const radius = Math.max(this.type.length, this.type.width) * 0.65;
    return Math.hypot(px - this.x, py - this.y) <= radius;
  }

  #computeBerthApproach(berth, offset) {
    // Berth local -y is the dock/land side; +y is the water/basin side
    const waterNormalX = -Math.sin(berth.angle);
    const waterNormalY = Math.cos(berth.angle);
    return {
      x: berth.x + waterNormalX * offset,
      y: berth.y + waterNormalY * offset,
    };
  }

  #followRoute(dt, arrivalRadius, speedMultiplier) {
    if (this.routeIndex >= this.route.length) {
      return true;
    }

    const target = this.route[this.routeIndex];
    const arrived = this.#steerTowards(target.x, target.y, dt * speedMultiplier, arrivalRadius);
    if (arrived) {
      this.routeIndex += 1;
      return this.routeIndex >= this.route.length;
    }
    return false;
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

    const turnRate = (this.type.turnRate || 3.2) * dt;
    if (Math.abs(angleDiff) <= turnRate) {
      this.angle = desiredAngle;
    } else {
      this.angle += Math.sign(angleDiff) * turnRate;
    }

    const isFinalWaypoint = this.routeIndex >= this.route.length - 1;
    const brakeFactor = isFinalWaypoint && dist < 32 ? Math.max(0.45, dist / 32) : 1.0;
    const step = Math.min(dist, this.type.speed * brakeFactor * dt);
    this.x += (dx / dist) * step;
    this.y += (dy / dist) * step;
    return false;
  }

  #updateWake(dt) {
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
  }
}
