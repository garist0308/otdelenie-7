// Мутировавший врач.
// Белый халат — единственное светлое пятно в коридоре, по нему его и узнают.
// Состояния: патруль -> погоня -> поиск по последнему месту -> патруль.

import * as THREE from 'three';
import { coatMaterialMaps, headMaterialMaps, faceTexture, buildMaterial } from './textures.js';
import { growl } from './audio.js';

const PATROL_SPEED = 1.5;
const CHASE_SPEED = 3.45;      // чуть медленнее бегущего игрока: убежать можно
const SIGHT_RANGE = 17;
const CATCH_DIST = 1.15;

export class Monster {
  constructor(level, scene, { retro = false } = {}) {
    this.level = level;
    this.scene = scene;
    this.retro = retro;

    this.state = 'patrol';
    this.path = [];
    this.pathIndex = 0;
    this.repathTimer = 0;
    this.lostTimer = 0;
    this.growlTimer = 2;
    this.patrolIndex = 0;
    this.walkPhase = 0;
    this.breath = 0;

    const s = level.monsterStart;
    this.position = level.tileToWorld(s.x, s.y);
    this.facing = 0;

    this.#buildBody();
    this.mesh.position.copy(this.position);
    scene.add(this.mesh);
  }

  #buildBody() {
    const retro = this.retro;
    const coat = buildMaterial(coatMaterialMaps(), { retro, normalScale: 0.8 });
    const skin = buildMaterial(headMaterialMaps(), { retro, normalScale: 1.4 });

    const trousers = retro
      ? new THREE.MeshLambertMaterial({ color: 0x2b2f2c })
      : new THREE.MeshStandardMaterial({ color: 0x2b2f2c, roughness: 0.95 });
    const shoes = retro
      ? new THREE.MeshLambertMaterial({ color: 0x15171a })
      : new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.7 });

    // лицо отдельной текстурой на передней грани головы
    const faceMat = retro
      ? new THREE.MeshLambertMaterial({ map: faceTexture() })
      : new THREE.MeshStandardMaterial({ map: faceTexture(), roughness: 0.65 });

    const root = new THREE.Group();

    // --- таз и торс: сутулая осанка, корпус завален вперёд
    this.hips = new THREE.Group();
    this.hips.position.y = 0.92;
    root.add(this.hips);

    this.torso = new THREE.Group();
    this.torso.rotation.x = 0.16;
    this.hips.add(this.torso);

    const chest = new THREE.Mesh(roundedBox(0.52, 0.56, 0.3), coat);
    chest.position.y = 0.3;
    this.torso.add(chest);

    const belly = new THREE.Mesh(roundedBox(0.46, 0.4, 0.27), coat);
    belly.position.y = -0.06;
    this.torso.add(belly);

    // полы халата ниже колен
    const skirt = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.42, 0.72, 10, 1, true), coat,
    );
    skirt.position.y = -0.5;
    skirt.material.side = THREE.DoubleSide;
    this.torso.add(skirt);

    // плечи
    for (const s of [-1, 1]) {
      const sh = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 6), coat);
      sh.position.set(s * 0.28, 0.5, 0);
      this.torso.add(sh);
    }

    // --- шея неестественно длинная
    const neck = new THREE.Mesh(
      new THREE.CylinderGeometry(0.075, 0.095, 0.3, 8), skin,
    );
    neck.position.y = 0.71;
    this.torso.add(neck);

    // --- голова вращается отдельно, чтобы смотреть на игрока
    this.head = new THREE.Group();
    this.head.position.y = 0.92;
    this.torso.add(this.head);

    const skull = new THREE.Mesh(
      roundedBox(0.3, 0.36, 0.3),
      [skin, skin, skin, skin, faceMat, skin],   // лицо — на передней грани
    );
    this.head.add(skull);

    const jaw = new THREE.Mesh(roundedBox(0.22, 0.1, 0.22), skin);
    jaw.position.set(0, -0.2, 0.02);
    this.head.add(jaw);
    this.jaw = jaw;

    // глаза светятся — их видно раньше, чем силуэт
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xe6f0c4 });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.022, 6, 5), eyeMat);
      eye.position.set(s * 0.055, 0.025, 0.152);
      this.head.add(eye);
    }

    // --- руки: правая вытянута длиннее левой
    const makeArm = (side, lower) => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.3, 0.46, 0);
      this.torso.add(shoulder);

      const upper = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.058, 0.42, 7), coat,
      );
      upper.position.y = -0.21;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.y = -0.42;
      shoulder.add(elbow);

      const fore = new THREE.Mesh(
        new THREE.CylinderGeometry(0.052, 0.042, lower, 7), coat,
      );
      fore.position.y = -lower / 2;
      elbow.add(fore);

      const hand = new THREE.Mesh(roundedBox(0.09, 0.14, 0.05), skin);
      hand.position.y = -lower - 0.06;
      elbow.add(hand);

      // пальцы — четыре тонкие планки, слишком длинные для человека
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(roundedBox(0.016, 0.13, 0.016), skin);
        f.position.set(-0.03 + i * 0.02, -lower - 0.17, 0);
        f.rotation.x = -0.2 - i * 0.05;
        elbow.add(f);
      }
      return { shoulder, elbow };
    };

    this.armL = makeArm(-1, 0.40);
    this.armR = makeArm(1, 0.52);

    // --- ноги
    const makeLeg = (side) => {
      const hip = new THREE.Group();
      hip.position.set(side * 0.14, 0, 0);
      this.hips.add(hip);

      const thigh = new THREE.Mesh(
        new THREE.CylinderGeometry(0.085, 0.07, 0.46, 7), trousers,
      );
      thigh.position.y = -0.23;
      hip.add(thigh);

      const knee = new THREE.Group();
      knee.position.y = -0.46;
      hip.add(knee);

      const shin = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.055, 0.42, 7), trousers,
      );
      shin.position.y = -0.21;
      knee.add(shin);

      const foot = new THREE.Mesh(roundedBox(0.1, 0.07, 0.24), shoes);
      foot.position.set(0, -0.45, 0.06);
      knee.add(foot);

      return { hip, knee };
    };

    this.legL = makeLeg(-1);
    this.legR = makeLeg(1);

    root.traverse(o => {
      if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; }
    });

    // в ретро-режиме шейдер материалов занят дрожанием вершин
    if (!retro) addRimLight(root);

    this.mesh = root;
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

    if (dist < 3.2) return true;        // вплотную чувствует и за спиной
    const forward = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    return forward.dot(toPlayer.normalize()) > -0.35;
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

    // --- маршрут
    this.repathTimer -= dt;
    if (this.repathTimer <= 0) {
      this.repathTimer = this.state === 'chase' ? 0.35 : 0.9;
      if (this.state === 'chase' && this.lastKnown) {
        this.#setPathTo(this.lastKnown);
      } else if (!this.path.length || this.pathIndex >= this.path.length) {
        this.#nextPatrolTarget();
      }
    }

    // --- движение
    const speed = this.state === 'chase' ? CHASE_SPEED : PATROL_SPEED;
    let moving = false;
    if (this.path.length && this.pathIndex < this.path.length) {
      const node = this.path[this.pathIndex];
      const target = this.level.tileToWorld(node.x, node.y);
      const delta = new THREE.Vector3().subVectors(target, this.position);
      delta.y = 0;
      if (delta.length() < 0.35) {
        this.pathIndex++;
      } else {
        delta.normalize();
        this.position.addScaledVector(delta, speed * dt);
        const want = Math.atan2(delta.x, delta.z);
        let diff = want - this.facing;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.facing += diff * Math.min(1, dt * 7);
        this.walkPhase += dt * (this.state === 'chase' ? 9.5 : 4.6);
        moving = true;
      }
    }

    this.#animate(dt, moving, toPlayer, dist);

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

    return { distance: dist, caught: dist < CATCH_DIST, chasing: this.state === 'chase' };
  }

  #animate(dt, moving, toPlayer, dist) {
    const chasing = this.state === 'chase';
    const swing = Math.sin(this.walkPhase);
    const amp = moving ? (chasing ? 0.95 : 0.5) : 0.06;

    // ноги: бедро качается, колено подгибается на выносе
    this.legL.hip.rotation.x = swing * amp * 0.55;
    this.legR.hip.rotation.x = -swing * amp * 0.55;
    this.legL.knee.rotation.x = Math.max(0, -swing) * amp * 0.8;
    this.legR.knee.rotation.x = Math.max(0, swing) * amp * 0.8;

    // руки качаются в противофазе, при погоне тянутся вперёд
    const reach = chasing ? -0.9 : 0;
    this.armL.shoulder.rotation.x = -swing * amp * 0.45 + reach;
    this.armR.shoulder.rotation.x = swing * amp * 0.45 + reach * 1.15;
    this.armL.elbow.rotation.x = -0.25 - Math.abs(swing) * 0.2 + (chasing ? -0.5 : 0);
    this.armR.elbow.rotation.x = -0.2 - Math.abs(swing) * 0.2 + (chasing ? -0.6 : 0);
    this.armL.shoulder.rotation.z = 0.12;
    this.armR.shoulder.rotation.z = -0.1;

    // дыхание и подпрыгивание корпуса на шаге
    this.breath += dt * (chasing ? 6.5 : 1.8);
    const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * (chasing ? 0.07 : 0.035) : 0;
    this.hips.position.y = 0.92 + bob + Math.sin(this.breath) * 0.012;
    this.torso.rotation.x = 0.16 + (chasing ? 0.22 : 0) + Math.sin(this.breath) * 0.02;
    this.torso.rotation.z = moving ? Math.sin(this.walkPhase) * 0.05 : 0;

    // челюсть отвисает при погоне
    const jawOpen = chasing ? 0.35 + Math.abs(Math.sin(this.breath)) * 0.25 : 0.05;
    this.jaw.rotation.x = jawOpen;
    this.jaw.position.y = -0.2 - jawOpen * 0.06;

    // голова поворачивается к игроку: самое неприятное, что он умеет
    const want = Math.atan2(toPlayer.x, toPlayer.z) - this.facing;
    let yaw = want;
    while (yaw > Math.PI) yaw -= Math.PI * 2;
    while (yaw < -Math.PI) yaw += Math.PI * 2;
    const limit = chasing ? 1.4 : 0.8;
    const track = dist < 20 ? Math.max(-limit, Math.min(limit, yaw)) : 0;
    this.head.rotation.y += (track - this.head.rotation.y) * Math.min(1, dt * 5);
    this.head.rotation.z = chasing ? Math.sin(this.breath * 0.7) * 0.12 : 0;

    const twitch = chasing ? (Math.random() - 0.5) * 0.05 : 0;
    this.mesh.position.copy(this.position);
    this.mesh.rotation.y = this.facing + twitch;
  }
}

const RIM_COLOR = new THREE.Color(0x86b4d6);
const RIM_STRENGTH = 0.28;     // ниже порога блума: контур, а не неоновая вывеска

/**
 * Холодная кромка по силуэту. Без фонаря врача было видно только по глазам,
 * и смерть казалась случайной; теперь в темноте читается фигура.
 *
 * Отдельный источник за спиной дал бы то же самое, но подсветил бы стены и
 * выдавал бы врача из-за угла. Туман накладывается позже, поэтому вдали
 * контур честно пропадает.
 */
function addRimLight(root) {
  const materials = new Set();
  root.traverse(o => {
    if (!o.isMesh) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
      if (m.isMeshStandardMaterial) materials.add(m);
    }

    // У коробок нормаль одна на всю грань, и кромка загоралась бы гранью
    // целиком. Для контура подмешиваем направление от центра — как у шара.
    const { position, normal } = o.geometry.attributes;
    const isBox = o.geometry.type === 'BoxGeometry';
    const rim = new Float32Array(position.count * 3);
    const n = new THREE.Vector3(), p = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
      n.fromBufferAttribute(normal, i);
      if (isBox) n.add(p.fromBufferAttribute(position, i).normalize());
      n.normalize().toArray(rim, i * 3);
    }
    o.geometry.setAttribute('aRimNormal', new THREE.BufferAttribute(rim, 3));
  });

  for (const m of materials) m.onBeforeCompile = injectRim;
}

function injectRim(shader) {
  shader.uniforms.uRimColor = { value: RIM_COLOR };
  shader.uniforms.uRimStrength = { value: RIM_STRENGTH };

  shader.vertexShader = shader.vertexShader
    .replace('void main() {',
      'attribute vec3 aRimNormal;\nvarying vec3 vRimNormal;\nvoid main() {')
    .replace('#include <project_vertex>',
      '#include <project_vertex>\nvRimNormal = normalMatrix * aRimNormal;');

  shader.fragmentShader = shader.fragmentShader
    .replace('void main() {',
      'uniform vec3 uRimColor;\nuniform float uRimStrength;\nvarying vec3 vRimNormal;\nvoid main() {')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      {
        vec3 rimN = normalize(vRimNormal);
        // полы халата двусторонние: изнутри нормаль смотрит от зрителя
        if (!gl_FrontFacing) rimN = -rimN;
        float rim = 1.0 - clamp(dot(rimN, normalize(vViewPosition)), 0.0, 1.0);
        // сверху ярче: свет будто падает из-за спины, а не обводит фигуру
        float fromAbove = 0.35 + 0.65 * smoothstep(-0.3, 0.8, rimN.y);
        totalEmissiveRadiance += uRimColor * (pow(rim, 3.0) * fromAbove * uRimStrength);
      }`);
}

/** Скошенная коробка: углы не бритвенно-острые, как у настоящей модели. */
function roundedBox(w, h, d, bevel = 0.02) {
  const g = new THREE.BoxGeometry(w, h, d, 2, 2, 2);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const sx = Math.sign(v.x), sy = Math.sign(v.y), sz = Math.sign(v.z);
    const corners = Math.abs(sx) + Math.abs(sy) + Math.abs(sz);
    if (corners === 3) {
      v.x -= sx * bevel; v.y -= sy * bevel; v.z -= sz * bevel;
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  return g;
}
