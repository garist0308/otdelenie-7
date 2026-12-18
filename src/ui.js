// Экраны, HUD, плёночное зерно, скример.

import { faceCanvas } from './textures.js';

const $ = (id) => document.getElementById(id);

export const ui = {
  screens: {
    start: $('start'),
    death: $('death'),
    win: $('win'),
    pause: $('pause'),
  },
  hud: $('hud'),
  samples: $('samples'),
  battery: $('battery-bar').firstElementChild,
  stamina: $('stamina-bar').firstElementChild,
  timer: $('timer'),
  hudSeed: $('hud-seed'),
  objective: $('objective'),
  damage: $('damage'),
  jumpscare: $('jumpscare'),
  loading: $('loading'),
};

export function showScreen(name) {
  Object.entries(ui.screens).forEach(([k, el]) => el.classList.toggle('on', k === name));
  ui.hud.classList.toggle('on', name === null);
}

export function hideAllScreens() {
  Object.values(ui.screens).forEach(el => el.classList.remove('on'));
  ui.hud.classList.add('on');
}

export function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

let objectiveTimer = null;
export function sayObjective(text, ms = 3600) {
  ui.objective.textContent = text;
  ui.objective.classList.add('show');
  clearTimeout(objectiveTimer);
  objectiveTimer = setTimeout(() => ui.objective.classList.remove('show'), ms);
}

export function setDamage(v) {
  ui.damage.style.opacity = String(Math.min(1, Math.max(0, v)));
}

/** Скример: лицо на весь экран + тряска */
export function playJumpscare() {
  ui.jumpscare.innerHTML = '';
  const c = buildScareFrame(560);
  ui.jumpscare.appendChild(c);
  ui.jumpscare.classList.add('on');
  // каждые 60 мс перерисовываем помехи — лицо «кипит»
  const iv = setInterval(() => {
    const g = c.getContext('2d');
    const img = g.getImageData(0, 0, c.width, c.height);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const n = (Math.random() - 0.5) * 90;
      d[i] += n; d[i + 1] += n; d[i + 2] += n;
    }
    g.putImageData(img, 0, 0);
  }, 60);
  return () => {
    clearInterval(iv);
    ui.jumpscare.classList.remove('on');
    ui.jumpscare.innerHTML = '';
  };
}

/**
 * Кадр скримера: лицо врача крупным планом, залитое кровавым светом.
 * Берём ту же текстуру лица, что и на модели, — узнаётся мгновенно.
 */
function buildScareFrame(size) {
  const face = faceCanvas(size);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true });

  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  // лицо вплотную к камере — обрезаем края
  g.drawImage(face, -size * 0.18, -size * 0.12, size * 1.36, size * 1.36);

  // кровавый свет снизу и тьма по краям
  const warm = g.createRadialGradient(size / 2, size * 0.75, 0, size / 2, size * 0.6, size * 0.8);
  warm.addColorStop(0, 'rgba(150,20,14,0.42)');
  warm.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = warm;
  g.fillRect(0, 0, size, size);

  const vig = g.createRadialGradient(size / 2, size / 2, size * 0.22, size / 2, size / 2, size * 0.62);
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.95)');
  g.fillStyle = vig;
  g.fillRect(0, 0, size, size);

  return c;
}

/** Плёночное зерно поверх кадра */
export function startGrain() {
  const canvas = $('grain');
  const g = canvas.getContext('2d');
  const W = 160, H = 120;
  canvas.width = W; canvas.height = H;
  const img = g.createImageData(W, H);

  function frame() {
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = 110 + Math.random() * 145;
      d[i] = d[i + 1] = d[i + 2] = v;
      d[i + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    setTimeout(() => requestAnimationFrame(frame), 55); // ~18 кадров/с, как на плёнке
  }
  frame();
}

export const best = {
  get() {
    const v = localStorage.getItem('otdelenie7_best');
    return v ? Number(v) : null;
  },
  set(sec) {
    const cur = this.get();
    if (cur === null || sec < cur) {
      localStorage.setItem('otdelenie7_best', String(sec));
      return true;
    }
    return false;
  },
};
