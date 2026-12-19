// Synthesised sound: no audio files. A puttering engine follows the
// throttle, wind rush follows airspeed, and small one-shots mark rings,
// parcels, touchdowns and the stall warning. Starts on first user gesture.

export function createAudioEngine() {
  let ctx = null;
  let engineOsc = null;
  let engineGain = null;
  let windGain = null;
  let windFilter = null;
  let muted = false;

  function ensureContext() {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume();
      return true;
    }
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) return false;
    ctx = new AudioCtor();

    // Engine: two detuned saws through a low-pass, chopped by a putter LFO.
    engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 520;
    engineOsc = ctx.createOscillator();
    engineOsc.type = 'sawtooth';
    engineOsc.frequency.value = 55;
    const sub = ctx.createOscillator();
    sub.type = 'square';
    sub.frequency.value = 27.5;
    const subGain = ctx.createGain();
    subGain.gain.value = 0.5;
    const putter = ctx.createOscillator();
    putter.type = 'sine';
    putter.frequency.value = 22;
    const putterDepth = ctx.createGain();
    putterDepth.gain.value = 0.35;
    putter.connect(putterDepth);
    putterDepth.connect(engineGain.gain);
    engineOsc.connect(engineFilter);
    sub.connect(subGain);
    subGain.connect(engineFilter);
    engineFilter.connect(engineGain);
    engineGain.connect(ctx.destination);
    engineOsc.start();
    sub.start();
    putter.start();
    engineOsc._sub = sub;
    engineOsc._putter = putter;

    // Wind: filtered noise, gain tied to airspeed.
    const noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;
    windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 700;
    windFilter.Q.value = 0.6;
    windGain = ctx.createGain();
    windGain.gain.value = 0;
    noise.connect(windFilter);
    windFilter.connect(windGain);
    windGain.connect(ctx.destination);
    noise.start();
    return true;
  }

  function tone(freq, dur, type, gainValue, slideTo) {
    if (!ctx || muted) return;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const now = ctx.currentTime;
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(gainValue, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  function noiseBurst(dur, gainValue, filterFreq) {
    if (!ctx || muted) return;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * dur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.value = gainValue;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start();
  }

  return {
    get muted() { return muted; },
    unlock() { ensureContext(); },
    toggleMute() {
      muted = !muted;
      if (ctx && muted) {
        engineGain.gain.value = 0;
        windGain.gain.value = 0;
      }
      return muted;
    },
    /** Continuous engine and wind, called every frame while flying. */
    update(throttle, speed, flying) {
      if (!ctx) return;
      const now = ctx.currentTime;
      const engineLevel = muted || !flying ? 0 : 0.035 + throttle * 0.11;
      engineGain.gain.setTargetAtTime(engineLevel, now, 0.09);
      const rpm = 48 + throttle * 88;
      engineOsc.frequency.setTargetAtTime(rpm, now, 0.08);
      engineOsc._sub.frequency.setTargetAtTime(rpm / 2, now, 0.08);
      engineOsc._putter.frequency.setTargetAtTime(14 + throttle * 30, now, 0.08);
      const windLevel = muted || !flying ? 0 : Math.min(0.14, Math.max(0, speed - 18) * 0.0022);
      windGain.gain.setTargetAtTime(windLevel, now, 0.15);
      windFilter.frequency.setTargetAtTime(480 + speed * 11, now, 0.2);
    },
    ringChime() { tone(880, 0.35, 'sine', 0.16); tone(1318, 0.5, 'sine', 0.12); },
    parcelWhistle() { tone(1400, 0.9, 'sine', 0.05, 420); },
    parcelThud() { noiseBurst(0.18, 0.2, 300); },
    touchdownThump(firm) { noiseBurst(firm ? 0.35 : 0.2, firm ? 0.4 : 0.22, 220); },
    crashCrunch() { noiseBurst(0.8, 0.55, 500); tone(70, 0.7, 'triangle', 0.3, 38); },
    stallHorn() { tone(392, 0.22, 'square', 0.045); },
    click() { tone(660, 0.06, 'sine', 0.07); },
  };
}
