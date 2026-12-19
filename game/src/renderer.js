// The renderer: a small software-3D painter on a 2D canvas. Heightfield
// terrain with dawn fog, a river and sea with moving specular streaks,
// painted runway markings with edge and PAPI lights, houses with lit
// windows, pines, a lighthouse with a turning beam, rings and mail pads.
// No libraries, no images — every pixel is drawn from the world data.

import {
  heightAt, terrainColour, riverCentreX, clamp, lerp, forwardOf,
  RUNWAY, WATER_LEVEL, MAIL_PADS, LIGHTHOUSE,
} from './world.js';
import { drawAircraft, aircraftPointToWorld } from './aircraft.js';
import { RING_COURSE } from './missions.js';

const SKY_TOP = [64, 96, 128];
const SKY_MID = [156, 162, 166];
const HORIZON = [246, 190, 128];
const FOG = [232, 186, 140];
const SUN_DIR = { x: 0.82, y: 0.20, z: -0.42 };

export function createCamera() {
  return { x: 0, y: 160, z: 700, yaw: 0, pitch: -6, roll: 0, focal: 700, shake: 0 };
}

function cameraBasis(cam) {
  const yaw = cam.yaw * Math.PI / 180;
  const pitch = cam.pitch * Math.PI / 180;
  const roll = cam.roll * Math.PI / 180;
  const fwd = {
    x: Math.sin(yaw) * Math.cos(pitch),
    y: Math.sin(pitch),
    z: -Math.cos(yaw) * Math.cos(pitch),
  };
  const right0 = { x: Math.cos(yaw), y: 0, z: Math.sin(yaw) };
  const up0 = {
    x: right0.y * fwd.z - right0.z * fwd.y,
    y: right0.z * fwd.x - right0.x * fwd.z,
    z: right0.x * fwd.y - right0.y * fwd.x,
  };
  const right = {
    x: right0.x * Math.cos(roll) - up0.x * Math.sin(roll),
    y: right0.y * Math.cos(roll) - up0.y * Math.sin(roll),
    z: right0.z * Math.cos(roll) - up0.z * Math.sin(roll),
  };
  const up = {
    x: up0.x * Math.cos(roll) + right0.x * Math.sin(roll),
    y: up0.y * Math.cos(roll) + right0.y * Math.sin(roll),
    z: up0.z * Math.cos(roll) + right0.z * Math.sin(roll),
  };
  return { fwd, right, up };
}

function makeProjector(cam, w, h) {
  const { fwd, right, up } = cameraBasis(cam);
  const cx = w / 2, cy = h / 2;
  function toCam(p) {
    const dx = p.x - cam.x, dy = p.y - cam.y, dz = p.z - cam.z;
    return {
      x: dx * right.x + dy * right.y + dz * right.z,
      y: dx * up.x + dy * up.y + dz * up.z,
      depth: dx * fwd.x + dy * fwd.y + dz * fwd.z,
    };
  }
  function project(p) {
    const c = toCam(p);
    if (c.depth < 1.2) return null;
    return { x: cx + cam.focal * c.x / c.depth, y: cy - cam.focal * c.y / c.depth, depth: c.depth };
  }
  // Project a polygon, clipping against the near plane so terrain and
  // runway quads that pass under the camera never tear a hole in the frame.
  function projectPolygon(pts) {
    let clipped = pts.map(toCam);
    const near = 1.6;
    const out = [];
    for (let i = 0; i < clipped.length; i++) {
      const a = clipped[i];
      const b = clipped[(i + 1) % clipped.length];
      if (a.depth >= near) out.push(a);
      if ((a.depth >= near) !== (b.depth >= near)) {
        const t = (near - a.depth) / (b.depth - a.depth);
        out.push({
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          depth: near,
        });
      }
    }
    clipped = out;
    if (clipped.length < 3) return null;
    const screen = clipped.map((c) => ({
      x: cx + cam.focal * c.x / c.depth,
      y: cy - cam.focal * c.y / c.depth,
      depth: c.depth,
    }));
    screen.depth = clipped.reduce((s, c) => s + c.depth, 0) / clipped.length;
    return screen;
  }
  return { project, projectPolygon, fwd };
}

function fogged(rgb, depth) {
  const f = 1 - Math.exp(-depth / 3000);
  return [
    lerp(rgb[0], FOG[0], f * 0.82),
    lerp(rgb[1], FOG[1], f * 0.82),
    lerp(rgb[2], FOG[2], f * 0.82),
  ];
}

function css(rgb, alpha = 1) {
  return `rgba(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0},${alpha})`;
}

function fillPolygon(ctx, pts, rgb, alpha = 1) {
  if (!pts) return;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  ctx.fillStyle = css(rgb, alpha);
  ctx.fill();
}

/** Position the camera for chase, cockpit or title-orbit modes. */
export function updateCamera(cam, plane, mode, dt, time, w, h) {
  cam.focal = h * 0.98;
  if (mode === 'title') {
    const a = time * 0.045;
    cam.x = Math.sin(a) * 620;
    cam.z = 180 + Math.cos(a) * 620;
    cam.y = 210 + Math.sin(time * 0.11) * 26;
    cam.yaw = Math.atan2(-cam.x, cam.z - 60) * 180 / Math.PI;
    cam.pitch = -11;
    cam.roll = Math.sin(time * 0.07) * 3;
    return;
  }
  if (mode === 'cockpit') {
    const eye = aircraftPointToWorld(plane, [0, 1.12, -1.15]);
    cam.x = eye.x; cam.y = eye.y; cam.z = eye.z;
    cam.yaw = plane.heading;
    cam.pitch = plane.pitch * 0.88 - 3;
    cam.roll = plane.roll * 0.94;
  } else {
    const fwd = forwardOf(plane.heading);
    const back = plane.onGround ? 17 : 15.5;
    const wantX = plane.x - fwd.x * back;
    const wantZ = plane.z - fwd.z * back;
    const wantY = plane.y + 4.9 - plane.pitch * 0.05;
    const k = Math.min(1, dt * 4.2);
    if (cam.snap) { cam.x = wantX; cam.y = wantY; cam.z = wantZ; cam.snap = false; }
    else {
      cam.x += (wantX - cam.x) * k;
      cam.z += (wantZ - cam.z) * k;
      cam.y += (wantY - cam.y) * Math.min(1, dt * 3.2);
    }
    const groundClear = heightAt(cam.x, cam.z) + 2.2;
    if (cam.y < groundClear) cam.y = groundClear;
    cam.yaw = plane.heading;
    cam.pitch = plane.pitch * 0.42 - 8.5;
    cam.roll = plane.roll * 0.52;
  }
  const shake = (plane.buffet ?? 0) * 0.5 + (plane.gust ?? 0) * 0.12;
  if (shake > 0.02) {
    cam.pitch += Math.sin(time * 47) * shake;
    cam.roll += Math.sin(time * 39 + 1.3) * shake * 1.4;
  }
}

function drawSky(ctx, cam, w, h, project) {
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, css(SKY_TOP));
  grad.addColorStop(0.42, css(SKY_MID));
  grad.addColorStop(0.68, css(HORIZON));
  grad.addColorStop(1, css([214, 150, 104]));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Sun glow and disc, projected from its fixed dawn direction.
  const sunPoint = {
    x: cam.x + SUN_DIR.x * 9000,
    y: cam.y + SUN_DIR.y * 9000,
    z: cam.z + SUN_DIR.z * 9000,
  };
  const sun = project(sunPoint);
  if (sun) {
    const glow = ctx.createRadialGradient(sun.x, sun.y, 0, sun.x, sun.y, h * 0.85);
    glow.addColorStop(0, 'rgba(255,214,150,0.85)');
    glow.addColorStop(0.18, 'rgba(250,180,110,0.42)');
    glow.addColorStop(1, 'rgba(250,180,110,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,240,205,0.95)';
    ctx.beginPath();
    ctx.arc(sun.x, sun.y, h * 0.026, 0, Math.PI * 2);
    ctx.fill();
  }
  // Last stars, fading in the upper sky.
  ctx.fillStyle = 'rgba(240,244,255,0.5)';
  for (let i = 0; i < 70; i++) {
    const sx = ((i * 733) % 1280) / 1280 * w;
    const sy = ((i * 389) % 300) / 720 * h;
    const twinkle = 0.25 + 0.35 * Math.abs(Math.sin(i * 1.7 + cam.yaw * 0.01));
    ctx.globalAlpha = twinkle * clamp(1 - sy / (h * 0.42), 0, 1);
    ctx.fillRect(sx, sy, 1.6, 1.6);
  }
  ctx.globalAlpha = 1;
}

function hashVariation(ix, iz) {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// The heightfield grid is cached while the camera stays inside one cell:
// heights and facet colours only change when the snapped origin moves.
let terrainCache = { originX: NaN, originZ: NaN, heights: null, colours: null };

function drawTerrain(ctx, cam, projectPolygon, time) {
  const step = 64;
  const half = 2432;
  const n = Math.floor(half * 2 / step);
  const originX = Math.round((cam.x - half) / step) * step;
  const originZ = Math.round((cam.z - half) / step) * step;
  if (terrainCache.originX !== originX || terrainCache.originZ !== originZ) {
    const heights = new Float32Array((n + 1) * (n + 1));
    for (let iz = 0; iz <= n; iz++) {
      for (let ix = 0; ix <= n; ix++) {
        heights[iz * (n + 1) + ix] = heightAt(originX + ix * step, originZ + iz * step);
      }
    }
    terrainCache = { originX, originZ, heights, colours: new Map() };
  }
  const heights = terrainCache.heights;
  const quads = [];
  for (let iz = 0; iz < n; iz++) {
    for (let ix = 0; ix < n; ix++) {
      const x = originX + ix * step;
      const z = originZ + iz * step;
      const h00 = heights[iz * (n + 1) + ix];
      const h10 = heights[iz * (n + 1) + ix + 1];
      const h11 = heights[(iz + 1) * (n + 1) + ix + 1];
      const h01 = heights[(iz + 1) * (n + 1) + ix];
      const cx = x + step / 2, cz = z + step / 2;
      const dx = cx - cam.x, dz = cz - cam.z;
      const dist2 = dx * dx + dz * dz;
      if (dist2 > half * half * 1.15) continue;
      quads.push({ x, z, h00, h10, h11, h01, dist2, ix, iz });
    }
  }
  quads.sort((a, b) => b.dist2 - a.dist2);
  for (const q of quads) {
    const avgH = (q.h00 + q.h10 + q.h11 + q.h01) / 4;
    const depth = Math.sqrt(q.dist2);
    if (avgH < WATER_LEVEL - 0.5 && q.h00 < WATER_LEVEL && q.h11 < WATER_LEVEL) {
      // Open water: dawn colour with animated specular streaks.
      const streak = 0.5 + 0.5 * Math.sin(q.x * 0.045 + q.z * 0.028 + time * 1.6 + hashVariation(q.ix, q.iz) * 6);
      const sunPath = clamp(1 - Math.abs(q.x - cam.x - 500) / 2600, 0, 1);
      const rgb = [
        52 + streak * 46 + sunPath * 90,
        96 + streak * 40 + sunPath * 52,
        112 + streak * 34,
      ];
      const pts = projectPolygon([
        { x: q.x, y: WATER_LEVEL, z: q.z },
        { x: q.x + step, y: WATER_LEVEL, z: q.z },
        { x: q.x + step, y: WATER_LEVEL, z: q.z + step },
        { x: q.x, y: WATER_LEVEL, z: q.z + step },
      ]);
      fillPolygon(ctx, pts, fogged(rgb, depth));
      continue;
    }
    const slope = Math.max(Math.abs(q.h10 - q.h00), Math.abs(q.h01 - q.h00)) / step;
    let rgb = terrainColour(avgH, slope, hashVariation(q.ix, q.iz));
    // East-facing slopes catch first light; west faces stay in blue shade.
    const eastFace = clamp((q.h00 - q.h10) / step, -1, 1);
    const light = 0.86 + eastFace * 0.34 + clamp((q.h00 - q.h01) / step, -1, 1) * 0.1;
    rgb = [rgb[0] * light + 14, rgb[1] * light + 6, rgb[2] * light];
    // Field patterning on the valley floor.
    if (avgH > 16 && avgH < 66 && slope < 0.22) {
      const field = hashVariation(Math.floor(q.x / 288), Math.floor(q.z / 288));
      if (field > 0.62) rgb = [rgb[0] * 1.14 + 22, rgb[1] * 1.02 + 10, rgb[2] * 0.78];
      else if (field < 0.3) rgb = [rgb[0] * 0.88, rgb[1] * 1.06, rgb[2] * 0.9];
    }
    const pts = projectPolygon([
      { x: q.x, y: q.h00, z: q.z },
      { x: q.x + step, y: q.h10, z: q.z },
      { x: q.x + step, y: q.h11, z: q.z + step },
      { x: q.x, y: q.h01, z: q.z + step },
    ]);
    fillPolygon(ctx, pts, fogged(rgb, depth));
  }
  // River sheen: a bright ribbon where the channel runs.
  ctx.lineCap = 'round';
  for (let z = cam.z - 2400; z < cam.z + 2400; z += 90) {
    const x = riverCentreX(z);
    if (Math.abs(x - cam.x) > 2600) continue;
    const pts = projectPolygon([
      { x: x - 26, y: WATER_LEVEL + 0.4, z },
      { x: x + 26, y: WATER_LEVEL + 0.4, z },
      { x: riverCentreX(z + 90) + 26, y: WATER_LEVEL + 0.4, z: z + 90 },
      { x: riverCentreX(z + 90) - 26, y: WATER_LEVEL + 0.4, z: z + 90 },
    ]);
    const shimmer = 0.35 + 0.3 * Math.sin(z * 0.05 + time * 2.2);
    fillPolygon(ctx, pts, [120, 168, 178], shimmer);
  }
}

function groundQuad(projectPolygon, cx, cz, w, d, y, rot = 0) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const corner = (lx, lz) => ({
    x: cx + lx * cos - lz * sin,
    y,
    z: cz + lx * sin + lz * cos,
  });
  return projectPolygon([
    corner(-w / 2, -d / 2), corner(w / 2, -d / 2),
    corner(w / 2, d / 2), corner(-w / 2, d / 2),
  ]);
}

function drawRunway(ctx, project, projectPolygon, plane, time) {
  const y = RUNWAY.elevation + 0.22;
  // Gravel apron, then the dark strip.
  fillPolygon(ctx, groundQuad(projectPolygon, RUNWAY.x, RUNWAY.z, 86, RUNWAY.length + 130, y - 0.06), [150, 132, 104]);
  fillPolygon(ctx, groundQuad(projectPolygon, RUNWAY.x, RUNWAY.z, RUNWAY.width, RUNWAY.length, y), [62, 60, 58]);
  // Touchdown zone tint.
  fillPolygon(ctx, groundQuad(projectPolygon, RUNWAY.x, RUNWAY.touchdownZ, RUNWAY.width - 4, RUNWAY.touchdownHalfLength * 2, y + 0.05), [70, 86, 66], 0.55);
  const paint = [238, 232, 214];
  // Threshold piano keys at both ends.
  for (const endZ of [RUNWAY.thresholdZ - 16, RUNWAY.farZ + 16]) {
    for (let i = -3; i <= 3; i++) {
      if (i === 0) continue;
      fillPolygon(ctx, groundQuad(projectPolygon, i * 6.2, endZ, 3.4, 26, y + 0.08), paint, 0.92);
    }
  }
  // Centreline dashes and touchdown bars.
  for (let z = RUNWAY.farZ + 70; z < RUNWAY.thresholdZ - 60; z += 64) {
    fillPolygon(ctx, groundQuad(projectPolygon, 0, z, 1.8, 30, y + 0.08), paint, 0.9);
  }
  for (const dz of [-70, -24, 24, 70]) {
    for (const side of [-1, 1]) {
      fillPolygon(ctx, groundQuad(projectPolygon, side * 11, RUNWAY.touchdownZ + dz, 5, 22, y + 0.09), paint, 0.95);
    }
  }
  // Edge lines.
  for (const side of [-1, 1]) {
    fillPolygon(ctx, groundQuad(projectPolygon, side * (RUNWAY.width / 2 - 1.4), 0, 1.1, RUNWAY.length - 8, y + 0.07), paint, 0.75);
  }
  // Runway numbers, laid on the threshold.
  const num = project({ x: 0, y: y + 0.1, z: RUNWAY.thresholdZ - 62 });
  if (num && num.depth < 900) {
    const size = clamp(1600 / num.depth, 8, 64);
    ctx.save();
    ctx.translate(num.x, num.y);
    ctx.scale(1, 0.55);
    ctx.font = `700 ${size}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(238,232,214,0.92)';
    ctx.fillText('36', 0, 0);
    ctx.restore();
  }
  // Edge lights and threshold greens.
  for (let z = RUNWAY.farZ; z <= RUNWAY.thresholdZ; z += 76) {
    for (const side of [-1, 1]) {
      glowDot(ctx, project({ x: side * (RUNWAY.width / 2 + 3.5), y: y + 1.1, z }), [255, 214, 140], 3.4);
    }
  }
  for (let i = -3; i <= 3; i++) {
    glowDot(ctx, project({ x: i * 6.5, y: y + 1.1, z: RUNWAY.thresholdZ + 3 }), [90, 255, 150], 3.6);
  }
  drawPapiLights(ctx, project, plane);
  void time;
}

/** Four PAPI boxes left of the threshold: whites high, reds low. */
function drawPapiLights(ctx, project, plane) {
  const dist = Math.max(60, plane.z - RUNWAY.thresholdZ);
  const heightAbove = plane.y - RUNWAY.elevation;
  const glide = Math.atan2(heightAbove, dist) * 180 / Math.PI;
  const whites = glide > 3.7 ? 4 : glide > 3.25 ? 3 : glide > 2.75 ? 2 : glide > 2.3 ? 1 : 0;
  for (let i = 0; i < 4; i++) {
    const p = project({ x: -RUNWAY.width / 2 - 9 - i * 5.5, y: RUNWAY.elevation + 1.4, z: RUNWAY.touchdownZ });
    glowDot(ctx, p, i < whites ? [255, 248, 225] : [255, 64, 48], 5.2);
  }
}

function glowDot(ctx, p, rgb, baseRadius) {
  if (!p) return;
  const r = clamp(baseRadius * 26 / Math.max(10, p.depth), 1.4, 8);
  const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3);
  glow.addColorStop(0, css(rgb, 0.95));
  glow.addColorStop(1, css(rgb, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = css(rgb);
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.55, 0, Math.PI * 2);
  ctx.fill();
}

// ---- Props ---------------------------------------------------------------

function boxPolygons(cx, cy, cz, w, h, d, rot, rgb, roofRgb) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const P = (lx, ly, lz) => ({
    x: cx + lx * cos - lz * sin,
    y: cy + ly,
    z: cz + lx * sin + lz * cos,
  });
  const polys = [];
  const x0 = -w / 2, x1 = w / 2, z0 = -d / 2, z1 = d / 2;
  polys.push({ pts: [P(x1, 0, z0), P(x1, h, z0), P(x1, h, z1), P(x1, 0, z1)], rgb, shade: 0.82 });
  polys.push({ pts: [P(x0, 0, z1), P(x0, h, z1), P(x0, h, z0), P(x0, 0, z0)], rgb, shade: 0.62 });
  polys.push({ pts: [P(x0, 0, z0), P(x1, 0, z0), P(x1, h, z0), P(x0, h, z0)], rgb, shade: 0.95 });
  polys.push({ pts: [P(x1, 0, z1), P(x0, 0, z1), P(x0, h, z1), P(x1, h, z1)], rgb, shade: 0.72 });
  if (roofRgb) {
    const ridgeY = h + Math.min(w, d) * 0.34;
    polys.push({ pts: [P(x0 - 0.7, h, z0 - 0.7), P(x1 + 0.7, h, z0 - 0.7), P(x1 + 0.7, ridgeY, 0), P(x0 - 0.7, ridgeY, 0)], rgb: roofRgb, shade: 1.0 });
    polys.push({ pts: [P(x1 + 0.7, h, z1 + 0.7), P(x0 - 0.7, h, z1 + 0.7), P(x0 - 0.7, ridgeY, 0), P(x1 + 0.7, ridgeY, 0)], rgb: roofRgb, shade: 0.66 });
    polys.push({ pts: [P(x0 - 0.7, h, z1 + 0.7), P(x0 - 0.7, h, z0 - 0.7), P(x0 - 0.7, ridgeY, 0)], rgb, shade: 0.7 });
    polys.push({ pts: [P(x1 + 0.7, h, z0 - 0.7), P(x1 + 0.7, h, z1 + 0.7), P(x1 + 0.7, ridgeY, 0)], rgb, shade: 0.9 });
  }
  return { polys, P };
}

function drawProp(ctx, prop, project, projectPolygon, time, plane) {
  const depth = Math.hypot(prop.x - plane.x, prop.z - plane.z);
  if (prop.kind === 'pine') {
    const s = prop.size;
    const tiers = [[0.34, 0.52], [0.58, 0.38], [0.8, 0.26]];
    const trunk = projectPolygon([
      { x: prop.x - 0.4, y: prop.y, z: prop.z },
      { x: prop.x + 0.4, y: prop.y, z: prop.z },
      { x: prop.x + 0.25, y: prop.y + s * 0.4, z: prop.z },
      { x: prop.x - 0.25, y: prop.y + s * 0.4, z: prop.z },
    ]);
    fillPolygon(ctx, trunk, fogged([92, 64, 44], depth));
    for (const [baseFrac, widthFrac] of tiers) {
      const baseY = prop.y + s * baseFrac;
      const topY = prop.y + s * (baseFrac + 0.42);
      const r = s * widthFrac;
      const green = [38 + prop.tone * 26, 78 + prop.tone * 30, 48];
      for (let i = 0; i < 6; i++) {
        const a0 = (i / 6) * Math.PI * 2 + prop.tone * 3;
        const a1 = ((i + 1) / 6) * Math.PI * 2 + prop.tone * 3;
        const pts = projectPolygon([
          { x: prop.x + Math.cos(a0) * r, y: baseY, z: prop.z + Math.sin(a0) * r },
          { x: prop.x + Math.cos(a1) * r, y: baseY, z: prop.z + Math.sin(a1) * r },
          { x: prop.x, y: topY, z: prop.z },
        ]);
        const lit = 0.72 + 0.45 * Math.max(0, Math.cos(a0 + 0.6));
        fillPolygon(ctx, pts, fogged([green[0] * lit, green[1] * lit, green[2] * lit], depth));
      }
    }
    return;
  }
  if (prop.kind === 'house' || prop.kind === 'hangar') {
    const isHangar = prop.kind === 'hangar';
    const { polys, P } = boxPolygons(
      prop.x, prop.y, prop.z, prop.w, prop.h, prop.d, prop.rot ?? 0,
      isHangar ? [104, 116, 108] : prop.wall,
      isHangar ? [74, 82, 78] : prop.roof,
    );
    const sorted = polys
      .map((poly) => ({ poly, pts: projectPolygon(poly.pts) }))
      .filter((entry) => entry.pts)
      .sort((a, b) => b.pts.depth - a.pts.depth);
    for (const { poly, pts } of sorted) {
      const rgb = [poly.rgb[0] * poly.shade, poly.rgb[1] * poly.shade, poly.rgb[2] * poly.shade];
      fillPolygon(ctx, pts, fogged(rgb, depth));
    }
    if (isHangar) {
      const door = projectPolygon([
        P(-prop.w / 2 + 3, 0, -prop.d / 2 - 0.1), P(prop.w / 2 - 3, 0, -prop.d / 2 - 0.1),
        P(prop.w / 2 - 3, prop.h - 1.5, -prop.d / 2 - 0.1), P(-prop.w / 2 + 3, prop.h - 1.5, -prop.d / 2 - 0.1),
      ]);
      fillPolygon(ctx, door, fogged([44, 48, 46], depth));
    } else if (depth < 1500) {
      // Lit windows: warm points on the walls facing the dawn.
      const windows = 2 + Math.floor(prop.lit * 3);
      for (let i = 0; i < windows; i++) {
        const lx = -prop.w / 2 + (i + 0.7) * (prop.w / (windows + 0.4));
        const p = project(P(lx, prop.h * 0.52, -prop.d / 2 - 0.15));
        glowDot(ctx, p, [255, 196, 110], 2.6);
      }
    }
    return;
  }
  if (prop.kind === 'tower') {
    const { polys } = boxPolygons(prop.x, prop.y, prop.z, 11, prop.h, 11, 0.3, [206, 188, 158], null);
    for (const poly of polys) {
      fillPolygon(ctx, projectPolygon(poly.pts),
        fogged([poly.rgb[0] * poly.shade, poly.rgb[1] * poly.shade, poly.rgb[2] * poly.shade], depth));
    }
    const spireBase = prop.y + prop.h;
    for (let i = 0; i < 4; i++) {
      const a0 = (i / 4) * Math.PI * 2 + Math.PI / 4 + 0.3;
      const a1 = ((i + 1) / 4) * Math.PI * 2 + Math.PI / 4 + 0.3;
      const pts = projectPolygon([
        { x: prop.x + Math.cos(a0) * 8, y: spireBase, z: prop.z + Math.sin(a0) * 8 },
        { x: prop.x + Math.cos(a1) * 8, y: spireBase, z: prop.z + Math.sin(a1) * 8 },
        { x: prop.x, y: spireBase + 17, z: prop.z },
      ]);
      fillPolygon(ctx, pts, fogged([66, 84, 76], depth));
    }
    glowDot(ctx, project({ x: prop.x, y: spireBase - 5, z: prop.z }), [255, 220, 150], 3.4);
    return;
  }
  if (prop.kind === 'lighthouse') {
    const bands = 5;
    for (let b = 0; b < bands; b++) {
      const y0 = prop.y + (prop.h / bands) * b;
      const y1 = prop.y + (prop.h / bands) * (b + 1);
      const r0 = 6.4 - b * 0.55;
      const r1 = 6.4 - (b + 1) * 0.55;
      const rgb = b % 2 === 0 ? [226, 220, 204] : [178, 62, 44];
      for (let i = 0; i < 8; i++) {
        const a0 = (i / 8) * Math.PI * 2;
        const a1 = ((i + 1) / 8) * Math.PI * 2;
        const pts = projectPolygon([
          { x: prop.x + Math.cos(a0) * r0, y: y0, z: prop.z + Math.sin(a0) * r0 },
          { x: prop.x + Math.cos(a1) * r0, y: y0, z: prop.z + Math.sin(a1) * r0 },
          { x: prop.x + Math.cos(a1) * r1, y: y1, z: prop.z + Math.sin(a1) * r1 },
          { x: prop.x + Math.cos(a0) * r1, y: y1, z: prop.z + Math.sin(a0) * r1 },
        ]);
        const lit = 0.68 + 0.5 * Math.max(0, Math.cos(a0 - 0.7));
        fillPolygon(ctx, pts, fogged([rgb[0] * lit, rgb[1] * lit, rgb[2] * lit], depth));
      }
    }
    const lampY = prop.y + prop.h + 3;
    glowDot(ctx, project({ x: prop.x, y: lampY, z: prop.z }), [255, 232, 170], 6);
    // Turning beam, sweeping the water.
    const beamAngle = time * 0.55;
    for (const flip of [0, Math.PI]) {
      const a = beamAngle + flip;
      const endX = prop.x + Math.cos(a) * 620;
      const endZ = prop.z + Math.sin(a) * 620;
      const pts = projectPolygon([
        { x: prop.x, y: lampY, z: prop.z },
        { x: endX, y: lampY - 26, z: endZ },
        { x: endX + Math.sin(a) * 46, y: lampY - 40, z: endZ - Math.cos(a) * 46 },
      ]);
      fillPolygon(ctx, pts, [255, 230, 170], 0.13);
    }
    return;
  }
  if (prop.kind === 'lamp') {
    const top = project({ x: prop.x, y: prop.y + 7, z: prop.z });
    const base = project({ x: prop.x, y: prop.y, z: prop.z });
    if (top && base) {
      ctx.strokeStyle = 'rgba(40,36,30,0.8)';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
    }
    glowDot(ctx, top, [255, 205, 130], 3.2);
    return;
  }
  if (prop.kind === 'windsock') {
    const topY = prop.y + 8;
    const base = project({ x: prop.x, y: prop.y, z: prop.z });
    const top = project({ x: prop.x, y: topY, z: prop.z });
    if (base && top) {
      ctx.strokeStyle = 'rgba(230,224,208,0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(base.x, base.y);
      ctx.lineTo(top.x, top.y);
      ctx.stroke();
    }
    const flutter = Math.sin(time * 6 + prop.z) * 0.5;
    const sock = projectPolygon([
      { x: prop.x, y: topY + 0.7, z: prop.z },
      { x: prop.x, y: topY - 0.7, z: prop.z },
      { x: prop.x + 5.2, y: topY - 0.5 + flutter * 0.3, z: prop.z + flutter },
    ]);
    fillPolygon(ctx, sock, [232, 118, 48]);
    return;
  }
  if (prop.kind === 'haystack') {
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      const a1 = ((i + 1) / 6) * Math.PI * 2;
      const pts = projectPolygon([
        { x: prop.x + Math.cos(a0) * prop.size, y: prop.y, z: prop.z + Math.sin(a0) * prop.size },
        { x: prop.x + Math.cos(a1) * prop.size, y: prop.y, z: prop.z + Math.sin(a1) * prop.size },
        { x: prop.x, y: prop.y + prop.size * 1.5, z: prop.z },
      ]);
      const lit = 0.75 + 0.4 * Math.max(0, Math.cos(a0 - 0.7));
      fillPolygon(ctx, pts, fogged([206 * lit, 168 * lit, 92 * lit], depth));
    }
  }
}

// ---- Objectives, parcels, shadow, mist -----------------------------------

function drawRings(ctx, project, projectPolygon, state, time, plane) {
  RING_COURSE.forEach((ring, index) => {
    const prev = RING_COURSE[index - 1] ?? { x: ring.x, z: ring.z + 400 };
    const next = RING_COURSE[index + 1] ?? { x: ring.x, z: ring.z - 400 };
    let nx = next.x - prev.x, nz = next.z - prev.z;
    const len = Math.hypot(nx, nz) || 1;
    nx /= len; nz /= len;
    const ux = -nz, uz = nx;                       // ring's horizontal axis
    const active = state && state.mission.id === 'rings' && index === state.ringIndex;
    const done = state && state.mission.id === 'rings' && index < state.ringIndex;
    const pulse = active ? 0.75 + 0.25 * Math.sin(time * 5) : 1;
    const rgb = done ? [110, 220, 150] : active ? [255, 178, 64] : [226, 222, 200];
    const alpha = done ? 0.3 : active ? 0.98 : 0.34;
    const isNext = state && index === state.ringIndex + 1;
    if (!active && !isNext && plane && Math.hypot(ring.x - plane.x, ring.z - plane.z) > 950) return;
    const segments = 36;
    for (let pass = 0; pass < 2; pass++) {
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= segments; i++) {
        const a = (i / segments) * Math.PI * 2;
        const p = project({
          x: ring.x + ux * Math.cos(a) * ring.radius,
          y: ring.y + Math.sin(a) * ring.radius,
          z: ring.z + uz * Math.cos(a) * ring.radius,
        });
        if (!p) { started = false; continue; }
        if (!started) { ctx.moveTo(p.x, p.y); started = true; }
        else ctx.lineTo(p.x, p.y);
      }
      ctx.strokeStyle = css(rgb, pass === 0 ? alpha * 0.28 * pulse : alpha);
      ctx.lineWidth = pass === 0 ? 11 : 4.5;
      ctx.stroke();
    }
    if (active) {
      // Light pillar so the next ring reads from across the valley.
      const pillar = projectPolygon([
        { x: ring.x - 2.4, y: heightAt(ring.x, ring.z), z: ring.z },
        { x: ring.x + 2.4, y: heightAt(ring.x, ring.z), z: ring.z },
        { x: ring.x + 2.4, y: ring.y + ring.radius + 26, z: ring.z },
        { x: ring.x - 2.4, y: ring.y + ring.radius + 26, z: ring.z },
      ]);
      fillPolygon(ctx, pillar, [255, 190, 90], 0.10 + 0.05 * Math.sin(time * 5));
    }
  });
}

function drawMailPads(ctx, project, projectPolygon, state, time) {
  MAIL_PADS.forEach((pad, index) => {
    const y = heightAt(pad.x, pad.z) + 0.35;
    const active = state && state.mission.id === 'mail' &&
      state.padResults.findIndex((r) => r === null) === index;
    const served = state && state.padResults[index] !== null;
    const rings = [
      { r: pad.radius, rgb: served ? [110, 220, 150] : [238, 232, 214] },
      { r: pad.radius * 0.66, rgb: [176, 80, 42] },
      { r: pad.radius * 0.34, rgb: [238, 232, 214] },
    ];
    for (const ring of rings) {
      const pts = [];
      for (let i = 0; i < 28; i++) {
        const a = (i / 28) * Math.PI * 2;
        pts.push({ x: pad.x + Math.cos(a) * ring.r, y, z: pad.z + Math.sin(a) * ring.r });
      }
      fillPolygon(ctx, projectPolygon(pts), ring.rgb, 0.92);
    }
    // Corner flags and, for the active pad, an amber beacon.
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.4;
      const fx = pad.x + Math.cos(a) * pad.radius;
      const fz = pad.z + Math.sin(a) * pad.radius;
      const flag = projectPolygon([
        { x: fx, y: y + 6, z: fz },
        { x: fx + 3.4, y: y + 5.2, z: fz },
        { x: fx, y: y + 4.2, z: fz },
      ]);
      fillPolygon(ctx, flag, [242, 193, 78]);
    }
    if (active) {
      const beam = projectPolygon([
        { x: pad.x - 3, y, z: pad.z },
        { x: pad.x + 3, y, z: pad.z },
        { x: pad.x + 3, y: y + 190, z: pad.z },
        { x: pad.x - 3, y: y + 190, z: pad.z },
      ]);
      fillPolygon(ctx, beam, [255, 190, 90], 0.13 + 0.06 * Math.sin(time * 4));
      glowDot(ctx, project({ x: pad.x, y: y + 8, z: pad.z }), [255, 196, 100], 5);
    }
  });
}

function drawParcels(ctx, project, projectPolygon, state) {
  if (!state) return;
  for (const parcel of state.parcels) {
    const s = 1.85;
    const cos = Math.cos(parcel.spin), sin = Math.sin(parcel.spin);
    const corner = (lx, ly, lz) => ({
      x: parcel.x + lx * cos - lz * sin,
      y: parcel.y + ly,
      z: parcel.z + lx * sin + lz * cos,
    });
    const faces = [
      [corner(-s, s, -s), corner(s, s, -s), corner(s, s, s), corner(-s, s, s)],
      [corner(s, -s, -s), corner(s, s, -s), corner(s, s, s), corner(s, -s, s)],
      [corner(-s, -s, s), corner(-s, s, s), corner(-s, s, -s), corner(-s, -s, -s)],
      [corner(-s, -s, -s), corner(s, -s, -s), corner(s, s, -s), corner(-s, s, -s)],
    ];
    for (const face of faces) {
      fillPolygon(ctx, projectPolygon(face), [196, 158, 104]);
    }
    if (!parcel.landed) {
      // Little canvas parachute above the parcel, broadside to its travel.
      const speed = Math.hypot(parcel.vx, parcel.vz) || 1;
      const axisX = parcel.vz / speed;
      const axisZ = -parcel.vx / speed;
      const canopy = [];
      for (let i = 0; i <= 10; i++) {
        const a = (i / 10) * Math.PI;
        canopy.push({
          x: parcel.x + axisX * Math.cos(a) * 4.6,
          y: parcel.y + 5.6 + Math.sin(a) * 2.2,
          z: parcel.z + axisZ * Math.cos(a) * 4.6,
        });
      }
      fillPolygon(ctx, projectPolygon(canopy), [238, 226, 196], 0.95);
      const top = project({ x: parcel.x, y: parcel.y + 4.4, z: parcel.z });
      const box = project({ x: parcel.x, y: parcel.y + 1, z: parcel.z });
      if (top && box) {
        ctx.strokeStyle = 'rgba(60,48,36,0.75)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(top.x - 8, top.y);
        ctx.lineTo(box.x, box.y);
        ctx.lineTo(top.x + 8, top.y);
        ctx.stroke();
      }
    }
  }
}

function drawAircraftShadow(ctx, projectPolygon, plane) {
  const ground = Math.max(heightAt(plane.x, plane.z), WATER_LEVEL);
  const height = plane.y - ground;
  if (height > 320) return;
  const scale = 1 + height / 160;
  const fwd = forwardOf(plane.heading);
  const right = { x: fwd.z * -1, z: fwd.x };
  const pts = [];
  for (let i = 0; i < 20; i++) {
    const a = (i / 20) * Math.PI * 2;
    const lx = Math.cos(a) * 5.6 * scale;
    const lz = Math.sin(a) * 3.6 * scale;
    pts.push({
      x: plane.x + right.x * lx + fwd.x * lz + height * 0.35,
      y: ground + 0.3,
      z: plane.z + right.z * lx + fwd.z * lz,
    });
  }
  fillPolygon(ctx, projectPolygon(pts), [20, 26, 20], clamp(0.34 - height / 900, 0.05, 0.34));
}

function drawMistAndClouds(ctx, project, cam, time, w, h) {
  // Dawn mist ribbons lying in the valley, plus a few high clouds.
  for (let i = 0; i < 26; i++) {
    const seedX = ((i * 1733) % 5200) - 2600;
    const seedZ = ((i * 2917) % 5200) - 2600;
    const x = cam.x + ((seedX - cam.x) % 5200 + 7800) % 5200 - 2600 + Math.sin(time * 0.02 + i) * 30;
    const z = cam.z + ((seedZ - cam.z) % 5200 + 7800) % 5200 - 2600;
    const y = i % 3 === 0 ? 330 + (i % 5) * 26 : 96 + (i % 4) * 22;
    const p = project({ x, y, z });
    if (!p || p.depth < 260 || p.depth > 4200) continue;
    const rw = clamp(52000 / p.depth, 30, w * 0.42);
    const rh = rw * (i % 3 === 0 ? 0.16 : 0.09);
    const warm = i % 3 === 0 ? '255,224,196' : '246,226,204';
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.scale(1, rh / rw);
    const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, rw);
    grad.addColorStop(0, `rgba(${warm},${i % 3 === 0 ? 0.30 : 0.18})`);
    grad.addColorStop(1, `rgba(${warm},0)`);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, rw, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  void h;
}

function drawBirds(ctx, project, time) {
  // A skein of geese crossing the dawn, far off.
  for (let i = 0; i < 7; i++) {
    const t = (time * 14 + i * 26) % 3400;
    const x = -1700 + t;
    const z = -1500 + i * 34 + Math.sin(time + i) * 8;
    const y = 300 + Math.abs(i - 3) * 9;
    const p = project({ x, y, z });
    if (!p || p.depth > 3000) continue;
    const s = clamp(900 / p.depth, 2.5, 9);
    const flap = Math.sin(time * 7 + i * 1.4) * s * 0.55;
    ctx.strokeStyle = 'rgba(36,34,40,0.75)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(p.x - s, p.y + flap);
    ctx.lineTo(p.x, p.y);
    ctx.lineTo(p.x + s, p.y + flap);
    ctx.stroke();
  }
}

/**
 * Draw one frame. `view` carries canvas size, camera, aircraft, props,
 * mission state, camera mode ('chase' | 'cockpit' | 'title') and time.
 */
export function drawScene(ctx, view) {
  const { w, h, cam, plane, props, state, mode, time } = view;
  const { project, projectPolygon } = makeProjector(cam, w, h);
  drawSky(ctx, cam, w, h, project);
  drawTerrain(ctx, cam, projectPolygon, time);
  drawRunway(ctx, project, projectPolygon, plane, time);
  drawMailPads(ctx, project, projectPolygon, state, time);
  if (state && state.mission.id === 'rings') drawRings(ctx, project, projectPolygon, state, time, plane);
  if (mode !== 'cockpit') drawAircraftShadow(ctx, projectPolygon, plane);

  const visible = props
    .map((prop) => ({ prop, dist: Math.hypot(prop.x - cam.x, prop.z - cam.z) }))
    .filter((entry) => entry.dist < 2400)
    .sort((a, b) => b.dist - a.dist);
  for (const { prop } of visible) drawProp(ctx, prop, project, projectPolygon, time, plane);

  drawMistAndClouds(ctx, project, cam, time, w, h);
  drawBirds(ctx, project, time);
  drawParcels(ctx, project, projectPolygon, state);
  if (mode === 'chase') drawAircraft(ctx, plane, project, time);
  return { project, projectPolygon };
}

export { LIGHTHOUSE };
