import { SHIP_STATES } from '../entities/Ship.js';

const ZONES = {
  HUD_CLEARANCE: 0.105,
  YARD_BOTTOM: 0.20,
  APRON_BOTTOM: 0.26,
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
    this.#drawBreakwaters(ctx);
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

    // Deep ocean gradient
    const oceanGrad = ctx.createLinearGradient(0, 0, 0, h);
    oceanGrad.addColorStop(0, '#0d3557');
    oceanGrad.addColorStop(0.55, '#08253f');
    oceanGrad.addColorStop(1, '#041423');
    ctx.fillStyle = oceanGrad;
    ctx.fillRect(0, 0, w, h);

    // Protected Inner Harbor Basin
    const basinX = hasLeft ? w * ZONES.WEST_APRON_W : 0;
    const basinRight = hasRight ? w * ZONES.EAST_APRON_X : w;
    const basinY = h * ZONES.APRON_BOTTOM;
    const basinH = h * (ZONES.ANCHORAGE_TOP - ZONES.APRON_BOTTOM);

    const basinGrad = ctx.createLinearGradient(0, basinY, 0, basinY + basinH);
    basinGrad.addColorStop(0, 'rgba(18, 68, 107, 0.72)');
    basinGrad.addColorStop(1, 'rgba(11, 46, 77, 0.35)');
    ctx.fillStyle = basinGrad;
    ctx.fillRect(basinX, basinY, basinRight - basinX, basinH);

    // Quay water shadow along top & side walls
    ctx.save();
    const shadowTop = ctx.createLinearGradient(0, basinY, 0, basinY + 18);
    shadowTop.addColorStop(0, 'rgba(2, 8, 16, 0.55)');
    shadowTop.addColorStop(1, 'rgba(2, 8, 16, 0)');
    ctx.fillStyle = shadowTop;
    ctx.fillRect(basinX, basinY, basinRight - basinX, 18);

    // Subtle animated wave crests & specular glints
    ctx.strokeStyle = 'rgba(147, 217, 255, 0.065)';
    ctx.lineWidth = 1.4;
    const spacing = 42;
    const offset = (this.elapsed * 11) % spacing;

    for (let y = basinY + offset; y < h; y += spacing) {
      ctx.beginPath();
      for (let x = 0; x <= w; x += 56) {
        const waveY = y + Math.sin(x * 0.018 + this.elapsed * 1.2) * 3.2;
        if (x === 0) ctx.moveTo(x, waveY);
        else ctx.lineTo(x, waveY);
      }
      ctx.stroke();
    }

    // Basin boundary & zone watermarks
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1.25;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.moveTo(basinX, h * ZONES.ANCHORAGE_TOP);
    ctx.lineTo(basinRight, h * ZONES.ANCHORAGE_TOP);
    ctx.stroke();

    ctx.fillStyle = 'rgba(186, 230, 253, 0.32)';
    ctx.font = '700 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('INNER HARBOR BASIN', (basinX + basinRight) / 2, h * 0.44);
    ctx.fillText('OUTER SEA', w * 0.14, h * 0.88);
    ctx.fillText('OUTER SEA', w * 0.86, h * 0.88);
    ctx.restore();
  }

  #drawBreakwaters(ctx) {
    const w = this.width;
    const h = this.height;
    const y = h * ZONES.ANCHORAGE_BOTTOM;
    const leftEnd = w * ZONES.INBOUND_L - 8;
    const rightStart = w * ZONES.OUTBOUND_R + 8;

    ctx.save();
    // Left stone breakwater
    this.#drawJetty(ctx, 0, y - 5, leftEnd, 10, 'right');
    // Right stone breakwater
    this.#drawJetty(ctx, rightStart, y - 5, w - rightStart, 10, 'left');
    ctx.restore();
  }

  #drawJetty(ctx, x, y, width, height, tipSide) {
    if (width <= 12) return;
    ctx.fillStyle = '#334155';
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, 4);
    ctx.fill();
    ctx.stroke();

    // Breakwater armor stones texture
    ctx.fillStyle = 'rgba(15, 23, 42, 0.35)';
    for (let sx = x + 10; sx < x + width - 10; sx += 16) {
      ctx.beginPath();
      ctx.arc(sx, y + height / 2, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }

    // Channel entrance beacon light
    const tipX = tipSide === 'right' ? x + width - 4 : x + 4;
    const tipY = y + height / 2;
    const pulse = 0.55 + 0.45 * Math.sin(this.elapsed * 3.5);
    const beaconColor = tipSide === 'right' ? '52, 211, 153' : '251, 113, 133';

    ctx.fillStyle = `rgba(${beaconColor}, ${0.22 * pulse})`;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 10, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = `rgba(${beaconColor}, ${0.95})`;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  #drawAnchorageZone(ctx) {
    const w = this.width;
    const h = this.height;
    const x = w * 0.21;
    const y = h * ZONES.ANCHORAGE_TOP;
    const boxW = w * 0.58;
    const boxH = h * (ZONES.ANCHORAGE_BOTTOM - ZONES.ANCHORAGE_TOP);

    ctx.save();
    ctx.fillStyle = 'rgba(245, 158, 11, 0.06)';
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.48)';
    ctx.lineWidth = 1.75;
    ctx.setLineDash([10, 6]);
    ctx.beginPath();
    ctx.roundRect(x, y, boxW, boxH, 8);
    ctx.fill();
    ctx.stroke();

    const corners = [
      [x, y],
      [x + boxW, y],
      [x, y + boxH],
      [x + boxW, y + boxH],
    ];
    for (const [bx, by] of corners) {
      ctx.fillStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.beginPath();
      ctx.arc(bx, by, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fbbf24';
      ctx.beginPath();
      ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = 'rgba(253, 230, 138, 0.65)';
    ctx.font = '700 10.5px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('ANCHORAGE / WAITING ZONE', x + boxW / 2, y + 15);
    ctx.restore();
  }

  #drawShippingLanes(ctx) {
    const w = this.width;
    const h = this.height;
    const topY = h * ZONES.ANCHORAGE_BOTTOM;
    const laneH = h - topY;

    const inX = w * ZONES.INBOUND_L;
    const inW = w * (ZONES.INBOUND_R - ZONES.INBOUND_L);
    this.#drawLane(ctx, inX, topY, inW, laneH, {
      fill: 'rgba(16, 185, 129, 0.08)',
      stroke: 'rgba(52, 211, 153, 0.55)',
      buoyColor: '#34d399',
      label: 'INBOUND LANE',
      direction: -1,
    });

    const outX = w * ZONES.OUTBOUND_L;
    const outW = w * (ZONES.OUTBOUND_R - ZONES.OUTBOUND_L);
    this.#drawLane(ctx, outX, topY, outW, laneH, {
      fill: 'rgba(244, 63, 94, 0.075)',
      stroke: 'rgba(251, 113, 133, 0.55)',
      buoyColor: '#fb7185',
      label: 'OUTBOUND LANE',
      direction: 1,
    });
  }

  #drawLane(ctx, x, y, w, h, { fill, stroke, buoyColor, label, direction }) {
    ctx.save();
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, w, h);

    ctx.strokeStyle = stroke;
    ctx.lineWidth = 1.75;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x, y + h);
    ctx.moveTo(x + w, y);
    ctx.lineTo(x + w, y + h);
    ctx.stroke();

    // Floating buoys with halo
    ctx.setLineDash([]);
    for (let by = y + 26; by < y + h - 10; by += 52) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
      ctx.beginPath();
      ctx.arc(x, by, 6, 0, Math.PI * 2);
      ctx.arc(x + w, by, 6, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = buoyColor;
      ctx.beginPath();
      ctx.arc(x, by, 3, 0, Math.PI * 2);
      ctx.arc(x + w, by, 3, 0, Math.PI * 2);
      ctx.fill();
    }

    // Animated directional chevrons
    const cx = x + w / 2;
    const flowOffset = ((this.elapsed * 18) % 44) * direction;
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    for (let cy = y + 36; cy < y + h - 12; cy += 44) {
      const ay = cy + flowOffset;
      if (ay < y + 24 || ay > y + h - 8) continue;
      ctx.beginPath();
      ctx.moveTo(cx - 9, ay - direction * 5);
      ctx.lineTo(cx, ay + direction * 5);
      ctx.lineTo(cx + 9, ay - direction * 5);
      ctx.stroke();
    }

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

    // Top HUD backdrop strip
    ctx.fillStyle = '#09111c';
    ctx.fillRect(0, 0, w, hudY);

    // North Container Yard
    const northX = hasLeft ? w * ZONES.WEST_YARD_W : 0;
    const northW = (hasRight ? w * ZONES.EAST_YARD_X : w) - northX;
    this.#drawContainerYard(ctx, northX, hudY, northW, yardH, 'CONTAINER YARD (NORTH)');

    // North Dock Apron
    const apronX = hasLeft ? w * ZONES.WEST_YARD_W : 0;
    const apronW = (hasRight ? w * ZONES.EAST_YARD_X : w) - apronX;
    this.#drawDockApron(ctx, apronX, apronY, apronW, apronH, 'bottom');

    // West Pier
    if (hasLeft) {
      const sideTop = hudY;
      const sideH = h * 0.68 - sideTop;
      const wyW = w * ZONES.WEST_YARD_W;
      const waW = w * (ZONES.WEST_APRON_W - ZONES.WEST_YARD_W);
      this.#drawContainerYard(ctx, 0, sideTop, wyW, sideH, 'YARD');
      this.#drawDockApron(ctx, wyW, apronY, waW, sideH - (apronY - sideTop), 'right');
    }

    // East Pier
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
    // Asphalt yard base
    ctx.fillStyle = '#141d29';
    ctx.fillRect(x, y, w, h);

    // Subtle yard grid lines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let gx = x + 28; gx < x + w; gx += 28) {
      ctx.beginPath();
      ctx.moveTo(gx, y);
      ctx.lineTo(gx, y + h);
      ctx.stroke();
    }

    // Amber security fence perimeter
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.75)';
    ctx.lineWidth = 1.75;
    ctx.strokeRect(x + 1, y + 1, w - 2, h - 2);

    // Detailed corrugated shipping containers
    const palette = ['#dc2626', '#2563eb', '#059669', '#d97706', '#0891b2'];
    const pad = 10;
    const cw = 20;
    const ch = 9;
    const gapX = 5;
    const gapY = 5;

    let colorIdx = 0;
    for (let cy = y + 20; cy + ch < y + h - 5; cy += ch + gapY) {
      for (let cx = x + pad; cx + cw < x + w - pad; cx += cw + gapX) {
        if (Math.floor((cx - x) / (cw + gapX)) % 5 === 4) continue;
        // Shadow
        ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
        ctx.fillRect(cx + 1.5, cy + 1.5, cw, ch);
        // Container body
        ctx.fillStyle = palette[colorIdx % palette.length];
        ctx.fillRect(cx, cy, cw, ch);
        // Corrugated rib highlight
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 0.8;
        ctx.beginPath();
        ctx.moveTo(cx + 5, cy + 1);
        ctx.lineTo(cx + 5, cy + ch - 1);
        ctx.moveTo(cx + 10, cy + 1);
        ctx.lineTo(cx + 10, cy + ch - 1);
        ctx.moveTo(cx + 15, cy + 1);
        ctx.lineTo(cx + 15, cy + ch - 1);
        ctx.stroke();
        colorIdx++;
      }
    }

    ctx.fillStyle = 'rgba(9, 17, 28, 0.88)';
    ctx.fillRect(x + 8, y + 3, Math.min(w - 16, 154), 14);
    ctx.fillStyle = '#fbbf24';
    ctx.font = '700 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(label, x + 12, y + 13);
    ctx.restore();
  }

  #drawDockApron(ctx, x, y, w, h, waterEdge) {
    ctx.save();
    // Concrete apron
    ctx.fillStyle = '#293545';
    ctx.fillRect(x, y, w, h);

    // Concrete slab joints
    ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
    ctx.lineWidth = 1;
    if (waterEdge === 'bottom') {
      for (let sx = x + 40; sx < x + w; sx += 40) {
        ctx.beginPath();
        ctx.moveTo(sx, y);
        ctx.lineTo(sx, y + h);
        ctx.stroke();
      }
      // Twin steel crane rails
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x, y + h * 0.34);
      ctx.lineTo(x + w, y + h * 0.34);
      ctx.moveTo(x, y + h * 0.72);
      ctx.lineTo(x + w, y + h * 0.72);
      ctx.stroke();

      // Hazard yellow/black coping edge
      this.#drawHazardStripe(ctx, x, y + h - 5, w, 5, true);

      ctx.fillStyle = '#cbd5e1';
      ctx.font = '700 9px "Segoe UI", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('DOCK APRON & CRANE RAIL', x + 12, y + 12);
    } else if (waterEdge === 'right') {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.38, y);
      ctx.lineTo(x + w * 0.38, y + h);
      ctx.moveTo(x + w * 0.72, y);
      ctx.lineTo(x + w * 0.72, y + h);
      ctx.stroke();
      this.#drawHazardStripe(ctx, x + w - 5, y, 5, h, false);
    } else if (waterEdge === 'left') {
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(x + w * 0.28, y);
      ctx.lineTo(x + w * 0.28, y + h);
      ctx.moveTo(x + w * 0.62, y);
      ctx.lineTo(x + w * 0.62, y + h);
      ctx.stroke();
      this.#drawHazardStripe(ctx, x, y, 5, h, false);
    }
    ctx.restore();
  }

  #drawHazardStripe(ctx, x, y, w, h, horizontal) {
    ctx.fillStyle = '#eab308';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#0f172a';
    const step = 14;
    if (horizontal) {
      for (let sx = x; sx < x + w; sx += step) {
        ctx.fillRect(sx, y, 6, h);
      }
    } else {
      for (let sy = y; sy < y + h; sy += step) {
        ctx.fillRect(x, sy, w, 6);
      }
    }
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
        ctx.fillStyle = 'rgba(56, 189, 248, 0.09)';
        ctx.strokeStyle = isCraneSelected
          ? 'rgba(56, 189, 248, 0.85)'
          : 'rgba(56, 189, 248, 0.45)';
        ctx.lineWidth = isCraneSelected ? 2 : 1.25;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(zoneLeft, zoneTop, zoneRight - zoneLeft, zoneBottom - zoneTop);
        ctx.strokeRect(zoneLeft, zoneTop, zoneRight - zoneLeft, zoneBottom - zoneTop);
        ctx.setLineDash([]);
      }

      // Rail end-stop bumpers
      const railY = -berth.height / 2 - 20;
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.8)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.moveTo(crane.minRailOffset - 18, railY - 6);
      ctx.lineTo(crane.minRailOffset - 18, railY + 6);
      ctx.moveTo(crane.maxRailOffset + 18, railY - 6);
      ctx.lineTo(crane.maxRailOffset + 18, railY + 6);
      ctx.stroke();

      // Rubber dock fenders & mooring bollards along quay edge
      const quayY = -berth.height / 2 - 4;
      for (const fx of [-26, 0, 26]) {
        ctx.fillStyle = '#0f172a';
        ctx.fillRect(fx - 5, quayY - 2, 10, 4);
      }
      for (const bx of [-34, 34]) {
        ctx.fillStyle = '#eab308';
        ctx.beginPath();
        ctx.arc(bx, quayY - 5, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }

      // 2. Berth water slip & docking status indicator
      const isBlocked = dockStatus === 'BLOCKED';
      ctx.fillStyle = isBlocked
        ? 'rgba(239, 68, 68, 0.18)'
        : available
          ? isHovered && selectedShip
            ? 'rgba(34, 197, 94, 0.30)'
            : 'rgba(34, 197, 94, 0.11)'
          : 'rgba(245, 158, 11, 0.14)';
      ctx.strokeStyle = isBlocked
        ? '#ef4444'
        : available
          ? selectedShip
            ? '#4ade80'
            : 'rgba(74, 222, 128, 0.6)'
          : 'rgba(245, 158, 11, 0.75)';
      ctx.lineWidth = isHovered && selectedShip ? 2.5 : 1.5;

      ctx.beginPath();
      ctx.roundRect(-berth.width / 2, -berth.height / 2, berth.width, berth.height, 6);
      ctx.fill();
      ctx.stroke();

      // Docking signal light
      const signalColor = isBlocked ? '#ef4444' : available ? '#22c55e' : '#f59e0b';
      ctx.fillStyle = signalColor;
      ctx.beginPath();
      ctx.arc(berth.width / 2 - 7, -berth.height / 2 + 7, 3.5, 0, Math.PI * 2);
      ctx.fill();

      // Docking status text inside slip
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
      const dropPadY = -berth.height / 2 - 28;
      const cx = crane.railOffset;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
      ctx.lineWidth = 1;
      ctx.fillRect(cx - 11, dropPadY - 6, 22, 10);
      ctx.strokeRect(cx - 11, dropPadY - 6, 22, 10);

      if (crane.placedContainers > 0) {
        const stackCount = Math.min(3, crane.placedContainers);
        for (let s = 0; s < stackCount; s++) {
          ctx.fillStyle = s === stackCount - 1 ? '#38bdf8' : '#0284c7';
          ctx.fillRect(cx - 8, dropPadY - 4 - s * 2, 16, 6);
        }
      }

      if (crane.placementFlash > 0) {
        ctx.strokeStyle = `rgba(34, 197, 94, ${crane.placementFlash})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, dropPadY - 1, 10 + (1 - crane.placementFlash) * 10, 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Detailed STS Gantry Crane
      ctx.save();
      ctx.translate(cx, 0);

      if (isCraneSelected) {
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 2;
        ctx.strokeRect(-21, -berth.height / 2 - 31, 42, 24);
      }

      // Portal leg frames on rails
      ctx.fillStyle = '#d97706';
      ctx.fillRect(-17, -berth.height / 2 - 27, 8, 14);
      ctx.fillRect(9, -berth.height / 2 - 27, 8, 14);
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(-17, -berth.height / 2 - 23, 34, 6);

      // Truss boom extending over berth slip
      const boomTop = -berth.height / 2 - 29;
      const boomBottom = 8;
      ctx.fillStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.fillRect(-5, boomTop, 10, boomBottom - boomTop);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(-5, boomTop, 10, boomBottom - boomTop);
      // Cross-bracing
      ctx.beginPath();
      for (let ty = boomTop + 4; ty < boomBottom - 4; ty += 8) {
        ctx.moveTo(-5, ty);
        ctx.lineTo(5, ty + 6);
      }
      ctx.stroke();

      // Operator cabin
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(5, boomTop + 10, 7, 7);
      ctx.fillStyle = '#38bdf8';
      ctx.fillRect(7, boomTop + 11, 4, 3);

      // Trolley position along boom
      const trolleyY = boomTop + 6 + crane.trolleyPos * (boomBottom - boomTop - 10);
      const hoistScale = 1 - crane.hoistDepth * 0.28;

      if (crane.carryingContainer) {
        const cw = 16 * hoistScale;
        const ch = 8 * hoistScale;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.35)';
        ctx.fillRect(-cw / 2 + 2, trolleyY - ch / 2 + 2, cw, ch);
        ctx.fillStyle = crane.containerColor;
        ctx.fillRect(-cw / 2, trolleyY - ch / 2, cw, ch);
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1;
        ctx.strokeRect(-cw / 2, trolleyY - ch / 2, cw, ch);
      }

      // Spreader head
      ctx.fillStyle = crane.hoistDepth > 0.2 ? '#22c55e' : '#e2e8f0';
      ctx.fillRect(-7, trolleyY - 2.5, 14, 5);

      ctx.restore();
      ctx.restore();

      // Berth & Crane availability + current task label
      ctx.save();
      const craneAvail = crane.isAvailable();
      ctx.fillStyle = craneAvail ? '#86efac' : '#fde68a';
      ctx.font = '700 10px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        `${berth.label} • ${crane.id} (${craneAvail ? 'AVAIL' : 'BUSY'})`,
        berth.x,
        berth.y + berth.height * 0.72 + 12
      );
      if (!craneAvail || isCraneSelected) {
        ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
        ctx.font = '600 9px "Segoe UI", sans-serif';
        ctx.fillText(
          crane.getTaskLabel(),
          berth.x,
          berth.y + berth.height * 0.72 + 23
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
    const { length, width, color, accent, id: typeId } = ship.type;

    // Active waypoint route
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
            ? 'rgba(56, 189, 248, 0.8)'
            : 'rgba(74, 222, 128, 0.45)';
      ctx.lineWidth = isSelected ? 2 : 1.5;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(ship.x, ship.y);
      for (let i = ship.routeIndex; i < ship.route.length; i++) {
        ctx.lineTo(ship.route[i].x, ship.route[i].y);
      }
      ctx.stroke();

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
      ctx.ellipse(0, 0, length * 0.72, width * 0.98, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Waterline shadow
    ctx.fillStyle = 'rgba(2, 8, 16, 0.45)';
    this.#traceHullPath(ctx, length, width, 3, 3);
    ctx.fill();

    // Main hull
    ctx.fillStyle = color;
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = 1.5;
    this.#traceHullPath(ctx, length, width, 0, 0);
    ctx.fill();
    ctx.stroke();

    // Inner deck plating
    ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
    this.#traceHullPath(ctx, length * 0.86, width * 0.76, 0, 0);
    ctx.fill();

    // Type-specific deck details
    if (typeId === 'CONTAINER') {
      const cols = ['#ef4444', '#3b82f6', '#fbbf24', '#06b6d4'];
      for (let cx = -length * 0.14; cx < length * 0.25; cx += 9) {
        ctx.fillStyle = cols[Math.abs(Math.round(cx)) % cols.length];
        ctx.fillRect(cx, -width * 0.30, 7, width * 0.26);
        ctx.fillStyle = cols[Math.abs(Math.round(cx + 3)) % cols.length];
        ctx.fillRect(cx, width * 0.04, 7, width * 0.26);
      }
    } else if (typeId === 'TANKER') {
      ctx.strokeStyle = '#fde68a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-length * 0.16, 0);
      ctx.lineTo(length * 0.26, 0);
      ctx.stroke();
      for (const dx of [-0.08, 0.06, 0.20]) {
        ctx.fillStyle = '#fef3c7';
        ctx.beginPath();
        ctx.arc(length * dx, 0, width * 0.22, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (typeId === 'CARGO') {
      ctx.fillStyle = '#0f172a';
      for (const dx of [-0.06, 0.12]) {
        ctx.fillRect(length * dx, -width * 0.28, length * 0.13, width * 0.56);
      }
    } else if (typeId === 'PRIORITY') {
      ctx.fillStyle = '#fff1f2';
      ctx.fillRect(length * 0.02, -width * 0.14, length * 0.28, width * 0.28);
    }

    // Aft bridge superstructure + windows
    ctx.fillStyle = accent;
    ctx.fillRect(-length * 0.36, -width * 0.30, length * 0.18, width * 0.60);
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(-length * 0.23, -width * 0.22, length * 0.04, width * 0.44);

    // Port (red) and Starboard (green) navigation lights
    ctx.fillStyle = '#ef4444';
    ctx.beginPath();
    ctx.arc(length * 0.1, -width * 0.48, 1.8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#22c55e';
    ctx.beginPath();
    ctx.arc(length * 0.1, width * 0.48, 1.8, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();

    // Status bars above ship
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

    this.#drawShipTag(ctx, ship, isSelected);
  }

  #traceHullPath(ctx, length, width, ox, oy) {
    ctx.beginPath();
    ctx.moveTo(length * 0.5 + ox, oy);
    ctx.lineTo(length * 0.22 + ox, -width * 0.5 + oy);
    ctx.lineTo(-length * 0.44 + ox, -width * 0.5 + oy);
    ctx.lineTo(-length * 0.5 + ox, -width * 0.22 + oy);
    ctx.lineTo(-length * 0.5 + ox, width * 0.22 + oy);
    ctx.lineTo(-length * 0.44 + ox, width * 0.5 + oy);
    ctx.lineTo(length * 0.22 + ox, width * 0.5 + oy);
    ctx.closePath();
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
    ctx.font = '700 9px "Segoe UI", sans-serif';
    const textW = ctx.measureText(tagText).width;
    const pillW = textW + 10;
    const pillH = 14;
    const pillX = ship.x - pillW / 2;
    const pillY = tagY - 10;

    ctx.fillStyle = isSelected ? 'rgba(2, 132, 199, 0.94)' : 'rgba(7, 19, 31, 0.86)';
    ctx.strokeStyle =
      status === 'URGENT'
        ? '#ef4444'
        : ship.priority === 'P1'
          ? 'rgba(244, 63, 94, 0.8)'
          : status === 'SCHEDULED' || status === 'DOCKED' || status === 'UNLOADING' || status === 'LOADING'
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
    ctx.fillText(tagText, ship.x, tagY);
    ctx.restore();
  }

  #drawBar(ctx, x, y, w, h, progress, color) {
    ctx.save();
    ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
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
      { color: '#141d29', border: '#f59e0b', label: 'Container Yard' },
      { color: '#293545', border: '#eab308', label: 'Dock & Cranes' },
      { color: '#0d3557', border: '#38bdf8', label: 'Harbor Basin' },
      { color: '#08253f', border: '#f59e0b', label: 'Anchorage' },
      { color: '#041423', border: '#34d399', label: 'Shipping Lanes' },
    ];

    const boxX = 14;
    const boxW = 136;
    const rowH = 17;
    const boxH = items.length * rowH + 12;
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
      const y = boxY + 11 + i * rowH;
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
