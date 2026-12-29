import { SHIP_TYPES } from '../config.js';
import { Berth } from './Berth.js';
import { Ship, SHIP_STATES } from './Ship.js';

export class Harbor {
  constructor(levelConfig) {
    this.level = levelConfig;
    this.berths = levelConfig.berths.map((b) => new Berth(b));
    this.ships = [];

    this.spawnTimer = 1.2; // Spawn first ship quickly
    this.totalSpawned = 0;
    this.shipsCleared = 0;
    this.shipsFailed = 0;

    this.events = [];
  }

  updateLayout(canvasWidth, canvasHeight) {
    for (const berth of this.berths) {
      berth.updateLayout(canvasWidth, canvasHeight);
    }
  }

  update(dt, canvasWidth, canvasHeight) {
    this.events.length = 0;
    this.updateLayout(canvasWidth, canvasHeight);

    for (const berth of this.berths) {
      berth.crane.update(dt);
    }

    // Spawn ships up to targetShips + buffer if needed, respecting concurrency cap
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

    // Update all ships
    for (const ship of this.ships) {
      ship.update(dt, canvasWidth, canvasHeight, this.level.currentDrift);

      if (ship.state === SHIP_STATES.CLEARED) {
        this.shipsCleared += 1;
        this.events.push({
          type: 'SHIP_CLEARED',
          ship,
          reward: ship.type.reward,
        });
      } else if (ship.state === SHIP_STATES.FAILED) {
        this.shipsFailed += 1;
        this.events.push({
          type: 'SHIP_FAILED',
          ship,
          penalty: ship.type.penalty,
        });
      }
    }

    // Hard-mode traffic proximity check between moving vessels
    this.#checkTrafficCollisions();

    // Remove finished ships
    this.ships = this.ships.filter(
      (s) => s.state !== SHIP_STATES.CLEARED && s.state !== SHIP_STATES.FAILED
    );
  }

  spawnShip(canvasWidth, canvasHeight) {
    const allowed = this.level.allowedTypes;
    const typeKey = allowed[Math.floor(Math.random() * allowed.length)];
    const typeConfig = SHIP_TYPES[typeKey];

    // Pick a designated target berth/destination for this vessel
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

  #checkTrafficCollisions() {
    for (let i = 0; i < this.ships.length; i++) {
      const a = this.ships[i];
      if (a.state === SHIP_STATES.UNLOADING || a.collisionCooldown > 0) continue;

      for (let j = i + 1; j < this.ships.length; j++) {
        const b = this.ships[j];
        if (b.state === SHIP_STATES.UNLOADING || b.collisionCooldown > 0) continue;

        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < 30) {
          a.collisionCooldown = 3.0;
          b.collisionCooldown = 3.0;
          this.events.push({
            type: 'NEAR_MISS',
            ships: [a, b],
            penalty: 10,
          });
        }
      }
    }
  }
}
