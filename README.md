# Kestrel Ridge — Dawn Mail Run

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/Rudhay863/best-flight-game-20261219-1200/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/Rudhay863/best-flight-game-20261219-1200/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

Entered in the make.fun [best flight game bounty](https://make.fun/bounty/best-flight-game-20261219-1200).

![License: MIT](https://img.shields.io/badge/license-MIT-d9a441)
![HTML5 canvas](https://img.shields.io/badge/HTML5-canvas-2e4a38)
![No build step](https://img.shields.io/badge/build-none-b5502a)
![make.fun bounty](https://img.shields.io/badge/make.fun-best--flight--game-14202b)

One small prop plane, a valley waking up, and the morning post to deliver before the mist lifts.

![Chase view over runway 36, first ring ahead](screenshots/1-cover.jpg)

You fly the Kestrel Ridge mail plane at first light: a heightfield valley with a river, a coast and a lighthouse, a village with its windows still lit, pine woods, farm fields, and one gravel strip — runway 36 — with edge lights, threshold greens and PAPI boxes. The aircraft is built from shaded polygons (strut-braced high wing, moving ailerons, flaps and elevator, spinning propeller with a blur disc, lit nav lamps), and you can fly her from a chase camera or from a walnut-and-brass cockpit with six lit steam gauges.

![Cockpit view down the valley](screenshots/2-cockpit.jpg)

## Missions

- **Ring Run** — thread eight glowing rings around the valley in order, against a 2:30 par.
- **Mail Drop** — drop six parcels by parachute onto three canvas pads: the village green, the lighthouse yard and Hollow farm. Judged on distance from the centre; parcels drift with the sea breeze.
- **Precision Landing** — one approach to runway 36, judged on touchdown sink rate, centreline and the marked touchdown zone. Two whites, two reds on the PAPIs means you are on the glide.
- **Free Flight** — take off from the strip and wander the valley until the mist lifts.

Every sortie is graded A–F, with best grades kept in `localStorage`. Fuel burns with throttle, hard arrivals bend the airframe, and the ground keeps score: greased, smooth, firm, bounce, ground loop, splash or crash.

![Mail drop over the village](screenshots/3-mail-drop.jpg)

## How to play

No build step and no network: serve the `game/` folder with any static server, or from the repository root:

```sh
node serve.ts
```

then open the local address it prints. Opening `game/index.html` through a static server is all it takes; every script and style is a local file, and all sound is synthesised with WebAudio (engine putter tied to throttle, wind rush, ring chime, parcel whistle, touchdown thump, stall horn).

![Final approach to runway 36](screenshots/4-landing.jpg)

## Controls

| Input | Action |
| --- | --- |
| Arrow keys / WASD | Pitch and roll (pull back to climb) |
| Shift / Ctrl or R / F | Throttle up / down |
| Mouse wheel | Throttle |
| Mouse drag | Steer (T toggles pointer-position steering) |
| Space | Drop a parcel (Mail Drop) |
| G | Flaps down / up |
| B | Wheel brakes on the ground |
| C | Chase / cockpit camera |
| P | Pause |
| M | Sound on / off |
| Enter | Confirm |

The flight model rewards throttle and turn discipline: lift fades as speed bleeds off, a stall buffets and drops the nose, banked turns sink unless you add back-pressure and power, gusts roll in off the sea, and flaps lower the stall speed at a drag cost. The HUD always shows heading on a compass tape, airspeed and altitude tapes, vertical speed, throttle, fuel, hull, and the mission objective with range and a bearing arrow.

## Tech notes

Plain static files under `game/`, no libraries, no build step, no network requests. The renderer is a small software-3D painter on a 2D canvas: a cached heightfield grid with dawn fog and east-lit slopes, water with animated specular streaks, painted runway markings, houses with lit windows, pines, a turning lighthouse beam, mist ribbons and a skein of geese. Source is split by job — `world.js` (terrain and props), `flight-model.js`, `missions.js`, `renderer.js`, `aircraft.js`, `instruments.js`, `hud.js`, `input.js`, `audio.js`, `shots.js`, `main.js`. Deterministic screenshot scenes live behind `?shot=cover|cockpit|mail|landing`; `shots.json` lists them.

Built for the make.fun best flight game bounty by Rudhay863.

https://make.fun/r/xk7vph3j
