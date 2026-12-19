// The flight model: a forgiving arcade model with honest edges. Lift fades
// as speed bleeds off, a banked turn costs altitude unless you feed in power
// and back-pressure, and the ground keeps score of every arrival.

import { heightAt, onRunway, forwardOf, wrapDegrees, clamp, RUNWAY, WATER_LEVEL } from './world.js';

export const STALL_SPEED = 21;        // m/s, about 41 knots
export const ROTATE_SPEED = 27;
export const MAX_SPEED = 78;
export const FUEL_CAPACITY = 100;     // percent of a tank
export const HULL_MAX = 100;

export function createAircraftState(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.heading ?? 360,
    pitch: start.pitch ?? 0,          // degrees, nose up positive
    roll: start.roll ?? 0,            // degrees, right bank positive
    speed: start.speed ?? 0,          // m/s along the flight path
    vspeed: 0,                        // m/s, derived each step
    throttle: start.throttle ?? 0,    // 0..1
    fuel: FUEL_CAPACITY,
    hull: HULL_MAX,
    onGround: start.onGround ?? false,
    crashed: false,
    stalled: false,
    buffet: 0,                        // 0..1 stall shake strength
    propAngle: 0,
    elevator: 0, aileron: 0, rudder: 0,
    windX: 0, windZ: 0, gust: 0,
    lastTouchdown: null,
    airborneTime: 0,
  };
}

/** Dawn breeze off the sea plus slow gusts; stronger with altitude. */
export function windAt(time, altitude) {
  const base = 3.2 + clamp(altitude / 220, 0, 4);
  const gust = Math.sin(time * 0.37) * 1.6 + Math.sin(time * 1.13 + 2.0) * 0.9;
  return {
    x: base + gust,                   // blowing toward the east, off the water
    z: Math.sin(time * 0.21) * 1.4,
    gust: Math.abs(gust) / 2.5,
  };
}

/**
 * Advance the aircraft one step. `controls` carries pitch/roll in -1..1,
 * throttleDelta in units per second, and brake as a boolean. Returns an
 * event string ('touchdown', 'crash', 'liftoff', 'splash') or null.
 */
export function stepFlight(plane, controls, dt, time) {
  if (plane.crashed) {
    plane.propAngle += dt * plane.throttle * 4;
    return null;
  }
  const ground = heightAt(plane.x, plane.z);
  const agl = plane.y - Math.max(ground, WATER_LEVEL);
  const wind = windAt(time, plane.y);
  plane.windX = wind.x;
  plane.windZ = wind.z;
  plane.gust = wind.gust;

  // Controls answer at every speed, but the airframe feels heavier slow.
  const authority = clamp(plane.speed / 34, 0.25, 1.15);
  plane.elevator += (controls.pitch - plane.elevator) * Math.min(1, dt * 7);
  plane.aileron += (controls.roll - plane.aileron) * Math.min(1, dt * 7);
  plane.rudder = clamp(-plane.aileron * 0.4, -1, 1);

  if (plane.fuel > 0) {
    plane.throttle = clamp(plane.throttle + controls.throttleDelta * dt, 0, 1);
    plane.fuel = Math.max(0, plane.fuel - dt * (0.10 + plane.throttle * 0.34));
    if (plane.fuel === 0) plane.throttle = Math.max(0, plane.throttle - dt * 0.8);
  } else {
    plane.throttle = Math.max(0, plane.throttle - dt * 0.8);
  }
  plane.propAngle = (plane.propAngle + dt * (4 + plane.throttle * 46)) % (Math.PI * 2);

  // Attitude.
  const pitchRate = plane.elevator * 34 * authority;
  plane.pitch = clamp(plane.pitch + pitchRate * dt, -38, 32);
  if (!plane.onGround && Math.abs(controls.pitch) < 0.05) {
    plane.pitch += (2 - plane.pitch) * dt * 0.35;            // gentle pitch stability
  }
  const rollTarget = plane.aileron * 62;
  plane.roll += (rollTarget - plane.roll) * Math.min(1, dt * (plane.onGround ? 6 : 2.6));
  if (plane.onGround) plane.roll *= Math.max(0, 1 - dt * 5);

  // Stall: below flying speed the wing lets go — buffet, then the nose drops.
  const loadFactor = 1 / Math.max(0.45, Math.cos(plane.roll * Math.PI / 180));
  const flap = plane.flap ?? 0;      // flaps lower the stall, at a drag cost
  const stallNow = !plane.onGround && plane.speed < STALL_SPEED * (1 - flap * 0.16) * Math.sqrt(loadFactor);
  plane.stalled = stallNow;
  plane.buffet += ((stallNow ? 1 : 0) - plane.buffet) * Math.min(1, dt * 5);
  if (stallNow) plane.pitch = clamp(plane.pitch - dt * 26, -38, 32);

  // Heading follows the bank: turn rate is g·tan(roll)/speed, capped so a
  // slow, steep turn still feels deliberate rather than twitchy.
  if (!plane.onGround && plane.speed > 8) {
    const turnRate = clamp(9.81 * Math.tan(plane.roll * Math.PI / 180) / plane.speed, -0.55, 0.55);
    plane.heading = (plane.heading + turnRate * 180 / Math.PI * dt + 360) % 360;
  }

  // Speed: thrust against drag and the gravity component along the path.
  const pitchRad = plane.pitch * Math.PI / 180;
  const thrust = plane.throttle * 9.5;
  const drag = 0.0016 * plane.speed * plane.speed + flap * 0.55 + (plane.onGround ? 0.5 : 0);
  const gravityAlongPath = plane.onGround ? 0 : 9.81 * Math.sin(pitchRad) * 0.82;
  plane.speed = clamp(plane.speed + (thrust - drag - gravityAlongPath) * dt, 0, MAX_SPEED);
  if (plane.onGround && controls.brake) {
    plane.speed = Math.max(0, plane.speed - dt * 7);
  }
  if (plane.onGround && plane.throttle < 0.05 && plane.speed < 1.2) plane.speed = 0;

  // Vertical motion: the flight path lags the nose, lift deficit sinks, and
  // a steep bank bleeds height unless the pilot compensates.
  let event = null;
  if (plane.onGround) {
    plane.vspeed = 0;
    plane.y = Math.max(ground, WATER_LEVEL) + gearHeight(plane);
    if (plane.speed > ROTATE_SPEED && plane.pitch > 6) {
      plane.onGround = false;
      plane.vspeed = 2.2;
      event = 'liftoff';
    }
  } else {
    plane.airborneTime += dt;
    const pathAngle = pitchRad * clamp(plane.speed / 40, 0.35, 1);
    let vs = plane.speed * Math.sin(pathAngle);
    const liftDeficit = clamp((STALL_SPEED * 1.25 - plane.speed) / STALL_SPEED, 0, 1);
    vs -= liftDeficit * liftDeficit * 9;
    vs -= Math.max(0, Math.abs(plane.roll) - 28) * 0.045 * (1.15 - plane.throttle * 0.5);
    plane.vspeed += (vs - plane.vspeed) * Math.min(1, dt * 2.2);
  }

  // Move through the air, then let the wind move the air.
  const fwd = forwardOf(plane.heading);
  plane.x += (fwd.x * plane.speed + plane.windX * (plane.onGround ? 0.15 : 1)) * dt;
  plane.z += (fwd.z * plane.speed + plane.windZ * (plane.onGround ? 0.15 : 1)) * dt;
  if (!plane.onGround) plane.y += plane.vspeed * dt;

  // Ground contact.
  const newGround = Math.max(heightAt(plane.x, plane.z), WATER_LEVEL);
  const floorY = newGround + gearHeight(plane);
  if (!plane.onGround && plane.y <= floorY) {
    event = judgeTouchdown(plane, newGround);
  } else if (plane.onGround) {
    plane.y = floorY;
    if (newGround <= WATER_LEVEL + 0.01 && heightAt(plane.x, plane.z) < WATER_LEVEL) {
      plane.crashed = true;
      plane.hull = Math.min(plane.hull, 25);
      event = 'splash';
    }
    // Rough ground at speed shakes the airframe apart.
    if (!onRunway(plane.x, plane.z, 4) && plane.speed > 16) {
      plane.hull = Math.max(0, plane.hull - dt * (plane.speed - 14) * 0.55);
      if (plane.hull <= 0) { plane.crashed = true; event = 'crash'; }
    }
  }
  if (agl > 4) plane.lastTouchdown = plane.lastTouchdown; // keep verdict until next arrival
  return event;
}

function gearHeight(plane) {
  return 1.6 + Math.max(0, Math.sin(plane.pitch * Math.PI / 180)) * 1.2;
}

/**
 * Decide what an arrival was: a landing, a bounce, a ground loop, a scrape
 * or a crash. Records the verdict on the plane for the mission to grade.
 */
export function judgeTouchdown(plane, groundHeight) {
  const sink = -plane.vspeed;
  const overWater = groundHeight <= WATER_LEVEL + 0.01;
  const strip = onRunway(plane.x, plane.z, 2);
  const headingError = Math.min(
    Math.abs(wrapDegrees(plane.heading - RUNWAY.headingDeg)),
    Math.abs(wrapDegrees(plane.heading - RUNWAY.headingDeg - 180)),
  );
  const verdict = {
    sink, speed: plane.speed, onRunway: strip, overWater,
    headingError, roll: plane.roll, x: plane.x, z: plane.z,
    centreline: Math.abs(plane.x - RUNWAY.x),
    kind: 'landing',
  };
  plane.lastTouchdown = verdict;

  if (overWater) {
    verdict.kind = 'splash';
    plane.crashed = true;
    plane.hull = Math.min(plane.hull, 20);
    plane.y = WATER_LEVEL + 0.8;
    plane.speed = 0;
    return 'splash';
  }
  if (sink > 6.5 || Math.abs(plane.roll) > 34 || plane.pitch < -14) {
    verdict.kind = 'crash';
    plane.crashed = true;
    plane.hull = Math.max(0, plane.hull - 85);
    plane.y = groundHeight + 1.1;
    plane.speed = 0;
    plane.roll = clamp(plane.roll, -18, 18);
    return 'crash';
  }
  if (sink > 3.4 && plane.speed > 30) {
    // Firm arrival with flying speed left: she bounces back into the air.
    verdict.kind = 'bounce';
    plane.hull = Math.max(0, plane.hull - sink * 2.4);
    plane.y = groundHeight + gearHeight(plane) + 0.4;
    plane.vspeed = sink * 0.42;
    plane.pitch = clamp(plane.pitch + 4, -10, 16);
    return 'bounce';
  }
  // She stays down. Damage and drama scale with how untidy it was.
  plane.onGround = true;
  plane.y = groundHeight + gearHeight(plane);
  plane.vspeed = 0;
  let damage = Math.max(0, sink - 1.6) * 4;
  if (!strip) damage += 6;
  if (headingError > 24 && plane.speed > 18) {
    verdict.kind = 'ground-loop';
    damage += 14;
    plane.heading = (plane.heading + (plane.roll >= 0 ? 55 : -55) + 360) % 360;
    plane.speed *= 0.45;
  } else if (sink <= 1.1 && strip && headingError < 8) {
    verdict.kind = 'greased';
  } else if (sink <= 2.2) {
    verdict.kind = 'smooth';
  } else {
    verdict.kind = 'firm';
  }
  plane.hull = Math.max(0, plane.hull - damage);
  if (plane.hull <= 0) {
    plane.crashed = true;
    verdict.kind = 'crash';
    return 'crash';
  }
  return 'touchdown';
}

/** Human words for a touchdown verdict, used by toasts and results. */
export function touchdownWords(verdict) {
  if (!verdict) return '';
  switch (verdict.kind) {
    case 'greased': return 'Greased it on — barely a whisper from the tyres.';
    case 'smooth': return 'Smooth landing.';
    case 'firm': return 'Firm arrival, but she is down in one piece.';
    case 'bounce': return 'Bounce! Fly her back on, gently this time.';
    case 'ground-loop': return 'Ground loop — the tail swapped ends.';
    case 'splash': return 'Ditched in the water.';
    case 'crash': return 'That was a crash, not a landing.';
    default: return 'Touchdown.';
  }
}

export function knots(speedMs) {
  return speedMs * 1.94384;
}

export function feet(metres) {
  return metres * 3.28084;
}
