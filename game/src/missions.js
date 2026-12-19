// The four sorties of the Dawn Mail Run. Each mission owns its start state,
// its objective tracking and its grading; the main loop just feeds it the
// aircraft and reads back events worth announcing.

import { MAIL_PADS, RUNWAY, heightAt, headingOf, clamp } from './world.js';

// Eight rings threading the valley: out over the river, around the village,
// along the coast past the lighthouse, and home over the strip.
export const RING_COURSE = [
  { x: -60, y: 150, z: -260, radius: 34 },
  { x: 320, y: 175, z: -760, radius: 34 },
  { x: 760, y: 150, z: -1080, radius: 34 },
  { x: 240, y: 230, z: -1620, radius: 36 },
  { x: -620, y: 210, z: -1560, radius: 36 },
  { x: -1330, y: 150, z: -1010, radius: 34 },
  { x: -900, y: 180, z: -180, radius: 34 },
  { x: -140, y: 140, z: 560, radius: 34 },
];

export const MISSIONS = [
  {
    id: 'rings',
    title: 'Ring Run',
    tagline: 'Thread eight dawn rings around the valley, in order, against the clock.',
    briefing: [
      'You start airborne, lined up on the first ring north of the strip.',
      'Fly through each glowing ring in order — the next one burns amber, the rest wait pale.',
      'Par is 2:30. Banking hard bleeds height and speed, so plan your turns early.',
      'Finish with the eighth ring; then land if you like, or end the sortie from pause.',
    ],
    start: { x: -40, y: 152, z: 420, heading: 352, pitch: 1, speed: 46, throttle: 0.72 },
  },
  {
    id: 'mail',
    title: 'Mail Drop',
    tagline: 'Drop the morning post onto three canvas pads — village, lighthouse, farm.',
    briefing: [
      'Six parcels aboard, three pads below. Press Space to let one go.',
      'Parcels keep your speed, then drift with the sea breeze — drop early, into wind.',
      'A parcel inside the pad scores by how close to the centre it lands.',
      'The amber beacon marks the next pad; the HUD arrow keeps your bearing.',
    ],
    start: { x: 180, y: 230, z: 260, heading: 40, pitch: 1, speed: 44, throttle: 0.7 },
  },
  {
    id: 'landing',
    title: 'Precision Landing',
    tagline: 'One approach, one touchdown zone, one sink-rate limit. Make it pretty.',
    briefing: [
      'You are on final for runway 36, a mile out, with the PAPI lights beside the threshold.',
      'Two whites and two reds means you are on the glide path.',
      'Touch down inside the marked zone, sink under 400 ft/min, near the centreline.',
      'Throttle steers your descent; pitch steers your speed. Small hands win.',
    ],
    start: { x: 26, y: RUNWAY.elevation + 118, z: 2050, heading: 359, pitch: -2, speed: 38, throttle: 0.34 },
  },
  {
    id: 'free',
    title: 'Free Flight',
    tagline: 'The valley is yours. Take off from the strip and wander until the mist lifts.',
    briefing: [
      'You start parked on runway 36 with a full tank.',
      'Shift opens the throttle; rotate past 55 knots with a gentle pull.',
      'Visit the village, the lighthouse and the ridge — or practise landings.',
      'End the sortie whenever you like from the pause menu.',
    ],
    start: { x: 0, y: RUNWAY.elevation + 1.6, z: 400, heading: 360, pitch: 0, speed: 0, throttle: 0, onGround: true },
  },
];

export function missionById(id) {
  return MISSIONS.find((m) => m.id === id) ?? MISSIONS[0];
}

export function createMissionState(mission) {
  return {
    mission,
    elapsed: 0,
    finished: false,
    failed: false,
    ringIndex: 0,
    ringsFlown: 0,
    parcelsLeft: mission.id === 'mail' ? 6 : 0,
    parcels: [],               // falling or landed parcels
    padResults: MAIL_PADS.map(() => null),  // best distance per pad, metres
    objective: '',
    objectiveTarget: null,     // {x, z, label} for the HUD bearing arrow
    messages: [],
  };
}

function announce(state, text) {
  state.messages.push(text);
}

/** Where the pilot should be looking next, for the HUD arrow and beacon. */
export function currentObjective(state, plane) {
  const id = state.mission.id;
  if (state.finished) return { label: 'Sortie complete', target: null };
  if (id === 'rings') {
    const ring = RING_COURSE[state.ringIndex];
    if (!ring) return { label: 'Course complete — land or end the sortie', target: null };
    return { label: `Ring ${state.ringIndex + 1} of ${RING_COURSE.length}`, target: ring };
  }
  if (id === 'mail') {
    const next = state.padResults.findIndex((r) => r === null);
    if (next === -1) return { label: 'All pads served', target: null };
    const pad = MAIL_PADS[next];
    return { label: `Drop on ${pad.name} · ${state.parcelsLeft} parcels`, target: pad };
  }
  if (id === 'landing') {
    return {
      label: plane.onGround ? 'Roll out and stop' : 'Touch down in the zone, sink under 400 ft/min',
      target: { x: RUNWAY.x, z: RUNWAY.touchdownZ },
    };
  }
  return { label: plane.onGround && plane.speed < 2 ? 'Open the throttle with Shift' : 'Free flight — explore the valley', target: null };
}

/**
 * Per-frame mission logic. `event` is the flight model's latest ground
 * event. Returns nothing; announcements queue on state.messages.
 */
export function updateMission(state, plane, dt, event) {
  if (state.finished) return;
  state.elapsed += dt;
  const id = state.mission.id;

  if (plane.crashed) {
    state.finished = true;
    state.failed = true;
    announce(state, 'The sortie ends in the wreckage.');
    return;
  }

  if (id === 'rings') updateRings(state, plane);
  if (id === 'mail') updateParcels(state, plane, dt);
  if (id === 'landing' && event === 'touchdown') {
    state.finished = true;
    announce(state, 'Down and rolling.');
  }
  if (id === 'mail' && state.padResults.every((r) => r !== null)) {
    state.finished = true;
    announce(state, 'Every pad has its post. Fine flying.');
  }
  if (id === 'mail' && state.parcelsLeft === 0 && state.parcels.every((p) => p.landed) &&
      state.padResults.some((r) => r === null)) {
    state.finished = true;
    announce(state, 'Out of parcels — the round is over.');
  }
}

function updateRings(state, plane) {
  const ring = RING_COURSE[state.ringIndex];
  if (!ring) return;
  const dist = Math.hypot(plane.x - ring.x, plane.y - ring.y, plane.z - ring.z);
  if (dist < ring.radius * 0.92) {
    state.ringIndex += 1;
    state.ringsFlown += 1;
    if (state.ringIndex >= RING_COURSE.length) {
      state.finished = true;
      announce(state, 'Final ring! The valley is yours.');
    } else {
      announce(state, `Ring ${state.ringsFlown} clean. Next one ahead.`);
    }
  }
}

/** Let a parcel go from the aircraft. Returns true when one actually fell. */
export function dropParcel(state, plane) {
  if (state.mission.id !== 'mail' || state.parcelsLeft <= 0 || plane.onGround) return false;
  state.parcelsLeft -= 1;
  const fwd = { x: Math.sin(plane.heading * Math.PI / 180), z: -Math.cos(plane.heading * Math.PI / 180) };
  state.parcels.push({
    x: plane.x, y: plane.y - 2, z: plane.z,
    vx: fwd.x * plane.speed, vy: plane.vspeed - 1, vz: fwd.z * plane.speed,
    landed: false, spin: 0, score: null,
  });
  return true;
}

function updateParcels(state, plane, dt) {
  for (const parcel of state.parcels) {
    if (parcel.landed) continue;
    parcel.vy -= 9.81 * dt;
    const drag = Math.max(0, 1 - dt * 0.3);
    parcel.vx = parcel.vx * drag + plane.windX * dt * 0.8;
    parcel.vz = parcel.vz * drag + plane.windZ * dt * 0.8;
    parcel.vy = Math.max(parcel.vy, -22);
    parcel.x += parcel.vx * dt;
    parcel.y += parcel.vy * dt;
    parcel.z += parcel.vz * dt;
    parcel.spin += dt * 3;
    const ground = heightAt(parcel.x, parcel.z);
    if (parcel.y <= ground + 0.6) {
      parcel.y = ground + 0.6;
      parcel.landed = true;
      scoreParcel(state, parcel);
    }
  }
}

function scoreParcel(state, parcel) {
  let bestPad = -1;
  let bestDist = Infinity;
  MAIL_PADS.forEach((pad, i) => {
    const d = Math.hypot(parcel.x - pad.x, parcel.z - pad.z);
    if (d < bestDist) { bestDist = d; bestPad = i; }
  });
  parcel.score = Math.round(bestDist);
  const pad = MAIL_PADS[bestPad];
  if (bestDist <= pad.radius * 2.4) {
    const previous = state.padResults[bestPad];
    if (previous === null || bestDist < previous) state.padResults[bestPad] = Math.round(bestDist);
    announce(state, bestDist <= pad.radius
      ? `${pad.name}: on the canvas, ${Math.round(bestDist)} m from centre.`
      : `${pad.name}: ${Math.round(bestDist)} m out — close enough to count.`);
  } else {
    announce(state, `Parcel down ${Math.round(bestDist)} m from ${pad.name}. The walk will do them good.`);
  }
}

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Grade a finished sortie A–F with the lines the results panel shows. */
export function gradeMission(state, plane) {
  const id = state.mission.id;
  const lines = [];
  let score = 0;
  if (plane.crashed) {
    lines.push('Aircraft wrecked', `Hull ${Math.round(plane.hull)}%`, `Time ${formatTime(state.elapsed)}`);
    return { grade: 'F', score: 0, lines, headline: 'The mail did not get through.' };
  }
  if (id === 'rings') {
    const par = 150;
    const timeScore = clamp(100 - Math.max(0, state.elapsed - par) * 0.55, 15, 100);
    score = state.ringsFlown / RING_COURSE.length * 70 + timeScore * 0.3 - (100 - plane.hull) * 0.25;
    lines.push(
      `Rings ${state.ringsFlown} of ${RING_COURSE.length}`,
      `Time ${formatTime(state.elapsed)} (par ${formatTime(par)})`,
      `Hull ${Math.round(plane.hull)}% · fuel ${Math.round(plane.fuel)}%`,
    );
  } else if (id === 'mail') {
    const served = state.padResults.filter((r) => r !== null).length;
    const accuracy = state.padResults.reduce((sum, r) => sum + (r === null ? 0 : clamp(34 - r, 0, 34)), 0);
    score = served / 3 * 62 + accuracy / (34 * 3) * 38 - (100 - plane.hull) * 0.2;
    MAIL_PADS.forEach((pad, i) => {
      lines.push(`${pad.name}: ${state.padResults[i] === null ? 'not served' : `${state.padResults[i]} m from centre`}`);
    });
    lines.push(`Parcels used ${6 - state.parcelsLeft} of 6 · time ${formatTime(state.elapsed)}`);
  } else if (id === 'landing') {
    const v = plane.lastTouchdown;
    if (!v) {
      lines.push('No touchdown recorded');
      score = 20;
    } else {
      const sinkFpm = Math.round(v.sink * 196.85);
      const inZone = Math.abs(v.z - RUNWAY.touchdownZ) <= RUNWAY.touchdownHalfLength && v.onRunway;
      score = 100
        - clamp((v.sink - 0.6) * 16, 0, 45)
        - clamp(v.centreline * 1.1, 0, 25)
        - (inZone ? 0 : 28)
        - (100 - plane.hull) * 0.3;
      lines.push(
        `Touchdown sink ${sinkFpm} ft/min`,
        `Centreline ${Math.round(v.centreline)} m off`,
        inZone ? 'Inside the touchdown zone' : 'Outside the touchdown zone',
        `Hull ${Math.round(plane.hull)}%`,
      );
    }
  } else {
    score = 55 + clamp(state.elapsed / 12, 0, 30) - (100 - plane.hull) * 0.3;
    lines.push(
      `Time aloft ${formatTime(state.elapsed)}`,
      `Hull ${Math.round(plane.hull)}% · fuel ${Math.round(plane.fuel)}%`,
      plane.onGround ? 'Brought her home' : 'Sortie ended in the air',
    );
  }
  score = clamp(Math.round(score), 0, 100);
  const grade = score >= 88 ? 'A' : score >= 74 ? 'B' : score >= 58 ? 'C' : score >= 42 ? 'D' : 'E';
  const headline = {
    A: 'Postmistress material. The valley salutes you.',
    B: 'A fine morning’s flying.',
    C: 'The post got through, mostly dry.',
    D: 'Rough, but the kettle is on.',
    E: 'The mist wins this round.',
  }[grade];
  return { grade, score, lines, headline };
}

/** Bearing and range from the aircraft to a target, for the HUD. */
export function bearingTo(plane, target) {
  const dx = target.x - plane.x;
  const dz = target.z - plane.z;
  return { bearing: headingOf(dx, dz), range: Math.hypot(dx, dz) };
}
