// Игрок: мышь + WASD, столкновения по сетке, фонарь, дыхание.

import * as THREE from 'three';
import { TILE, WALL_H } from './level.js';
import { footstep, flashlightClick } from './audio.js';

const EYE = 1.62;
const RADIUS = 0.42;
const WALK = 2.9;
const RUN = 5.2;
const ACCEL = 14;

export class Player {
  constructor(camera, level, domElement) {
    this.camera = camera;
    this.level = level;
    this.dom = domElement;

    this.yaw = 0;
    this.pitch = 0;
    this.velocity = new THREE.Vector3();
    this.position = level.tileToWorld(level.startTile.x, level.startTile.y);
    this.position.y = EYE;

    this.keys = Object.create(null);
    this.locked = false;
    this.sensitivity = 0.0022;

    this.stamina = 1;
    this.battery = 1;
    this.flashlightOn = true;
    this.bobPhase = 0;
    this.stepTimer = 0;
    this.isRunning = false;
    this.speedScalar = 0;

    this.#buildFlashlight();
    this.#bindInput();
  }

  #buildFlashlight() {
    // Конус света от лица. Тени включены — именно они делают коридор страшным.
    this.spot = new THREE.SpotLight(0xffe9c0, 90, 30, Math.PI / 6.2, 0.65, 1.5);
    this.spot.castShadow = true;
    this.spot.shadow.mapSize.set(512, 512);
    this.spot.shadow.camera.near = 0.3;
    this.spot.shadow.camera.far = 26;
    this.spot.shadow.bias = -0.0022;
    this.spotTarget = new THREE.Object3D();
    this.camera.add(this.spot);
    this.camera.add(this.spotTarget);
    this.spot.position.set(0.12, -0.12, 0);
    this.spotTarget.position.set(0, 0, -1);
    this.spot.target = this.spotTarget;

    // Слабый подсвет вокруг игрока, чтобы не было абсолютной черноты под ногами
    this.glow = new THREE.PointLight(0xaab08c, 4.5, 7, 1.7);
    this.camera.add(this.glow);
  }

  #bindInput() {
    this.onKeyDown = (e) => {
      this.keys[e.code] = true;
      if (e.code === 'KeyF') this.toggleFlashlight();
    };
    this.onKeyUp = (e) => { this.keys[e.code] = false; };
    this.onMouseMove = (e) => {
      if (!this.locked || this.usingFallback) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch -= e.movementY * this.sensitivity;
      const lim = Math.PI / 2 - 0.05;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    };
    this.onLockChange = () => {
      this.locked = document.pointerLockElement === this.dom;
      if (!this.locked) this.onUnlock && this.onUnlock();
    };

    document.addEventListener('keydown', this.onKeyDown);
    document.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('mousemove', this.onMouseMove);
    document.addEventListener('pointerlockchange', this.onLockChange);
  }

  dispose() {
    document.removeEventListener('keydown', this.onKeyDown);
    document.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('mousemove', this.onMouseMove);
    document.removeEventListener('pointerlockchange', this.onLockChange);
  }

  requestLock() {
    // В обычной вкладке браузер отдаёт курсор игре. Во встроенном окне
    // предпросмотра это запрещено — тогда просто играем без захвата курсора.
    try {
      const r = this.dom.requestPointerLock();
      if (r && typeof r.catch === 'function') r.catch(() => this.#fallbackLook());
    } catch (e) {
      this.#fallbackLook();
    }
  }

  // Запасной режим обзора: мышь крутит камеру, пока зажата кнопка.
  #fallbackLook() {
    if (this.fallbackBound) return;
    this.fallbackBound = true;
    this.usingFallback = true;
    this.locked = true;            // ввод работает, просто курсор не спрятан
    let dragging = false;
    this.dom.addEventListener('mousedown', () => { dragging = true; });
    window.addEventListener('mouseup', () => { dragging = false; });
    this.dom.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      this.yaw -= e.movementX * this.sensitivity;
      this.pitch -= e.movementY * this.sensitivity;
      const lim = Math.PI / 2 - 0.05;
      this.pitch = Math.max(-lim, Math.min(lim, this.pitch));
    });
  }

  toggleFlashlight() {
    if (this.battery <= 0 && !this.flashlightOn) return;
    this.flashlightOn = !this.flashlightOn;
    flashlightClick();
  }

  /** Насколько игрок заметен для монстра: свет и бег выдают */
  get visibilityFactor() {
    let v = 0.45;
    if (this.flashlightOn && this.battery > 0) v += 0.55;
    if (this.isRunning) v += 0.25;
    return v;
  }

  // Столкновения: проверяем клетки вокруг и выталкиваем из стен по осям
  #collide(nx, nz) {
    const probe = new THREE.Vector3(nx, 0, nz);
    const t = this.level.worldToTile(probe);
    let x = nx, z = nz;

    for (let gy = t.y - 1; gy <= t.y + 1; gy++) {
      for (let gx = t.x - 1; gx <= t.x + 1; gx++) {
        if (!this.level.isWall(gx, gy)) continue;
        const c = this.level.tileToWorld(gx, gy);
        const minX = c.x - TILE / 2 - RADIUS;
        const maxX = c.x + TILE / 2 + RADIUS;
        const minZ = c.z - TILE / 2 - RADIUS;
        const maxZ = c.z + TILE / 2 + RADIUS;
        if (x > minX && x < maxX && z > minZ && z < maxZ) {
          // выталкиваем по той оси, где проникновение меньше
          const overlapX = Math.min(x - minX, maxX - x);
          const overlapZ = Math.min(z - minZ, maxZ - z);
          if (overlapX < overlapZ) {
            x = (x - c.x > 0) ? maxX : minX;
          } else {
            z = (z - c.z > 0) ? maxZ : minZ;
          }
        }
      }
    }
    return { x, z };
  }

  update(dt) {
    // --- желаемое направление
    const f = (this.keys['KeyW'] ? 1 : 0) - (this.keys['KeyS'] ? 1 : 0);
    const s = (this.keys['KeyD'] ? 1 : 0) - (this.keys['KeyA'] ? 1 : 0);

    const wantsRun = !!this.keys['ShiftLeft'] || !!this.keys['ShiftRight'];
    const moving = (f !== 0 || s !== 0);
    this.isRunning = wantsRun && moving && this.stamina > 0.02;

    if (this.isRunning) this.stamina = Math.max(0, this.stamina - dt * 0.26);
    else this.stamina = Math.min(1, this.stamina + dt * (moving ? 0.1 : 0.2));

    const speed = this.isRunning ? RUN : WALK;

    const dir = new THREE.Vector3(s, 0, -f);
    if (dir.lengthSq() > 0) dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw);

    const target = dir.multiplyScalar(speed);
    this.velocity.x += (target.x - this.velocity.x) * Math.min(1, ACCEL * dt);
    this.velocity.z += (target.z - this.velocity.z) * Math.min(1, ACCEL * dt);
    this.speedScalar = Math.hypot(this.velocity.x, this.velocity.z);

    const next = this.#collide(
      this.position.x + this.velocity.x * dt,
      this.position.z + this.velocity.z * dt,
    );
    this.position.x = next.x;
    this.position.z = next.z;

    // --- покачивание головы при ходьбе
    if (this.speedScalar > 0.2) {
      this.bobPhase += dt * (this.isRunning ? 13 : 8.5);
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        footstep(this.isRunning);
        this.stepTimer = this.isRunning ? 0.32 : 0.52;
      }
    } else {
      this.bobPhase += dt * 1.6; // лёгкое дыхание на месте
    }
    const bobAmp = this.speedScalar > 0.2 ? (this.isRunning ? 0.075 : 0.045) : 0.012;
    const bobY = Math.sin(this.bobPhase) * bobAmp;
    const bobX = Math.cos(this.bobPhase * 0.5) * bobAmp * 0.6;

    // --- батарея
    if (this.flashlightOn && this.battery > 0) {
      this.battery = Math.max(0, this.battery - dt * 0.0105); // ~95 секунд света
      if (this.battery === 0) this.flashlightOn = false;
    }

    const flicker = this.battery < 0.25
      ? (0.45 + Math.random() * 0.55) * (Math.random() > 0.08 ? 1 : 0.15)
      : 0.92 + Math.random() * 0.08;
    this.spot.intensity = this.flashlightOn ? 90 * flicker * (0.6 + this.battery * 0.4) : 0;
    this.glow.intensity = this.flashlightOn ? 4.5 * flicker : 1.1;

    // --- камера
    this.camera.position.set(
      this.position.x + bobX,
      EYE + bobY,
      this.position.z,
    );
    this.camera.rotation.set(0, 0, 0);
    this.camera.rotateY(this.yaw);
    this.camera.rotateX(this.pitch);
    // лёгкий крен при беге
    this.camera.rotateZ(Math.sin(this.bobPhase * 0.5) * (this.isRunning ? 0.022 : 0.008));

    if (this.camera.position.y > WALL_H - 0.2) this.camera.position.y = WALL_H - 0.2;
  }
}
