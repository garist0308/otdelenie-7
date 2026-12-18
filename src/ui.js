// Экраны, HUD, плёночное зерно, скример.

import { jumpscareCanvas } from './textures.js';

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
  const c = jumpscareCanvas(360, 360);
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
