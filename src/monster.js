// Мутировавший врач. Белый халат читается в темноте как пятно — это и пугает.
// Состояния: патруль -> подозрение -> погоня -> потерял.

import * as THREE from 'three';
import { TILE } from './level.js';
import { coatTexture, headTexture, trousersTexture } from './textures.js';
import { applyPsxJitter } from './psx.js';
import { growl } from './audio.js';

const PATROL_SPEED = 1.5;
const CHASE_SPEED = 3.45;      // чуть медленнее бегущего игрока — убежать можно
const SIGHT_RANGE = 17;
const CATCH_DIST = 1.15;

export class Monster {
  constructor(level, scene) {
    this.level = level;
    this.scene = scene;

    this.state = 'patrol';
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.lostTimer = 0;
    this.growlTimer = 2;
    this.patrolIndex = 0;
    this.walkPhase = 0;

    const s = level.monsterStart;
    this.position = level.tileToWorld(s.x, s.y);
    this.facing = 0;

    this.#buildBody();
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);
  }

  #buildBody() {
    const coat = new THREE.MeshLambertMaterial({ map: coatTexture() });
    const skin = new THREE.MeshLambertMaterial({ map: headTexture() });
    const trousers = new THREE.MeshLambertMaterial({ map: trousersTexture() });
    // через стрелку, иначе forEach подсунет индекс массива вторым аргументом
    [coat, skin, trousers].forEach(m => applyPsxJitter(m));

    const g = new THREE.Group();

    // халат — вытянутый, ниже колен
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.25, 0.42), coat);
    torso.position.y = 1.12;
    torso.castShadow = true;
    g.add(torso);

    // голова
    const head = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.46, 0.4), skin);
    head.position.y = 1.96;
    head.castShadow = true;
    g.add(head);

    // шея неестественно длинная — мутация
    const neck = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.26, 0.16), skin);
    neck.position.y = 1.72;
    g.add(neck);

    // руки: одна висит ниже другой
    this.armL = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.95, 0.17), coat);
    this.armL.position.set(-0.47, 1.18, 0);
    this.armL.castShadow = true;
    g.add(this.armL);

    this.armR = new THREE.Mesh(new THREE.BoxGeometry(0.17, 1.22, 0.17), coat);
    this.armR.position.set(0.47, 1.05, 0);
    this.armR.castShadow = true;
    g.add(this.armR);

    // ноги
    this.legL = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.95, 0.22), trousers);
    this.legL.position.set(-0.18, 0.48, 0);
    g.add(this.legL);

    this.legR = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.95, 0.22), trousers);
    this.legR.position.set(0.18, 0.48, 0);
    g.add(this.legR);

    // глаза светятся — видно, когда смотрит на тебя
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xd8e8c0 });
    const eyeGeo = new THREE.BoxGeometry(0.07, 0.05, 0.03);
    const eL = new THREE.Mesh(eyeGeo, eyeMat);
    eL.position.set(-0.1, 1.99, -0.21);
    const eR = new THREE.Mesh(eyeGeo, eyeMat);
    eR.position.set(0.1, 1.99, -0.21);
    g.add(eL, eR);

    this.mesh = g;
  }

  get tile() { return this.level.worldToTile(this.position); }

  #setPathTo(tile) {
    const path = this.level.findPath(this.tile, tile);
    if (path.length) {
      this.path = path;
      this.pathIndex = Math.min(1, path.length - 1);
    }
  }

  #nextPatrolTarget() {
    const pts = this.level.patrolPoints;
    if (!pts.length) return;
    this.patrolIndex = (this.patrolIndex + 1) % pts.length;
    this.#setPathTo(pts[this.patrolIndex]);
  }

  #canSee(player) {
    const toPlayer = new THREE.Vector3().subVectors(player.position, this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const range = SIGHT_RANGE * player.visibilityFactor;
    if (dist > range) return false;
    if (!this.level.hasLineOfSight(this.tile, this.level.worldToTile(player.position))) return false;

    // поле зрения ~130 градусов, но вплотную чувствует и за спиной
    if (dist < 3.2) return true;
    const forward = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    const cos = forward.dot(toPlayer.normalize());
    return cos > -0.35;
  }

  update(dt, player) {
    const toPlayer = new THREE.Vector3().subVectors(player.position, this.position);
    toPlayer.y = 0;
    const dist = toPlayer.length();
    const sees = this.#canSee(player);

    // --- состояния
    if (sees) {
      if (this.state !== 'chase') {
        this.state = 'chase';
        growl(1);
        this.growlTimer = 2.5;
      }
      this.lostTimer = 0;
      this.lastKnown = this.level.worldToTile(player.position);
    } else if (this.state === 'chase') {
      this.lostTimer += dt;
      if (this.lostTimer > 5) {
        this.state = 'patrol';
        this.#nextPatrolTarget();
      }
    }

    // --- пересчёт маршрута
    this.repathTimer -= dt;
    if (this.repathTimer <= 0) {
      this.repathTimer = this.state === 'chase' ? 0.35 : 0.9;
      if (this.state === 'chase' && this.lastKnown) {
        this.#setPathTo(this.lastKnown);
      } else if (!this.path.length || this.pathIndex >= this.path.length) {
        this.#nextPatrolTarget();
      }
    }

    // --- движение по маршруту
    const speed = this.state === 'chase' ? CHASE_SPEED : PATROL_SPEED;
    if (this.path.length && this.pathIndex < this.path.length) {
      const node = this.path[this.pathIndex];
      const target = this.level.tileToWorld(node.x, node.y);
      const delta = new THREE.Vector3().subVectors(target, this.position);
      delta.y = 0;
      const d = delta.length();
      if (d < 0.35) {
        this.pathIndex++;
      } else {
        delta.normalize();
        this.position.addScaledVector(delta, speed * dt);
        const want = Math.atan2(delta.x, delta.z);
        // плавный разворот
        let diff = want - this.facing;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facing += diff * Math.min(1, dt * 7);
        this.walkPhase += dt * (this.state === 'chase' ? 11 : 5.5);
      }
    }

    // --- анимация: шаги, качание рук, дрожь при погоне
    const swing = Math.sin(this.walkPhase) * (this.state === 'chase' ? 0.85 : 0.4);
    this.legL.rotation.x = swing;
    this.legR.rotation.x = -swing;
    this.armL.rotation.x = -swing * 0.55;
    this.armR.rotation.x = swing * 0.55;
    const twitch = this.state === 'chase' ? (Math.random() - 0.5) * 0.06 : 0;

    this.mesh.position.copy(this.position);
    this.mesh.position.y = Math.abs(Math.sin(this.walkPhase)) * 0.045;
    this.mesh.rotation.y = this.facing + twitch;
    this.mesh.rotation.z = twitch * 0.5;

    // --- рычание тем чаще, чем ближе
    this.growlTimer -= dt;
    if (this.growlTimer <= 0) {
      if (dist < 22) {
        growl(Math.max(0.15, 1 - dist / 22));
        this.growlTimer = this.state === 'chase' ? 1.6 + Math.random() : 5 + Math.random() * 6;
      } else {
        this.growlTimer = 6;
      }
    }

    return {
      distance: dist,
      caught: dist < CATCH_DIST,
      chasing: this.state === 'chase',
    };
  }
}
