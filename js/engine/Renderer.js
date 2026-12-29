import { SHIP_STATES } from '../entities/Ship.js';

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this.elapsed = 0;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(320, rect.width);
    this.height = Math.max(240, rect.height);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  render(harbor, { selectedShip = null, hoverPos = null, dt = 0.016 } = {}) {
    this.elapsed += dt;
    const ctx = this.ctx;

    this.#drawWater(ctx);
    this.#drawShippingLanes(ctx);

    if (!harbor) {
      return;
    }

    this.#drawQuayWalls(ctx, harbor);
    this.#drawBerths(ctx, harbor.berths, selectedShip, hoverPos);

    if (selectedShip && hoverPos) {
      this.#drawPreviewRoute(ctx, selectedShip, hoverPos);
    }

    for (const ship of harbor.ships) {
      this.#drawShipWake(ctx, ship);
    }
    for (const ship of harbor.ships) {
      this.#drawShip(ctx, ship, ship === selectedShip);
    }
  }

  #drawWater(ctx) {
    const grad = ctx.createLinearGradient(0, 0, 0, this.height);
    grad.addColorStop(0, '#0a2239');
    grad.addColorStop(0.55, '#071a2d');
    grad.addColorStop(1, '#04101d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, this.width, this.height);

    // Subtle animated wave crests
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.06)';
    ctx.lineWidth = 1.5;
    const spacing = 48;
    const offset = (this.elapsed * 14) % spacing;

    for (let y = offset; y < this.height; y += spacing) {
      ctx.beginPath();
      for (let x = 0; x <= this.width; x += 60) {
        const waveY = y + Math.sin(x * 0.015 + this.elapsed * 1.1) * 4;
        if (x === 0) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  #drawShippingLanes(ctx) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.setLineDash([10, 12]);
    ctx.lineWidth = 2;

    const leftLane = this.width * 0.16;
    const rightLane = this.width * 0.84;

    ctx.beginPath();
    ctx.moveTo(leftLane, this.height * 0.56);
    ctx.lineTo(leftLane, this.height);
    ctx.moveTo(rightLane, this.height * 0.56);
    ctx.lineTo(rightLane, this.height);
    ctx.stroke();

    // Waiting anchorage zone line
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.16)';
    ctx.beginPath();
    ctx.moveTo(leftLane, this.height * 0.62);
    ctx.lineTo(rightLane, this.height * 0.62);
    ctx.stroke();
    ctx.restore();
  }

  #drawQuayWalls(ctx, harbor) {
    ctx.save();
    ctx.fillStyle = '#1e293b';
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;

    // Top main pier
    const topWallH = this.height * 0.13;
    ctx.fillRect(0, 0, this.width, topWallH);
    ctx.beginPath();
    ctx.moveTo(0, topWallH);
    ctx.lineTo(this.width, topWallH);
    ctx.stroke();

    // Side piers if any berth sits near left or right edge
    const hasLeft = harbor.berths.some((b) => b.nx < 0.2);
    const hasRight = harbor.berths.some((b) => b.nx > 0.8);

    if (hasLeft) {
      const w = this.width * 0.085;
      ctx.fillRect(0, topWallH, w, this.height * 0.65);
      ctx.strokeRect(0, topWallH, w, this.height * 0.65);
    }
    if (hasRight) {
      const w = this.width * 0.085;
      ctx.fillRect(this.width - w, topWallH, w, this.height * 0.65);
      ctx.strokeRect(this.width - w, topWallH, w, this.height * 0.65);
    }
    ctx.restore();
  }

  #drawBerths(ctx, berths, selectedShip, hoverPos) {
    for (const berth of berths) {
      const available = berth.isAvailable();
      const isHovered = hoverPos ? berth.containsPoint(hoverPos.x, hoverPos.y) : false;

      ctx.save();
      ctx.translate(berth.x, berth.y);
      ctx.rotate(berth.angle);

      // Berth slip box
      ctx.fillStyle = available
        ? isHovered && selectedShip
          ? 'rgba(34, 197, 94, 0.28)'
          : 'rgba(34, 197, 94, 0.12)'
        : 'rgba(245, 158, 11, 0.14)';
      ctx.strokeStyle = available
        ? selectedShip
          ? '#4ade80'
          : 'rgba(74, 222, 128, 0.55)'
        : 'rgba(245, 158, 11, 0.6)';
      ctx.lineWidth = isHovered && selectedShip ? 2.5 : 1.5;

      ctx.beginPath();
      ctx.roundRect(-berth.width / 2, -berth.height / 2, berth.width, berth.height, 6);
      ctx.fill();
      ctx.stroke();

      // Crane gantry indicator
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(-14, -berth.height / 2 - 8, 28, 6);

      ctx.restore();

      // Label
      ctx.save();
      ctx.fillStyle = available ? '#bbf7d0' : '#fde68a';
      ctx.font = '600 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(berth.label, berth.x, berth.y + berth.height * 0.72 + 12);
      ctx.restore();
    }
  }

  #drawPreviewRoute(ctx, ship, hoverPos) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.5)';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 6]);
    ctx.beginPath();
    ctx.moveTo(ship.x, ship.y);
    ctx.lineTo(hoverPos.x, hoverPos.y);
    ctx.stroke();
    ctx.restore();
  }

  #drawShipWake(ctx, ship) {
    if (ship.wake.length === 0) return;
    ctx.save();
    for (const pt of ship.wake) {
      if (pt.alpha <= 0) continue;
      ctx.fillStyle = `rgba(186, 230, 253, ${pt.alpha * 0.4})`;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  #drawShip(ctx, ship, isSelected) {
    const { length, width, color, accent } = ship.type;

    // Assigned route line
    if (ship.assignedBerth && ship.state === SHIP_STATES.DOCKING) {
      ctx.save();
      ctx.strokeStyle = 'rgba(74, 222, 128, 0.42)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 5]);
      ctx.beginPath();
      ctx.moveTo(ship.x, ship.y);
      ctx.lineTo(ship.assignedBerth.x, ship.assignedBerth.y);
      ctx.stroke();
      ctx.restore();
    }

    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);

    // Selection ring
    if (isSelected) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, length * 0.72, width * 0.95, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Hull
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(length * 0.5, 0);
    ctx.lineTo(length * 0.2, -width * 0.5);
    ctx.lineTo(-length * 0.45, -width * 0.5);
    ctx.lineTo(-length * 0.5, 0);
    ctx.lineTo(-length * 0.45, width * 0.5);
    ctx.lineTo(length * 0.2, width * 0.5);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    // Superstructure / bridge
    ctx.fillStyle = accent;
    ctx.fillRect(-length * 0.34, -width * 0.28, length * 0.22, width * 0.56);

    ctx.restore();

    // Status bars above ship
    const barW = 38;
    const barH = 5;
    const barX = ship.x - barW / 2;
    const barY = ship.y - Math.max(length, width) * 0.55 - 8;

    if (ship.state === SHIP_STATES.UNLOADING) {
      this.#drawBar(ctx, barX, barY, barW, barH, ship.unloadProgress, '#22c55e');
    } else if (ship.state === SHIP_STATES.WAITING || ship.state === SHIP_STATES.DOCKING) {
      const ratio = Math.max(0, ship.patienceRemaining / ship.maxPatience);
      const barColor = ratio > 0.5 ? '#38bdf8' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
      this.#drawBar(ctx, barX, barY, barW, barH, ratio, barColor);
    }
  }

  #drawBar(ctx, x, y, w, h, progress, color) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, progress)), h);
    ctx.restore();
  }
}
