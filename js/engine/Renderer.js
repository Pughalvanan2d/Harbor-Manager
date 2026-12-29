import { SHIP_STATES } from '../entities/Ship.js';

const ZONES = {
  HUD_CLEARANCE: 0.085,
  YARD_BOTTOM: 0.185,
  APRON_BOTTOM: 0.245,
  ANCHORAGE_TOP: 0.60,
  ANCHORAGE_BOTTOM: 0.77,
  WEST_YARD_W: 0.075,
  WEST_APRON_W: 0.125,
  EAST_APRON_X: 0.875,
  EAST_YARD_X: 0.925,
  INBOUND_L: 0.29,
  INBOUND_R: 0.45,
  OUTBOUND_L: 0.55,
  OUTBOUND_R: 0.71,
};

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

  render(harbor, { selectedShip = null, selectedCrane = null, hoverPos = null, dt = 0.016 } = {}) {
    this.elapsed += dt;
    const ctx = this.ctx;

    const hasLeft = harbor ? harbor.berths.some((b) => b.nx < 0.22) : false;
    const hasRight = harbor ? harbor.berths.some((b) => b.nx > 0.78) : false;

    this.#drawSeaZones(ctx, hasLeft, hasRight);
    this.#drawShippingLanes(ctx);
    this.#drawAnchorageZone(ctx);
    this.#drawLandZones(ctx, hasLeft, hasRight);

    if (!harbor) {
      return;
    }

    this.#drawBerthsAndCranes(
      ctx,
      harbor.berths,
      harbor.ships,
      selectedShip,
      selectedCrane,
      hoverPos
    );

    if (selectedShip && hoverPos) {
      this.#drawPreviewRoute(ctx, selectedShip, hoverPos);
    }

    for (const ship of harbor.ships) {
      this.#drawShipWake(ctx, ship);
    }
    for (const ship of harbor.ships) {
      this.#drawShip(ctx, ship, ship === selectedShip);
    }

    this.#drawCollisionAlerts(ctx, harbor.collisionAlerts);
    this.#drawCompletionAlerts(ctx, harbor.completionAlerts);
    this.#drawOverlapWarnings(ctx, harbor.ships);
    this.#drawZoneLegend(ctx);
  }

  #drawSeaZones(ctx, hasLeft, hasRight) {
    const w = this.width;
    const h = this.height;

    // 1. Outer Sea / Deep Approach (full background base)
    ctx.fillStyle = '#041526';
    ctx.fillRect(0, 0, w, h);

    // 2. Inner Harbor Basin (protected maneuvering water)
    const basinX = hasLeft ? w * ZONES.WEST_APRON_W : 0;
    const basinRight = hasRight ? w * ZONES.EAST_APRON_X : w;
    const basinY = h * ZONES.APRON_BOTTOM;
    const basinH = h * (ZONES.ANCHORAGE_TOP - ZONES.APRON_BOTTOM);

    ctx.fillStyle = '#0c2f4d';
    ctx.fillRect(basinX, basinY, basinRight - basinX, basinH);

    // Subtle animated wave crests across water
    ctx.save();
    ctx.strokeStyle = 'rgba(125, 211, 252, 0.055)';
    ctx.lineWidth = 1.5;
    const spacing = 46;
    const offset = (this.elapsed * 12) % spacing;

    for (let y = basinY + offset; y < h; y += spacing) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 64) {
        const waveY = y + Math.sin(x * 0.015 + this.elapsed * 1.1) * 3.5;
        if (x === 0) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Inner basin boundary & label
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.28)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(basinX, h * ZONES.ANCHORAGE_TOP);
    ctx.lineTo(basinRight, h * ZONES.ANCHORAGE_TOP);
    ctx.stroke();

    ctx.fillStyle = 'rgba(147, 197, 253, 0.45)';
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('INNER HARBOR BASIN', (basinX + basinRight) / 2, h * 0.44);
    ctx.fillText('OUTER SEA APPROACH', w * 0.14, h * 0.88);
    ctx.fillText('OUTER SEA APPROACH', w * 0.86, h * 0.88);
    ctx.restore();
  }

  #drawAnchorageZone(ctx) {
    const w = this.width;
    const h = this.height;
    const x = w * 0.21;
    const y = h * ZONES.ANCHORAGE_TOP;
    const boxW = w * 0.58;
    const boxH = h * (ZONES.ANCHORAGE_BOTTOM - ZONES.ANCHORAGE_TOP);

    ctx.save();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.55)';
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 6]);
    ctx.fillRect(x, y, boxW, boxH);
    ctx.strokeRect(x, y, boxW, boxH);

    // Corner anchorage buoys
    const corners = [
      [x, y],
      [x + boxW, y],
      [x, y + boxH],
      [x + boxW, y + boxH],
    ];
    for (const [bx, by] of corners) {
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(bx, by, 4, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(253, 230, 138, 0.72)';
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ANCHORAGE / WAITING ZONE', x + boxW / 2, y + 16);
    ctx.restore();
  }

  #drawShippingLanes(ctx) {
    const w = this.width;
    const h = this.height;
    const topY = h * ZONES.ANCHORAGE_BOTTOM;
    const laneH = h - topY;

    // Inbound Lane (left-center, emerald/cyan)
    const inX = w * ZONES.INBOUND_L;
    const inW = w * (ZONES.INBOUND_R - ZONES.INBOUND_L);
    this.#drawLane(ctx, inX, topY, inW, laneH, {
      fill: 'rgba(16, 185, 129, 0.10)',
      stroke: 'rgba(52, 211, 153, 0.65)',
      buoyColor: '#34d399',
      label: 'INBOUND LANE',
      direction: -1,
    });

    // Outbound Lane (right-center, coral/red)
    const outX = w * ZONES.OUTBOUND_L;
    const outW = w * (ZONES.OUTBOUND_R - ZONES.OUTBOUND_L);
    this.#drawLane(ctx, outX, topY, outW, laneH, {
      fill: 'rgba(244, 63, 94, 0.09)',
      stroke: 'rgba(251, 113, 133, 0.65)',
      buoyColor: '#fb7185',
      label: 'OUTBOUND LANE',
      direction: 1,
    });
  }

  #drawLane(ctx, x, y, w, h, { fill, stroke, buoyColor, label, direction }) {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);

    // Dashed channel boundaries
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + h);
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();

    // Channel buoys
    ctx.setLineDash([]);
    for (let by = y + 24; by < y + h - 10; by += 48) {
      ctx.fillStyle = buoyColor;
      ctx.beginPath();
      ctx.arc(x, by, 3.5, 0, Math.PI * 2);
      ctx.arc(x + w, by, 3.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Directional chevrons
    const cx = x + w / 2;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    for (let cy = y + 44; cy < y + h - 16; cy += 46) {
      ctx.beginPath();
      ctx.moveTo(cx - 10, cy - direction * 6);
      ctx.lineTo(cx, cy + direction * 6);
      ctx.lineTo(cx + 10, cy - direction * 6);
      ctx.stroke();
    }

    // Lane Label
    ctx.fillStyle = buoyColor;
    ctx.font = '700 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, y + 16);
    ctx.restore();
  }

  #drawLandZones(ctx, hasLeft, hasRight) {
    const w = this.width;
    const h = this.height;

    const hudY = h * ZONES.HUD_CLEARANCE;
    const yardH = h * (ZONES.YARD_BOTTOM - ZONES.HUD_CLEARANCE);
    const apronY = h * ZONES.YARD_BOTTOM;
    const apronH = h * (ZONES.APRON_BOTTOM - ZONES.YARD_BOTTOM);

    // Top HUD backdrop strip (land/roadway)
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, w, hudY);

    // --- NORTH CONTAINER YARD ---
    const northX = hasLeft ? w * ZONES.WEST_YARD_W : 0;
    const northW = (hasRight ? w * ZONES.EAST_YARD_X : w) - northX;
    this.#drawContainerYard(ctx, northX, hudY, northW, yardH, 'CONTAINER YARD (NORTH)');

    // --- NORTH DOCK APRON ---
    const apronX = hasLeft ? w * ZONES.WEST_YARD_W : 0;
    const apronW = (hasRight ? w * ZONES.EAST_YARD_X : w) - apronX;
    this.#drawDockApron(ctx, apronX, apronY, apronW, apronH, 'bottom');

    // --- WEST PIER (if active) ---
    if (hasLeft) {
      const sideTop = hudY;
      const sideH = h * 0.68 - sideTop;
      const wyW = w * ZONES.WEST_YARD_W;
      const waW = w * (ZONES.WEST_APRON_W - ZONES.WEST_YARD_W);
      this.#drawContainerYard(ctx, 0, sideTop, wyW, sideH, 'YARD');
      this.#drawDockApron(ctx, wyW, apronY, waW, sideH - (apronY - sideTop), 'right');
    }

    // --- EAST PIER (if active) ---
    if (hasRight) {
      const sideTop = hudY;
      const sideH = h * 0.68 - sideTop;
      const eyX = w * ZONES.EAST_YARD_X;
      const eyW = w - eyX;
      const eaX = w * ZONES.EAST_APRON_X;
      const eaW = eyX - eaX;
      this.#drawContainerYard(ctx, eyX, sideTop, eyW, sideH, 'YARD');
      this.#drawDockApron(ctx, eaX, apronY, eaW, sideH - (apronY - sideTop), 'left');
    }
  }

  #drawContainerYard(ctx, x, y, w, h, label) {
    ctx.save();
    ctx.fillStyle = '#182230';
    ctx.fillRect(x, y, w, h);

    // Yard perimeter boundary
    ctx.strokeStyle = '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

    // Draw stacked shipping containers inside yard
    const containerColors = ['#ef4444', '#3b82f6', '#10b981', '#f59e0b', '#06b6d4'];
    const pad = 10;
    const cw = 18;
    const ch = 8;
    const gapX = 6;
    const gapY = 5;

    let colorIdx = 0;
    for (let cy = y + 18; cy + ch < y + h - 6; cy += ch + gapY) {
      for (let cx = x + pad; cx + cw < x + w - pad; cx += cw + gapX) {
        // Leave periodic access aisles
        if (Math.floor((cx - x) / (cw + gapX)) % 5 === 4) continue;
        ctx.fillStyle = containerColors[colorIdx % containerColors.length];
        ctx.fillRect(cx, cy, cw, ch);
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.45)';
        ctx.lineWidth = 1;
        ctx.strokeRect(cx, cy, cw, ch);
        colorIdx++;
      }
    }

    // Label badge
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x + 8, y + 3, Math.min(w - 16, 152), 14);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '700 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 12, y + 13);
    ctx.restore();
  }

  #drawDockApron(ctx, x, y, w, h, waterEdge) {
    ctx.save();
    ctx.fillStyle = '#2b394a';
    ctx.fillRect(x, y, w, h);

    // Crane rail tracks
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.5;
    if (waterEdge === 'bottom') {
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.35);
      ctx.lineTo(x + w, y + h * 0.35);
      ctx.moveTo(x, y + h * 0.70);
      ctx.lineTo(x + w, y + h * 0.70);
      ctx.stroke();

      // Hazard coping edge along water
      ctx.fillStyle = '#eab308';
      ctx.fillRect(x, y + h - 4, w, 4);
      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('DOCK APRON & CRANE RAIL', x + 12, y + 13);
    } else if (waterEdge === 'right') {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.4, y);
      ctx.lineTo(x + w * 0.4, y + h);
      ctx.stroke();
      ctx.fillStyle = '#eab308';
      ctx.fillRect(x + w - 4, y, 4, h);
    } else if (waterEdge === 'left') {
      ctx.beginPath();
      ctx.moveTo(x + w * 0.6, y);
      ctx.lineTo(x + w * 0.6, y + h);
      ctx.stroke();
      ctx.fillStyle = '#eab308';
      ctx.fillRect(x, y, 4, h);
    }
    ctx.restore();
  }

  #drawBerthsAndCranes(ctx, berths, ships, selectedShip, selectedCrane, hoverPos) {
    for (const berth of berths) {
      const crane = berth.crane;
      const dockStatus = berth.getDockStatus(ships);
      const available = dockStatus === 'OPEN';
      const isHovered = hoverPos ? berth.containsPoint(hoverPos.x, hoverPos.y) : false;
      const isCraneSelected = crane === selectedCrane;
      const isCraneHovered = hoverPos ? crane.containsPoint(hoverPos.x, hoverPos.y) : false;

      ctx.save();
      ctx.translate(berth.x, berth.y);
      ctx.rotate(berth.angle);

      // 1. Crane Working Zone & Rail Movement Limits
      const zoneLeft = crane.minRailOffset - 12;
      const zoneRight = crane.maxRailOffset + 12;
      const zoneTop = -berth.height / 2 - 40;
      const zoneBottom = berth.height / 2 + 12;

      if (isCraneSelected || isCraneHovered) {
        ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
        ctx.strokeStyle = isCraneSelected
          ? 'rgba(56, 189, 248, 0.85)'
          : 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = isCraneSelected ? 2 : 1.25;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(zoneLeft, zoneTop, zoneRight - zoneLeft, zoneBottom - zoneTop);
        ctx.strokeRect(zoneLeft, zoneTop, zoneRight - zoneLeft, zoneBottom - zoneTop);
        ctx.setLineDash([]);
      }

      // Rail end-stop bumpers (visualizing strict movement limits)
      const railY = -berth.height / 2 - 20;
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.75)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(crane.minRailOffset - 18, railY - 6);
      ctx.lineTo(crane.minRailOffset - 18, railY + 6);
      ctx.moveTo(crane.maxRailOffset + 18, railY - 6);
      ctx.lineTo(crane.maxRailOffset + 18, railY + 6);
      ctx.stroke();

      // 2. Berth water slip & docking status indicator
      const isBlocked = dockStatus === 'BLOCKED';
      ctx.fillStyle = isBlocked
        ? 'rgba(239, 68, 68, 0.20)'
        : available
          ? isHovered && selectedShip
            ? 'rgba(34, 197, 94, 0.32)'
            : 'rgba(34, 197, 94, 0.14)'
          : 'rgba(245, 158, 11, 0.16)';
      ctx.strokeStyle = isBlocked
        ? '#ef4444'
        : available
          ? selectedShip
            ? '#4ade80'
            : 'rgba(74, 222, 128, 0.65)'
          : 'rgba(245, 158, 11, 0.75)';
      ctx.lineWidth = isHovered && selectedShip ? 2.5 : 1.75;

      ctx.beginPath();
      ctx.roundRect(-berth.width / 2, -berth.height / 2, berth.width, berth.height, 6);
      ctx.fill();
      ctx.stroke();

      // Docking signal light (Green = OPEN, Amber = RESERVED/OCCUPIED, Red = BLOCKED)
      const signalColor = isBlocked ? '#ef4444' : available ? '#22c55e' : '#f59e0b';
      ctx.fillStyle = signalColor;
      ctx.beginPath();
      ctx.arc(berth.width / 2 - 7, -berth.height / 2 + 7, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Docking status text inside slip when empty/blocked/reserved
      if (berth.warningTimer > 0) {
        ctx.fillStyle = '#fde047';
        ctx.font = '800 8.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(`CLOSING ${Math.ceil(berth.warningTimer)}s`, 0, 3);
      } else if (dockStatus !== 'OCCUPIED') {
        ctx.fillStyle = isBlocked ? '#fecaca' : available ? '#86efac' : '#fde68a';
        ctx.font = '800 8.5px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(
          isBlocked && berth.restrictionTimer > 0
            ? `BLOCKED ${Math.ceil(berth.restrictionTimer)}s`
            : dockStatus,
          0,
          3
        );
      }

      // 3. Dock Apron Container Drop Pad & Placed Stack
      const dropPadY = -berth.height / 2 - 26;
      const cx = crane.railOffset;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.75)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - 10, dropPadY - 6, 20, 10);
      ctx.strokeRect(cx - 10, dropPadY - 6, 20, 10);

      if (crane.placedContainers > 0) {
        const stackCount = Math.min(3, crane.placedContainers);
        for (let s = 0; s < stackCount; s++) {
          ctx.fillStyle = s === stackCount - 1 ? '#38bdf8' : '#0284c7';
          ctx.fillRect(cx - 7, dropPadY - 4 - s * 2, 14, 6);
        }
      }

      if (crane.placementFlash > 0) {
        ctx.strokeStyle = `rgba(34, 197, 94, ${crane.placementFlash})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, dropPadY - 1, 10 + (1 - crane.placementFlash) * 10, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Ship-to-Shore (STS) Gantry Crane at crane.railOffset
      ctx.save();
      ctx.translate(cx, 0);

      if (isCraneSelected) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.strokeRect(-21, -berth.height / 2 - 30, 42, 22);
      }

      // Crane gantry base on apron
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-16, -berth.height / 2 - 26, 32, 12);
      ctx.strokeStyle = '#78350f';
      ctx.lineWidth = 1;
      ctx.strokeRect(-16, -berth.height / 2 - 26, 32, 12);

      // Crane boom extending from drop pad (-26) over berth slip (+8)
      const boomTop = -berth.height / 2 - 28;
      const boomBottom = 6;
      ctx.fillStyle = '#fbbf24';
      ctx.fillRect(-3.5, boomTop, 7, boomBottom - boomTop);

      // Trolley position along boom (0 = dropPad, 1 = ship hold)
      const trolleyY = boomTop + 6 + crane.trolleyPos * (boomBottom - boomTop - 10);
      const hoistScale = 1 - crane.hoistDepth * 0.28;

      // Carried container (visible during TRANSFER / PICKUP lift / PLACING drop)
      if (crane.carryingContainer) {
        const cw = 15 * hoistScale;
        const ch = 8 * hoistScale;
        ctx.fillStyle = crane.containerColor;
        ctx.fillRect(-cw / 2, trolleyY - ch / 2, cw, ch);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.strokeRect(-cw / 2, trolleyY - ch / 2, cw, ch);
      }

      // Trolley & spreader head
      ctx.fillStyle = crane.hoistDepth > 0.2 ? '#22c55e' : '#e2e8f0';
      ctx.fillRect(-7, trolleyY - 3, 14, 6);

      ctx.restore();
      ctx.restore();

      // Berth & Crane availability + current task label
      ctx.save();
      const craneAvail = crane.isAvailable();
      ctx.fillStyle = craneAvail ? '#86efac' : '#fde68a';
      ctx.font = '700 10.5px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `${berth.label} • ${crane.id} (${craneAvail ? 'AVAIL' : 'BUSY'})`,
        berth.x,
        berth.y + berth.height * 0.72 + 12
      );
      if (!craneAvail || isCraneSelected) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
        ctx.font = '600 9.5px "Segoe UI", sans-serif';
        ctx.fillText(
          crane.getTaskLabel(),
          berth.x,
          berth.y + berth.height * 0.72 + 24
        );
      }
      ctx.restore();
    }
  }

  #drawPreviewRoute(ctx, ship, hoverPos) {
    ctx.save();
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.55)';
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
    for (let i = 0; i < ship.wake.length; i++) {
      const pt = ship.wake[i];
      if (pt.alpha <= 0) continue;
      const radius = 3 + (1 - i / ship.wake.length) * 4.5;
      ctx.strokeStyle = `rgba(186, 230, 253, ${pt.alpha * 0.36})`;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  #drawShip(ctx, ship, isSelected) {
    const { length, width, color, accent } = ship.type;

    // Render active waypoint route for selected, docking, or departing ships
    if (
      ship.route &&
      ship.routeIndex < ship.route.length &&
      (isSelected || ship.state === SHIP_STATES.DOCKING || ship.state === SHIP_STATES.DEPARTING)
    ) {
      ctx.save();
      ctx.strokeStyle =
        ship.state === SHIP_STATES.DEPARTING
          ? 'rgba(251, 113, 133, 0.5)'
          : isSelected
            ? 'rgba(56, 189, 248, 0.75)'
            : 'rgba(74, 222, 128, 0.45)';
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(ship.x, ship.y);
      for (let i = ship.routeIndex; i < ship.route.length; i++) {
        ctx.lineTo(ship.route[i].x, ship.route[i].y);
      }
      ctx.stroke();

      // Waypoint markers
      ctx.setLineDash([]);
      ctx.fillStyle = ctx.strokeStyle;
      for (let i = ship.routeIndex; i < ship.route.length; i++) {
        ctx.beginPath();
        ctx.arc(ship.route[i].x, ship.route[i].y, 3, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(ship.angle);

    if (isSelected) {
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.ellipse(0, 0, length * 0.72, width * 0.95, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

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

    ctx.fillStyle = accent;
    ctx.fillRect(-length * 0.34, -width * 0.28, length * 0.22, width * 0.56);

    ctx.restore();

    const barW = 38;
    const barH = 5;
    const barX = ship.x - barW / 2;
    const barY = ship.y - Math.max(length, width) * 0.55 - 8;

    if (ship.state === SHIP_STATES.UNLOADING) {
      const pct = Math.round(ship.unloadProgress * 100);
      const barColor = ship.assignedCrane ? '#22c55e' : '#f59e0b';
      this.#drawBar(ctx, barX, barY, barW, barH, ship.unloadProgress, barColor);

      ctx.save();
      ctx.fillStyle = ship.assignedCrane ? '#bbf7d0' : '#fde68a';
      ctx.font = '700 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        ship.assignedCrane ? `${ship.operationType} ${pct}%` : 'AWAITING CRANE',
        ship.x,
        barY - 4
      );
      ctx.restore();
    } else if (ship.state === SHIP_STATES.WAITING || ship.state === SHIP_STATES.DOCKING) {
      const ratio = Math.max(0, ship.patienceRemaining / ship.maxPatience);
      const barColor = ratio > 0.5 ? '#38bdf8' : ratio > 0.25 ? '#f59e0b' : '#ef4444';
      this.#drawBar(ctx, barX, barY, barW, barH, ratio, barColor);
    }

    // Compact ship tag: Priority • Destination • Scheduling Status
    this.#drawShipTag(ctx, ship, isSelected);
  }

  #drawShipTag(ctx, ship, isSelected) {
    const status = ship.getSchedulingStatus();
    const showDeadline =
      ship.state === SHIP_STATES.APPROACHING ||
      ship.state === SHIP_STATES.WAITING ||
      ship.state === SHIP_STATES.DOCKING;
    const deadline = showDeadline ? ` ${Math.ceil(ship.patienceRemaining)}s` : '';
    const prioPrefix = ship.isEmergency ? 'EMG ' : '';
    const tagText = `${prioPrefix}${ship.priority} → ${ship.destinationLabel} • ${status}${deadline}`;
    const tagY = ship.y + Math.max(ship.type.length, ship.type.width) * 0.48 + 14;

    ctx.save();
    ctx.font = '700 9.5px "Segoe UI", sans-serif';
    const textW = ctx.measureText(tagText).width;
    const pillW = textW + 12;
    const pillH = 15;
    const pillX = ship.x - pillW / 2;
    const pillY = tagY - 10;

    ctx.fillStyle = isSelected ? 'rgba(2, 132, 199, 0.92)' : 'rgba(7, 19, 31, 0.85)';
    ctx.strokeStyle =
      status === 'URGENT'
        ? '#ef4444'
        : ship.priority === 'P1'
          ? 'rgba(244, 63, 94, 0.8)'
          : status === 'SCHEDULED' || status === 'DOCKED'
            ? 'rgba(74, 222, 128, 0.7)'
            : 'rgba(148, 163, 184, 0.45)';
    ctx.lineWidth = isSelected ? 1.5 : 1;

    ctx.beginPath();
    ctx.roundRect(pillX, pillY, pillW, pillH, 4);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle =
      status === 'URGENT'
        ? '#fecaca'
        : status === 'SCHEDULED' || status === 'DOCKED'
          ? '#bbf7d0'
          : '#e2e8f0';
    ctx.textAlign = 'center';
    ctx.fillText(tagText, ship.x, tagY + 1);
    ctx.restore();
  }

  #drawBar(ctx, x, y, w, h, progress, color) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.85)';
    ctx.fillRect(x - 1, y - 1, w + 2, h + 2);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, w * Math.max(0, Math.min(1, progress)), h);
    ctx.restore();
  }

  #drawCollisionAlerts(ctx, alerts) {
    if (!alerts || alerts.length === 0) return;
    ctx.save();
    for (const alert of alerts) {
      const progress = 1 - alert.ttl / alert.maxTtl;
      const alpha = Math.max(0, alert.ttl / alert.maxTtl);
      const isCollision = alert.severity === 'COLLISION';
      const radius = 16 + progress * (isCollision ? 34 : 24);

      ctx.strokeStyle = isCollision
        ? `rgba(239, 68, 68, ${alpha})`
        : `rgba(245, 158, 11, ${alpha})`;
      ctx.lineWidth = isCollision ? 3 : 2;
      ctx.beginPath();
      ctx.arc(alert.x, alert.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = isCollision
        ? `rgba(254, 202, 202, ${alpha})`
        : `rgba(253, 230, 138, ${alpha})`;
      ctx.font = '800 11px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(isCollision ? 'COLLISION!' : 'NEAR MISS', alert.x, alert.y - radius - 4);
    }
    ctx.restore();
  }

  #drawCompletionAlerts(ctx, alerts) {
    if (!alerts || alerts.length === 0) return;
    ctx.save();
    for (const alert of alerts) {
      const progress = 1 - alert.ttl / alert.maxTtl;
      const alpha = Math.max(0, alert.ttl / alert.maxTtl);
      const radius = 14 + progress * 28;

      ctx.strokeStyle = `rgba(34, 197, 94, ${alpha})`;
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(alert.x, alert.y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = `rgba(187, 247, 208, ${alpha})`;
      ctx.font = '800 10.5px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(alert.label, alert.x, alert.y - radius - 5);
    }
    ctx.restore();
  }

  #drawOverlapWarnings(ctx, ships) {
    if (!ships || ships.length < 2) return;
    ctx.save();
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.65)';
    ctx.lineWidth = 2;
    ctx.setLineDash([4, 4]);
    for (let i = 0; i < ships.length; i++) {
      const a = ships[i];
      if (a.state === SHIP_STATES.UNLOADING) continue;
      for (let j = i + 1; j < ships.length; j++) {
        const b = ships[j];
        if (b.state === SHIP_STATES.UNLOADING) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < 34) {
          ctx.beginPath();
          ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 24, 0, Math.PI * 2);
          ctx.stroke();
        }
      }
    }
    ctx.restore();
  }

  #drawZoneLegend(ctx) {
    const items = [
      { color: '#182230', border: '#f59e0b', label: 'Container Yard' },
      { color: '#2b394a', border: '#eab308', label: 'Dock & Cranes' },
      { color: '#0c2f4d', border: '#38bdf8', label: 'Harbor Basin' },
      { color: '#08243d', border: '#f59e0b', label: 'Anchorage' },
      { color: '#041526', border: '#34d399', label: 'Shipping Lanes' },
    ];

    const boxX = 14;
    const boxW = 144;
    const rowH = 18;
    const boxH = items.length * rowH + 14;
    const boxY = this.height - boxH - 14;

    ctx.save();
    ctx.fillStyle = 'rgba(7, 19, 31, 0.86)';
    ctx.strokeStyle = 'rgba(125, 194, 240, 0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    items.forEach((item, i) => {
      const y = boxY + 12 + i * rowH;
      ctx.fillStyle = item.color;
      ctx.strokeStyle = item.border;
      ctx.lineWidth = 1.5;
      ctx.fillRect(boxX + 10, y, 12, 10);
      ctx.strokeRect(boxX + 10, y, 12, 10);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '600 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(item.label, boxX + 28, y + 9);
    });
    ctx.restore();
  }
}
