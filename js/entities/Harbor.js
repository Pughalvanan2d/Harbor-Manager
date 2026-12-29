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
    this.timeLimit = levelConfig.timeLimit || 240;
    this.remainingTime = this.timeLimit;

    this.spawnTimer = 1.2; // Spawn first ship quickly
    this.totalSpawned = 0;
    this.scheduledCount = 0;
    this.dockedCount = 0;
    this.cargoCompletedCount = 0;
    this.shipsCleared = 0;
    this.shipsFailed = 0;
    this.totalCargoUnloaded = 0;
    this.nearMissCount = 0;
    this.collisionCount = 0;
    this.congestionIncidents = 0;

    this.collisionAlerts = [];
    this.completionAlerts = [];
    this.events = [];

    // Congestion tracking
    this.congestionScore = 0;
    this.congestionLevel = 'CLEAR';
    this.congestionDetails = {
      overlappingShips: 0,
      blockedRoutes: 0,
      occupiedDocks: 0,
      craneConflicts: 0,
    };
    this.recentCraneConflictTimer = 0;

    // Dynamic traffic & emergency arrival timers (Level 2)
    this.dynamicEventTimer = levelConfig.dynamicTraffic ? 14.0 : Infinity;
    this.emergencyTimer = levelConfig.emergencyArrivals ? 20.0 : Infinity;
    this.tutorialStep = levelConfig.isTutorial ? 1 : 0;
    this.tutorialScheduledOnce = false;
    this.tutorialCraneOnce = false;
    this.tutorialCompletedOnce = false;
  }

  get isComplete() {
    return (
      this.cargoCompletedCount >= this.level.targetShips &&
      this.shipsCleared >= this.level.targetShips &&
      this.remainingTime > 0 &&
      this.reputation > 0
    );
  }

  get isGameOver() {
    return this.reputation <= 0 || this.remainingTime <= 0;
  }

  getObjectives() {
    const target = this.level.targetShips;
    return [
      { id: 'schedule', label: `Schedule Ships`, current: Math.min(target, this.scheduledCount), target },
      { id: 'dock', label: `Dock Vessels`, current: Math.min(target, this.dockedCount), target },
      { id: 'cargo', label: `Complete Cargo`, current: Math.min(target, this.cargoCompletedCount), target },
    ];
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

    const wasUnscheduled = ship.state === SHIP_STATES.APPROACHING || ship.state === SHIP_STATES.WAITING;
    ship.assignBerth(berth);
    if (wasUnscheduled) {
      this.scheduledCount += 1;
    }
    if (this.level.isTutorial && !this.tutorialScheduledOnce) {
      this.tutorialScheduledOnce = true;
      this.tutorialStep = Math.max(this.tutorialStep, 2);
      this.events.push({
        type: 'TUTORIAL_FEEDBACK',
        message: `Great scheduling! ${ship.name} is en route to ${berth.label}. Now assign Crane ${berth.crane.id}.`,
      });
    }
    return { ok: true };
  }

  assignCraneToShip(crane, ship) {
    if (!crane || !ship) {
      return { ok: false, reason: 'Invalid crane or ship.' };
    }
    if (!crane.isAvailable() && crane.assignedShip !== ship) {
      this.recentCraneConflictTimer = 4.0;
      const penalty = 5;
      this.reputation = Math.max(0, this.reputation - penalty);
      return {
        ok: false,
        reason: `Crane ${crane.id} is busy with ${crane.assignedShip.name} (-${penalty}% rep).`,
      };
    }
    if (ship.state !== SHIP_STATES.DOCKING && ship.state !== SHIP_STATES.UNLOADING) {
      return {
        ok: false,
        reason: `${ship.name} must be scheduled to a berth before assigning a crane.`,
      };
    }
    if (ship.assignedCrane && ship.assignedCrane !== crane) {
      this.recentCraneConflictTimer = 4.0;
      const penalty = 5;
      this.reputation = Math.max(0, this.reputation - penalty);
      return {
        ok: false,
        reason: `${ship.name} already has Crane ${ship.assignedCrane.id} assigned (-${penalty}% rep).`,
      };
    }
    if (!crane.canServiceBerth(ship.assignedBerth)) {
      this.recentCraneConflictTimer = 4.0;
      const penalty = 6;
      this.reputation = Math.max(0, this.reputation - penalty);
      return {
        ok: false,
        reason: `Working zone violation: Crane ${crane.id} only services ${crane.berth.label} (-${penalty}% rep).`,
      };
    }

    crane.assignShip(ship);
    if (this.level.isTutorial && !this.tutorialCraneOnce) {
      this.tutorialCraneOnce = true;
      this.tutorialStep = Math.max(this.tutorialStep, 3);
      this.events.push({
        type: 'TUTORIAL_FEEDBACK',
        message: `Crane ${crane.id} assigned! Watch the ${ship.operationType} operation reach 100%.`,
      });
    }
    return { ok: true };
  }

  updateLayout(canvasWidth, canvasHeight) {
    for (const berth of this.berths) {
      berth.updateLayout(canvasWidth, canvasHeight);
    }
  }

  update(dt, canvasWidth, canvasHeight) {
    this.events.length = 0;

    // Congestion affects operating time (shift clock ticks faster under heavy congestion)
    const timePressure = 1 + (this.congestionScore / 180);
    this.shiftSeconds += dt * timePressure;
    this.remainingTime = Math.max(0, this.timeLimit - this.shiftSeconds);
    this.updateLayout(canvasWidth, canvasHeight);

    if (this.recentCraneConflictTimer > 0) {
      this.recentCraneConflictTimer = Math.max(0, this.recentCraneConflictTimer - dt);
    }

    // Crane efficiency slows slightly under critical congestion
    const craneDt = this.congestionLevel === 'CRITICAL' ? dt * 0.8 : dt;

    // 1. Update cranes, berth restrictions, & track placed cargo containers
    for (const berth of this.berths) {
      const wasBlocked = berth.isBlocked;
      berth.updateRestrictionTimers(dt);
      if (wasBlocked && !berth.isBlocked) {
        this.events.push({ type: 'DOCK_REOPENED', berth });
      }
      const prevPlaced = berth.crane.placedContainers;
      berth.crane.update(craneDt);
      const deltaPlaced = berth.crane.placedContainers - prevPlaced;
      if (deltaPlaced > 0) {
        this.totalCargoUnloaded += deltaPlaced;
      }
    }

    if (this.level.dynamicTraffic) {
      this.dynamicEventTimer -= dt;
      if (this.dynamicEventTimer <= 0) {
        this.dynamicEventTimer = 18.0;
        const candidate = this.berths.find(
          (b) => b.isAvailable() && b.warningTimer === 0
        );
        if (candidate) {
          candidate.warningTimer = 4.5;
          this.events.push({ type: 'DOCK_RESTRICTION_WARNING', berth: candidate });
        }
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
        // Final surge on Level 2 when nearing completion
        const surgeFactor =
          this.level.id === 2 && this.shipsCleared >= this.level.targetShips - 4 ? 0.8 : 1.0;
        this.spawnTimer = this.level.spawnInterval * surgeFactor;
      }
    }

    if (this.level.emergencyArrivals) {
      this.emergencyTimer -= dt;
      if (
        this.emergencyTimer <= 0 &&
        this.shipsCleared + activeShips.length < this.level.targetShips &&
        activeShips.length < this.level.maxConcurrentShips
      ) {
        this.emergencyTimer = 26.0;
        const emergencyShip = this.spawnShip(canvasWidth, canvasHeight, 'PRIORITY', true);
        this.events.push({ type: 'EMERGENCY_ARRIVAL', ship: emergencyShip });
      }
    }
    // 3. Update ships (routes, patience timers, docking, cargo operations)
    for (const ship of this.ships) {
      const prevState = ship.state;
      ship.update(craneDt, canvasWidth, canvasHeight, this.level.currentDrift, this.ships);

      if (prevState === SHIP_STATES.DOCKING && ship.state === SHIP_STATES.UNLOADING) {
        this.dockedCount += 1;
      }

      if (ship.justCompletedCargo) {
        ship.justCompletedCargo = false;
        this.cargoCompletedCount += 1;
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
        if (this.level.isTutorial && !this.tutorialCompletedOnce) {
          this.tutorialCompletedOnce = true;
          this.tutorialStep = 4;
          this.events.push({
            type: 'TUTORIAL_FEEDBACK',
            message: `Cargo task complete! Safe movement & scheduling confirmed. Clear remaining ships.`,
          });
        }
      }

      if (ship.state === SHIP_STATES.CLEARED) {
        this.shipsCleared += 1;
        // Congestion severity reduces score/payout multiplier (down to 50% at 100% congestion)
        const scoreMult = Math.max(0.5, 1 - this.congestionScore / 200);
        const finalReward = Math.round(ship.type.reward * scoreMult);
        this.funds += finalReward;
        this.reputation = Math.min(100, this.reputation + 2);
        this.events.push({
          type: 'SHIP_CLEARED',
          ship,
          reward: finalReward,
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

    // 4. Update traffic collisions, near-misses, alert timers, and congestion severity
    this.#updateCollisionAlerts(dt);
    this.#checkTrafficCollisions();
    this.#evaluateCongestion(dt);

    // 5. Prune finished ships
    this.ships = this.ships.filter(
      (s) => s.state !== SHIP_STATES.CLEARED && s.state !== SHIP_STATES.FAILED
    );
  }

  spawnShip(canvasWidth, canvasHeight, forcedTypeKey = null, isEmergency = false) {
    const allowed = this.level.allowedTypes;
    const typeKey = forcedTypeKey || allowed[Math.floor(Math.random() * allowed.length)];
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
    if (this.level.isTutorial) {
      ship.operationType = this.totalSpawned % 2 === 0 ? 'UNLOAD' : 'LOAD';
    }
    if (isEmergency) {
      ship.isEmergency = true;
      ship.priority = 'P1';
      ship.priorityLabel = 'EMERGENCY';
      ship.patienceRemaining = Math.max(14, ship.maxPatience * 0.85);
      ship.maxPatience = ship.patienceRemaining;
    }
    this.ships.push(ship);
    this.totalSpawned += 1;
    return ship;
  }

  getTutorialPrompt() {
    if (!this.level.isTutorial) return null;
    switch (this.tutorialStep) {
      case 1:
        return 'TRAINING 1/4: Click an arriving ship (or Tab), then click an OPEN green berth to schedule docking.';
      case 2:
        return 'TRAINING 2/4: Good scheduling! Now click the berth’s crane (or press C) to assign cargo operations.';
      case 3:
        return 'TRAINING 3/4: Crane active! Complete the loading/unloading task and keep shipping lanes clear.';
      default:
        return 'TRAINING 4/4: Safe movement & scheduling confirmed! Clear all 4 ships to unlock Redtide Estuary.';
    }
  }

  #evaluateCongestion(dt) {
    let overlappingShips = 0;
    for (let i = 0; i < this.ships.length; i++) {
      const a = this.ships[i];
      if (a.state === SHIP_STATES.UNLOADING) continue;
      for (let j = i + 1; j < this.ships.length; j++) {
        const b = this.ships[j];
        if (b.state === SHIP_STATES.UNLOADING) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 34) {
          overlappingShips += 1;
        }
      }
    }

    const blockedRoutes = this.ships.filter((s) => s.isHoldingShort).length;
    const occupiedDocks = this.berths.filter((b) => !b.isAvailable()).length;
    const unscheduledWaiting = this.ships.filter(
      (s) => s.state === SHIP_STATES.WAITING
    ).length;
    const awaitingCrane = this.ships.filter(
      (s) => s.state === SHIP_STATES.UNLOADING && !s.assignedCrane
    ).length;
    if (awaitingCrane > 0) {
      // Penalize inefficient idle crane time when a docked ship is waiting for service
      this.reputation = Math.max(0, this.reputation - 0.6 * awaitingCrane * dt);
    }
    const craneConflicts =
      awaitingCrane + (this.recentCraneConflictTimer > 0 ? 1 : 0);

    this.congestionDetails = {
      overlappingShips,
      blockedRoutes,
      occupiedDocks,
      craneConflicts,
    };

    const dockRatio = this.berths.length > 0 ? occupiedDocks / this.berths.length : 0;
    const rawScore =
      overlappingShips * 28 +
      blockedRoutes * 20 +
      craneConflicts * 18 +
      unscheduledWaiting * 12 +
      (unscheduledWaiting > 0 ? dockRatio * 20 : 0);

    this.congestionScore = Math.min(100, Math.round(rawScore));

    const prevLevel = this.congestionLevel;
    if (this.congestionScore >= 70) {
      this.congestionLevel = 'CRITICAL';
      this.reputation = Math.max(0, this.reputation - 2.6 * dt);
    } else if (this.congestionScore >= 40) {
      this.congestionLevel = 'HIGH';
      this.reputation = Math.max(0, this.reputation - 1.1 * dt);
    } else if (this.congestionScore >= 18) {
      this.congestionLevel = 'MODERATE';
    } else {
      this.congestionLevel = 'CLEAR';
    }

    if (
      (this.congestionLevel === 'HIGH' || this.congestionLevel === 'CRITICAL') &&
      prevLevel !== this.congestionLevel
    ) {
      this.congestionIncidents += 1;
      this.events.push({
        type: 'CONGESTION_WARNING',
        level: this.congestionLevel,
        score: this.congestionScore,
      });
    }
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
