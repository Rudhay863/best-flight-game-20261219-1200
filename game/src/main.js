// Kestrel Ridge — Dawn Mail Run. Main loop and screen flow: title with
// mission select, briefing, flight, pause and results. The world, flight
// model, missions, renderer, instruments, HUD, input and audio each live
// in their own module; this file wires them together.

import { buildWorldProps, RUNWAY, clamp } from './world.js';
import { createAircraftState, stepFlight, touchdownWords } from './flight-model.js';
import { MISSIONS, missionById, createMissionState, updateMission, dropParcel, gradeMission, formatTime } from './missions.js';
import { createCamera, updateCamera, drawScene } from './renderer.js';
import { drawCockpit } from './instruments.js';
import { drawHud } from './hud.js';
import { createInput } from './input.js';
import { createAudioEngine } from './audio.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const panel = document.getElementById('panel');
const panelTitle = document.getElementById('panel-title');
const panelLede = document.getElementById('panel-lede');
const panelBody = document.getElementById('panel-body');
const panelActions = document.getElementById('panel-actions');
const toastEl = document.getElementById('toast');
const statusEl = document.getElementById('status');

const input = createInput(canvas);
const audio = createAudioEngine();
const props = buildWorldProps(7);
const params = new URLSearchParams(window.location.search);
const shotName = params.get('shot');

const game = {
  screen: 'title',            // title | briefing | playing | paused | results
  mode: 'chase',              // chase | cockpit
  mission: MISSIONS[0],
  state: null,
  plane: null,
  camera: createCamera(),
  time: 0,
  finishTimer: -1,
  toastTimer: 0,
  stallHornTimer: 0,
  seenRings: 0,
  seenLandedParcels: 0,
  result: null,
};

function bestScores() {
  try {
    return JSON.parse(window.localStorage.getItem('kestrel-ridge-best') ?? '{}');
  } catch {
    return {};
  }
}

function saveBest(missionId, score, grade) {
  try {
    const best = bestScores();
    if (!best[missionId] || score > best[missionId].score) {
      best[missionId] = { score, grade };
      window.localStorage.setItem('kestrel-ridge-best', JSON.stringify(best));
    }
  } catch {
    // Private browsing can refuse storage; the sortie still counts.
  }
}

function resetToAirfield() {
  game.mission = missionById('free');
  game.state = createMissionState(game.mission);
  game.plane = createAircraftState(game.mission.start);
  game.plane.flap = 0;
  game.plane.flapTarget = 0;
  game.mode = 'chase';
  game.finishTimer = -1;
  game.result = null;
}

function startMission(mission) {
  game.mission = mission;
  game.state = createMissionState(mission);
  game.plane = createAircraftState(mission.start);
  game.plane.flap = 0;
  game.plane.flapTarget = 0;
  game.mode = 'chase';
  game.camera.snap = true;
  game.finishTimer = -1;
  game.seenRings = 0;
  game.seenLandedParcels = 0;
  game.result = null;
  game.screen = 'playing';
  panel.hidden = true;
  showToast(`${mission.title} — good flying.`);
  statusEl.textContent = `${mission.title} started.`;
}

function showToast(text, seconds = 3.4) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  game.toastTimer = seconds;
  statusEl.textContent = text;
}

function makeButton(label, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', () => {
    audio.unlock();
    audio.click();
    onClick();
  });
  return button;
}

function showTitle() {
  game.screen = 'title';
  resetToAirfield();
  panel.hidden = false;
  panelTitle.textContent = 'Dawn Mail Run';
  panelLede.textContent =
    'One small prop plane, a valley waking up, and the morning post to deliver before the mist lifts.';
  const best = bestScores();
  panelBody.innerHTML = '';
  const list = document.createElement('div');
  list.className = 'mission-list';
  for (const mission of MISSIONS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'mission';
    const title = document.createElement('strong');
    title.textContent = mission.title;
    const tagline = document.createElement('span');
    tagline.textContent = mission.tagline;
    card.append(title, tagline);
    if (best[mission.id]) {
      const bestLine = document.createElement('span');
      bestLine.className = 'best';
      bestLine.textContent = `Best grade ${best[mission.id].grade} · ${best[mission.id].score} points`;
      card.append(bestLine);
    }
    card.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      showBriefing(mission);
    });
    list.append(card);
  }
  panelBody.append(list);
  panelActions.innerHTML = '';
  panelActions.append(makeButton('How to fly', 'btn', () => showHelp()));
}

function showBriefing(mission) {
  game.screen = 'briefing';
  game.mission = mission;
  panel.hidden = false;
  panelTitle.textContent = mission.title;
  panelLede.textContent = mission.tagline;
  panelBody.innerHTML = '';
  const list = document.createElement('ul');
  list.className = 'briefing';
  for (const line of mission.briefing) {
    const item = document.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  panelBody.append(list);
  panelActions.innerHTML = '';
  panelActions.append(
    makeButton('Take off', 'btn btn-primary', () => startMission(mission)),
    makeButton('Back to missions', 'btn', () => showTitle()),
  );
  panelActions.querySelector('.btn-primary').focus();
}

function showHelp() {
  panelTitle.textContent = 'How to fly';
  panelLede.textContent = 'She is gentle, but she keeps honest books: speed is lift, and altitude is savings.';
  panelBody.innerHTML = '';
  const list = document.createElement('ul');
  list.className = 'briefing';
  const lines = [
    'Pitch and roll: arrow keys or WASD. Pull back (Down or S) to climb, push forward to descend.',
    'Throttle: Shift raises it, Ctrl lowers it, R and F do the same. The mouse wheel works too.',
    'Mouse: hold and drag to steer, or press T to steer by pointer position.',
    'Space drops a parcel on the Mail Drop. G toggles flaps for slow approaches. B brakes on the ground.',
    'C switches chase and cockpit views. P pauses. M mutes. Enter confirms.',
    'Slow flight stalls: the buffet shakes, the nose drops. Lower the nose, add power, let speed return.',
    'Banked turns sink unless you add back-pressure and throttle. Landings are judged on sink, centreline and zone.',
  ];
  for (const line of lines) {
    const item = document.createElement('li');
    item.textContent = line;
    list.append(item);
  }
  panelBody.append(list);
  panelActions.innerHTML = '';
  panelActions.append(makeButton('Back to missions', 'btn btn-primary', () => showTitle()));
}

function showPause() {
  game.screen = 'paused';
  panel.hidden = false;
  panelTitle.textContent = 'Paused';
  panelLede.textContent = `${game.mission.title} · ${formatTime(game.state.elapsed)} into the sortie. The valley waits.`;
  panelBody.innerHTML = '';
  panelActions.innerHTML = '';
  panelActions.append(
    makeButton('Keep flying', 'btn btn-primary', () => resume()),
    makeButton('Restart sortie', 'btn', () => startMission(game.mission)),
    makeButton('End sortie and grade it', 'btn', () => finishSortie()),
    makeButton(`Mouse steering: ${input.mouse.steerMode}`, 'btn', () => {
      input.toggleSteerMode();
      showPause();
    }),
    makeButton(audio.muted ? 'Sound on' : 'Sound off', 'btn', () => {
      audio.toggleMute();
      showPause();
    }),
    makeButton('Abandon to title', 'btn', () => showTitle()),
  );
}

function resume() {
  game.screen = 'playing';
  panel.hidden = true;
}

function finishSortie() {
  game.result = gradeMission(game.state, game.plane);
  saveBest(game.mission.id, game.result.score, game.result.grade);
  game.screen = 'results';
  panel.hidden = false;
  panelTitle.textContent = game.mission.title;
  panelLede.textContent = game.result.headline;
  panelBody.innerHTML = '';
  const grade = document.createElement('div');
  grade.className = 'result-grade';
  grade.textContent = game.result.grade;
  const lines = document.createElement('div');
  lines.className = 'result-lines';
  lines.textContent = `${game.result.score} points`;
  for (const line of game.result.lines) {
    const row = document.createElement('div');
    row.textContent = line;
    lines.append(row);
  }
  panelBody.append(grade, lines);
  panelActions.innerHTML = '';
  panelActions.append(
    makeButton('Fly it again', 'btn btn-primary', () => startMission(game.mission)),
    makeButton('Choose another mission', 'btn', () => showTitle()),
  );
  statusEl.textContent = `${game.mission.title} graded ${game.result.grade}.`;
}

function handleEvents(events, w, h) {
  for (const event of events) {
    if (event === 'gesture') audio.unlock();
    if (game.screen === 'playing') {
      if (event === 'camera') {
        game.mode = game.mode === 'chase' ? 'cockpit' : 'chase';
        game.camera.snap = true;
        showToast(game.mode === 'cockpit' ? 'Cockpit view' : 'Chase view', 1.6);
      } else if (event === 'pause') {
        showPause();
      } else if (event === 'drop') {
        if (dropParcel(game.state, game.plane)) {
          audio.parcelWhistle();
          showToast(`Parcel away — ${game.state.parcelsLeft} left.`, 2);
        }
      } else if (event === 'flaps') {
        game.plane.flapTarget = game.plane.flapTarget > 0.5 ? 0 : 1;
        showToast(game.plane.flapTarget ? 'Flaps down' : 'Flaps up', 1.6);
      } else if (event === 'steer-mode') {
        showToast(`Mouse steering: ${input.toggleSteerMode()}`, 1.8);
      } else if (event === 'throttle-up') {
        game.plane.throttle = clamp(game.plane.throttle + 0.07, 0, 1);
      } else if (event === 'throttle-down') {
        game.plane.throttle = clamp(game.plane.throttle - 0.07, 0, 1);
      } else if (event === 'mute') {
        showToast(audio.toggleMute() ? 'Sound off' : 'Sound on', 1.6);
      } else if (event === 'help') {
        showPause();
      }
    } else if (game.screen === 'paused' && (event === 'pause' || event === 'confirm')) {
      resume();
    } else if (game.screen === 'briefing' && event === 'confirm') {
      startMission(game.mission);
    } else if (game.screen === 'results' && event === 'confirm') {
      startMission(game.mission);
    } else if (event === 'mute') {
      audio.toggleMute();
    }
  }
  void w;
  void h;
}

function stepGame(dt, w, h) {
  const controls = input.readControls(w, h);
  game.plane.flap += ((game.plane.flapTarget ?? 0) - (game.plane.flap ?? 0)) * Math.min(1, dt * 2.4);
  let event = null;
  const subSteps = 2;
  for (let i = 0; i < subSteps; i++) {
    const stepEvent = stepFlight(game.plane, controls, dt / subSteps, game.time);
    if (stepEvent) event = stepEvent;
  }
  updateMission(game.state, game.plane, dt, event);

  if (event === 'liftoff') showToast('Airborne. Climb away gently.', 2.4);
  if (event === 'touchdown' || event === 'bounce' || event === 'crash' || event === 'splash') {
    showToast(touchdownWords(game.plane.lastTouchdown), 4);
    if (event === 'crash' || event === 'splash') audio.crashCrunch();
    else audio.touchdownThump(event === 'bounce' || (game.plane.lastTouchdown?.sink ?? 0) > 2.4);
  }
  for (const message of game.state.messages.splice(0)) showToast(message, 4);
  if (game.state.ringsFlown > game.seenRings) {
    game.seenRings = game.state.ringsFlown;
    audio.ringChime();
  }
  const landed = game.state.parcels.filter((p) => p.landed).length;
  if (landed > game.seenLandedParcels) {
    game.seenLandedParcels = landed;
    audio.parcelThud();
  }
  if (game.plane.stalled) {
    game.stallHornTimer -= dt;
    if (game.stallHornTimer <= 0) {
      audio.stallHorn();
      game.stallHornTimer = 0.85;
    }
  }
  if (game.state.finished && game.finishTimer < 0) {
    game.finishTimer = game.plane.crashed ? 2.8 : 2.0;
  }
  if (game.finishTimer >= 0) {
    game.finishTimer -= dt;
    if (game.finishTimer < 0) finishSortie();
  }
}

function resize() {
  const dpr = Math.min(1.75, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
  return { w: window.innerWidth, h: window.innerHeight, dpr };
}

let view = resize();
window.addEventListener('resize', () => { view = resize(); });
window.addEventListener('keydown', () => audio.unlock(), { once: true });
window.addEventListener('pointerdown', () => audio.unlock(), { once: true });

if (shotName) {
  stageShot(shotName, game);
  panel.hidden = true;
} else {
  showTitle();
}

let lastTimestamp = performance.now();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - lastTimestamp) / 1000, 0, 0.05);
  lastTimestamp = now;
  const { w, h, dpr } = view;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  handleEvents(input.drainEvents(), w, h);
  if (game.screen === 'playing' && !shotName) {
    game.time += dt;
    stepGame(dt, w, h);
  } else if (game.screen === 'title' || game.screen === 'briefing') {
    game.time += dt;
    game.plane.propAngle = (game.plane.propAngle + dt * 2.2) % (Math.PI * 2);
  }
  if (game.toastTimer > 0) {
    game.toastTimer -= dt;
    if (game.toastTimer <= 0) toastEl.hidden = true;
  }

  const cameraMode = game.screen === 'title' || game.screen === 'briefing' ? 'title' : game.mode;
  updateCamera(game.camera, game.plane, cameraMode, Math.max(dt, 0.001), game.time, w, h);
  drawScene(ctx, {
    w, h,
    cam: game.camera,
    plane: game.plane,
    props,
    state: game.state,
    mode: cameraMode === 'title' ? 'title' : game.mode,
    time: game.time,
  });
  if (game.screen === 'playing' || game.screen === 'paused' || shotName) {
    if (game.mode === 'cockpit') drawCockpit(ctx, w, h, game.plane, game.time);
    drawHud(ctx, w, h, game.plane, game.state, game.mode);
  }
  audio.update(game.plane.throttle, game.plane.speed, game.screen === 'playing');
}

// Exposed for local verification: lets a headless check confirm the sim runs.
window.__kestrel = game;
void RUNWAY;
requestAnimationFrame(frame);
