// ОТДЕЛЕНИЕ 7 — сборка сцены, игровой цикл, состояния игры.

import * as THREE from 'three';
import { Level, TILE, WALL_H } from './level.js';
import { Player } from './player.js';
import { Monster } from './monster.js';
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
const RENDER_SCALE = 0.45;   // внутреннее разрешение — отсюда «мыльность»

const container = document.getElementById('game');

// ---------- рендерер ----------
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.BasicShadowMap;   // жёсткие пиксельные тени эпохи
renderer.setClearColor(0x05070a);
container.appendChild(renderer.domElement);

const camera = new THREE.PerspectiveCamera(72, 1, 0.08, 90);

let scene, level, player, monster;
let state = 'menu';            // menu | playing | paused | dead | won
let collected = 0;
let elapsed = 0;
let seed = randomSeed();
let samples = [];
let lampLights = [];
let heartTimer = 0;
let scareTimer = 8;
let clearJumpscare = null;
let shake = 0;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(Math.max(160, Math.floor(w * RENDER_SCALE)),
                   Math.max(120, Math.floor(h * RENDER_SCALE)), false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

// ---------- постройка забега ----------
function buildRun(theSeed) {
  seed = theSeed;

  scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  // Густой туман в паре метров — и страшно, и прячет размер уровня
  scene.fog = new THREE.FogExp2(0x0a0d0c, 0.085);

  scene.add(new THREE.AmbientLight(0x3c4438, 0.38));

  level = new Level(seed);
  scene.add(level.group);

  player = new Player(camera, level, renderer.domElement);
  player.onUnlock = () => { if (state === 'playing') pause(); };
  scene.add(camera);

  monster = new Monster(level, scene);

  // --- образцы крови
  samples = [];
  const vialGeo = new THREE.BoxGeometry(0.16, 0.34, 0.16);
  for (const t of level.samplePoints) {
    const mat = new THREE.MeshBasicMaterial({ color: 0xd2242a });
    const m = new THREE.Mesh(vialGeo, mat);
    const p = level.tileToWorld(t.x, t.y);
    m.position.set(p.x, 0.75, p.z);
    scene.add(m);
    const light = new THREE.PointLight(0xff3a32, 9, 7, 1.8);
    light.position.copy(m.position);
    scene.add(light);
    samples.push({ mesh: m, light, taken: false, tile: t });
  }

  // --- лампы: всего 4 реальных источника, кочуют к ближайшим плафонам
  lampLights.forEach(l => scene.remove(l));
  lampLights = [];
  for (let i = 0; i < 4; i++) {
    const l = new THREE.PointLight(0xbfd0a0, 0, 14, 1.7);
    scene.add(l);
    lampLights.push(l);
  }

  collected = 0;
  elapsed = 0;
  heartTimer = 0;
  scareTimer = 8;
  shake = 0;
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
        mats.forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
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

    const info = monster.update(dt, player);

    // --- образцы
    for (const s of samples) {
      if (s.taken) continue;
      s.mesh.rotation.y += dt * 1.8;
      s.mesh.position.y = 0.75 + Math.sin(elapsed * 2.2 + s.tile.x) * 0.06;
      s.light.position.y = s.mesh.position.y;
      s.light.intensity = 8 + Math.sin(elapsed * 4 + s.tile.y) * 2.2;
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

    // --- лампы: 4 света едут к ближайшим плафонам
    const nearest = level.lampMeshes
      .map(m => ({ m, d: m.position.distanceToSquared(player.position) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 4);
    lampLights.forEach((l, i) => {
      const n = nearest[i];
      if (!n) { l.intensity = 0; return; }
      l.position.copy(n.m.position);
      // мигание: иногда лампа гаснет на пару кадров
      const f = Math.random() > 0.035 ? (0.65 + Math.random() * 0.35) : 0.05;
      l.intensity = 16 * f;
      n.m.material.color.setScalar(0.45 + f * 0.55);
    });

    // --- близость монстра: сердцебиение, красная рамка, гул погони
    const prox = Math.max(0, 1 - info.distance / 16);
    setChaseIntensity(info.chasing ? Math.max(0.35, prox) : prox * 0.3);
    setDamage(info.chasing ? prox * 0.75 : prox * 0.25);

    heartTimer -= dt;
    if (heartTimer <= 0 && prox > 0.12) {
      heartbeat(Math.min(1, prox * 1.3));
      heartTimer = 1.0 - prox * 0.55;
    }

    if (info.chasing) shake = Math.max(shake, prox * 0.035);
    shake *= 0.92;
    if (shake > 0.001) {
      camera.position.x += (Math.random() - 0.5) * shake;
      camera.position.y += (Math.random() - 0.5) * shake;
    }

    // --- случайные шорохи в темноте
    scareTimer -= dt;
    if (scareTimer <= 0) {
      randomScare();
      scareTimer = 9 + Math.random() * 16;
    }

    if (info.caught) die();

    updateHud();
  }

  if (scene) renderer.render(scene, camera);
}

function updateHud() {
  ui.samples.innerHTML = `${collected}<span class="total">/${TOTAL_SAMPLES}</span>`;
  ui.battery.style.width = `${Math.round(player ? player.battery * 100 : 100)}%`;
  ui.stamina.style.width = `${Math.round(player ? player.stamina * 100 : 100)}%`;
  ui.timer.textContent = formatTime(elapsed);
}

// ---------- ввод меню ----------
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

// пауза, если ушли из вкладки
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
  teleportToSample(i = 0) {
    const s = samples.find(x => !x.taken);
    if (s) { player.position.x = s.mesh.position.x; player.position.z = s.mesh.position.z; }
  },
};
