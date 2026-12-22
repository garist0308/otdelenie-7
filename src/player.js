// Игрок: мышь + WASD, столкновения по сетке, фонарь, дыхание.

import * as THREE from 'three';
import { TILE, WALL_H } from './level.js';
import { footstep, flashlightClick } from './audio.js';
import { FlashlightCone } from './volumetric.js';

const EYE = 1.62;
const RADIUS = 0.42;
const WALK = 2.9;
const RUN = 5.2;
const ACCEL = 14;

const SPOT_ANGLE = Math.PI / 6.0;

export class Player {
  constructor(camera, level, domElement, { volumetric = true } = {}) {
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
    this.beamPower = 1;   // 0..1 — сколько света реально даёт фонарь сейчас

    this.#buildFlashlight(volumetric);
    this.#bindInput();
  }

  #buildFlashlight(volumetric) {
    // Конус света от лица. Тени включены — именно они делают коридор страшным.
    this.spot = new THREE.SpotLight(0xffe4b5, 48, 32, SPOT_ANGLE, 0.7, 1.05);
    this.spot.castShadow = new URLSearchParams(location.search).get('fast') !== '1';
    this.spot.shadow.mapSize.set(1024, 1024);
    this.spot.shadow.camera.near = 0.25;
    this.spot.shadow.camera.far = 30;
    this.spot.shadow.bias = -0.0008;
    this.spot.shadow.normalBias = 0.035;
    this.spotTarget = new THREE.Object3D();
    this.camera.add(this.spot);
    this.camera.add(this.spotTarget);
    this.spot.position.set(0.12, -0.12, 0);
    this.spotTarget.position.set(0, 0, -1);
    this.spot.target = this.spotTarget;

    // Слабый подсвет вокруг игрока, чтобы не было абсолютной черноты под ногами
    this.glow = new THREE.PointLight(0xaab08c, 1.6, 6, 1.0);
    this.camera.add(this.glow);

    // Видимая взвесь в луче: без неё фонарь светит «ниоткуда»
    this.cone = volumetric
      ? new FlashlightCone(this.camera, { halfAngle: SPOT_ANGLE })
      : null;

    this.#buildViewModel();
  }

  /** Фонарь в руке: без него вид от первого лица выглядит пустым. */
  #buildViewModel() {
    const body = new THREE.MeshStandardMaterial({
      color: 0x30332f, roughness: 0.55, metalness: 0.6,
    });
    const grip = new THREE.MeshStandardMaterial({ color: 0x1b1d1a, roughness: 0.95 });
    const lens = new THREE.MeshStandardMaterial({
      color: 0xfff0cc, emissive: 0xffe2a8, emissiveIntensity: 1.0, roughness: 0.3,
    });

    const g = new THREE.Group();

    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.033, 0.2, 14), body);
    tube.rotation.x = Math.PI / 2;
    g.add(tube);

    const head = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.034, 0.075, 14), body);
    head.rotation.x = Math.PI / 2;
    head.position.z = -0.13;
    g.add(head);

    const glass = new THREE.Mesh(new THREE.CircleGeometry(0.045, 14), lens);
    glass.position.z = -0.167;
    glass.rotation.y = Math.PI;
    g.add(glass);
    this.lensMesh = glass;
    this.lensMaterial = lens;

    const knurl = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.055, 14), grip);
    knurl.rotation.x = Math.PI / 2;
    knurl.position.z = 0.03;
    g.add(knurl);

    // кисть руки, держащая фонарь
    const hand = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.1, 4, 8), grip);
    hand.rotation.set(Math.PI / 2.4, 0, 0.2);
    hand.position.set(0.008, -0.04, 0.07);
    g.add(hand);

    g.position.set(0.21, -0.19, -0.33);
    g.rotation.set(0.06, -0.12, 0.05);
    g.renderOrder = 2;
    this.viewModel = g;
    this.viewModelHome = g.position.clone();
    this.camera.add(g);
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
    if (this.cone) this.cone.dispose();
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

  /**
   * Расстояние до стены прямо по курсу, шагами по сетке.
   * Нужно, чтобы фонарь не выжигал кадр, когда игрок уткнулся носом в стену:
   * у физически корректного света яркость у поверхности уходит в бесконечность.
   */
  #wallAhead(maxDist = 2.6) {
    const dx = -Math.sin(this.yaw);
    const dz = -Math.cos(this.yaw);
    const probe = new THREE.Vector3();
    for (let d = 0.25; d <= maxDist; d += 0.25) {
      probe.set(this.position.x + dx * d, 0, this.position.z + dz * d);
      const t = this.level.worldToTile(probe);
      if (this.level.isWall(t.x, t.y)) return d;
    }
    return maxDist;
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
    // у самой стены луч гасим, иначе кадр уходит в белое
    const ahead = this.#wallAhead();
    const nearFade = Math.min(1, Math.max(0.16, (ahead - 0.35) / 1.9));
    this.spot.intensity = this.flashlightOn
      ? 48 * flicker * (0.6 + this.battery * 0.4) * nearFade
      : 0;
    this.glow.intensity = this.flashlightOn ? 1.6 * flicker * nearFade : 0.45;

    // Тем же числом живут конус и пылинки: мерцание и садящаяся батарея
    // должны гасить взвесь в воздухе ровно так же, как сам свет.
    this.beamPower = this.flashlightOn
      ? flicker * (0.45 + this.battery * 0.55)
      : 0;
    // у стены гасим луч вместе со светом, иначе он висит туманом перед носом
    if (this.cone) this.cone.update(dt, this.beamPower * nearFade);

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

    this.#updateViewModel(dt, flicker);
  }

  /** Фонарь качается от ходьбы и отстаёт при повороте. */
  #updateViewModel(dt, flicker) {
    if (!this.viewModel) return;
    const vm = this.viewModel;
    const run = this.isRunning ? 1.6 : 1;
    const amp = this.speedScalar > 0.2 ? 0.014 * run : 0.004;

    vm.position.x = this.viewModelHome.x + Math.cos(this.bobPhase) * amp;
    vm.position.y = this.viewModelHome.y + Math.sin(this.bobPhase * 2) * amp * 0.8;
    vm.position.z = this.viewModelHome.z + Math.sin(this.bobPhase) * amp * 0.4;
    vm.rotation.z = 0.05 + Math.sin(this.bobPhase) * 0.035 * run;
    vm.rotation.x = 0.06 + Math.sin(this.bobPhase * 2) * 0.02;

    vm.visible = this.flashlightOn || this.battery > 0;
    this.lensMaterial.emissiveIntensity = this.flashlightOn ? 1.0 * flicker : 0.0;
  }
}
