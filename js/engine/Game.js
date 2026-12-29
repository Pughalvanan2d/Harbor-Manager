import { GAME_META, GAME_STATES, LEVELS } from '../config.js';
import { Harbor } from '../entities/Harbor.js';
import { SHIP_STATES } from '../entities/Ship.js';
import { InputHandler } from './InputHandler.js';
import { Renderer } from './Renderer.js';
import { SoundManager } from './SoundManager.js';

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.renderer = new Renderer(canvas);
    this.sound = new SoundManager();
    this.input = new InputHandler(canvas, {
      onPointerDown: (x, y) => this.#handlePointerDown(x, y),
      onRightClick: () => this.#clearSelection(),
      onKeyDown: (key, e) => this.#handleKeyDown(key, e),
    });

    this.state = GAME_STATES.MENU;
    this.currentLevelIndex = 0;
    this.unlockedLevelIndex = 0;
    this.completedLevels = new Set();
    this.harbor = null;
    this.selectedShip = null;
    this.selectedCrane = null;
    this.lastScheduleSig = '';

    this.timeScale = 1;

    this.rafId = null;
    this.lastTimestamp = 0;

    this.#cacheDom();
    this.#bindUi();
    this.#renderLevelCards();
  }

  init() {
    this.renderer.resize();
    window.addEventListener('resize', () => {
      this.renderer.resize();
      if (this.harbor) {
        this.harbor.updateLayout(this.renderer.width, this.renderer.height);
      }
    });

    this.#setState(GAME_STATES.MENU);
    this.lastTimestamp = performance.now();
    this.rafId = requestAnimationFrame((ts) => this.#loop(ts));
  }

  startLevel(levelIndex) {
    const level = LEVELS[levelIndex];
    if (!level) return;
    this.sound.unlock();

    this.currentLevelIndex = levelIndex;
    this.harbor = new Harbor(level);
    this.harbor.updateLayout(this.renderer.width, this.renderer.height);

    this.selectedShip = null;
    this.selectedCrane = null;
    this.lastScheduleSig = '';
    this.setTimeScale(1);

    this.#setState(GAME_STATES.PLAYING);
    this.#setStatus(`Port ${level.name} active. Click a ship (or Tab) and assign an open berth.`);
    this.#syncHud();
  }

  setTimeScale(scale) {
    this.timeScale = scale;
    this.dom.btnSpeed1x.classList.toggle('active', scale === 1);
    this.dom.btnSpeed2x.classList.toggle('active', scale === 2);
  }

  togglePause() {
    if (this.state === GAME_STATES.PLAYING) {
      this.#setState(GAME_STATES.PAUSED);
    } else if (this.state === GAME_STATES.PAUSED) {
      this.#setState(GAME_STATES.PLAYING);
    }
  }

  #loop(timestamp) {
    const rawDt = Math.min((timestamp - this.lastTimestamp) / 1000, 0.05);
    this.lastTimestamp = timestamp;

    const simDt = this.state === GAME_STATES.PLAYING ? rawDt * this.timeScale : 0;

    if (simDt > 0 && this.harbor) {
      this.#applyHeldKeyControls(rawDt);
      this.harbor.update(simDt, this.renderer.width, this.renderer.height);
      this.#processHarborEvents();
      this.#checkEndConditions();
      this.#syncHud();
    }

    this.renderer.render(this.harbor, {
      selectedShip: this.selectedShip,
      selectedCrane: this.selectedCrane,
      hoverPos: this.input.hoverPos,
      dt: rawDt,
    });

    this.rafId = requestAnimationFrame((ts) => this.#loop(ts));
  }

  #processHarborEvents() {
    for (const ev of this.harbor.events) {
      if (ev.type === 'EMERGENCY_ARRIVAL') {
        this.sound.playShipHorn(true);
        this.#setStatus(
          `EMERGENCY ARRIVAL: ${ev.ship.name} [P1] (${Math.ceil(ev.ship.patienceRemaining)}s deadline)! Clear a berth immediately.`
        );
      } else if (ev.type === 'DOCK_RESTRICTION_WARNING') {
        this.sound.playWarning();
        this.#setStatus(
          `WARNING: ${ev.berth.label} closing in ${Math.ceil(ev.berth.warningTimer)}s! Reroute arriving ships.`
        );
      } else if (ev.type === 'DOCK_REOPENED') {
        this.#setStatus(`${ev.berth.label} restriction cleared and reopened.`);
      } else if (ev.type === 'TUTORIAL_FEEDBACK') {
        this.sound.playDocking();
        this.#setStatus(ev.message);
      } else if (ev.type === 'CONGESTION_WARNING') {
        this.sound.playWarning();
        this.#setStatus(
          `${ev.level} PORT CONGESTION (${ev.score}%) — Score & operating time penalized!`
        );
      } else if (ev.type === 'CARGO_COMPLETE') {
        this.sound.playCargoComplete();
        this.#setStatus(
          `${ev.ship.name} ${ev.ship.operationType.toLowerCase()} complete (100%). Departing via Outbound Lane.`
        );
      } else if (ev.type === 'SHIP_CLEARED') {
        this.#setStatus(`${ev.ship.name} cleared (+$${ev.reward}).`);
      } else if (ev.type === 'SHIP_FAILED') {
        this.sound.playWarning();
        if (this.selectedShip === ev.ship) this.selectedShip = null;
        this.#setStatus(
          `${ev.ship.name} abandoned port! -${ev.penalty}% reputation.`
        );
      } else if (ev.type === 'COLLISION') {
        this.sound.playWarning();
        this.#setStatus(`COLLISION! Vessels collided (-${ev.penalty}% reputation).`);
      } else if (ev.type === 'NEAR_MISS') {
        this.sound.playWarning();
        this.#setStatus(`Traffic near-miss! -${ev.penalty}% reputation.`);
      }
    }
  }

  #checkEndConditions() {
    if (this.harbor.isGameOver) {
      this.#setState(GAME_STATES.GAME_OVER);
      return;
    }

    if (this.harbor.isComplete) {
      this.completedLevels.add(this.currentLevelIndex);
      if (this.currentLevelIndex + 1 < LEVELS.length) {
        this.unlockedLevelIndex = Math.max(this.unlockedLevelIndex, this.currentLevelIndex + 1);
      }
      this.#renderLevelCards();
      this.#setState(GAME_STATES.LEVEL_COMPLETE);
    }
  }

  #handlePointerDown(x, y) {
    if (this.state !== GAME_STATES.PLAYING || !this.harbor) return;

    const clickedCraneBerth = this.harbor.berths.find((b) => b.crane.containsPoint(x, y));
    const clickedShip = this.harbor.ships.find(
      (s) =>
        (s.state === SHIP_STATES.APPROACHING ||
          s.state === SHIP_STATES.WAITING ||
          s.state === SHIP_STATES.DOCKING ||
          (s.state === SHIP_STATES.UNLOADING && !s.assignedCrane)) &&
        s.containsPoint(x, y)
    );

    // 1. If a crane is selected and user clicked a scheduled/docked ship, assign crane -> ship
    if (this.selectedCrane && clickedShip) {
      if (clickedShip.state === SHIP_STATES.DOCKING || clickedShip.state === SHIP_STATES.UNLOADING) {
        const res = this.harbor.assignCraneToShip(this.selectedCrane, clickedShip);
        if (res.ok) {
          this.#setStatus(`Crane ${this.selectedCrane.id} assigned to ${clickedShip.name}.`);
          this.selectedCrane = null;
        } else {
          this.#setStatus(res.reason);
        }
        return;
      }
    }

    // 2. If a scheduled/docked ship is selected and user clicked a crane, assign crane -> ship
    if (
      this.selectedShip &&
      clickedCraneBerth &&
      (this.selectedShip.state === SHIP_STATES.DOCKING ||
        this.selectedShip.state === SHIP_STATES.UNLOADING)
    ) {
      const res = this.harbor.assignCraneToShip(clickedCraneBerth.crane, this.selectedShip);
      if (res.ok) {
        this.#setStatus(
          `Crane ${clickedCraneBerth.crane.id} assigned to ${this.selectedShip.name}.`
        );
        this.selectedShip = null;
      } else {
        this.#setStatus(res.reason);
      }
      return;
    }

    // 3. Select a ship
    if (clickedShip) {
      this.selectedCrane = null;
      this.selectedShip = clickedShip;
      const hint =
        clickedShip.state === SHIP_STATES.DOCKING || clickedShip.state === SHIP_STATES.UNLOADING
          ? 'Click its berth crane (or press C) to assign cargo crane.'
          : 'Click an available berth (or press Enter) to schedule.';
      this.#setStatus(`${clickedShip.getSummary()} — ${hint}`);
      return;
    }

    // 4. If a ship is selected, check if user clicked an available berth
    if (this.selectedShip) {
      const clickedBerth = this.harbor.berths.find((b) => b.containsPoint(x, y));
      if (clickedBerth) {
        const res = this.harbor.assignShipToBerth(this.selectedShip, clickedBerth);
        if (res.ok) {
          this.#setStatus(
            `${this.selectedShip.name} scheduled for ${clickedBerth.label}. Now assign Crane ${clickedBerth.crane.id}.`
          );
          this.selectedShip = null;
        } else {
          this.#setStatus(res.reason);
        }
        return;
      }

      // Clicked open water: deselect ship
      this.selectedShip = null;
      this.#setStatus('Selection cleared.');
      return;
    }

    // 5. Select a crane
    if (clickedCraneBerth) {
      this.selectedCrane = clickedCraneBerth.crane;
      this.#setStatus(
        `${this.selectedCrane.getSummary()} — Click a scheduled/docked ship in ${this.selectedCrane.berth.label} or use A/D.`
      );
      return;
    }

    // 6. If a crane is selected, move it along its rail (strictly clamped to assigned zone)
    if (this.selectedCrane) {
      const result = this.selectedCrane.setTargetWorldPoint(x, y);
      if (!result.inZone || result.clamped) {
        this.#setStatus(
          `Crane ${this.selectedCrane.id} restricted to its assigned working zone (clamped to rail limit).`
        );
      } else {
        this.#setStatus(
          `Crane ${this.selectedCrane.id} positioning along ${this.selectedCrane.berth.label} rail.`
        );
      }
    }
  }

  #clearSelection() {
    if (this.selectedShip || this.selectedCrane) {
      this.selectedShip = null;
      this.selectedCrane = null;
      this.#setStatus('Selection cleared.');
    }
  }

  #applyHeldKeyControls(rawDt) {
    if (!this.selectedCrane) return;
    const moveStep = 85 * rawDt;
    if (this.input.isKeyDown('arrowleft') || this.input.isKeyDown('a')) {
      this.selectedCrane.moveBy(-moveStep);
    }
    if (this.input.isKeyDown('arrowright') || this.input.isKeyDown('d')) {
      this.selectedCrane.moveBy(moveStep);
    }
  }

  #handleKeyDown(key, event) {
    if (key === ' ' && (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED)) {
      event.preventDefault();
      this.togglePause();
    } else if (key === '1' && this.state === GAME_STATES.PLAYING) {
      this.setTimeScale(1);
    } else if (key === '2' && this.state === GAME_STATES.PLAYING) {
      this.setTimeScale(2);
    } else if (key === 'Tab' && this.state === GAME_STATES.PLAYING && this.harbor) {
      event.preventDefault();
      const assignable = this.harbor.ships.filter(
        (s) => s.state === SHIP_STATES.APPROACHING || s.state === SHIP_STATES.WAITING
      );
      if (assignable.length > 0) {
        const idx = assignable.indexOf(this.selectedShip);
        this.selectedCrane = null;
        this.selectedShip = assignable[(idx + 1) % assignable.length];
        this.#setStatus(`${this.selectedShip.getSummary()} — Press Enter or click a berth.`);
      }
    } else if (key === 'Enter' && this.state === GAME_STATES.PLAYING && this.selectedShip && this.harbor) {
      const preferred = this.selectedShip.requestedDestination;
      const targetBerth =
        preferred && preferred.isAvailable()
          ? preferred
          : this.harbor.berths.find((b) => b.isAvailable());
      if (targetBerth) {
        const res = this.harbor.assignShipToBerth(this.selectedShip, targetBerth);
        if (res.ok) {
          this.#setStatus(`${this.selectedShip.name} scheduled for ${targetBerth.label}.`);
          this.selectedShip = null;
        } else {
          this.#setStatus(res.reason);
        }
      } else {
        this.#setStatus('No open berths available right now.');
      }
    } else if ((key === 'c' || key === 'C') && this.state === GAME_STATES.PLAYING && this.selectedShip && this.harbor) {
      if (this.selectedShip.assignedBerth) {
        const crane = this.selectedShip.assignedBerth.crane;
        const res = this.harbor.assignCraneToShip(crane, this.selectedShip);
        if (res.ok) {
          this.#setStatus(`Crane ${crane.id} assigned to ${this.selectedShip.name}.`);
          this.selectedShip = null;
        } else {
          this.#setStatus(res.reason);
        }
      } else {
        this.#setStatus('Schedule this ship to a berth before assigning a crane.');
      }
    } else if (key === 'Escape') {
      if (this.selectedShip || this.selectedCrane) {
        this.#clearSelection();
      } else if (this.state === GAME_STATES.PLAYING || this.state === GAME_STATES.PAUSED) {
        this.togglePause();
      }
    }
  }

  #setState(nextState) {
    this.state = nextState;

    this.dom.hud.classList.toggle(
      'hidden',
      nextState === GAME_STATES.MENU || nextState === GAME_STATES.LEVEL_SELECT
    );
    this.dom.statusBar.classList.toggle('hidden', nextState !== GAME_STATES.PLAYING);
    this.dom.schedulePanel.classList.toggle('hidden', nextState !== GAME_STATES.PLAYING);
    if (nextState !== GAME_STATES.PLAYING) {
      this.dom.tutorialBanner.classList.add('hidden');
      this.dom.congestionBanner.classList.add('hidden');
    }

    // Recalculate canvas dimensions after sidebar visibility changes
    this.renderer.resize();
    if (this.harbor) {
      this.harbor.updateLayout(this.renderer.width, this.renderer.height);
    }

    this.dom.overlayMenu.classList.toggle('hidden', nextState !== GAME_STATES.MENU);
    this.dom.overlayInstructions.classList.toggle('hidden', nextState !== 'INSTRUCTIONS');
    this.dom.overlayLevels.classList.toggle('hidden', nextState !== GAME_STATES.LEVEL_SELECT);

    const showModal =
      nextState === GAME_STATES.PAUSED ||
      nextState === GAME_STATES.LEVEL_COMPLETE ||
      nextState === GAME_STATES.GAME_OVER;
    this.dom.overlayModal.classList.toggle('hidden', !showModal);

    if (showModal) {
      this.#renderModal(nextState);
    }
  }

  #renderModal(state) {
    const level = LEVELS[this.currentLevelIndex];
    const actions = this.dom.modalActions;
    actions.innerHTML = '';

    if (state === GAME_STATES.PAUSED) {
      this.dom.modalEyebrow.textContent = `${GAME_META.name.toUpperCase()} • ${level.name.toUpperCase()}`;
      this.dom.modalTitle.textContent = 'Simulation Paused';
      this.dom.modalMessage.textContent = 'Press Space or Resume to continue harbor operations.';

      actions.appendChild(
        this.#createBtn('Resume', 'primary-btn', () => this.togglePause())
      );
      actions.appendChild(
        this.#createBtn('Restart Level', 'ghost-btn', () =>
          this.startLevel(this.currentLevelIndex)
        )
      );
      actions.appendChild(
        this.#createBtn('Level Select', 'ghost-btn', () =>
          this.#setState(GAME_STATES.LEVEL_SELECT)
        )
      );
    } else if (state === GAME_STATES.LEVEL_COMPLETE) {
      const hasNext = this.currentLevelIndex < LEVELS.length - 1;
      const remMins = String(Math.floor(this.harbor.remainingTime / 60)).padStart(2, '0');
      const remSecs = String(Math.floor(this.harbor.remainingTime % 60)).padStart(2, '0');
      this.dom.modalEyebrow.textContent = 'SHIFT RESULTS';
      this.dom.modalTitle.textContent = `${level.name} Complete`;
      this.dom.modalMessage.textContent =
        `Completed Ships: ${this.harbor.shipsCleared}/${level.targetShips} • ` +
        `Cargo Ops: ${this.harbor.cargoCompletedCount} • ` +
        `Congestion Incidents: ${this.harbor.congestionIncidents} • ` +
        `Time Left: ${remMins}:${remSecs} • ` +
        `Score: $${this.harbor.funds} (${Math.round(this.harbor.reputation)}% Rep)`;

      if (hasNext) {
        actions.appendChild(
          this.#createBtn('Proceed to Level 2', 'primary-btn', () =>
            this.startLevel(this.currentLevelIndex + 1)
          )
        );
      }
      actions.appendChild(
        this.#createBtn('Restart Level', 'ghost-btn', () =>
          this.startLevel(this.currentLevelIndex)
        )
      );
      actions.appendChild(
        this.#createBtn('Level Select', 'ghost-btn', () =>
          this.#setState(GAME_STATES.LEVEL_SELECT)
        )
      );
      actions.appendChild(
        this.#createBtn('Main Menu', 'ghost-btn', () => {
          this.harbor = null;
          this.#setState(GAME_STATES.MENU);
        })
      );
    } else if (state === GAME_STATES.GAME_OVER) {
      const timedOut = this.harbor && this.harbor.remainingTime <= 0;
      this.dom.modalEyebrow.textContent = timedOut
        ? 'SHIFT DEADLINE EXPIRED'
        : 'PORT AUTHORITY SHUTDOWN';
      this.dom.modalTitle.textContent = timedOut
        ? 'Time Limit Reached'
        : 'Reputation Collapsed';
      this.dom.modalMessage.textContent = timedOut
        ? `${level.name} shift ended with ${this.harbor.cargoCompletedCount}/${level.targetShips} cargo tasks completed and ${this.harbor.congestionIncidents} congestion incidents.`
        : `${level.name} failed due to excessive delays, congestion, or traffic incidents.`;

      actions.appendChild(
        this.#createBtn('Retry Level', 'primary-btn', () =>
          this.startLevel(this.currentLevelIndex)
        )
      );
      actions.appendChild(
        this.#createBtn('Level Select', 'ghost-btn', () =>
          this.#setState(GAME_STATES.LEVEL_SELECT)
        )
      );
      actions.appendChild(
        this.#createBtn('Main Menu', 'ghost-btn', () => {
          this.harbor = null;
          this.#setState(GAME_STATES.MENU);
        })
      );
    }
  }

  #createBtn(label, className, onClick) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = className;
    btn.textContent = label;
    btn.addEventListener('click', onClick);
    return btn;
  }

  #renderLevelCards() {
    this.dom.levelGrid.innerHTML = '';
    LEVELS.forEach((level, idx) => {
      const isCompleted = this.completedLevels.has(idx);
      const isUnlocked = idx <= this.unlockedLevelIndex;
      const statusLabel = isCompleted ? 'COMPLETED ✓' : isUnlocked ? 'UNLOCKED' : 'LOCKED';

      const card = document.createElement('button');
      card.type = 'button';
      card.className = 'level-card';
      card.disabled = !isUnlocked;
      card.innerHTML = `
        <span class="level-card-num">LEVEL ${level.id} • ${statusLabel}</span>
        <span class="level-card-title">${level.name}</span>
        <span class="level-card-desc">${level.description}</span>
        <span class="level-card-meta">Target: ${level.targetShips} ships • ${level.berths.length} berths • ${level.timeLimit}s</span>
      `;
      card.addEventListener('click', () => {
        if (isUnlocked) this.startLevel(idx);
      });
      this.dom.levelGrid.appendChild(card);
    });
  }

  #syncHud() {
    if (!this.harbor) return;
    const level = LEVELS[this.currentLevelIndex];
    const availCranes = this.harbor.berths.filter((b) => b.crane.isAvailable()).length;
    const occupiedDocks = this.harbor.berths.filter((b) => !b.isAvailable()).length;

    this.dom.hudLevel.textContent = `${level.id}. ${level.name}`;
    this.dom.hudReputation.textContent = `${Math.round(this.harbor.reputation)}%`;
    this.dom.hudFunds.textContent = `$${this.harbor.funds}`;
    this.dom.hudCleared.textContent = `${this.harbor.shipsCleared}/${level.targetShips} (${this.harbor.ships.length} act)`;
    this.dom.hudCranes.textContent = `${availCranes} / ${this.harbor.berths.length}`;
    this.dom.hudDocks.textContent = `${occupiedDocks} / ${this.harbor.berths.length}`;
    this.dom.hudCongestion.textContent = `${this.harbor.congestionLevel} (${this.harbor.congestionScore}%)`;
    this.dom.hudCongestion.style.color =
      this.harbor.congestionLevel === 'CRITICAL' || this.harbor.congestionLevel === 'HIGH'
        ? '#fca5a5'
        : this.harbor.congestionLevel === 'MODERATE'
          ? '#fde68a'
          : '#86efac';

    const tut = this.harbor.getTutorialPrompt();
    if (tut && this.state === GAME_STATES.PLAYING) {
      this.dom.tutorialBanner.textContent = tut;
      this.dom.tutorialBanner.classList.remove('hidden');
    } else {
      this.dom.tutorialBanner.classList.add('hidden');
    }

    if (
      (this.harbor.congestionLevel === 'HIGH' || this.harbor.congestionLevel === 'CRITICAL') &&
      this.state === GAME_STATES.PLAYING
    ) {
      const d = this.harbor.congestionDetails;
      const parts = [];
      if (d.overlappingShips > 0) parts.push(`${d.overlappingShips} overlap`);
      if (d.blockedRoutes > 0) parts.push(`${d.blockedRoutes} blocked route`);
      if (d.craneConflicts > 0) parts.push(`${d.craneConflicts} crane conflict`);
      if (d.occupiedDocks > 0) parts.push(`${d.occupiedDocks}/${this.harbor.berths.length} docks full`);
      this.dom.congestionBanner.textContent = `CONGESTION ${this.harbor.congestionLevel} (${this.harbor.congestionScore}%): ${parts.join(' • ')} — Score & time penalized`;
      this.dom.congestionBanner.classList.remove('hidden');
    } else {
      this.dom.congestionBanner.classList.add('hidden');
    }

    const mins = String(Math.floor(this.harbor.remainingTime / 60)).padStart(2, '0');
    const secs = String(Math.floor(this.harbor.remainingTime % 60)).padStart(2, '0');
    this.dom.hudTime.textContent = `${mins}:${secs}`;

    this.#syncSchedulePanel();
  }

  #syncSchedulePanel() {
    if (!this.harbor) return;
    const sig = [
      this.selectedShip?.id ?? 0,
      this.selectedCrane?.id ?? '',
      this.harbor.scheduledCount,
      this.harbor.dockedCount,
      this.harbor.cargoCompletedCount,
      ...this.harbor.berths.map((b) => `${b.crane.id}:${b.crane.state}:${b.crane.assignedShip?.id ?? 0}`),
      ...this.harbor.ships.map((s) => `${s.id}:${s.state}:${s.getSchedulingStatus()}:${Math.ceil(s.patienceRemaining)}`),
    ].join('|');

    if (sig === this.lastScheduleSig) return;
    this.lastScheduleSig = sig;

    const objList = this.dom.objectivesList;
    if (objList && this.harbor) {
      objList.innerHTML = '';
      for (const obj of this.harbor.getObjectives()) {
        const done = obj.current >= obj.target;
        const div = document.createElement('div');
        div.className = `objective-item${done ? ' done' : ''}`;
        div.innerHTML = `<span>${done ? '✓' : '○'} ${obj.label}</span><span>${obj.current}/${obj.target}</span>`;
        objList.appendChild(div);
      }
    }

    const craneList = this.dom.craneList;
    if (craneList && this.harbor) {
      craneList.innerHTML = '';
      for (const berth of this.harbor.berths) {
        const crane = berth.crane;
        const avail = crane.isAvailable();
        const row = document.createElement('button');
        row.type = 'button';
        row.className = `schedule-row${crane === this.selectedCrane ? ' selected' : ''}`;
        row.innerHTML = `
          <span class="sched-name">${crane.id} (${berth.label})</span>
          <span class="sched-dest">${crane.getTaskLabel()}</span>
          <span class="sched-status ${avail ? 'AVAIL' : 'BUSY'}">${avail ? 'AVAIL' : 'BUSY'}</span>
        `;
        row.addEventListener('click', () => {
          if (
            this.selectedShip &&
            (this.selectedShip.state === SHIP_STATES.DOCKING ||
              this.selectedShip.state === SHIP_STATES.UNLOADING)
          ) {
            const res = this.harbor.assignCraneToShip(crane, this.selectedShip);
            if (res.ok) {
              this.#setStatus(`Crane ${crane.id} assigned to ${this.selectedShip.name}.`);
              this.selectedShip = null;
            } else {
              this.#setStatus(res.reason);
            }
          } else {
            this.selectedShip = null;
            this.selectedCrane = crane;
            this.#setStatus(crane.getSummary());
          }
        });
        craneList.appendChild(row);
      }
    }

    const list = this.dom.scheduleList;
    if (!list || !this.harbor) return;

    list.innerHTML = '';
    for (const ship of this.harbor.ships) {
      const status = ship.getSchedulingStatus();
      const statusClass = status.replace(/\s+/g, '');
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `schedule-row${ship === this.selectedShip ? ' selected' : ''}`;
      const deadlineText =
        ship.state === SHIP_STATES.WAITING || ship.state === SHIP_STATES.APPROACHING || ship.state === SHIP_STATES.DOCKING
          ? ` (${Math.ceil(ship.patienceRemaining)}s)`
          : '';
      row.innerHTML = `
        <span class="sched-prio ${ship.priority}">${ship.isEmergency ? 'EMG' : ship.priority}</span>
        <span class="sched-name">${ship.name}</span>
        <span class="sched-dest">→ ${ship.destinationLabel}${deadlineText}</span>
        <span class="sched-status ${statusClass}">${status}</span>
      `;
      row.addEventListener('click', () => {
        if (this.selectedCrane && (ship.state === SHIP_STATES.DOCKING || ship.state === SHIP_STATES.UNLOADING)) {
          const res = this.harbor.assignCraneToShip(this.selectedCrane, ship);
          if (res.ok) {
            this.#setStatus(`Crane ${this.selectedCrane.id} assigned to ${ship.name}.`);
            this.selectedCrane = null;
          } else {
            this.#setStatus(res.reason);
          }
        } else {
          this.selectedCrane = null;
          this.selectedShip = ship;
          this.#setStatus(ship.getSummary());
        }
      });
      list.appendChild(row);
    }
  }

  #setStatus(text) {
    this.dom.statusText.textContent = text;
  }

  #cacheDom() {
    this.dom = {
      hud: document.getElementById('hud'),
      hudLevel: document.getElementById('hud-level'),
      hudReputation: document.getElementById('hud-reputation'),
      hudFunds: document.getElementById('hud-funds'),
      hudCleared: document.getElementById('hud-cleared'),
      hudCranes: document.getElementById('hud-cranes'),
      hudDocks: document.getElementById('hud-docks'),
      hudCongestion: document.getElementById('hud-congestion'),
      hudTime: document.getElementById('hud-time'),
      tutorialBanner: document.getElementById('tutorial-banner'),
      congestionBanner: document.getElementById('congestion-banner'),
      btnSpeed1x: document.getElementById('btn-speed-1x'),
      btnSpeed2x: document.getElementById('btn-speed-2x'),
      btnMute: document.getElementById('btn-mute'),
      btnPause: document.getElementById('btn-pause'),
      btnMenu: document.getElementById('btn-menu'),
      statusBar: document.getElementById('status-bar'),
      statusText: document.getElementById('status-text'),
      schedulePanel: document.getElementById('schedule-panel'),
      objectivesList: document.getElementById('objectives-list'),
      craneList: document.getElementById('crane-list'),
      scheduleList: document.getElementById('schedule-list'),
      overlayMenu: document.getElementById('overlay-menu'),
      overlayInstructions: document.getElementById('overlay-instructions'),
      overlayLevels: document.getElementById('overlay-levels'),
      overlayModal: document.getElementById('overlay-modal'),
      levelGrid: document.getElementById('level-grid'),
      modalEyebrow: document.getElementById('modal-eyebrow'),
      modalTitle: document.getElementById('modal-title'),
      modalMessage: document.getElementById('modal-message'),
      modalActions: document.getElementById('modal-actions'),
      btnQuickPlay: document.getElementById('btn-quick-play'),
      btnPlay: document.getElementById('btn-play'),
      btnInstructions: document.getElementById('btn-instructions'),
      btnCloseInstructions: document.getElementById('btn-close-instructions'),
      btnExit: document.getElementById('btn-exit'),
      btnBackMenu: document.getElementById('btn-back-menu'),
    };
  }

  #bindUi() {
    this.dom.btnQuickPlay.addEventListener('click', () =>
      this.startLevel(this.unlockedLevelIndex)
    );
    this.dom.btnPlay.addEventListener('click', () => {
      this.#renderLevelCards();
      this.#setState(GAME_STATES.LEVEL_SELECT);
    });
    this.dom.btnInstructions.addEventListener('click', () =>
      this.#setState('INSTRUCTIONS')
    );
    this.dom.btnCloseInstructions.addEventListener('click', () =>
      this.#setState(GAME_STATES.MENU)
    );
    this.dom.btnExit.addEventListener('click', () => {
      this.harbor = null;
      this.#setState(GAME_STATES.MENU);
      this.dom.btnExit.textContent = 'Exited to Standby';
      setTimeout(() => {
        this.dom.btnExit.textContent = 'Exit';
      }, 1500);
    });
    this.dom.btnBackMenu.addEventListener('click', () =>
      this.#setState(GAME_STATES.MENU)
    );
    this.dom.btnSpeed1x.addEventListener('click', () => this.setTimeScale(1));
    this.dom.btnSpeed2x.addEventListener('click', () => this.setTimeScale(2));
    this.dom.btnMute.addEventListener('click', () => {
      this.sound.unlock();
      const muted = this.sound.toggleMute();
      this.dom.btnMute.textContent = muted ? 'Muted' : 'Sound';
    });
    this.dom.btnPause.addEventListener('click', () => this.togglePause());
    this.dom.btnMenu.addEventListener('click', () =>
      this.#setState(GAME_STATES.LEVEL_SELECT)
    );
  }
}
