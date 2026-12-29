import { SHIP_TYPES } from '../config.js';
import { Berth } from './Berth.js';
import { Ship, SHIP_STATES } from './Ship.js';

export class Harbor {
  constructor(levelConfig) {
    this.level = levelConfig;
    this.berths = levelConfig.berths.map((b) => new Berth(b));
    this.ships = [];

    // Simulation state & metrics (strictly separated from rendering)
    this.reputation = 100;
    this.funds = levelConfig.startingFunds;
    this.shiftSeconds = 0;

    this.spawnTimer = 1.2; // Spawn first ship quickly
    this.totalSpawned = 0;
    this.shipsCleared = 0;
    this.shipsFailed = 0;
    this.totalCargoUnloaded = 0;
    this.nearMissCount = 0;
    this.collisionCount = 0;

    this.collisionAlerts = [];
    this.completionAlerts = [];
    this.events = [];
  }

  get isComplete() {
    return this.shipsCleared >= this.level.targetShips && this.reputation > 0;
  }

  get isGameOver() {
    return this.reputation <= 0;
  }

  assignShipToBerth(ship, berth) {
    if (!ship || !berth) {
      return { ok: false, reason: 'Invalid ship or berth.' };
    }
    if (
      ship.state !== SHIP_STATES.APPROACHING &&
      ship.state !== SHIP_STATES.WAITING &&
      ship.state !== SHIP_STATES.DOCKING
    ) {
      return { ok: false, reason: `${ship.name} is already ${ship.getSchedulingStatus().toLowerCase()}.` };
    }
    if (!berth.isAvailable() && berth.occupiedBy !== ship) {
      return {
        ok: false,
        reason: berth.isBlocked
          ? `${berth.label} is blocked and closed to traffic.`
          : `${berth.label} is already reserved by ${berth.occupiedBy.name}.`,
      };
    }
    if (!berth.isDockingAreaClear(this.ships, ship)) {
      return {
        ok: false,
        reason: `${berth.label} docking area is currently blocked by another vessel.`,
      };
    }

    ship.assignBerth(berth);
    return { ok: true };
  }

  assignCraneToShip(crane, ship) {
    if (!crane || !ship) {
      return { ok: false, reason: 'Invalid crane or ship.' };
    }
    if (!crane.isAvailable() && crane.assignedShip !== ship) {
      return {
        ok: false,
        reason: `Crane ${crane.id} is busy with ${crane.assignedShip.name}.`,
      };
    }
    if (ship.state !== SHIP_STATES.DOCKING && ship.state !== SHIP_STATES.UNLOADING) {
      return {
        ok: false,
        reason: `${ship.name} must be scheduled to a berth before assigning a crane.`,
      };
    }
    if (ship.assignedCrane && ship.assignedCrane !== crane) {
      return {
        ok: false,
        reason: `${ship.name} already has Crane ${ship.assignedCrane.id} assigned.`,
      };
    }
    if (!crane.canServiceBerth(ship.assignedBerth)) {
      return {
        ok: false,
        reason: `Working zone violation: Crane ${crane.id} only services ${crane.berth.label} (ship is at ${ship.destinationLabel}).`,
      };
    }

    crane.assignShip(ship);
    return { ok: true };
  }

  updateLayout(canvasWidth, canvasHeight) {
    for (const berth of this.berths) {
      berth.updateLayout(canvasWidth, canvasHeight);
    }
  }

  update(dt, canvasWidth, canvasHeight) {
    this.events.length = 0;
    this.shiftSeconds += dt;
    this.updateLayout(canvasWidth, canvasHeight);

    // 1. Update cranes & track placed cargo containers
    for (const berth of this.berths) {
      const prevPlaced = berth.crane.placedContainers;
      berth.crane.update(dt);
      const deltaPlaced = berth.crane.placedContainers - prevPlaced;
      if (deltaPlaced > 0) {
        this.totalCargoUnloaded += deltaPlaced;
      }
    }

    // 2. Update spawn timer & spawn incoming vessels up to level target
    const activeShips = this.ships.filter(
      (s) => s.state !== SHIP_STATES.CLEARED && s.state !== SHIP_STATES.FAILED
    );

    if (
      this.shipsCleared + activeShips.length < this.level.targetShips &&
      activeShips.length < this.level.maxConcurrentShips
    ) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnShip(canvasWidth, canvasHeight);
        this.spawnTimer = this.level.spawnInterval;
      }
    }

    // 3. Update ships (routes, patience timers, docking, cargo operations)
    for (const ship of this.ships) {
      ship.update(dt, canvasWidth, canvasHeight, this.level.currentDrift, this.ships);

      if (ship.justCompletedCargo) {
        ship.justCompletedCargo = false;
        this.completionAlerts.push({
          x: ship.x,
          y: ship.y,
          label: `${ship.operationType} COMPLETE`,
          ttl: 1.5,
          maxTtl: 1.5,
        });
        this.events.push({
          type: 'CARGO_COMPLETE',
          ship,
        });
      }

      if (ship.state === SHIP_STATES.CLEARED) {
        this.shipsCleared += 1;
        this.funds += ship.type.reward;
        this.reputation = Math.min(100, this.reputation + 2);
        this.events.push({
          type: 'SHIP_CLEARED',
          ship,
          reward: ship.type.reward,
        });
      } else if (ship.state === SHIP_STATES.FAILED) {
        this.shipsFailed += 1;
        this.reputation = Math.max(0, this.reputation - ship.type.penalty);
        this.events.push({
          type: 'SHIP_FAILED',
          ship,
          penalty: ship.type.penalty,
        });
      }
    }

    // 4. Update traffic collisions, near-misses, and alert timers
    this.#updateCollisionAlerts(dt);
    this.#checkTrafficCollisions();

    // 5. Prune finished ships
    this.ships = this.ships.filter(
      (s) => s.state !== SHIP_STATES.CLEARED && s.state !== SHIP_STATES.FAILED
    );
  }

  spawnShip(canvasWidth, canvasHeight) {
    const allowed = this.level.allowedTypes;
    const typeKey = allowed[Math.floor(Math.random() * allowed.length)];
    const typeConfig = SHIP_TYPES[typeKey];

    const destination =
      this.berths[Math.floor(Math.random() * this.berths.length)] || null;

    // Enter via designated Inbound Shipping Lane (left-center channel)
    const inboundX = canvasWidth * (0.32 + Math.random() * 0.10);
    const spawnX = inboundX;
    const spawnY = canvasHeight + 40;
    const laneGateY = canvasHeight * 0.77;

    // Hold inside the Anchorage Zone
    const holdX = canvasWidth * (0.26 + Math.random() * 0.48);
    const holdY = canvasHeight * (0.63 + Math.random() * 0.11);

    const ship = new Ship(typeConfig, {
      spawnX,
      spawnY,
      destination,
      route: [
        { x: inboundX, y: laneGateY },
        { x: holdX, y: holdY },
      ],
    });
    this.ships.push(ship);
    this.totalSpawned += 1;
  }

  #updateCollisionAlerts(dt) {
    for (const alert of this.collisionAlerts) {
      alert.ttl -= dt;
    }
    this.collisionAlerts = this.collisionAlerts.filter((a) => a.ttl > 0);

    for (const alert of this.completionAlerts) {
      alert.ttl -= dt;
    }
    this.completionAlerts = this.completionAlerts.filter((a) => a.ttl > 0);
  }

  #checkTrafficCollisions() {
    for (let i = 0; i < this.ships.length; i++) {
      const a = this.ships[i];
      if (a.state === SHIP_STATES.UNLOADING || a.collisionCooldown > 0) continue;

      for (let j = i + 1; j < this.ships.length; j++) {
        const b = this.ships[j];
        if (b.state === SHIP_STATES.UNLOADING || b.collisionCooldown > 0) continue;

        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const dist = Math.hypot(dx, dy);

        if (dist < 24) {
          // Hard vessel collision: physical separation + major reputation penalty
          const nx = dist > 0.01 ? dx / dist : 1;
          const ny = dist > 0.01 ? dy / dist : 0;
          const push = (26 - dist) * 0.5;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;

          a.collisionCooldown = 3.5;
          b.collisionCooldown = 3.5;
          this.collisionCount += 1;
          const penalty = 18;
          this.reputation = Math.max(0, this.reputation - penalty);

          this.collisionAlerts.push({
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            severity: 'COLLISION',
            ttl: 1.4,
            maxTtl: 1.4,
          });
          this.events.push({ type: 'COLLISION', ships: [a, b], penalty });
        } else if (dist < 40) {
          // Near-miss traffic warning
          a.collisionCooldown = 3.0;
          b.collisionCooldown = 3.0;
          this.nearMissCount += 1;
          const penalty = 8;
          this.reputation = Math.max(0, this.reputation - penalty);

          this.collisionAlerts.push({
            x: (a.x + b.x) / 2,
            y: (a.y + b.y) / 2,
            severity: 'NEAR_MISS',
            ttl: 1.1,
            maxTtl: 1.1,
          });
          this.events.push({ type: 'NEAR_MISS', ships: [a, b], penalty });
        }
      }
    }
  }
}
