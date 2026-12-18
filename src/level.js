// Генерация больницы из кода уровня и сборка геометрии.
// Сетка: 1 — стена, 0 — пол. Один и тот же seed даёт одну и ту же планировку.
//
// Стены строятся не кубами, а отдельными гранями — только там, где к стене
// примыкает проходимая клетка. Так втрое меньше треугольников, правильные
// развёртки и есть место для плинтусов и дверных коробок.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { makeRng } from './rng.js';
import {
  wallMaterialMaps, floorMaterialMaps, ceilingMaterialMaps,
  concreteMaterialMaps, metalMaterialMaps, exitSignMaps, buildMaterial,
} from './textures.js';
import {
  gurney, locker, ivStand, wheelchair, debris,
  ceilingLamp, pipe, doorFrame, bloodVial,
} from './props.js';

export const TILE = 3.2;
export const WALL_H = 3.3;
const CELLS = 9;
export const GRID = CELLS * 2 + 1;

const HALF_TILE = TILE / 2;
const WALL_UV_PER_METRE = 1 / 2.4;   // рисунок стены повторяется каждые 2.4 м

export class Level {
  constructor(seed, { retro = false } = {}) {
    this.seed = seed;
    this.retro = retro;
    this.rng = makeRng(seed);
    this.grid = this.#carve();
    this.group = new THREE.Group();
    this.samplePoints = [];
    this.lampPoints = [];
    this.patrolPoints = [];
    this.lampPanels = [];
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

    // Пробиваем лишние стены: коридоры зацикливаются, тупиков меньше,
    // а врач может зайти со спины.
    for (let i = 0; i < 16; i++) {
      const x = 1 + ((this.rng() * (GRID - 2)) | 0);
      const y = 1 + ((this.rng() * (GRID - 2)) | 0);
      if (g[y][x] === 1 && x > 0 && y > 0 && x < GRID - 1 && y < GRID - 1) g[y][x] = 0;
    }

    // Палаты — открытые комнаты вместо коридора
    this.wards = [];
    for (let i = 0; i < 3; i++) {
      const rx = 2 + ((this.rng() * (GRID - 6)) | 0);
      const ry = 2 + ((this.rng() * (GRID - 6)) | 0);
      const x1 = Math.min(rx + 3, GRID - 1);
      const y1 = Math.min(ry + 3, GRID - 1);
      for (let y = ry; y < y1; y++) for (let x = rx; x < x1; x++) g[y][x] = 0;
      this.wards.push({ x0: rx, y0: ry, x1: x1 - 1, y1: y1 - 1 });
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

  inWard(x, y) {
    return this.wards.some(w => x >= w.x0 && x <= w.x1 && y >= w.y0 && y <= w.y1);
  }

  // ---------- что где лежит ----------

  #pickPoints() {
    this.startTile = { x: 1, y: 1 };
    const open = this.openTiles();
    const dist = (t) => Math.abs(t.x - 1) + Math.abs(t.y - 1);

    const deadEnds = open
      .filter(t => this.#neighbourCount(t.x, t.y) <= 1)
      .map(t => ({ ...t, d: dist(t) }))
      .filter(t => t.d > 7)
      .sort((a, b) => b.d - a.d);

    const far = open
      .map(t => ({ ...t, d: dist(t) }))
      .filter(t => t.d > 8)
      .sort((a, b) => b.d - a.d);

    const chosen = [];
    for (const t of [...deadEnds, ...far]) {
      if (chosen.length >= 6) break;
      if (chosen.some(c => Math.abs(c.x - t.x) + Math.abs(c.y - t.y) < 5)) continue;
      chosen.push(t);
    }
    let i = 0;
    while (chosen.length < 6 && i < far.length) {
      const t = far[i++];
      if (t.d <= 7) continue;
      if (!chosen.some(c => c.x === t.x && c.y === t.y)) chosen.push(t);
    }
    this.samplePoints = chosen.slice(0, 6);

    for (const t of open) {
      if ((t.x + t.y * 3) % 11 === 0) this.lampPoints.push(t);
    }
    if (this.lampPoints.length < 6) this.lampPoints = open.filter((_, i) => i % 9 === 0);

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

    this.monsterStart = this.patrolPoints[1] || { x: GRID - 2, y: GRID - 2 };
  }

  // ---------- материалы ----------

  #materials() {
    const retro = this.retro;
    const m = {};

    m.wall = buildMaterial(wallMaterialMaps(), { retro, normalScale: 1.1 });
    m.floor = buildMaterial(floorMaterialMaps(), { retro, normalScale: 0.8 });
    m.ceiling = buildMaterial(ceilingMaterialMaps(), { retro, normalScale: 1.0 });
    m.concrete = buildMaterial(concreteMaterialMaps(), { retro, normalScale: 1.3 });
    m.metal = buildMaterial(metalMaterialMaps('#79807a'), {
      retro, normalScale: 0.9, extra: { metalness: 0.6, roughness: 0.55 },
    });
    m.paintedMetal = buildMaterial(metalMaterialMaps('#5f6b5c'), {
      retro, normalScale: 0.9, extra: { metalness: 0.25, roughness: 0.72 },
    });

    if (retro) {
      m.fabric = new THREE.MeshLambertMaterial({ color: 0x8e8d80 });
      m.plastic = new THREE.MeshLambertMaterial({ color: 0xb8c0a8 });
      m.glass = new THREE.MeshLambertMaterial({ color: 0xcfd8c8 });
      m.lampPanel = new THREE.MeshBasicMaterial({ color: 0xe8f0d0 });
      m.blood = new THREE.MeshBasicMaterial({ color: 0xc2161c });
      m.cap = new THREE.MeshLambertMaterial({ color: 0x2d3330 });
    } else {
      m.fabric = new THREE.MeshStandardMaterial({ color: 0x8e8d80, roughness: 0.95 });
      m.plastic = new THREE.MeshStandardMaterial({
        color: 0xb8c0a8, roughness: 0.35, transparent: true, opacity: 0.78,
      });
      m.glass = new THREE.MeshStandardMaterial({
        color: 0xcfd8c8, roughness: 0.1, metalness: 0,
        transparent: true, opacity: 0.35,
      });
      m.lampPanel = new THREE.MeshStandardMaterial({
        color: 0xe8f0d0, emissive: 0xd6e8b0, emissiveIntensity: 1.1, roughness: 0.4,
      });
      m.blood = new THREE.MeshStandardMaterial({
        color: 0x8c0f14, emissive: 0x58070a, emissiveIntensity: 0.8, roughness: 0.3,
      });
      m.cap = new THREE.MeshStandardMaterial({ color: 0x2d3330, roughness: 0.6 });
    }

    m.exitSign = buildMaterial(exitSignMaps(), {
      retro,
      extra: retro ? {} : { emissive: 0xffffff, emissiveIntensity: 0.8, roughness: 0.5 },
    });
    if (!retro) m.exitSign.emissiveMap = m.exitSign.map;

    this.materials = m;
    return m;
  }

  // ---------- геометрия ----------

  #build() {
    const m = this.#materials();
    const span = GRID * TILE;
    const half = TILE / 2;

    // === стены: только грани, обращённые в проходимые клетки
    const wallFaces = [];
    const baseboards = [];
    const dirs = [
      { dx: 0, dy: -1, rotY: 0 },
      { dx: 0, dy: 1, rotY: Math.PI },
      { dx: -1, dy: 0, rotY: -Math.PI / 2 },
      { dx: 1, dy: 0, rotY: Math.PI / 2 },
    ];

    for (let y = 0; y < GRID; y++) {
      for (let x = 0; x < GRID; x++) {
        if (this.grid[y][x] !== 1) continue;
        const c = this.tileToWorld(x, y);
        for (const d of dirs) {
          if (this.isWall(x + d.dx, y + d.dy)) continue;   // грань внутри массива не нужна

          const face = new THREE.PlaneGeometry(TILE, WALL_H);
          // развёртка: по высоте рисунок ложится ровно один раз
          const uv = face.attributes.uv;
          for (let i = 0; i < uv.count; i++) {
            uv.setX(i, uv.getX(i) * TILE * WALL_UV_PER_METRE);
          }
          face.rotateY(d.rotY);
          face.translate(c.x + d.dx * half, WALL_H / 2, c.z + d.dy * half);
          wallFaces.push(face);

          // плинтус понизу — он даёт стене толщину
          const bb = new THREE.BoxGeometry(TILE, 0.14, 0.06);
          bb.rotateY(d.rotY);
          bb.translate(c.x + d.dx * (half - 0.03), 0.07, c.z + d.dy * (half - 0.03));
          baseboards.push(bb);
        }
      }
    }

    if (wallFaces.length) {
      const walls = new THREE.Mesh(mergeGeometries(wallFaces, false), m.wall);
      walls.castShadow = true;
      walls.receiveShadow = true;
      this.group.add(walls);
      wallFaces.forEach(f => f.dispose());
    }
    if (baseboards.length) {
      const bb = new THREE.Mesh(mergeGeometries(baseboards, false), m.paintedMetal);
      bb.castShadow = true;
      bb.receiveShadow = true;
      this.group.add(bb);
      baseboards.forEach(f => f.dispose());
    }

    // === пол
    const floorGeo = new THREE.PlaneGeometry(span, span);
    const fuv = floorGeo.attributes.uv;
    for (let i = 0; i < fuv.count; i++) {
      fuv.setXY(i, fuv.getX(i) * GRID * 1.6, fuv.getY(i) * GRID * 1.6);
    }
    const floor = new THREE.Mesh(floorGeo, m.floor);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);

    // === потолок
    const ceilGeo = new THREE.PlaneGeometry(span, span);
    const cuv = ceilGeo.attributes.uv;
    for (let i = 0; i < cuv.count; i++) {
      cuv.setXY(i, cuv.getX(i) * GRID * 0.8, cuv.getY(i) * GRID * 0.8);
    }
    const ceil = new THREE.Mesh(ceilGeo, m.ceiling);
    ceil.rotation.x = Math.PI / 2;
    ceil.position.y = WALL_H;
    ceil.receiveShadow = true;
    this.group.add(ceil);

    this.#buildLamps(m);
    this.#buildPipes(m);
    this.#buildDoorFrames(m);
    this.#buildProps(m);
    this.#buildExit(m);
  }

  #buildLamps(m) {
    this.lampMeshes = [];
    for (const t of this.lampPoints) {
      const p = this.tileToWorld(t.x, t.y);
      const { group, panel } = ceilingLamp(m.metal, m.lampPanel.clone());
      group.position.set(p.x, WALL_H - 0.2, p.z);
      if (this.rng() > 0.6) group.rotation.z = (this.rng() - 0.5) * 0.35;  // висит криво
      group.rotation.y = this.rng() > 0.5 ? 0 : Math.PI / 2;
      this.group.add(group);
      this.lampMeshes.push(group);
      this.lampPanels.push(panel);
    }
  }

  #buildPipes(m) {
    // трубы тянутся по длинным прямым участкам
    for (let y = 1; y < GRID - 1; y++) {
      let run = 0;
      for (let x = 1; x <= GRID - 1; x++) {
        if (x < GRID - 1 && !this.isWall(x, y)) { run++; continue; }
        if (run >= 4) {
          const len = run * TILE;
          const startX = this.tileToWorld(x - run, y).x;
          const p = pipe(len, m.metal, 0.07 + this.rng() * 0.04);
          p.position.set(startX + len / 2 - TILE / 2, WALL_H - 0.38, this.tileToWorld(x, y).z);
          this.group.add(p);
        }
        run = 0;
      }
    }
  }

  #buildDoorFrames(m) {
    // проём: проходимая клетка, зажатая стенами с двух сторон
    for (let y = 1; y < GRID - 1; y++) {
      for (let x = 1; x < GRID - 1; x++) {
        if (this.isWall(x, y)) continue;
        const horizontalGap = this.isWall(x, y - 1) && this.isWall(x, y + 1);
        const verticalGap = this.isWall(x - 1, y) && this.isWall(x + 1, y);
        if (!horizontalGap && !verticalGap) continue;
        if (this.rng() > 0.45) continue;

        const p = this.tileToWorld(x, y);
        const frame = doorFrame(m.paintedMetal, TILE - 0.5, WALL_H - 0.55);
        frame.position.set(p.x, 0, p.z);
        if (horizontalGap) frame.rotation.y = Math.PI / 2;
        this.group.add(frame);
      }
    }
  }

  #buildProps(m) {
    const open = this.openTiles().filter(t => !(t.x === 1 && t.y === 1));
    const used = new Set();

    const place = (factory, count, { againstWall = false } = {}) => {
      let placed = 0, guard = 0;
      while (placed < count && guard++ < count * 40) {
        const t = open[(this.rng() * open.length) | 0];
        const key = t.x + ',' + t.y;
        if (used.has(key)) continue;
        if (this.samplePoints.some(s => s.x === t.x && s.y === t.y)) continue;

        const p = this.tileToWorld(t.x, t.y);
        const obj = factory();
        let ox = (this.rng() - 0.5) * 1.1;
        let oz = (this.rng() - 0.5) * 1.1;

        if (againstWall) {
          // прижимаем к стене, чтобы не перегораживать коридор
          if (this.isWall(t.x - 1, t.y)) ox = -HALF_TILE + 0.4;
          else if (this.isWall(t.x + 1, t.y)) ox = HALF_TILE - 0.4;
          else if (this.isWall(t.x, t.y - 1)) oz = -HALF_TILE + 0.4;
          else if (this.isWall(t.x, t.y + 1)) oz = HALF_TILE - 0.4;
          else continue;
        }

        obj.position.set(p.x + ox, 0, p.z + oz);
        obj.rotation.y = this.rng() * Math.PI * 2;
        this.group.add(obj);
        used.add(key);
        placed++;
      }
    };

    place(() => gurney(m.metal, m.fabric, this.rng), 7, { againstWall: true });
    place(() => locker(m.paintedMetal), 6, { againstWall: true });
    place(() => ivStand(m.metal, m.plastic), 7);
    place(() => wheelchair(m.metal, m.fabric), 3);
    place(() => debris(m.paintedMetal, this.rng), 10);
  }

  #buildExit(m) {
    const sp = this.tileToWorld(1, 1);

    const door = new THREE.Mesh(new THREE.BoxGeometry(2.0, 2.65, 0.1), m.paintedMetal);
    door.position.set(sp.x - TILE / 2 + 0.07, 1.33, sp.z);
    door.rotation.y = Math.PI / 2;
    door.castShadow = true;
    this.group.add(door);
    this.exitDoor = door;

    const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.32), m.exitSign);
    sign.position.set(sp.x - TILE / 2 + 0.14, 2.52, sp.z);
    sign.rotation.y = Math.PI / 2;
    this.group.add(sign);
    this.exitSignMesh = sign;

    this.exitPos = new THREE.Vector3(sp.x, 0, sp.z);
    this.exitLight = new THREE.PointLight(0x5fff7a, 0, 12, 1.8);
    this.exitLight.position.set(sp.x, 2.4, sp.z);
    this.group.add(this.exitLight);
  }

  /** Колба с образцом — собирается на материалах этого уровня. */
  makeVial() {
    const m = this.materials;
    return bloodVial(m.glass, m.blood, m.cap);
  }

  // ---------- навигация ----------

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
