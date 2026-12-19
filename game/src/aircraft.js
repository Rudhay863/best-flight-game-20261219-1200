// The aircraft herself: a high-wing mail plane built from shaded polygons —
// tapered fuselage rings, strut-braced wing with moving ailerons and flaps,
// glass canopy, spinning propeller with a blur disc, and lit nav lamps.
// Local axes: x right, y up, z toward the tail (nose at negative z).

import { clamp } from './world.js';

const CREAM = [238, 226, 196];
const RUST = [176, 80, 42];
const PINE = [46, 74, 56];
const GLASS = [38, 62, 78];
const DARK = [36, 32, 28];
const TYRE = [24, 22, 20];

// Dawn sun, low in the east-north-east, for face shading.
const SUN = normalize([0.82, 0.34, -0.4]);

function normalize(v) {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Rotate a local point by roll then pitch, then yaw into the world. */
export function aircraftPointToWorld(plane, p) {
  const roll = plane.roll * Math.PI / 180;
  const pitch = plane.pitch * Math.PI / 180;
  const heading = plane.heading * Math.PI / 180;
  let [x, y, z] = p;
  // Roll about the longitudinal axis.
  let t = x * Math.cos(roll) + y * Math.sin(roll);
  y = -x * Math.sin(roll) + y * Math.cos(roll);
  x = t;
  // Pitch about the wing axis.
  t = y * Math.cos(pitch) - z * Math.sin(pitch);
  z = y * Math.sin(pitch) + z * Math.cos(pitch);
  y = t;
  // Yaw: right vector and tail vector for this compass heading.
  const rx = Math.cos(heading), rz = Math.sin(heading);
  const tx = -Math.sin(heading), tz = Math.cos(heading);
  return {
    x: plane.x + rx * x + tx * z,
    y: plane.y + y,
    z: plane.z + rz * x + tz * z,
  };
}

function shade(rgb, normal, warm = 0.12) {
  const facing = normal[0] * SUN[0] + normal[1] * SUN[1] + normal[2] * SUN[2];
  const light = 0.52 + 0.6 * Math.max(0, facing) + 0.14 * Math.max(0, -facing);
  return [
    clamp(rgb[0] * light + 255 * warm * Math.max(0, normal[0]), 0, 255),
    clamp(rgb[1] * light + 170 * warm * Math.max(0, normal[0]), 0, 255),
    clamp(rgb[2] * light + 90 * warm * Math.max(0, normal[0]), 0, 255),
  ];
}

function faceNormal(a, b, c) {
  const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z;
  const vx = c.x - a.x, vy = c.y - a.y, vz = c.z - a.z;
  return normalize([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
}

/** Collect every polygon of the airframe in world space, ready to project. */
export function buildAircraftPolygons(plane, time) {
  const polys = [];
  const P = (x, y, z) => aircraftPointToWorld(plane, [x, y, z]);
  const quad = (a, b, c, d, rgb, alpha = 1) => polys.push({ pts: [a, b, c, d], rgb, alpha });
  const tri = (a, b, c, rgb, alpha = 1) => polys.push({ pts: [a, b, c], rgb, alpha });
  const box = (cx, cy, cz, w, h, d, rgb) => {
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2, z0 = cz - d / 2, z1 = cz + d / 2;
    quad(P(x0, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(x0, y1, z1), rgb);
    quad(P(x0, y0, z1), P(x1, y0, z1), P(x1, y0, z0), P(x0, y0, z0), rgb);
    quad(P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1), rgb);
    quad(P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0), P(x0, y0, z0), rgb);
    quad(P(x0, y0, z0), P(x1, y0, z0), P(x1, y1, z0), P(x0, y1, z0), rgb);
    quad(P(x1, y0, z1), P(x0, y0, z1), P(x0, y1, z1), P(x1, y1, z1), rgb);
  };

  // Fuselage: octagonal rings tapering from the cowling to the tail post.
  const rings = [
    { z: -3.55, r: 0.42, y: 0.05 }, { z: -3.1, r: 0.72, y: 0.05 },
    { z: -2.2, r: 0.82, y: 0.12 }, { z: -0.9, r: 0.86, y: 0.16 },
    { z: 0.6, r: 0.78, y: 0.2 }, { z: 2.0, r: 0.55, y: 0.34 },
    { z: 3.2, r: 0.34, y: 0.52 }, { z: 4.05, r: 0.16, y: 0.66 },
  ];
  const ringPoint = (ring, i) => {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    return P(Math.cos(a) * ring.r, ring.y + Math.sin(a) * ring.r * 0.92, ring.z);
  };
  for (let r = 0; r < rings.length - 1; r++) {
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const sideBand = Math.abs(Math.sin(a)) < 0.45 && r >= 2 && r <= 4;
      const belly = Math.sin(a) < -0.7;
      const rgb = belly ? PINE : sideBand ? RUST : CREAM;
      quad(ringPoint(rings[r], i), ringPoint(rings[r], j), ringPoint(rings[r + 1], j), ringPoint(rings[r + 1], i), rgb);
    }
  }
  // Cowling face and spinner.
  for (let i = 0; i < 8; i++) {
    tri(P(0, 0.05, -3.62), ringPoint(rings[0], i), ringPoint(rings[0], (i + 1) % 8), PINE);
  }
  tri(P(0, 0.05, -4.15), P(-0.2, 0.25, -3.6), P(0.2, 0.25, -3.6), RUST);
  tri(P(0, 0.05, -4.15), P(0.2, -0.15, -3.6), P(-0.2, -0.15, -3.6), RUST);

  // Canopy glasshouse with a dawn glint on the front panes.
  quad(P(-0.52, 0.72, -1.85), P(0.52, 0.72, -1.85), P(0.6, 1.28, -1.05), P(-0.6, 1.28, -1.05), [120, 168, 190]);
  quad(P(-0.6, 1.28, -1.05), P(0.6, 1.28, -1.05), P(0.58, 1.3, 0.25), P(-0.58, 1.3, 0.25), GLASS);
  quad(P(0.52, 0.72, -1.85), P(0.66, 0.7, 0.3), P(0.58, 1.3, 0.25), P(0.6, 1.28, -1.05), GLASS);
  quad(P(-0.66, 0.7, 0.3), P(-0.52, 0.72, -1.85), P(-0.6, 1.28, -1.05), P(-0.58, 1.3, 0.25), GLASS);
  quad(P(-0.58, 1.3, 0.25), P(0.58, 1.3, 0.25), P(0.4, 0.78, 0.85), P(-0.4, 0.78, 0.85), PINE);

  // High wing with dihedral, rust tips, flaps inboard, ailerons outboard.
  const flap = (plane.flap ?? 0) * 0.5;
  for (const side of [-1, 1]) {
    const rootY = 1.32, tipY = 1.72, tipX = side * 5.6;
    const lead = -1.25, trail = 0.45;
    quad(P(0, rootY, trail), P(tipX, tipY, trail - 0.2), P(tipX, tipY, lead + 0.35), P(0, rootY, lead), CREAM);
    quad(P(0, rootY - 0.13, trail), P(tipX, tipY - 0.1, trail - 0.2), P(tipX, tipY, trail - 0.2), P(0, rootY, trail), RUST);
    quad(P(side * 4.7, tipY - 0.06, lead + 0.3), P(tipX, tipY, lead + 0.35), P(tipX, tipY, trail - 0.2), P(side * 4.7, tipY - 0.06, trail - 0.16), RUST);
    // Aileron: hinged at the trailing edge, deflects with roll input.
    const ail = plane.aileron * side * 0.45;
    const ax0 = side * 3.1, ax1 = side * 5.35;
    const ay0 = rootY + (tipY - rootY) * (3.1 / 5.6), ay1 = rootY + (tipY - rootY) * (5.35 / 5.6);
    quad(
      P(ax0, ay0 - 0.05, trail - 0.28), P(ax1, ay1 - 0.05, trail - 0.24),
      P(ax1, ay1 - 0.05 - Math.sin(ail) * 0.42, trail - 0.24 + Math.cos(ail) * 0.42),
      P(ax0, ay0 - 0.05 - Math.sin(ail) * 0.42, trail - 0.28 + Math.cos(ail) * 0.42),
      PINE,
    );
    // Flap: inboard trailing edge, droops when deployed.
    const fx0 = side * 0.7, fx1 = side * 2.9;
    const fy0 = rootY + 0.05, fy1 = rootY + (tipY - rootY) * (2.9 / 5.6);
    quad(
      P(fx0, fy0 - 0.06, trail - 0.3), P(fx1, fy1 - 0.06, trail - 0.28),
      P(fx1, fy1 - 0.06 - Math.sin(flap) * 0.5, trail - 0.28 + Math.cos(flap) * 0.5),
      P(fx0, fy0 - 0.06 - Math.sin(flap) * 0.5, trail - 0.3 + Math.cos(flap) * 0.5),
      RUST,
    );
    // Wing strut down to the lower longeron.
    quad(P(side * 0.55, -0.55, -0.7), P(side * 0.68, -0.5, -0.45), P(side * 2.9, 1.42, -0.35), P(side * 2.78, 1.46, -0.62), PINE);
  }

  // Tail feathers: stabiliser, elevator, fin and rudder.
  for (const side of [-1, 1]) {
    quad(P(0, 0.72, 3.95), P(side * 1.85, 0.82, 4.0), P(side * 1.85, 0.82, 3.4), P(0, 0.72, 3.15), CREAM);
    const elev = plane.elevator * 0.4;
    quad(
      P(side * 0.15, 0.7, 3.95), P(side * 1.8, 0.8, 4.0),
      P(side * 1.8, 0.8 - Math.sin(elev) * 0.45, 4.0 + Math.cos(elev) * 0.45),
      P(side * 0.15, 0.7 - Math.sin(elev) * 0.45, 3.95 + Math.cos(elev) * 0.45),
      RUST,
    );
  }
  quad(P(-0.06, 0.7, 2.95), P(-0.06, 2.05, 3.55), P(-0.06, 2.0, 4.05), P(-0.06, 0.72, 4.1), RUST);
  quad(P(0.06, 2.05, 3.55), P(0.06, 0.7, 2.95), P(0.06, 0.72, 4.1), P(0.06, 2.0, 4.05), RUST);
  quad(P(-0.06, 2.05, 3.55), P(0.06, 2.05, 3.55), P(0.06, 2.0, 4.05), P(-0.06, 2.0, 4.05), PINE);

  // Fixed gear: legs, wheel pants and tyres.
  for (const side of [-1, 1]) {
    quad(P(side * 0.5, -0.6, -1.15), P(side * 0.62, -0.6, -0.9), P(side * 1.05, -1.55, -0.95), P(side * 0.95, -1.55, -1.2), DARK);
    box(side * 1.02, -1.62, -1.05, 0.34, 0.62, 1.05, RUST);
    box(side * 1.02, -1.86, -1.05, 0.3, 0.34, 0.72, TYRE);
  }
  box(0, -0.95, -2.85, 0.22, 0.5, 0.6, RUST);
  box(0, -1.28, -2.85, 0.18, 0.3, 0.42, TYRE);

  // Propeller: two blades at the live angle plus a translucent blur disc.
  const disc = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    disc.push(P(Math.cos(a) * 1.28, 0.05 + Math.sin(a) * 1.28, -3.86));
  }
  polys.push({ pts: disc, rgb: [210, 200, 180], alpha: 0.16 + plane.throttle * 0.14, flat: true });
  for (const flip of [0, Math.PI]) {
    const a = plane.propAngle + flip;
    const dx = Math.cos(a), dy = Math.sin(a);
    const px = -dy * 0.09, py = dx * 0.09;
    quad(
      P(px, 0.05 + py, -3.92), P(-px, 0.05 - py, -3.92),
      P(dx * 1.24 - px * 0.5, 0.05 + dy * 1.24 - py * 0.5, -3.92),
      P(dx * 1.24 + px * 0.5, 0.05 + dy * 1.24 + py * 0.5, -3.92),
      DARK, 0.92,
    );
    quad(
      P(dx * 1.05, 0.05 + dy * 1.05, -3.93), P(dx * 1.24, 0.05 + dy * 1.24, -3.93),
      P(dx * 1.24 - px, 0.05 + dy * 1.24 - py, -3.93), P(dx * 1.05 - px, 0.05 + dy * 1.05 - py, -3.93),
      [242, 193, 78], 0.95,
    );
  }

  // Nav lamps and the flashing tail beacon ride along as glow points.
  const beaconOn = (time % 1.1) < 0.14;
  polys.lamps = [
    { at: P(-5.6, 1.72, -0.5), rgb: [255, 70, 50], r: 5 },
    { at: P(5.6, 1.72, -0.5), rgb: [70, 255, 140], r: 5 },
    { at: P(0, 0.72, 4.35), rgb: [255, 250, 230], r: 4 },
    ...(beaconOn ? [{ at: P(0, 2.12, 3.8), rgb: [255, 60, 40], r: 7 }] : []),
  ];
  return polys;
}

/** Draw the aircraft through the renderer's projector, far faces first. */
export function drawAircraft(ctx, plane, project, time) {
  const polys = buildAircraftPolygons(plane, time);
  const projected = [];
  for (const poly of polys) {
    const pts = poly.pts.map(project);
    if (pts.some((p) => p === null)) continue;
    const depth = pts.reduce((sum, p) => sum + p.depth, 0) / pts.length;
    projected.push({ poly, pts, depth });
  }
  projected.sort((a, b) => b.depth - a.depth);
  for (const { poly, pts } of projected) {
    const rgb = poly.flat ? poly.rgb : shade(poly.rgb, faceNormal(poly.pts[0], poly.pts[1], poly.pts[2]));
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
    ctx.closePath();
    ctx.globalAlpha = poly.alpha ?? 1;
    ctx.fillStyle = `rgb(${rgb[0] | 0},${rgb[1] | 0},${rgb[2] | 0})`;
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  for (const lamp of polys.lamps ?? []) {
    const p = project(lamp.at);
    if (!p) continue;
    const r = clamp(lamp.r * 14 / Math.max(6, p.depth), 1.6, 7);
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
    glow.addColorStop(0, `rgba(${lamp.rgb[0]},${lamp.rgb[1]},${lamp.rgb[2]},0.95)`);
    glow.addColorStop(1, `rgba(${lamp.rgb[0]},${lamp.rgb[1]},${lamp.rgb[2]},0)`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}
