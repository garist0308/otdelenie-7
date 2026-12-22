// ОТДЕЛЕНИЕ 7 — сборка сцены, игровой цикл, состояния игры.

import * as THREE from 'three';
import { Level } from './level.js';
import { Player } from './player.js';
import { Monster } from './monster.js';
import { PostFX } from './postfx.js';
import { DustMotes } from './volumetric.js';
import { parseSeed, randomSeed } from './rng.js';
import { applyPsxJitter } from './psx.js';
import {
  ui, showScreen, hideAllScreens, formatTime,
  sayObjective, setDamage, playJumpscare, startGrain, best,
} from './ui.js';
import {
  initAudio, resumeAudio, startAmbience, setChaseIntensity,
  pickupSound, screamSound, heartbeat, randomScare, doorSound, muteAll,
} from './audio.js';

const TOTAL_SAMPLES = 6;

// Облегчённый режим для автотестов: ?fast=1
// В headless нет видеокарты, кадр считает процессор, и полная постобработка
// с тенями даёт единицы кадров в секунду. На игру это не влияет.
const FAST = new URLSearchParams(location.search).get('fast') === '1';

const container = document.getElementById('game');

// ---------- рендерер ----------
const renderer = new THREE.WebGLRenderer({
  antialias: false,               // сглаживание делает FXAA в постобработке
  powerPreference: 'high-performance',
  // без этого кадр стирается сразу после показа и снять скриншот нельзя
  preserveDrawingBuffer: true,
});
renderer.shadowMap.enabled = !FAST;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.setClearColor(0x05070a);
container.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(74, 1, 0.06, 90);

let scene, level, player, monster, postfx;
let state = 'menu';            // menu | playing | paused | dead | won
let retro = false;             // вид 1998 года вместо современного рендера
let collected = 0;
let elapsed = 0;
let seed = randomSeed();
let samples = [];
let lampLights = [];
let dust = null;
const beamDir = new THREE.Vector3();   // куда смотрит фонарь, для пыли
let heartTimer = 0;
let scareTimer = 8;
let clearJumpscare = null;
let shake = 0;
let panic = 0;

/** В ретро-режиме кадр считается в низком разрешении и растягивается. */
function renderScale() {
  if (FAST) return 0.3;
  return retro ? 0.42 : Math.min(window.devicePixelRatio || 1, 1.5);
}

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setPixelRatio(1);
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = '100%';
  renderer.domElement.style.height = '100%';
  camera.aspect = w / h;
  camera.updateProjectionMatrix();

  const scale = renderScale();
  renderer.setSize(Math.max(160, Math.round(w * scale)),
                   Math.max(120, Math.round(h * scale)), false);
  if (postfx) postfx.setSize(Math.round(w * scale), Math.round(h * scale), 1);
  if (dust) dust.setViewport(h * scale, camera.fov);

  document.getElementById('game').classList.toggle('retro', retro);
}
window.addEventListener('resize', resize);

// ---------- постройка забега ----------
function buildRun(theSeed) {
  seed = theSeed;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x04060a);
  // Туман в нескольких метрах: он и пугает, и прячет размер уровня
  scene.fog = new THREE.FogExp2(0x0a0f0d, retro ? 0.085 : 0.062);

  // Небо-земля вместо плоского ambient: потолок подсвечивает чуть холоднее пола
  const hemi = new THREE.HemisphereLight(0x3c4840, 0x0d0f0a, retro ? 1.6 : 0.22);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0x202c26, retro ? 1.2 : 0.14));

  level = new Level(seed, { retro });
  scene.add(level.group);

  // Взвесь в воздухе — часть современного вида: в 1998 году её не было,
  // а в автотестах лишние прозрачные слои только жрут кадр.
  const volumetric = !FAST && !retro;

  player = new Player(camera, level, renderer.domElement, { volumetric });
  player.onUnlock = () => { if (state === 'playing') pause(); };
  scene.add(camera);

  monster = new Monster(level, scene, { retro });

  // Пыль в воздухе — одна пачка частиц, которая всё время окружает игрока.
  dust = volumetric ? new DustMotes(scene) : null;

  if (retro) {
    // дрожание вершин — только в ретро-режиме
    scene.traverse(o => {
      if (o.isMesh && o.material && !o.material.isMeshBasicMaterial) {
        applyPsxJitter(o.material);
      }
    });
  }

  // --- образцы крови
  samples = [];
  for (const t of level.samplePoints) {
    const vial = level.makeVial();
    const p = level.tileToWorld(t.x, t.y);
    vial.position.set(p.x, 0.62, p.z);
    scene.add(vial);
    const light = new THREE.PointLight(0xff3a32, 5, 6, 1.8);
    light.position.set(p.x, 0.75, p.z);
    scene.add(light);
    samples.push({ mesh: vial, light, taken: false, tile: t, baseY: 0.62 });
  }

  // --- лампы: четыре источника кочуют к ближайшим плафонам
  lampLights = [];
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(0xc8dca8, 0, 16, 1.2);
    l.castShadow = !FAST && i < 2;           // тени от двух ближайших — хватает
    if (l.shadow) {
      l.shadow.mapSize.set(512, 512);
      l.shadow.bias = -0.002;
      l.shadow.normalBias = 0.04;
    }
    scene.add(l);
    lampLights.push(l);
  }

  if (postfx) postfx.dispose();
  postfx = FAST ? null : new PostFX(renderer, scene, camera, retro);

  collected = 0;
  elapsed = 0;
  heartTimer = 0;
  scareTimer = 8;
  shake = 0;
  panic = 0;
  setDamage(0);
  updateHud();
  resize();
}

function teardown() {
  if (player) player.dispose();
  if (scene) {
    scene.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => {
          for (const k of ['map', 'normalMap', 'roughnessMap', 'emissiveMap']) {
            if (m[k]) m[k].dispose();
          }
          m.dispose();
        });
      }
    });
  }
  camera.clear();
}

// ---------- состояния ----------
function startRun(theSeed) {
  if (scene) teardown();
  buildRun(theSeed);
  state = 'playing';
  hideAllScreens();
  ui.hudSeed.textContent = String(seed);
  resumeAudio();
  startAmbience();
  muteAll(false);
  player.requestLock();
  sayObjective('Найди 6 образцов крови. Потом — к выходу.', 5200);
}

function pause() {
  if (state !== 'playing') return;
  state = 'paused';
  showScreen('pause');
  setChaseIntensity(0);
}

function resumeGame() {
  if (state !== 'paused') return;
  state = 'playing';
  hideAllScreens();
  resumeAudio();
  player.requestLock();
}

function die() {
  if (state !== 'playing') return;
  state = 'dead';
  document.exitPointerLock();
  screamSound();
  clearJumpscare = playJumpscare();
  setChaseIntensity(0);

  setTimeout(() => {
    if (clearJumpscare) { clearJumpscare(); clearJumpscare = null; }
    document.getElementById('death-samples').textContent = String(collected);
    document.getElementById('death-time').textContent = formatTime(elapsed);
    document.getElementById('death-seed').textContent = String(seed);
    document.getElementById('death-hint').innerHTML = collected >= TOTAL_SAMPLES
      ? 'Ты собрал всё и умер у самой двери. Обидно.'
      : 'Совет: выключи фонарь (<b>F</b>) — в темноте оно замечает тебя позже.';
    showScreen('death');
    setDamage(0);
  }, 1500);
}

function win() {
  if (state !== 'playing') return;
  state = 'won';
  document.exitPointerLock();
  doorSound();
  setChaseIntensity(0);
  const isBest = best.set(elapsed);
  const b = best.get();
  document.getElementById('win-time').textContent = formatTime(elapsed);
  document.getElementById('win-best').textContent =
    b === null ? '—' : formatTime(b) + (isBest ? '  (новый рекорд!)' : '');
  document.getElementById('win-seed').textContent = String(seed);
  showScreen('win');
  setDamage(0);
}

// ---------- игровой цикл ----------
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, clock.getDelta());

  if (state === 'playing') {
    elapsed += dt;
    player.update(dt);

    if (dust) {
      camera.getWorldDirection(beamDir);
      dust.update(dt, player.position, beamDir, player.beamPower);
    }

    const info = monster.update(dt, player);

    // --- образцы
    for (const s of samples) {
      if (s.taken) continue;
      s.mesh.rotation.y += dt * 1.1;
      s.mesh.position.y = s.baseY + Math.sin(elapsed * 2.2 + s.tile.x) * 0.04;
      s.light.intensity = 5 + Math.sin(elapsed * 4 + s.tile.y) * 1.4;
      if (s.mesh.position.distanceTo(player.position) < 1.3) {
        s.taken = true;
        scene.remove(s.mesh);
        scene.remove(s.light);
        collected++;
        pickupSound();
        updateHud();
        if (collected >= TOTAL_SAMPLES) {
          sayObjective('Все образцы у тебя. БЕГИ К ВЫХОДУ.', 6000);
          level.exitLight.intensity = 22;
        } else {
          sayObjective(`Образец ${collected} из ${TOTAL_SAMPLES}`, 2200);
        }
      }
    }

    // --- выход
    if (collected >= TOTAL_SAMPLES) {
      level.exitLight.intensity = 18 + Math.sin(elapsed * 5) * 6;
      if (player.position.distanceTo(level.exitPos) < 1.8) win();
    }

    // --- лампы едут к ближайшим плафонам
    const nearest = level.lampMeshes
      .map((m, i) => ({ m, i, d: m.position.distanceToSquared(player.position) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    lampLights.forEach((l, i) => {
      const n = nearest[i];
      if (!n) { l.intensity = 0; return; }
      l.position.set(n.m.position.x, n.m.position.y - 0.1, n.m.position.z);
      const f = Math.random() > 0.035 ? (0.68 + Math.random() * 0.32) : 0.06;
      l.intensity = 6.5 * f;
      const panel = level.lampPanels[n.i];
      if (panel) panel.emissiveIntensity = 1.1 * f;
    });

    // --- близость врача
    const prox = Math.max(0, 1 - info.distance / 16);
    panic = info.chasing ? Math.max(0.35, prox) : prox * 0.35;
    setChaseIntensity(panic);
    setDamage(info.chasing ? prox * 0.45 : 0);

    heartTimer -= dt;
    if (heartTimer <= 0 && prox > 0.12) {
      heartbeat(Math.min(1, prox * 1.3));
      heartTimer = 1.0 - prox * 0.55;
    }

    if (info.chasing) shake = Math.max(shake, prox * 0.03);
    shake *= 0.92;
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
    }

    // --- шорохи в темноте
    scareTimer -= dt;
    if (scareTimer <= 0) {
      randomScare();
      scareTimer = 9 + Math.random() * 16;
    }

    if (info.caught) die();

    updateHud();
  }

  if (postfx) postfx.render(dt, state === 'playing' ? panic : 0);
  else if (scene) renderer.render(scene, camera);
}

function updateHud() {
  ui.samples.innerHTML = `${collected}<span class="total">/${TOTAL_SAMPLES}</span>`;
  ui.battery.style.width = `${Math.round(player ? player.battery * 100 : 100)}%`;
  ui.stamina.style.width = `${Math.round(player ? player.stamina * 100 : 100)}%`;
  ui.timer.textContent = formatTime(elapsed);
}

// ---------- ввод меню ----------
const retroToggle = document.getElementById('retro-toggle');
if (retroToggle) {
  retro = localStorage.getItem('otdelenie7_retro') === '1';
  retroToggle.checked = retro;
  retroToggle.addEventListener('change', () => {
    retro = retroToggle.checked;
    localStorage.setItem('otdelenie7_retro', retro ? '1' : '0');
    document.body.classList.toggle('retro-mode', retro);
  });
  document.body.classList.toggle('retro-mode', retro);
}

document.getElementById('btn-start').addEventListener('click', () => {
  initAudio();
  const raw = document.getElementById('seed-input').value.trim();
  startRun(raw ? parseSeed(raw) : randomSeed());
});
document.getElementById('btn-retry').addEventListener('click', () => startRun(seed));
document.getElementById('btn-again').addEventListener('click', () => startRun(randomSeed()));
document.getElementById('btn-resume').addEventListener('click', resumeGame);

document.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && state === 'playing') pause();
  if (e.code === 'Enter' && state === 'paused') resumeGame();
  if (e.code === 'KeyR' && (state === 'dead' || state === 'won')) startRun(seed);
});

document.addEventListener('visibilitychange', () => {
  if (window.__noAutoPause) return;          // только для автотестов
  if (document.hidden && state === 'playing') pause();
});

// ---------- старт ----------
resize();
startGrain();
showScreen('start');
ui.loading.style.display = 'none';
animate();

// Отладочная ручка — удобно проверять игру из консоли браузера.
window.__dbg = {
  get state() { return state; },
  get player() { return player; },
  get monster() { return monster; },
  get level() { return level; },
  get collected() { return collected; },
  get retro() { return retro; },
  setRetro(v) { retro = !!v; },
};
