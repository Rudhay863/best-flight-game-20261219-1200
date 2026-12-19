// The head-up display shared by chase and cockpit views: compass tape,
// airspeed and altitude tapes, throttle/fuel/hull bars, the mission
// objective with a bearing arrow, and warnings that earn their ink.

import { clamp, wrapDegrees, heightAt } from './world.js';
import { knots, feet, STALL_SPEED } from './flight-model.js';
import { currentObjective, bearingTo, formatTime } from './missions.js';

const INK = 'rgba(16,12,8,0.62)';
const CREAM = '#f6ead2';
const AMBER = '#f2c14e';
const RUST = '#e0704a';
const GREEN = '#8fd89a';
const MONO = 'Consolas, "SF Mono", monospace';

function panel(ctx, x, y, w, h) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 9);
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.strokeStyle = 'rgba(217,164,65,0.55)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawCompassTape(ctx, w, plane) {
  const tapeW = Math.min(520, w * 0.46);
  const x = w / 2 - tapeW / 2;
  const y = 14;
  panel(ctx, x, y, tapeW, 46);
  const pxPerDeg = tapeW / 90;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, tapeW - 6, 40, 7);
  ctx.clip();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const cardinals = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' };
  for (let deg = -60; deg <= 60; deg += 5) {
    const heading = ((Math.round(plane.heading / 5) * 5 + deg) % 360 + 360) % 360;
    const offset = wrapDegrees(heading - plane.heading);
    const tx = w / 2 + offset * pxPerDeg;
    const major = heading % 30 === 0;
    ctx.strokeStyle = major ? CREAM : 'rgba(246,234,210,0.45)';
    ctx.lineWidth = major ? 2.2 : 1.2;
    ctx.beginPath();
    ctx.moveTo(tx, y + 8);
    ctx.lineTo(tx, y + (major ? 20 : 15));
    ctx.stroke();
    if (major) {
      ctx.fillStyle = cardinals[heading] ? AMBER : CREAM;
      ctx.font = `700 ${cardinals[heading] ? 17 : 14}px ${MONO}`;
      ctx.fillText(cardinals[heading] ?? String(heading / 10).padStart(2, '0'), tx, y + 33);
    }
  }
  ctx.restore();
  // Lubber line and digital heading.
  ctx.fillStyle = AMBER;
  ctx.beginPath();
  ctx.moveTo(w / 2 - 8, y + 2);
  ctx.lineTo(w / 2 + 8, y + 2);
  ctx.lineTo(w / 2, y + 13);
  ctx.closePath();
  ctx.fill();
  ctx.font = `700 19px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = CREAM;
  ctx.fillText(`${String(Math.round(plane.heading) % 360).padStart(3, '0')}°`, w / 2, y + 68);
}

function drawTape(ctx, x, y, h, value, step, format, label, danger) {
  const tapeW = 86;
  panel(ctx, x, y, tapeW, h);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x + 3, y + 3, tapeW - 6, h - 6, 7);
  ctx.clip();
  const pxPerUnit = h / (step * 6);
  const base = Math.round(value / step) * step;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = -4; i <= 4; i++) {
    const v = base + i * step;
    const ty = y + h / 2 - (v - value) * pxPerUnit;
    ctx.strokeStyle = 'rgba(246,234,210,0.55)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(x + 8, ty);
    ctx.lineTo(x + 24, ty);
    ctx.stroke();
    ctx.fillStyle = 'rgba(246,234,210,0.85)';
    ctx.font = `600 14px ${MONO}`;
    ctx.fillText(format(v), x + tapeW / 2 + 8, ty);
  }
  ctx.restore();
  // Current value box.
  ctx.beginPath();
  ctx.roundRect(x - 4, y + h / 2 - 19, tapeW + 8, 38, 8);
  ctx.fillStyle = danger ? 'rgba(150,52,30,0.92)' : 'rgba(24,18,12,0.94)';
  ctx.fill();
  ctx.strokeStyle = danger ? RUST : AMBER;
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.fillStyle = CREAM;
  ctx.font = `700 23px ${MONO}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(format(Math.round(value)), x + tapeW / 2, y + h / 2 + 1);
  ctx.font = `600 12px ${MONO}`;
  ctx.fillStyle = 'rgba(246,234,210,0.8)';
  ctx.fillText(label, x + tapeW / 2, y - 12);
}

function drawBar(ctx, x, y, w, label, fraction, colour, text) {
  ctx.font = `600 12.5px ${MONO}`;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(246,234,210,0.9)';
  ctx.fillText(label, x, y);
  const barX = x + 62;
  const barW = w - 62;
  ctx.beginPath();
  ctx.roundRect(barX, y - 7, barW, 14, 6);
  ctx.fillStyle = 'rgba(16,12,8,0.62)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(217,164,65,0.5)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  const fillW = clamp(fraction, 0, 1) * (barW - 4);
  if (fillW > 2) {
    ctx.beginPath();
    ctx.roundRect(barX + 2, y - 5, fillW, 10, 5);
    ctx.fillStyle = colour;
    ctx.fill();
  }
  ctx.fillStyle = CREAM;
  ctx.font = `700 13px ${MONO}`;
  ctx.fillText(text, barX + barW + 8, y);
}

function drawObjective(ctx, w, h, plane, state, mode) {
  const objective = currentObjective(state, plane);
  const boxW = Math.min(mode === 'cockpit' ? 540 : 660, w * 0.72);
  const x = w / 2 - boxW / 2;
  const y = mode === 'cockpit' ? 92 : h - 64;
  panel(ctx, x, y, boxW, 50);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = CREAM;
  ctx.font = `700 16.5px ${MONO}`;
  let line = objective.label;
  if (objective.target) {
    const { bearing, range } = bearingTo(plane, objective.target);
    const rangeText = range >= 1000 ? `${(range / 1000).toFixed(1)} km` : `${Math.round(range)} m`;
    line += `  ·  ${rangeText}`;
    // Bearing arrow: points where the target lies relative to the nose.
    const relative = wrapDegrees(bearing - plane.heading) * Math.PI / 180;
    const ax = x + 34;
    const ay = y + 25;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(relative);
    ctx.fillStyle = AMBER;
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.lineTo(8, 9);
    ctx.lineTo(0, 4);
    ctx.lineTo(-8, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
  ctx.fillText(line, w / 2 + (objective.target ? 18 : 0), y + 18);
  ctx.font = `600 13px ${MONO}`;
  ctx.fillStyle = 'rgba(246,234,210,0.82)';
  const windKt = Math.round(Math.hypot(plane.windX, plane.windZ) * 1.94);
  ctx.fillText(
    `${state.mission.title}  ·  ${formatTime(state.elapsed)}  ·  wind ${windKt} kt from the sea`,
    w / 2, y + 39,
  );
}

function drawWarnings(ctx, w, h, plane) {
  const warnings = [];
  const agl = plane.y - heightAt(plane.x, plane.z);
  if (plane.stalled) warnings.push({ text: 'STALL — nose down, add power', colour: RUST });
  else if (!plane.onGround && plane.speed < STALL_SPEED * 1.18) {
    warnings.push({ text: 'Slow — watch the stall', colour: AMBER });
  }
  if (!plane.onGround && agl < 55 && plane.vspeed < -4.5) {
    warnings.push({ text: 'Sink rate', colour: RUST });
  }
  if (plane.fuel <= 0) warnings.push({ text: 'Fuel exhausted — glide her home', colour: RUST });
  else if (plane.fuel < 18) warnings.push({ text: 'Fuel low', colour: AMBER });
  if (plane.hull < 45 && !plane.crashed) warnings.push({ text: 'Airframe damage — land gently', colour: AMBER });
  warnings.slice(0, 2).forEach((warning, i) => {
    const y = h * 0.30 + i * 40;
    ctx.font = `700 21px ${MONO}`;
    const textW = ctx.measureText(warning.text).width + 36;
    panel(ctx, w / 2 - textW / 2, y - 19, textW, 38);
    ctx.fillStyle = warning.colour;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(warning.text, w / 2, y + 1);
  });
}

function drawFlightPathMarker(ctx, w, h, plane) {
  // Velocity vector marker, offset by pitch and roll from screen centre.
  const x = w / 2 + Math.sin(plane.roll * Math.PI / 180) * 30;
  const y = h / 2 - plane.vspeed * 7 + plane.pitch * 1.6;
  ctx.strokeStyle = 'rgba(143,216,154,0.95)';
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(x, y, 11, 0, Math.PI * 2);
  ctx.moveTo(x - 24, y);
  ctx.lineTo(x - 11, y);
  ctx.moveTo(x + 11, y);
  ctx.lineTo(x + 24, y);
  ctx.moveTo(x, y - 11);
  ctx.lineTo(x, y - 19);
  ctx.stroke();
}

/**
 * Draw the whole HUD. In cockpit mode the tapes step aside for the gauges,
 * but compass, objective and warnings stay.
 */
export function drawHud(ctx, w, h, plane, state, mode) {
  drawCompassTape(ctx, w, plane);
  if (mode !== 'cockpit') {
    const tapeH = Math.min(330, h * 0.46);
    const tapeY = h / 2 - tapeH / 2;
    const speedKt = knots(plane.speed);
    drawTape(ctx, 26, tapeY, tapeH, speedKt, 20,
      (v) => String(Math.max(0, v)), 'SPEED KT', !plane.onGround && speedKt < knots(STALL_SPEED) * 1.12);
    drawTape(ctx, w - 112, tapeY, tapeH, feet(plane.y), 200,
      (v) => (v < 0 ? '' : String(v)), 'ALT FT', false);
    drawFlightPathMarker(ctx, w, h, plane);
    // Vertical speed readout under the altimeter tape.
    const vsFpm = Math.round(plane.vspeed * 196.85 / 10) * 10;
    ctx.font = `700 16px ${MONO}`;
    ctx.textAlign = 'center';
    ctx.fillStyle = vsFpm < -450 ? RUST : GREEN;
    ctx.fillText(`${vsFpm >= 0 ? '+' : ''}${vsFpm} fpm`, w - 69, tapeY + tapeH + 26);
    const aglFt = Math.round(feet(Math.max(0, plane.y - heightAt(plane.x, plane.z))));
    ctx.fillStyle = 'rgba(246,234,210,0.9)';
    ctx.fillText(`${aglFt} ft AGL`, w - 69, tapeY + tapeH + 48);
  }
  // Engine and airframe bars, lower left (the cockpit panel shows these).
  if (mode !== 'cockpit') {
    const barX = 26;
    const barW = Math.min(300, w * 0.30);
    const baseY = h - 118;
    drawBar(ctx, barX, baseY, barW, 'THR', plane.throttle, AMBER, `${Math.round(plane.throttle * 100)}%`);
    drawBar(ctx, barX, baseY + 26, barW, 'FUEL', plane.fuel / 100,
      plane.fuel < 18 ? RUST : GREEN, `${Math.round(plane.fuel)}%`);
    drawBar(ctx, barX, baseY + 52, barW, 'HULL', plane.hull / 100,
      plane.hull < 45 ? RUST : GREEN, `${Math.round(plane.hull)}%`);
  }
  if (state) drawObjective(ctx, w, h, plane, state, mode);
  drawWarnings(ctx, w, h, plane);
}
