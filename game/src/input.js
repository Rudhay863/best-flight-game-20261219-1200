// Keyboard and mouse controls. Keys are tracked as a held set; one-shot
// actions (camera, pause, drop, mute) queue as named events the main loop
// drains. The mouse can steer by drag or by pointer position, toggled live.

export function createInput(canvas) {
  const held = new Set();
  const events = [];
  const mouse = { down: false, x: 0, y: 0, dragX: 0, dragY: 0, steerMode: 'drag' };

  const KEY_ACTIONS = {
    KeyC: 'camera', KeyP: 'pause', KeyM: 'mute', Space: 'drop',
    Enter: 'confirm', Escape: 'pause', KeyT: 'steer-mode', KeyH: 'help', KeyG: 'flaps',
  };

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    if (!e.repeat && KEY_ACTIONS[e.code]) events.push(KEY_ACTIONS[e.code]);
    held.add(e.code);
  });
  window.addEventListener('keyup', (e) => held.delete(e.code));
  window.addEventListener('blur', () => held.clear());

  canvas.addEventListener('pointerdown', (e) => {
    mouse.down = true;
    mouse.x = e.clientX;
    mouse.y = e.clientY;
    mouse.dragX = 0;
    mouse.dragY = 0;
    canvas.setPointerCapture(e.pointerId);
    events.push('gesture');
  });
  canvas.addEventListener('pointermove', (e) => {
    if (mouse.down) {
      mouse.dragX = (e.clientX - mouse.x) / 160;
      mouse.dragY = (e.clientY - mouse.y) / 160;
    }
    mouse.x = e.clientX;
    mouse.y = e.clientY;
  });
  const release = () => { mouse.down = false; mouse.dragX = 0; mouse.dragY = 0; };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    events.push(e.deltaY < 0 ? 'throttle-up' : 'throttle-down');
  }, { passive: false });

  function axis(negativeCodes, positiveCodes) {
    let v = 0;
    for (const code of negativeCodes) if (held.has(code)) v -= 1;
    for (const code of positiveCodes) if (held.has(code)) v += 1;
    return v;
  }

  return {
    mouse,
    drainEvents() {
      const out = events.slice();
      events.length = 0;
      return out;
    },
    /** Current control deflections for the flight model. */
    readControls(width, height) {
      // Pull back (Down / S) climbs, like a real stick.
      let pitch = axis(['ArrowUp', 'KeyW'], ['ArrowDown', 'KeyS']);
      let roll = axis(['ArrowLeft', 'KeyA'], ['ArrowRight', 'KeyD']);
      if (mouse.steerMode === 'drag' && mouse.down) {
        roll += clampUnit(mouse.dragX);
        pitch += clampUnit(-mouse.dragY);
      } else if (mouse.steerMode === 'pointer') {
        roll += clampUnit((mouse.x / Math.max(1, width) - 0.5) * 2.4);
        pitch += clampUnit((0.5 - mouse.y / Math.max(1, height)) * 2.4);
      }
      const throttleDelta =
        axis(['ControlLeft', 'ControlRight', 'KeyF'], ['ShiftLeft', 'ShiftRight', 'KeyR']) * 0.55;
      return {
        pitch: clampUnit(pitch),
        roll: clampUnit(roll),
        throttleDelta,
        brake: held.has('KeyB'),
      };
    },
    toggleSteerMode() {
      mouse.steerMode = mouse.steerMode === 'drag' ? 'pointer' : 'drag';
      return mouse.steerMode;
    },
  };
}

function clampUnit(v) {
  return Math.min(1, Math.max(-1, v));
}
