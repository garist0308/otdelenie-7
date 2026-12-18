// Весь звук синтезируется в браузере через WebAudio.
// Никаких mp3 — игра весит столько же, сколько код.

let ctx = null;
let master = null;
let droneGain = null;
let chaseGain = null;
let started = false;

export function initAudio() {
  if (ctx) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = 0.9;
  master.connect(ctx.destination);
}

export function resumeAudio() {
  if (ctx && ctx.state === 'suspended') ctx.resume();
}

function now() { return ctx.currentTime; }

/** Низкий гул отделения — постоянный фон */
export function startAmbience() {
  if (!ctx || started) return;
  started = true;

  droneGain = ctx.createGain();
  droneGain.gain.value = 0.0;
  droneGain.connect(master);

  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = 220;
  lp.Q.value = 2;
  lp.connect(droneGain);

  // две расстроенные пилы = тревожное биение
  [42, 42.7, 63.3].forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = i === 2 ? 'triangle' : 'sawtooth';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = i === 2 ? 0.25 : 0.5;
    o.connect(g); g.connect(lp);
    o.start();
  });

  droneGain.gain.linearRampToValueAtTime(0.16, now() + 4);

  // отдельная шина для «погони»
  chaseGain = ctx.createGain();
  chaseGain.gain.value = 0;
  chaseGain.connect(master);

  const cf = ctx.createBiquadFilter();
  cf.type = 'bandpass';
  cf.frequency.value = 140;
  cf.Q.value = 1.2;
  cf.connect(chaseGain);

  const co = ctx.createOscillator();
  co.type = 'sawtooth';
  co.frequency.value = 55;
  co.connect(cf);
  co.start();

  // пульсирующая тремоло-модуляция поверх погони
  const lfo = ctx.createOscillator();
  lfo.frequency.value = 5.5;
  const lfoGain = ctx.createGain();
  lfoGain.gain.value = 60;
  lfo.connect(lfoGain);
  lfoGain.connect(cf.frequency);
  lfo.start();
}

/** 0 — тихо, 1 — оно прямо за спиной */
export function setChaseIntensity(v) {
  if (!chaseGain) return;
  chaseGain.gain.setTargetAtTime(v * 0.2, now(), 0.4);
}

function noiseBuffer(dur) {
  const len = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}

function playNoise(dur, freq, type, gainVal, sweepTo) {
  if (!ctx) return;
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(dur);
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, now() + dur);
  const g = ctx.createGain();
  g.gain.value = gainVal;
  g.gain.exponentialRampToValueAtTime(0.0001, now() + dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start();
  src.stop(now() + dur);
}

export function footstep(running) {
  playNoise(running ? 0.09 : 0.13, running ? 900 : 520, 'lowpass', running ? 0.12 : 0.07);
}

export function pickupSound() {
  if (!ctx) return;
  [880, 1320].forEach((f, i) => {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = f;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(0.11, now() + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, now() + 0.7 + i * 0.2);
    o.connect(g); g.connect(master);
    o.start(); o.stop(now() + 1.1);
  });
}

export function doorSound() {
  playNoise(0.5, 300, 'lowpass', 0.16, 90);
}

/** Скрип/удар где-то в темноте */
export function randomScare() {
  const r = Math.random();
  if (r < 0.34) playNoise(0.45, 1600, 'bandpass', 0.07, 400);       // скрип
  else if (r < 0.67) playNoise(0.22, 180, 'lowpass', 0.14);          // глухой удар
  else playNoise(0.9, 2600, 'highpass', 0.045, 900);                 // шёпот
}

/** Рычание врача — чем ближе, тем громче */
export function growl(volume) {
  playNoise(0.7, 260, 'lowpass', 0.2 * volume, 70);
}

export function flashlightClick() {
  playNoise(0.05, 2400, 'bandpass', 0.09);
}

/** Крик в момент смерти */
export function screamSound() {
  if (!ctx) return;
  // шумовой взрыв
  playNoise(1.6, 1800, 'bandpass', 0.5, 300);
  // падающая пила
  const o = ctx.createOscillator();
  o.type = 'sawtooth';
  o.frequency.setValueAtTime(900, now());
  o.frequency.exponentialRampToValueAtTime(60, now() + 1.5);
  const dist = ctx.createWaveShaper();
  const curve = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = (i / 128) - 1;
    curve[i] = Math.tanh(x * 5);
  }
  dist.curve = curve;
  const g = ctx.createGain();
  g.gain.value = 0.32;
  g.gain.exponentialRampToValueAtTime(0.0001, now() + 1.7);
  o.connect(dist); dist.connect(g); g.connect(master);
  o.start(); o.stop(now() + 1.8);
  setChaseIntensity(0);
}

export function heartbeat(intensity) {
  if (!ctx) return;
  const o = ctx.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(70, now());
  o.frequency.exponentialRampToValueAtTime(38, now() + 0.14);
  const g = ctx.createGain();
  g.gain.value = 0.18 * intensity;
  g.gain.exponentialRampToValueAtTime(0.0001, now() + 0.2);
  o.connect(g); g.connect(master);
  o.start(); o.stop(now() + 0.25);
}

export function muteAll(muted) {
  if (master) master.gain.setTargetAtTime(muted ? 0 : 0.9, now(), 0.1);
}
