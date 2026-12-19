// Deterministic screenshot scenes behind ?shot=cover|cockpit|mail|landing.
// Each stages the real game — same world, aircraft, missions and HUD — at a
// fixed moment, so the frame is exactly what a player would see there.

import { createAircraftState } from './flight-model.js';
import { missionById, createMissionState } from './missions.js';
import { RUNWAY } from './world.js';

function stage(game, missionId, start, mode, tweak) {
  const mission = missionById(missionId);
  game.mission = mission;
  game.state = createMissionState(mission);
  game.plane = createAircraftState(start);
  game.plane.flap = start.flap ?? 0;
  game.plane.flapTarget = game.plane.flap;
  game.plane.propAngle = 0.7;
  game.plane.aileron = start.aileron ?? 0;
  game.plane.elevator = start.elevator ?? 0;
  game.plane.vspeed = start.vspeed ?? 0;
  game.plane.windX = 4.6;
  game.plane.windZ = 0.8;
  game.mode = mode;
  game.screen = 'playing';
  game.time = 42.7;
  game.state.elapsed = start.elapsed ?? 37;
  game.camera.snap = true;
  if (tweak) tweak(game);
}

/** Set the game to the named scene; unknown names fall back to the cover. */
export function stageShot(name, game) {
  switch (name) {
    case 'cockpit':
      // Instrument view down the valley: runway ahead, village to the right.
      stage(game, 'rings',
        { x: -130, y: 238, z: 830, heading: 5, pitch: 0, roll: 6, speed: 45, throttle: 0.68, aileron: 0.2 },
        'cockpit');
      break;
    case 'mail':
      // Chase view over the village with a parcel already falling to the green.
      stage(game, 'mail',
        { x: 415, y: 305, z: -40, heading: 37, pitch: 0, roll: 12, speed: 43, throttle: 0.66, aileron: 0.3, elapsed: 74 },
        'chase',
        (g) => {
          g.state.parcelsLeft = 5;
          g.state.parcels.push({
            x: 512, y: 248, z: -142, vx: 9, vy: -14, vz: -19,
            landed: false, spin: 1.2, score: null,
          });
        });
      break;
    case 'landing':
      // Final approach to runway 36: PAPI lights, touchdown zone, full flap.
      stage(game, 'landing',
        {
          x: 7, y: RUNWAY.elevation + 18, z: 795, heading: 359, pitch: -2.5, roll: -3,
          speed: 36, throttle: 0.3, flap: 1, vspeed: -2.1, elapsed: 52,
        },
        'chase');
      break;
    case 'cover':
    case 'play':
    case 'start':
    default:
      // Cover: banked chase view, first ring ahead, runway below, village
      // and the ridge in first light.
      stage(game, 'rings',
        { x: -45, y: 150, z: 205, heading: 358, pitch: 2, roll: -15, speed: 48, throttle: 0.74, aileron: -0.35, elapsed: 24 },
        'chase');
      break;
  }
  return game;
}
