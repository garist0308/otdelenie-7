// Все материалы рисуются кодом: цвет, рельеф и шероховатость.
// Ни одного скачиваемого файла, но выглядеть должно как нормальные ассеты.
//
// Для каждой поверхности делается три карты:
//   albedo    — цвет
//   height    — из неё считается карта нормалей (швы, сколы, стыки плит)
//   roughness — где блестит, а где матовое (лужи, затёртый линолеум)

import * as THREE from 'three';

const SIZE = 256;

function makeCanvas(size = SIZE) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function ctx2d(c) {
  const g = c.getContext('2d', { willReadFrequently: true });
  return g;
}

function finish(canvas, { repeat = 1, nearest = false } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  if (nearest) {
    t.magFilter = THREE.NearestFilter;
    t.minFilter = THREE.NearestMipmapLinearFilter;
    t.anisotropy = 1;
  } else {
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.anisotropy = 8;
  }
  t.needsUpdate = true;
  return t;
}

/** Карта нормалей из карты высот (оператор Собеля). */
function normalFromHeight(heightCanvas, strength = 2.2) {
  const size = heightCanvas.width;
  const src = ctx2d(heightCanvas).getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const g = ctx2d(out);
  const img = g.createImageData(size, size);
  const d = img.data;
  const h = (x, y) => {
    const xx = (x + size) % size;
    const yy = (y + size) % size;
    return src[(yy * size + xx) * 4] / 255;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
      const dy = (h(x, y - 1) - h(x, y + 1)) * strength;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      d[i] = ((dx / len) * 0.5 + 0.5) * 255;
      d[i + 1] = ((dy / len) * 0.5 + 0.5) * 255;
      d[i + 2] = ((1 / len) * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  g.putImageData(img, 0, 0);
  return out;
}

/** Карта шероховатости из яркости: грязное и тёмное — матовое. */
function roughnessFromAlbedo(albedoCanvas, { base = 0.75, contrast = 0.35 } = {}) {
  const size = albedoCanvas.width;
  const src = ctx2d(albedoCanvas).getImageData(0, 0, size, size).data;
  const out = makeCanvas(size);
  const g = ctx2d(out);
  const img = g.createImageData(size, size);
  const d = img.data;
  for (let i = 0; i < src.length; i += 4) {
    const lum = (src[i] * 0.299 + src[i + 1] * 0.587 + src[i + 2] * 0.114) / 255;
    const r = Math.min(1, Math.max(0, base + (1 - lum) * contrast));
    d[i] = d[i + 1] = d[i + 2] = r * 255;
    d[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

// ---------- кисти ----------

function fbmNoise(g, size, { scale = 4, alpha = 0.08, octaves = 4, dark = true }) {
  // Дешёвый заменитель шума Перлина: несколько слоёв случайных пятен.
  for (let o = 0; o < octaves; o++) {
    const cells = scale * Math.pow(2, o);
    const step = size / cells;
    const a = alpha / (o + 1);
    for (let y = 0; y < cells; y++) {
      for (let x = 0; x < cells; x++) {
        const v = Math.random();
        g.fillStyle = dark
          ? `rgba(0,0,0,${(a * v).toFixed(4)})`
          : `rgba(255,255,255,${(a * v).toFixed(4)})`;
        g.fillRect(x * step, y * step, step, step);
      }
    }
  }
}

function speckle(g, size, count, colors, maxR = 2) {
  for (let i = 0; i < count; i++) {
    g.fillStyle = colors[(Math.random() * colors.length) | 0];
    const r = 0.4 + Math.random() * maxR;
    g.beginPath();
    g.arc(Math.random() * size, Math.random() * size, r, 0, Math.PI * 2);
    g.fill();
  }
}

function stains(g, size, color, count, maxR) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = maxR * (0.3 + Math.random() * 0.7);
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(0.6, color.replace(/[\d.]+\)$/, '0.35)'));
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }
}

/** Подтёки сверху вниз — вода, ржавчина, кровь. */
function drips(g, size, color, count) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size * 0.5;
    const len = size * (0.1 + Math.random() * 0.4);
    const w = 1 + Math.random() * 3;
    const grad = g.createLinearGradient(x, y, x, y + len);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x, y, w, len);
    g.beginPath();
    g.arc(x + w / 2, y, w * 1.4, 0, Math.PI * 2);
    g.fillStyle = color;
    g.fill();
  }
}

function cracks(g, size, color, count, width = 1) {
  g.strokeStyle = color;
  for (let i = 0; i < count; i++) {
    let x = Math.random() * size;
    let y = Math.random() * size;
    g.lineWidth = width * (0.5 + Math.random());
    g.beginPath();
    g.moveTo(x, y);
    const steps = 4 + ((Math.random() * 6) | 0);
    for (let s = 0; s < steps; s++) {
      x += (Math.random() - 0.5) * size * 0.14;
      y += (Math.random() - 0.5) * size * 0.14;
      g.lineTo(x, y);
    }
    g.stroke();
  }
}

// ---------- кафель больничной стены ----------
// Низ — плитка 20 см, верх — больная зелёная краска, между ними бордюр.

export function wallMaterialMaps() {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  const TILE_PX = SIZE / 8;         // 8 плиток по ширине
  const SPLIT = SIZE * 0.52;        // граница плитки и краски

  // --- краска сверху
  const paint = ga.createLinearGradient(0, 0, 0, SPLIT);
  paint.addColorStop(0, '#6d7a62');
  paint.addColorStop(0.7, '#7d8a70');
  paint.addColorStop(1, '#889377');
  ga.fillStyle = paint;
  ga.fillRect(0, 0, SIZE, SPLIT);
  gh.fillStyle = '#8a8a8a';
  gh.fillRect(0, 0, SIZE, SPLIT);

  // облупившаяся краска: пятна голого бетона
  for (let i = 0; i < 18; i++) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SPLIT;
    const r = 3 + Math.random() * 14;
    ga.fillStyle = `rgba(150,146,130,${0.25 + Math.random() * 0.4})`;
    ga.beginPath();
    ga.ellipse(x, y, r, r * (0.5 + Math.random()), Math.random() * 3, 0, 7);
    ga.fill();
    gh.fillStyle = 'rgba(0,0,0,.45)';   // отвалившаяся краска — углубление
    gh.beginPath();
    gh.ellipse(x, y, r, r * (0.5 + Math.random()), Math.random() * 3, 0, 7);
    gh.fill();
  }

  // --- плитка снизу
  ga.fillStyle = '#c3bfac';
  ga.fillRect(0, SPLIT, SIZE, SIZE - SPLIT);
  gh.fillStyle = '#d2d2d2';
  gh.fillRect(0, SPLIT, SIZE, SIZE - SPLIT);

  for (let y = SPLIT; y < SIZE; y += TILE_PX) {
    for (let x = 0; x < SIZE; x += TILE_PX) {
      // каждая плитка чуть своего оттенка
      const v = 186 + ((Math.random() * 26) | 0);
      ga.fillStyle = `rgb(${v},${v - 3},${v - 18})`;
      ga.fillRect(x + 1.5, SPLIT === y ? y + 1.5 : y + 1.5, TILE_PX - 3, TILE_PX - 3);

      // выбитые плитки
      if (Math.random() < 0.07) {
        ga.fillStyle = '#4e5245';
        ga.fillRect(x + 1.5, y + 1.5, TILE_PX - 3, TILE_PX - 3);
        gh.fillStyle = '#2a2a2a';
        gh.fillRect(x + 1.5, y + 1.5, TILE_PX - 3, TILE_PX - 3);
      } else {
        gh.fillStyle = '#e6e6e6';
        gh.fillRect(x + 1.5, y + 1.5, TILE_PX - 3, TILE_PX - 3);
      }
    }
  }
  // швы между плитками — тёмные и утопленные
  ga.strokeStyle = 'rgba(84,86,72,.75)';
  gh.strokeStyle = 'rgba(40,40,40,1)';
  ga.lineWidth = gh.lineWidth = 3;
  for (let x = 0; x <= SIZE; x += TILE_PX) {
    ga.beginPath(); ga.moveTo(x, SPLIT); ga.lineTo(x, SIZE); ga.stroke();
    gh.beginPath(); gh.moveTo(x, SPLIT); gh.lineTo(x, SIZE); gh.stroke();
  }
  for (let y = SPLIT; y <= SIZE; y += TILE_PX) {
    ga.beginPath(); ga.moveTo(0, y); ga.lineTo(SIZE, y); ga.stroke();
    gh.beginPath(); gh.moveTo(0, y); gh.lineTo(SIZE, y); gh.stroke();
  }

  // --- бордюр на стыке
  ga.fillStyle = '#4b5343';
  ga.fillRect(0, SPLIT - 5, SIZE, 7);
  gh.fillStyle = '#ffffff';
  gh.fillRect(0, SPLIT - 5, SIZE, 7);

  // --- грязь поверх всего
  stains(ga, SIZE, 'rgba(62,52,30,0.5)', 10, 46);
  stains(ga, SIZE, 'rgba(96,20,16,0.42)', 4, 30);
  drips(ga, SIZE, 'rgba(70,56,26,0.5)', 7);
  drips(ga, SIZE, 'rgba(104,16,14,0.45)', 2);
  cracks(ga, SIZE, 'rgba(50,50,44,.5)', 5);
  cracks(gh, SIZE, 'rgba(0,0,0,.8)', 5);
  fbmNoise(ga, SIZE, { scale: 8, alpha: 0.1 });
  speckle(ga, SIZE, 900, ['rgba(0,0,0,.12)', 'rgba(255,255,255,.06)'], 1.3);
  fbmNoise(gh, SIZE, { scale: 16, alpha: 0.05 });

  return {
    albedo,
    normal: normalFromHeight(height, 2.6),
    roughness: roughnessFromAlbedo(albedo, { base: 0.55, contrast: 0.4 }),
  };
}

// ---------- затёртый линолеум ----------

export function floorMaterialMaps() {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  ga.fillStyle = '#525a4c';
  ga.fillRect(0, 0, SIZE, SIZE);
  gh.fillStyle = '#c8c8c8';
  gh.fillRect(0, 0, SIZE, SIZE);

  // плиты линолеума 50 см
  const P = SIZE / 4;
  for (let y = 0; y < SIZE; y += P) {
    for (let x = 0; x < SIZE; x += P) {
      const v = 76 + ((Math.random() * 20) | 0);
      ga.fillStyle = `rgb(${v},${v + 6},${v - 6})`;
      ga.fillRect(x, y, P, P);
      // мраморные разводы внутри плиты
      for (let i = 0; i < 26; i++) {
        ga.strokeStyle = `rgba(${v + 30},${v + 36},${v + 20},.14)`;
        ga.lineWidth = 0.7 + Math.random() * 1.6;
        ga.beginPath();
        const sx = x + Math.random() * P;
        const sy = y + Math.random() * P;
        ga.moveTo(sx, sy);
        ga.quadraticCurveTo(
          sx + (Math.random() - 0.5) * P, sy + (Math.random() - 0.5) * P,
          sx + (Math.random() - 0.5) * P, sy + (Math.random() - 0.5) * P,
        );
        ga.stroke();
      }
    }
  }
  // стыки плит
  ga.strokeStyle = 'rgba(26,30,24,.75)';
  gh.strokeStyle = 'rgba(30,30,30,1)';
  ga.lineWidth = gh.lineWidth = 2;
  for (let i = 0; i <= SIZE; i += P) {
    ga.beginPath(); ga.moveTo(i, 0); ga.lineTo(i, SIZE); ga.stroke();
    ga.beginPath(); ga.moveTo(0, i); ga.lineTo(SIZE, i); ga.stroke();
    gh.beginPath(); gh.moveTo(i, 0); gh.lineTo(i, SIZE); gh.stroke();
    gh.beginPath(); gh.moveTo(0, i); gh.lineTo(SIZE, i); gh.stroke();
  }

  stains(ga, SIZE, 'rgba(18,22,14,0.6)', 14, 54);
  stains(ga, SIZE, 'rgba(88,16,12,0.45)', 5, 34);
  cracks(ga, SIZE, 'rgba(24,26,20,.55)', 7, 1.4);
  fbmNoise(ga, SIZE, { scale: 6, alpha: 0.12 });
  speckle(ga, SIZE, 1400, ['rgba(0,0,0,.14)', 'rgba(220,220,200,.05)'], 1.5);

  // лужи: гладкие и блестящие — делаем отдельную карту шероховатости
  const rough = roughnessFromAlbedo(albedo, { base: 0.5, contrast: 0.35 });
  const gr = ctx2d(rough);
  for (let i = 0; i < 6; i++) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    const r = 10 + Math.random() * 34;
    const grad = gr.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, 'rgba(20,20,20,1)');     // почти зеркало
    grad.addColorStop(1, 'rgba(128,128,128,0)');
    gr.fillStyle = grad;
    gr.beginPath(); gr.arc(x, y, r, 0, 7); gr.fill();
  }

  return { albedo, normal: normalFromHeight(height, 1.6), roughness: rough };
}

// ---------- потолок: подвесные панели и рейки ----------

export function ceilingMaterialMaps() {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  const P = SIZE / 2;               // панель 60 см
  ga.fillStyle = '#8f8d7c';
  ga.fillRect(0, 0, SIZE, SIZE);
  gh.fillStyle = '#c0c0c0';
  gh.fillRect(0, 0, SIZE, SIZE);

  for (let y = 0; y < SIZE; y += P) {
    for (let x = 0; x < SIZE; x += P) {
      const missing = Math.random() < 0.16;        // выпавшая панель
      if (missing) {
        ga.fillStyle = '#15171a';
        ga.fillRect(x + 4, y + 4, P - 8, P - 8);
        gh.fillStyle = '#1a1a1a';
        gh.fillRect(x + 4, y + 4, P - 8, P - 8);
        continue;
      }
      const v = 138 + ((Math.random() * 18) | 0);
      ga.fillStyle = `rgb(${v},${v - 2},${v - 16})`;
      ga.fillRect(x + 4, y + 4, P - 8, P - 8);
      gh.fillStyle = '#e8e8e8';
      gh.fillRect(x + 4, y + 4, P - 8, P - 8);
      // перфорация акустической плиты
      for (let i = 0; i < 90; i++) {
        ga.fillStyle = 'rgba(70,70,62,.25)';
        ga.fillRect(x + 6 + Math.random() * (P - 14), y + 6 + Math.random() * (P - 14), 2, 2);
      }
    }
  }
  // металлические рейки каркаса
  ga.fillStyle = '#9fa08f';
  gh.fillStyle = '#ffffff';
  for (let i = 0; i <= SIZE; i += P) {
    ga.fillRect(i - 3, 0, 6, SIZE);
    ga.fillRect(0, i - 3, SIZE, 6);
    gh.fillRect(i - 3, 0, 6, SIZE);
    gh.fillRect(0, i - 3, SIZE, 6);
  }

  stains(ga, SIZE, 'rgba(84,58,20,0.55)', 9, 50);   // протечки
  drips(ga, SIZE, 'rgba(70,48,18,0.4)', 5);
  fbmNoise(ga, SIZE, { scale: 6, alpha: 0.1 });

  return {
    albedo,
    normal: normalFromHeight(height, 2.0),
    roughness: roughnessFromAlbedo(albedo, { base: 0.85, contrast: 0.15 }),
  };
}

// ---------- бетон: шахты, технические зоны ----------

export function concreteMaterialMaps() {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  ga.fillStyle = '#6e6e68';
  ga.fillRect(0, 0, SIZE, SIZE);
  gh.fillStyle = '#9a9a9a';
  gh.fillRect(0, 0, SIZE, SIZE);

  fbmNoise(ga, SIZE, { scale: 4, alpha: 0.16, octaves: 5 });
  fbmNoise(gh, SIZE, { scale: 8, alpha: 0.1, octaves: 4 });
  speckle(ga, SIZE, 2200, ['rgba(0,0,0,.14)', 'rgba(255,255,255,.08)'], 2);
  cracks(ga, SIZE, 'rgba(40,40,38,.6)', 10, 1.6);
  cracks(gh, SIZE, 'rgba(0,0,0,.9)', 10, 1.6);
  stains(ga, SIZE, 'rgba(40,34,20,0.5)', 10, 50);
  drips(ga, SIZE, 'rgba(96,52,16,0.45)', 6);       // ржавые подтёки

  return {
    albedo,
    normal: normalFromHeight(height, 2.4),
    roughness: roughnessFromAlbedo(albedo, { base: 0.9, contrast: 0.1 }),
  };
}

// ---------- крашеный металл: каталки, шкафы, двери ----------

export function metalMaterialMaps(baseColor = '#7b8279') {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  ga.fillStyle = baseColor;
  ga.fillRect(0, 0, SIZE, SIZE);
  gh.fillStyle = '#bbbbbb';
  gh.fillRect(0, 0, SIZE, SIZE);

  // шлифовка вдоль
  for (let i = 0; i < 700; i++) {
    const y = Math.random() * SIZE;
    ga.strokeStyle = `rgba(255,255,255,${(Math.random() * 0.05).toFixed(3)})`;
    ga.lineWidth = 0.6 + Math.random();
    ga.beginPath(); ga.moveTo(0, y); ga.lineTo(SIZE, y + (Math.random() - 0.5) * 4); ga.stroke();
  }
  // ржавчина
  stains(ga, SIZE, 'rgba(118,56,14,0.72)', 14, 40);
  stains(ga, SIZE, 'rgba(70,32,8,0.6)', 8, 22);
  for (let i = 0; i < 26; i++) {       // сколы краски до металла
    const x = Math.random() * SIZE, y = Math.random() * SIZE;
    const r = 2 + Math.random() * 7;
    ga.fillStyle = 'rgba(150,148,140,.5)';
    ga.beginPath(); ga.ellipse(x, y, r, r * 0.7, Math.random() * 3, 0, 7); ga.fill();
    gh.fillStyle = 'rgba(0,0,0,.5)';
    gh.beginPath(); gh.ellipse(x, y, r, r * 0.7, Math.random() * 3, 0, 7); gh.fill();
  }
  fbmNoise(ga, SIZE, { scale: 8, alpha: 0.08 });

  return {
    albedo,
    normal: normalFromHeight(height, 1.8),
    roughness: roughnessFromAlbedo(albedo, { base: 0.42, contrast: 0.45 }),
  };
}

// ---------- врач ----------

export function coatMaterialMaps() {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  ga.fillStyle = '#9b9890';
  ga.fillRect(0, 0, SIZE, SIZE);
  gh.fillStyle = '#9a9a9a';
  gh.fillRect(0, 0, SIZE, SIZE);

  // переплетение ткани
  for (let i = 0; i < SIZE; i += 2) {
    ga.fillStyle = 'rgba(0,0,0,.035)';
    ga.fillRect(i, 0, 1, SIZE);
    ga.fillRect(0, i, SIZE, 1);
    gh.fillStyle = 'rgba(0,0,0,.08)';
    gh.fillRect(i, 0, 1, SIZE);
  }
  // складки
  for (let i = 0; i < 9; i++) {
    const x = Math.random() * SIZE;
    const grad = gh.createLinearGradient(x - 6, 0, x + 6, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(255,255,255,.5)');
    grad.addColorStop(1, 'rgba(0,0,0,.4)');
    gh.fillStyle = grad;
    gh.fillRect(x - 6, 0, 12, SIZE);
  }

  stains(ga, SIZE, 'rgba(96,88,66,0.6)', 16, 44);
  stains(ga, SIZE, 'rgba(92,10,8,0.85)', 9, 34);      // кровь
  drips(ga, SIZE, 'rgba(104,12,10,0.8)', 8);
  speckle(ga, SIZE, 260, ['rgba(96,10,8,.75)', 'rgba(60,6,6,.6)'], 2.4);
  fbmNoise(ga, SIZE, { scale: 6, alpha: 0.09 });

  return {
    albedo,
    normal: normalFromHeight(height, 1.4),
    roughness: roughnessFromAlbedo(albedo, { base: 0.97, contrast: 0.03 }),
  };
}

export function headMaterialMaps() {
  const albedo = makeCanvas();
  const height = makeCanvas();
  const ga = ctx2d(albedo);
  const gh = ctx2d(height);

  // болезненная серо-зелёная кожа
  const grad = ga.createLinearGradient(0, 0, 0, SIZE);
  grad.addColorStop(0, '#7d836c');
  grad.addColorStop(0.6, '#6e7560');
  grad.addColorStop(1, '#565c4b');
  ga.fillStyle = grad;
  ga.fillRect(0, 0, SIZE, SIZE);
  gh.fillStyle = '#a0a0a0';
  gh.fillRect(0, 0, SIZE, SIZE);

  // текстура кожи: поры и вздутия
  speckle(ga, SIZE, 1800, ['rgba(60,66,48,.2)', 'rgba(180,186,160,.12)'], 1.6);
  for (let i = 0; i < 40; i++) {       // нарывы
    const x = Math.random() * SIZE, y = Math.random() * SIZE;
    const r = 2 + Math.random() * 7;
    ga.fillStyle = `rgba(${110 + Math.random() * 40 | 0},${60 + Math.random() * 30 | 0},50,.4)`;
    ga.beginPath(); ga.arc(x, y, r, 0, 7); ga.fill();
    gh.fillStyle = 'rgba(255,255,255,.5)';
    gh.beginPath(); gh.arc(x, y, r, 0, 7); gh.fill();
  }
  // швы хирургических разрезов
  ga.strokeStyle = 'rgba(70,16,14,.8)';
  ga.lineWidth = 2;
  for (let s = 0; s < 3; s++) {
    const y = 40 + Math.random() * (SIZE - 80);
    ga.beginPath(); ga.moveTo(20, y); ga.lineTo(SIZE - 20, y + (Math.random() - 0.5) * 30); ga.stroke();
    for (let x = 24; x < SIZE - 24; x += 10) {
      ga.beginPath();
      ga.moveTo(x, y - 5); ga.lineTo(x + 4, y + 5);
      ga.stroke();
    }
  }
  stains(ga, SIZE, 'rgba(86,14,12,0.5)', 5, 26);
  fbmNoise(ga, SIZE, { scale: 5, alpha: 0.1 });

  return {
    albedo,
    normal: normalFromHeight(height, 2.2),
    roughness: roughnessFromAlbedo(albedo, { base: 0.62, contrast: 0.25 }),
  };
}

/**
 * Лицо врача: рисуется отдельной текстурой на передней грани головы.
 * Из этого же изображения делается скример.
 */
export function faceCanvas(size = 512) {
  const c = makeCanvas(size);
  const g = ctx2d(c);
  const S = size;

  // кожа
  const skin = g.createRadialGradient(S / 2, S * 0.45, S * 0.1, S / 2, S * 0.5, S * 0.62);
  skin.addColorStop(0, '#949a7e');
  skin.addColorStop(0.65, '#747a60');
  skin.addColorStop(1, '#4a5040');
  g.fillStyle = skin;
  g.fillRect(0, 0, S, S);

  speckle(g, S, 2400, ['rgba(50,56,40,.22)', 'rgba(190,196,170,.1)'], 1.8);

  // глазницы — глубокие тёмные провалы
  const eye = (cx, cy, r) => {
    const grad = g.createRadialGradient(cx, cy, 1, cx, cy, r);
    grad.addColorStop(0, '#000000');
    grad.addColorStop(0.72, '#0b0d08');
    grad.addColorStop(1, 'rgba(20,24,16,0)');
    g.fillStyle = grad;
    g.beginPath(); g.ellipse(cx, cy, r, r * 0.82, 0, 0, 7); g.fill();
    // крошечный зрачок — взгляд
    g.fillStyle = '#cfd6bb';
    g.beginPath(); g.arc(cx + r * 0.08, cy, r * 0.1, 0, 7); g.fill();
  };
  eye(S * 0.33, S * 0.42, S * 0.12);
  eye(S * 0.67, S * 0.42, S * 0.12);

  // нос — провал
  g.fillStyle = 'rgba(14,16,10,.85)';
  g.beginPath();
  g.moveTo(S * 0.5, S * 0.46);
  g.lineTo(S * 0.44, S * 0.62);
  g.lineTo(S * 0.56, S * 0.62);
  g.closePath();
  g.fill();

  // рот: разрез от уха до уха, зашитый грубыми стежками
  g.fillStyle = '#1d0606';
  g.beginPath();
  g.ellipse(S * 0.5, S * 0.75, S * 0.26, S * 0.08, 0, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#cfc5a8';
  for (let i = -5; i <= 5; i++) {
    const w = S * 0.03;
    g.fillRect(S * 0.5 + i * w * 1.35 - w / 2, S * 0.70, w, S * 0.035);
    g.fillRect(S * 0.5 + i * w * 1.35 - w / 2, S * 0.785, w, S * 0.03);
  }
  g.strokeStyle = 'rgba(60,12,10,.9)';
  g.lineWidth = S * 0.008;
  for (let i = -5; i <= 5; i++) {
    const x = S * 0.5 + i * S * 0.045;
    g.beginPath(); g.moveTo(x, S * 0.70); g.lineTo(x + S * 0.02, S * 0.80); g.stroke();
  }

  // кровь
  drips(g, S, 'rgba(110,10,10,0.8)', 10);
  stains(g, S, 'rgba(90,10,8,0.5)', 6, S * 0.1);

  return c;
}

export function faceTexture() {
  return finish(faceCanvas(512));
}

/** Табличка выхода — светится сама, поэтому идёт в emissive. */
export function exitSignMaps() {
  const albedo = makeCanvas(256);
  const g = ctx2d(albedo);
  g.fillStyle = '#071008';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#123a16';
  g.fillRect(8, 86, 240, 84);
  g.fillStyle = '#9dffb0';
  g.font = 'bold 54px "Courier New", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('ВЫХОД', 128, 128);
  // стрелка
  g.beginPath();
  g.moveTo(40, 128); g.lineTo(62, 112); g.lineTo(62, 144);
  g.closePath(); g.fill();
  speckle(g, 256, 300, ['rgba(0,0,0,.25)'], 1.4);
  return { albedo };
}

// ---------- сборка материалов ----------

/**
 * Собирает MeshStandardMaterial из набора карт.
 * retro=true — возвращает плоский материал в духе 1998-го: без рельефа,
 * с жёсткими пикселями.
 */
export function buildMaterial(maps, {
  repeat = 1, retro = false, normalScale = 1, extra = {},
} = {}) {
  const map = finish(maps.albedo, { repeat, nearest: retro });

  if (retro) {
    return new THREE.MeshLambertMaterial({ map, ...extra });
  }

  const mat = new THREE.MeshStandardMaterial({
    map,
    normalMap: maps.normal ? finish(maps.normal, { repeat }) : null,
    roughnessMap: maps.roughness ? finish(maps.roughness, { repeat }) : null,
    metalness: 0.0,
    roughness: 1.0,
    ...extra,
  });
  if (mat.normalMap) mat.normalScale.set(normalScale, normalScale);
  return mat;
}
