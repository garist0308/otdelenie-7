// Генерация больницы из кода уровня + сборка геометрии.
// Сетка: 1 — стена, 0 — пол. Один и тот же seed даёт одну и ту же планировку.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './rng.js';
import {
  wallTexture, floorTexture, ceilingTexture,
  metalTexture, exitDoorTexture,
} from './textures.js';
import { applyPsxJitter } from './psx.js';

export const TILE = 3.2;          // размер клетки в метрах
export const WALL_H = 3.4;        // высота стен
const CELLS = 9;                  // клеток лабиринта по стороне
export const GRID = CELLS * 2 + 1;

export class Level {
  constructor(seed) {
    this.seed = seed;
    this.rng = makeRng(seed);
    this.grid = this.#carve();
    this.group = new THREE.Group();
    this.samplePoints = [];
    this.lampPoints = [];
    this.patrolPoints = [];
    this.#pickPoints();
    this.#build();
  }

  // ---------- планировка ----------

  #carve() {
    const g = [];
    for (let y = 0; y < GRID; y++) g.push(new Array(GRID).fill(1));

    const stack = [[1, 1]];
    g[1][1] = 0;
    const dirs = [[0, -2], [2, 0], [0, 2], [-2, 0]];

    while (stack.length) {
      const [x, y] = stack[stack.length - 1];
      const options = [];
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy;
        if (nx > 0 && ny > 0 && nx < GRID - 1 && ny < GRID - 1 && g[ny][nx] === 1) {
          options.push([nx, ny, dx, dy]);
        }
      }
      if (!options.length) { stack.pop(); continue; }
      const [nx, ny, dx, dy] = options[(this.rng() * options.length) | 0];
      g[y + dy / 2][x + dx / 2] = 0;
      g[ny][nx] = 0;
      stack.push([nx, ny]);
    }

    // Пробиваем лишние стены — коридоры зацикливаются, тупиков меньше,
    // а монстр может зайти со спины.
    const extra = 16;
    for (let i = 0; i < extra; i++) {
      const x = 1 + ((this.rng() * (GRID - 2)) | 0);
      const y = 1 + ((this.rng() * (GRID - 2)) | 0);
      if (g[y][x] === 1 && x > 0 && y > 0 && x < GRID - 1 && y < GRID - 1) g[y][x] = 0;
    }

    // Пара палат — открытые комнаты вместо коридора
    for (let i = 0; i < 3; i++) {
      const rx = 2 + ((this.rng() * (GRID - 6)) | 0);
      const ry = 2 + ((this.rng() * (GRID - 6)) | 0);
      for (let y = ry; y < Math.min(ry + 3, GRID - 1); y++) {
        for (let x = rx; x < Math.min(rx + 3, GRID - 1); x++) g[y][x] = 0;
      }
    }

    return g;
  }

  isWall(gx, gy) {
    if (gx < 0 || gy < 0 || gx >= GRID || gy >= GRID) return true;
    return this.grid[gy][gx] === 1;
  }

  tileToWorld(gx, gy) {
    const o = ((GRID - 1) / 2) * TILE;
    return new THREE.Vector3(gx * TILE - o, 0, gy * TILE - o);
  }

  worldToTile(v) {
    const o = ((GRID - 1) / 2) * TILE;
    return {
      x: Math.round((v.x + o) / TILE),
      y: Math.round((v.z + o) / TILE),
    };
  }

  openTiles() {
    const list = [];
    for (let y = 1; y < GRID - 1; y++) {
      for (let x = 1; x < GRID - 1; x++) if (this.grid[y][x] === 0) list.push({ x, y });
    }
    return list;
  }

  #neighbourCount(x, y) {
    let n = 0;
    if (!this.isWall(x + 1, y)) n++;
    if (!this.isWall(x - 1, y)) n++;
    if (!this.isWall(x, y + 1)) n++;
    if (!this.isWall(x, y - 1)) n++;
    return n;
  }

  // ---------- где что лежит ----------

  #pickPoints() {
    this.startTile = { x: 1, y: 1 };
    const open = this.openTiles();

    // Образцы — в тупиках, подальше от старта
    const deadEnds = open
      .filter(t => this.#neighbourCount(t.x, t.y) <= 1)
      .map(t => ({ ...t, d: Math.abs(t.x - 1) + Math.abs(t.y - 1) }))
      .filter(t => t.d > 7)                 // не у самого выхода
      .sort((a, b) => b.d - a.d);

    const far = open
      .map(t => ({ ...t, d: Math.abs(t.x - 1) + Math.abs(t.y - 1) }))
      .filter(t => t.d > 8)
      .sort((a, b) => b.d - a.d);

    const pool = [...deadEnds, ...far];
    const chosen = [];
    for (const t of pool) {
      if (chosen.length >= 6) break;
      // не ставить два образца вплотную
      if (chosen.some(c => Math.abs(c.x - t.x) + Math.abs(c.y - t.y) < 5)) continue;
      chosen.push(t);
    }
    // если лабиринт получился тесным — добиваем чем есть
    let i = 0;
    while (chosen.length < 6 && i < far.length) {
      const t = far[i++];
      if (t.d <= 7) continue;
      if (!chosen.some(c => c.x === t.x && c.y === t.y)) chosen.push(t);
    }
    this.samplePoints = chosen.slice(0, 6);

    // Лампы — равномерно по карте
    for (const t of open) {
      if ((t.x + t.y * 3) % 11 === 0) this.lampPoints.push(t);
    }
    if (this.lampPoints.length < 6) this.lampPoints = open.filter((_, i) => i % 9 === 0);

    // Маршрут патруля — дальние углы
    const corners = [
      { x: GRID - 2, y: 1 }, { x: GRID - 2, y: GRID - 2 },
      { x: 1, y: GRID - 2 }, { x: (GRID / 2) | 0, y: (GRID / 2) | 0 },
    ];
    for (const c of corners) {
      const near = open.reduce((best, t) => {
        const d = Math.abs(t.x - c.x) + Math.abs(t.y - c.y);
        return d < best.d ? { t, d } : best;
      }, { t: null, d: 1e9 });
      if (near.t) this.patrolPoints.push(near.t);
    }

    // Монстр стартует максимально далеко от игрока
    this.monsterStart = this.patrolPoints[1] || { x: GRID - 2, y: GRID - 2 };
  }

  // ---------- геометрия ----------

  #build() {
    const span = GRID * TILE;

    const wallMat = new THREE.MeshLambertMaterial({ map: wallTexture() });
    const floorMat = new THREE.MeshLambertMaterial({ map: floorTexture() });
    const ceilMat = new THREE.MeshLambertMaterial({ map: ceilingTexture() });
    applyPsxJitter(wallMat);
    applyPsxJitter(floorMat);
    applyPsxJitter(ceilMat);

    // --- стены одной слитой сеткой, чтобы не было тысячи вызовов отрисовки
    const parts = [];
    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (this.grid[y][x] !== 1) continue;
        const box = new THREE.BoxGeometry(TILE, WALL_H, TILE);
        // UV так, чтобы текстура не растягивалась
        const p = this.tileToWorld(x, y);
        box.translate(p.x, WALL_H / 2, p.z);
        parts.push(box);
      }
    }
    if (parts.length) {
      const merged = mergeGeometries(parts, false);
      const walls = new THREE.Mesh(merged, wallMat);
      walls.castShadow = true;
      walls.receiveShadow = true;
      this.group.add(walls);
      parts.forEach(p => p.dispose());
    }

    // --- пол
    floorMat.map.repeat.set(GRID * 1.4, GRID * 1.4);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(span, span), floorMat);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // --- потолок
    ceilMat.map.repeat.set(GRID * 0.7, GRID * 0.7);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(span, span), ceilMat);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_H;
    this.group.add(ceil);

    // --- лампы (корпуса; сам свет назначается динамически в main)
    const lampMat = new THREE.MeshBasicMaterial({ color: 0xbfc8a8 });
    const lampGeo = new THREE.BoxGeometry(1.5, 0.12, 0.3);
    this.lampMeshes = [];
    for (const t of this.lampPoints) {
      const p = this.tileToWorld(t.x, t.y);
      const m = new THREE.Mesh(lampGeo, lampMat.clone());
      m.position.set(p.x, WALL_H - 0.14, p.z);
      this.group.add(m);
      this.lampMeshes.push(m);
    }

    // --- каталки и мусор для обжитости
    const junkMat = new THREE.MeshLambertMaterial({ map: metalTexture() });
    applyPsxJitter(junkMat);
    const open = this.openTiles();
    for (let i = 0; i < 14; i++) {
      const t = open[(this.rng() * open.length) | 0];
      if (t.x === 1 && t.y === 1) continue;
      const p = this.tileToWorld(t.x, t.y);
      const w = 0.7 + this.rng() * 0.6;
      const h = 0.5 + this.rng() * 0.5;
      const g = new THREE.BoxGeometry(w, h, 1.6);
      const m = new THREE.Mesh(g, junkMat);
      m.position.set(
        p.x + (this.rng() - 0.5) * 1.2,
        h / 2,
        p.z + (this.rng() - 0.5) * 1.2,
      );
      m.rotation.y = this.rng() * Math.PI;
      m.castShadow = true;
      this.group.add(m);
    }

    // --- дверь выхода рядом со стартом
    const doorMat = new THREE.MeshBasicMaterial({ map: exitDoorTexture() });
    const door = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.7), doorMat);
    const sp = this.tileToWorld(1, 1);
    door.position.set(sp.x - TILE / 2 + 0.06, 1.35, sp.z);
    door.rotation.y = Math.PI / 2;
    this.group.add(door);
    this.exitDoor = door;
    this.exitPos = new THREE.Vector3(sp.x, 0, sp.z);

    // зелёный маркер над выходом — зажжётся, когда соберёшь всё
    this.exitLight = new THREE.PointLight(0x5fff7a, 0, 12, 1.8);
    this.exitLight.position.set(sp.x, 2.4, sp.z);
    this.group.add(this.exitLight);
  }

  /** Прямая видимость между клетками — для глаз монстра */
  hasLineOfSight(a, b) {
    let x0 = a.x, y0 = a.y;
    const x1 = b.x, y1 = b.y;
    const dx = Math.abs(x1 - x0), dy = Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx - dy;
    let guard = 0;
    while (guard++ < 200) {
      if (x0 === x1 && y0 === y1) return true;
      if (this.isWall(x0, y0) && !(x0 === a.x && y0 === a.y)) return false;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; x0 += sx; }
      if (e2 < dx) { err += dx; y0 += sy; }
    }
    return false;
  }

  /** Поиск пути по клеткам (BFS). Сетка крошечная — считается мгновенно. */
  findPath(from, to) {
    if (this.isWall(to.x, to.y)) return [];
    const key = (x, y) => y * GRID + x;
    const prev = new Map();
    const seen = new Set([key(from.x, from.y)]);
    const q = [from];
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    while (q.length) {
      const cur = q.shift();
      if (cur.x === to.x && cur.y === to.y) {
        const path = [];
        let k = key(cur.x, cur.y);
        let node = cur;
        while (node) {
          path.unshift(node);
          node = prev.get(k);
          if (node) k = key(node.x, node.y);
        }
        return path;
      }
      for (const [dx, dy] of dirs) {
        const nx = cur.x + dx, ny = cur.y + dy;
        if (this.isWall(nx, ny)) continue;
        const k = key(nx, ny);
        if (seen.has(k)) continue;
        seen.add(k);
        prev.set(k, cur);
        q.push({ x: nx, y: ny });
      }
    }
    return [];
  }
}
