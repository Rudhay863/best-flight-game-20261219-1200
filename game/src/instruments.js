// The cockpit: a walnut-and-brass panel with lit steam gauges — airspeed,
// attitude, altimeter, turn coordinator, heading, vertical speed — plus a
// throttle quadrant, yoke and windshield frame. Drawn over the 3D view.

import { clamp } from './world.js';
import { knots, feet } from './flight-model.js';

const PANEL = '#241a10';
const PANEL_EDGE = '#8a6b3f';
const DIAL = '#17130e';
const DIAL_RING = '#c9a45c';
const CREAM = '#f2e4c4';
const AMBER = '#f2c14e';
const RUST = '#d96b43';
const GREEN = '#7fd08c';

function drawGauge(ctx, cx, cy, r, label, value01, ticks, needleColour = CREAM) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = DIAL;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = DIAL_RING;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r - 4, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(242,228,196,0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();
  // Warm backlight so the dial reads as lit, not printed.
  const glow = ctx.createRadialGradient(cx, cy - r * 0.3, 0, cx, cy, r);
  glow.addColorStop(0, 'rgba(255,196,110,0.20)');
  glow.addColorStop(1, 'rgba(255,196,110,0)');
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3, 0, Math.PI * 2);
  ctx.fill();

  const start = Math.PI * 0.75;
  const sweep = Math.PI * 1.5;
  ctx.fillStyle = CREAM;
  ctx.strokeStyle = CREAM;
  ctx.font = `600 ${Math.max(9, r * 0.24)}px Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (const tick of ticks) {
    const a = start + sweep * tick.at;
    const inner = tick.major ? r * 0.78 : r * 0.86;
    ctx.lineWidth = tick.major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * inner, cy + Math.sin(a) * inner);
    ctx.lineTo(cx + Math.cos(a) * r * 0.94, cy + Math.sin(a) * r * 0.94);
    ctx.stroke();
    if (tick.text) {
      ctx.fillText(tick.text, cx + Math.cos(a) * r * 0.6, cy + Math.sin(a) * r * 0.6);
    }
  }
  const needle = start + sweep * clamp(value01, 0, 1);
  ctx.strokeStyle = needleColour;
  ctx.lineWidth = Math.max(2, r * 0.05);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - Math.cos(needle) * r * 0.16, cy - Math.sin(needle) * r * 0.16);
  ctx.lineTo(cx + Math.cos(needle) * r * 0.84, cy + Math.sin(needle) * r * 0.84);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.09, 0, Math.PI * 2);
  ctx.fillStyle = DIAL_RING;
  ctx.fill();
  ctx.fillStyle = 'rgba(242,228,196,0.85)';
  ctx.font = `600 ${Math.max(8, r * 0.19)}px Consolas, monospace`;
  ctx.fillText(label, cx, cy + r * 0.56);
}

function drawAttitudeIndicator(ctx, cx, cy, r, plane) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-plane.roll * Math.PI / 180);
  const pitchPx = plane.pitch * r * 0.045;
  ctx.fillStyle = '#4a7ca8';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#7a5a38';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = CREAM;
  ctx.fillRect(-r * 1.6, pitchPx - 1.4, r * 3.2, 2.8);
  ctx.strokeStyle = 'rgba(242,228,196,0.8)';
  ctx.lineWidth = 1.6;
  for (const deg of [-20, -10, 10, 20]) {
    const y = pitchPx - deg * r * 0.045;
    const half = deg % 20 === 0 ? r * 0.42 : r * 0.26;
    ctx.beginPath();
    ctx.moveTo(-half, y);
    ctx.lineTo(half, y);
    ctx.stroke();
  }
  ctx.restore();
  // Fixed aircraft symbol.
  ctx.strokeStyle = AMBER;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.62, cy);
  ctx.lineTo(cx - r * 0.18, cy);
  ctx.lineTo(cx - r * 0.18, cy + r * 0.14);
  ctx.moveTo(cx + r * 0.62, cy);
  ctx.lineTo(cx + r * 0.18, cy);
  ctx.lineTo(cx + r * 0.18, cy + r * 0.14);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.lineWidth = 3;
  ctx.strokeStyle = DIAL_RING;
  ctx.stroke();
  ctx.fillStyle = 'rgba(242,228,196,0.85)';
  ctx.font = `600 ${Math.max(8, r * 0.19)}px Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('ATTITUDE', cx, cy + r * 0.68);
}

function drawTurnCoordinator(ctx, cx, cy, r, plane) {
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = DIAL;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = DIAL_RING;
  ctx.stroke();
  ctx.save();
  ctx.translate(cx, cy - r * 0.08);
  ctx.rotate(clamp(plane.roll, -40, 40) * Math.PI / 180 * 0.8);
  ctx.strokeStyle = CREAM;
  ctx.lineWidth = 3.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-r * 0.66, 0);
  ctx.lineTo(r * 0.66, 0);
  ctx.moveTo(0, -r * 0.1);
  ctx.lineTo(0, r * 0.34);
  ctx.stroke();
  ctx.restore();
  // Slip ball in its curved tube.
  ctx.strokeStyle = 'rgba(242,228,196,0.5)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy + r * 0.16, r * 0.52, Math.PI * 0.22, Math.PI * 0.78);
  ctx.stroke();
  const slip = clamp(-plane.aileron * 0.5 + plane.roll / 90, -1, 1);
  ctx.beginPath();
  ctx.arc(cx + slip * r * 0.4, cy + r * 0.6, r * 0.11, 0, Math.PI * 2);
  ctx.fillStyle = AMBER;
  ctx.fill();
  ctx.fillStyle = 'rgba(242,228,196,0.85)';
  ctx.font = `600 ${Math.max(8, r * 0.19)}px Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText('TURN', cx, cy + r * 0.86);
}

function drawThrottleQuadrant(ctx, x, y, w, h, plane) {
  ctx.fillStyle = '#1c140c';
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  const slotX = x + w * 0.38;
  ctx.strokeStyle = 'rgba(242,228,196,0.35)';
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(slotX, y + h * 0.14);
  ctx.lineTo(slotX, y + h * 0.86);
  ctx.stroke();
  const knobY = y + h * 0.86 - plane.throttle * h * 0.72;
  ctx.strokeStyle = CREAM;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(slotX, y + h * 0.9);
  ctx.lineTo(slotX, knobY);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(slotX, knobY, Math.min(w * 0.13, 25), 0, Math.PI * 2);
  ctx.fillStyle = '#2e4a38';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = DIAL_RING;
  ctx.stroke();
  ctx.fillStyle = CREAM;
  ctx.font = `600 ${Math.max(9, h * 0.075)}px Consolas, monospace`;
  ctx.textAlign = 'left';
  ctx.fillText('THR', x + w * 0.58, y + h * 0.3);
  ctx.fillStyle = AMBER;
  ctx.fillText(`${Math.round(plane.throttle * 100)}%`, x + w * 0.58, y + h * 0.48);
  ctx.fillStyle = 'rgba(242,228,196,0.75)';
  ctx.fillText(plane.flap > 0.5 ? 'FLAP DN' : 'FLAP UP', x + w * 0.58, y + h * 0.68);
}

function drawYoke(ctx, cx, cy, scale, plane) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(plane.aileron * 0.5);
  ctx.strokeStyle = '#120d08';
  ctx.lineWidth = 13 * scale;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(-86 * scale, -16 * scale);
  ctx.quadraticCurveTo(0, 44 * scale, 86 * scale, -16 * scale);
  ctx.stroke();
  ctx.strokeStyle = '#3a2a18';
  ctx.lineWidth = 8 * scale;
  ctx.beginPath();
  ctx.moveTo(-86 * scale, -16 * scale);
  ctx.quadraticCurveTo(0, 44 * scale, 86 * scale, -16 * scale);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 18 * scale, 17 * scale, 0, Math.PI * 2);
  ctx.fillStyle = '#241a10';
  ctx.fill();
  ctx.lineWidth = 2.4;
  ctx.strokeStyle = DIAL_RING;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draw the full cockpit over the 3D view: glareshield, six-pack of gauges,
 * throttle quadrant, yoke, windshield pillars and the prop blur arc.
 */
export function drawCockpit(ctx, w, h, plane, time) {
  // Prop blur sweeping the top of the windshield.
  ctx.save();
  ctx.globalAlpha = 0.04 + plane.throttle * 0.05;
  ctx.fillStyle = '#e8dcc2';
  ctx.beginPath();
  ctx.ellipse(w / 2, h * 0.27, h * 0.27, h * 0.27, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  const bladeAngle = plane.propAngle;
  ctx.save();
  ctx.globalAlpha = plane.throttle > 0.35 ? 0.05 : 0.16;
  ctx.strokeStyle = '#241c12';
  ctx.lineWidth = h * 0.012;
  ctx.lineCap = 'round';
  for (const flip of [0, Math.PI]) {
    const a = bladeAngle + flip;
    ctx.beginPath();
    ctx.moveTo(w / 2, h * 0.27);
    ctx.lineTo(w / 2 + Math.cos(a) * h * 0.26, h * 0.27 + Math.sin(a) * h * 0.26);
    ctx.stroke();
  }
  ctx.restore();

  // Windshield pillars and glareshield.
  const panelTop = h * 0.625;
  ctx.fillStyle = '#1a120a';
  ctx.beginPath();
  ctx.moveTo(0, h);
  ctx.lineTo(0, panelTop + h * 0.05);
  ctx.quadraticCurveTo(w / 2, panelTop - h * 0.045, w, panelTop + h * 0.05);
  ctx.lineTo(w, h);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PANEL_EDGE;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, panelTop + h * 0.05);
  ctx.quadraticCurveTo(w / 2, panelTop - h * 0.045, w, panelTop + h * 0.05);
  ctx.stroke();
  for (const side of [0, 1]) {
    const x = side === 0 ? 0 : w;
    const lean = side === 0 ? w * 0.085 : -w * 0.085;
    ctx.fillStyle = '#1a120a';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + lean, 0);
    ctx.lineTo(x + lean * 1.9, panelTop + h * 0.06);
    ctx.lineTo(x, panelTop + h * 0.1);
    ctx.closePath();
    ctx.fill();
  }
  // Centre post.
  ctx.fillStyle = '#241a10';
  ctx.fillRect(w / 2 - 2.5, 0, 5, panelTop - h * 0.24);

  // Six-pack.
  const r = Math.min(h * 0.074, w * 0.054);
  const rowY = panelTop + h * 0.096;
  const colGap = r * 2.28;
  const centreX = w / 2 - colGap * 0.5;
  const speedKt = knots(plane.speed);
  const altFt = feet(plane.y);
  const vsFpm = plane.vspeed * 196.85;
  drawGauge(ctx, centreX - colGap, rowY, r, 'AIRSPEED KT', speedKt / 160,
    [0, 40, 80, 120, 160].map((v) => ({ at: v / 160, major: true, text: String(v) })));
  drawAttitudeIndicator(ctx, centreX, rowY, r, plane);
  drawGauge(ctx, centreX + colGap, rowY, r, 'ALTITUDE FT', (altFt % 1000) / 1000,
    [0, 2, 4, 6, 8].map((v) => ({ at: v / 10, major: true, text: String(v) })));
  const row2Y = rowY + r * 2.02;
  drawTurnCoordinator(ctx, centreX - colGap, row2Y, r * 0.92, plane);
  drawGauge(ctx, centreX, row2Y, r * 0.92, 'HEADING', plane.heading / 360,
    [{ at: 0, major: true, text: 'N' }, { at: 0.25, major: true, text: 'E' },
     { at: 0.5, major: true, text: 'S' }, { at: 0.75, major: true, text: 'W' }], AMBER);
  drawGauge(ctx, centreX + colGap, row2Y, r * 0.92, 'VERT SPEED', 0.5 + clamp(vsFpm, -2000, 2000) / 4000,
    [{ at: 0, major: true, text: '-20' }, { at: 0.5, major: true, text: '0' }, { at: 1, major: true, text: '+20' }],
    vsFpm < -450 ? RUST : GREEN);

  // Digital readouts under the altimeter: exact altitude and heading.
  ctx.fillStyle = AMBER;
  ctx.font = `700 ${Math.max(13, h * 0.026)}px Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.fillText(`${Math.round(altFt)} FT`, centreX + colGap, rowY + r * 0.84);
  ctx.fillText(`${String(Math.round(plane.heading) % 360).padStart(3, '0')}°`, centreX, row2Y + r * 0.84);

  drawThrottleQuadrant(ctx, w * 0.815, panelTop + h * 0.055, w * 0.155, h * 0.30, plane);
  drawYoke(ctx, w * 0.185, h * 0.95, h / 840, plane);

  // Placard.
  ctx.fillStyle = 'rgba(242,228,196,0.66)';
  ctx.font = `600 ${Math.max(10, h * 0.02)}px Georgia, serif`;
  ctx.textAlign = 'left';
  ctx.fillText('Kestrel Ridge mail plane', w * 0.045, panelTop + h * 0.11);
  ctx.font = `${Math.max(9, h * 0.017)}px Consolas, monospace`;
  ctx.fillText(`FUEL ${Math.round(plane.fuel)}%   HULL ${Math.round(plane.hull)}%`, w * 0.045, panelTop + h * 0.155);
  void time;
}
