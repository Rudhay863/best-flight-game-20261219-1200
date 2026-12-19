// The Kestrel Ridge valley: a deterministic heightfield with a river, a coast,
// a village, a lighthouse and one grass-and-gravel runway. Everything here is
// pure data and maths — no drawing, no state — so the renderer, the flight
// model and the missions all agree on where the ground is.

export const WATER_LEVEL = 2;
export const WORLD_RADIUS = 5200;

// Runway 36: a 920 m strip running north from the threshold at z = 460.
// Heading 360 takes off toward -z, over the river bend and the village.
export const RUNWAY = {
  x: 0, z: 0, length: 920, width: 46, headingDeg: 360,
  thresholdZ: 460, farZ: -460, elevation: 26,
  touchdownZ: 330, touchdownHalfLength: 110,
};

export const VILLAGE = { x: 760, z: -520, radius: 330 };
export const LIGHTHOUSE = { x: -1480, z: -980 };
export const FARM = { x: -620, z: 980 };

// Mail pads: painted canvas targets the parcels are judged against.
export const MAIL_PADS = [
  { id: 'village-green', name: 'Village green', x: 700, z: -430, radius: 34 },
  { id: 'lighthouse', name: 'Lighthouse yard', x: -1360, z: -900, radius: 34 },
  { id: 'farm', name: 'Hollow farm', x: -560, z: 920, radius: 34 },
];

// Seeded generator so the valley is the same every visit (and in screenshots).
export function makeRng(seed) {
  let s = (seed >>> 0) || 1;
  return function next() {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function smoothstep(a, b, t) {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

function blendTo(height, target, weight) {
  return height + (target - height) * weight;
}

// The river threads the valley floor from the north hills to the southern lake.
export function riverCentreX(z) {
  return 420 * Math.sin(z / 1150) + 180 * Math.sin(z / 430 + 1.7) - 260;
}

/**
 * Ground height in metres at world (x, z). Layered sine ridges make the
 * hills; the coast falls away westward into the sea; flat pads are blended
 * in for the runway, village, farm and lighthouse so buildings sit level.
 */
export function heightAt(x, z) {
  // Hills rise from a valley floor that stays above the river; only the
  // western coast falls below the sea.
  const swell = 0.5 + 0.5 * Math.sin(x / 900 + 1.3) * Math.cos(z / 1050 - 0.6);
  const ridge =
    128 * Math.pow(swell, 1.6) +
    54 * (0.5 + 0.5 * Math.sin((x + z) / 620 + 2.1)) +
    20 * Math.sin(x / 310 - z / 380) +
    8 * Math.sin(x / 120 + z / 150);
  const eastWall = 300 * smoothstep(900, 3200, x);          // Kestrel Ridge itself
  const northWall = 240 * smoothstep(-1600, -3800, z);
  const southHills = 110 * smoothstep(1700, 3400, z);
  const coast = -235 * smoothstep(-700, -2600, x);          // down into the sea
  let h = 36 + ridge + eastWall + northWall + southHills + coast;

  // Carve the river channel, but keep it east of the coast fall.
  const riverDist = Math.abs(x - riverCentreX(z));
  const channel = smoothstep(150, 30, riverDist) * smoothstep(-1500, -700, x);
  h = blendTo(h, 6, channel * 0.92);

  // Flattened, buildable ground.
  const runwayDist = Math.max(Math.abs(x - RUNWAY.x) - 90, Math.abs(z - RUNWAY.z) - 560);
  h = blendTo(h, RUNWAY.elevation, smoothstep(260, 0, runwayDist));
  // Approach corridor south of the threshold: ground stays under the glide.
  if (z > 400) {
    const glideGround = RUNWAY.elevation + Math.max(0, z - RUNWAY.thresholdZ) * 0.02;
    const corridor = smoothstep(360, 90, Math.abs(x)) * smoothstep(2900, 2100, z);
    if (h > glideGround) h = blendTo(h, glideGround, corridor);
  }
  h = blendTo(h, 34, smoothstep(VILLAGE.radius + 160, VILLAGE.radius - 60,
    Math.hypot(x - VILLAGE.x, z - VILLAGE.z)) * 0.96);
  h = blendTo(h, 40, smoothstep(300, 90, Math.hypot(x - FARM.x, z - FARM.z)) * 0.95);
  h = blendTo(h, 30, smoothstep(240, 60, Math.hypot(x - LIGHTHOUSE.x, z - LIGHTHOUSE.z)) * 0.95);
  for (const pad of MAIL_PADS) {
    h = blendTo(h, heightPadBase(pad), smoothstep(120, 45, Math.hypot(x - pad.x, z - pad.z)) * 0.9);
  }
  return h;
}

function heightPadBase(pad) {
  if (pad.id === 'village-green') return 34;
  if (pad.id === 'lighthouse') return 30;
  return 40;
}

/** True when (x, z) is on the paved strip itself, with a small margin. */
export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.width / 2 + margin &&
    z <= RUNWAY.thresholdZ + margin && z >= RUNWAY.farZ - margin;
}

/**
 * Dawn colour for a terrain facet, by height, slope and a stable per-facet
 * variation. Returns an [r, g, b] triple the renderer fogs and shades.
 */
export function terrainColour(height, slope, variation) {
  let rgb;
  if (height < WATER_LEVEL + 1.5) rgb = [38, 92, 104];            // shallows
  else if (height < 14) rgb = [196, 172, 120];                    // sand and shingle
  else if (height < 70) rgb = [96, 142, 66];                     // valley pasture
  else if (height < 150) rgb = [62, 112, 58];                     // pine slopes
  else if (height < 280) rgb = [104, 116, 78];                      // bare shoulder
  else rgb = [164, 154, 140];                                     // pale summit rock
  if (slope > 1.25) rgb = [122, 106, 86];                         // cliff faces
  const v = 0.92 + variation * 0.16;
  return [rgb[0] * v, rgb[1] * v, rgb[2] * v];
}

// ---- Props: every tree, house and lamp the renderer can draw -------------

function scatterTrees(rng, props) {
  for (let i = 0; i < 2400; i++) {
    const x = (rng() - 0.5) * 7600;
    const z = (rng() - 0.5) * 7600;
    const h = heightAt(x, z);
    if (h < 16 || h > 210) continue;
    if (onRunway(x, z, 70)) continue;
    if (Math.hypot(x - VILLAGE.x, z - VILLAGE.z) < VILLAGE.radius - 40) continue;
    if (Math.abs(x - riverCentreX(z)) < 55) continue;
    const cluster = Math.sin(x / 480) * Math.cos(z / 520);
    if (cluster < -0.25 && rng() < 0.8) continue;                 // clearings between woods
    props.push({ kind: 'pine', x, y: h, z, size: 12 + rng() * 11, tone: rng() });
  }
}

function buildVillage(rng, props) {
  const wallTones = [[232, 214, 182], [214, 188, 152], [198, 168, 140], [226, 200, 168]];
  for (let i = 0; i < 46; i++) {
    const angle = rng() * Math.PI * 2;
    const dist = 40 + Math.pow(rng(), 0.7) * (VILLAGE.radius - 90);
    const x = VILLAGE.x + Math.cos(angle) * dist;
    const z = VILLAGE.z + Math.sin(angle) * dist * 0.82;
    if (Math.hypot(x - MAIL_PADS[0].x, z - MAIL_PADS[0].z) < 70) continue;
    props.push({
      kind: 'house', x, y: heightAt(x, z), z,
      w: 17 + rng() * 13, d: 14 + rng() * 10, h: 9 + rng() * 6,
      rot: Math.round(rng() * 3) * Math.PI / 2 + (rng() - 0.5) * 0.3,
      wall: wallTones[Math.floor(rng() * wallTones.length)],
      roof: rng() < 0.5 ? [122, 62, 44] : [84, 70, 60],
      lit: 0.45 + rng() * 0.55,
    });
  }
  // Church tower on the green: the village's one tall landmark.
  props.push({ kind: 'tower', x: VILLAGE.x + 60, y: heightAt(VILLAGE.x + 60, VILLAGE.z + 40), z: VILLAGE.z + 40, h: 34 });
  for (let i = 0; i < 14; i++) {
    const angle = (i / 14) * Math.PI * 2;
    const x = VILLAGE.x + Math.cos(angle) * 190;
    const z = VILLAGE.z + Math.sin(angle) * 150;
    props.push({ kind: 'lamp', x, y: heightAt(x, z), z });
  }
}

function buildFarmAndAirfield(rng, props) {
  props.push({ kind: 'house', x: FARM.x, y: heightAt(FARM.x, FARM.z), z: FARM.z, w: 26, d: 14, h: 10, rot: 0.4, wall: [168, 74, 52], roof: [70, 58, 50], lit: 0.8 });
  props.push({ kind: 'house', x: FARM.x + 44, y: heightAt(FARM.x + 44, FARM.z + 20), z: FARM.z + 20, w: 16, d: 12, h: 8, rot: 0.4, wall: [232, 214, 182], roof: [122, 62, 44], lit: 0.7 });
  for (let i = 0; i < 7; i++) {
    const x = FARM.x - 90 + i * 30;
    const z = FARM.z - 80;
    props.push({ kind: 'haystack', x, y: heightAt(x, z), z, size: 5 + rng() * 2 });
  }
  // Hangar and windsock beside the strip.
  props.push({ kind: 'hangar', x: 120, y: RUNWAY.elevation, z: 300, w: 44, d: 30, h: 13, rot: 0 });
  props.push({ kind: 'windsock', x: 62, y: RUNWAY.elevation, z: 420 });
  props.push({ kind: 'windsock', x: -62, y: RUNWAY.elevation, z: -420 });
  for (let i = 0; i < 9; i++) {
    const x = 84 + rng() * 30;
    const z = -380 + i * 95;
    props.push({ kind: 'pine', x, y: heightAt(x, z), z, size: 11 + rng() * 5, tone: rng() });
  }
}

/** Build the whole prop list once; the renderer culls by distance each frame. */
export function buildWorldProps(seed = 7) {
  const rng = makeRng(seed);
  const props = [];
  scatterTrees(rng, props);
  buildVillage(rng, props);
  buildFarmAndAirfield(rng, props);
  props.push({ kind: 'lighthouse', x: LIGHTHOUSE.x, y: heightAt(LIGHTHOUSE.x, LIGHTHOUSE.z), z: LIGHTHOUSE.z, h: 46 });
  return props;
}

/** Compass heading (degrees, 0 = north) from a world direction. */
export function headingOf(dx, dz) {
  return (Math.atan2(dx, -dz) * 180 / Math.PI + 360) % 360;
}

/** Unit forward vector for a compass heading in degrees. */
export function forwardOf(headingDeg) {
  const r = headingDeg * Math.PI / 180;
  return { x: Math.sin(r), z: -Math.cos(r) };
}

export function wrapDegrees(deg) {
  return ((deg + 540) % 360) - 180;
}

export function clamp(value, lo, hi) {
  return Math.min(hi, Math.max(lo, value));
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}
