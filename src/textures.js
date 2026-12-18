// Все текстуры рисуются кодом в canvas 64x64 и не сглаживаются.
// Ноль скачиваемых файлов + та самая «мыльная» каша вблизи, как в играх 1998 года.

import * as THREE from 'three';

const SIZE = 64;

function canvas(fill) {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;
  if (fill) { g.fillStyle = fill; g.fillRect(0, 0, SIZE, SIZE); }
  return { c, g };
}

function toTexture(c, repeat = 1) {
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;        // жёсткие пиксели вблизи
  t.minFilter = THREE.NearestMipmapNearestFilter; // мерцание вдали — тоже часть эстетики
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(repeat, repeat);
  t.anisotropy = 1;
  t.needsUpdate = true;
  return t;
}

// Зерно поверх текстуры — чтобы плоскости не выглядели пластиковыми
function noise(g, amount, alpha = 0.09) {
  for (let i = 0; i < amount; i++) {
    const x = (Math.random() * SIZE) | 0;
    const y = (Math.random() * SIZE) | 0;
    g.fillStyle = `rgba(0,0,0,${alpha})`;
    g.fillRect(x, y, 1, 1);
    g.fillStyle = `rgba(255,255,255,${alpha * 0.6})`;
    g.fillRect((x + 7) % SIZE, (y + 11) % SIZE, 1, 1);
  }
}

function grime(g, color, blobs, maxR) {
  for (let i = 0; i < blobs; i++) {
    const x = Math.random() * SIZE;
    const y = Math.random() * SIZE;
    const r = 2 + Math.random() * maxR;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, color);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }
}

/** Кафель больничной стены: низ — плитка, верх — больная зелёная краска */
export function wallTexture() {
  const { c, g } = canvas('#6f7d60');
  // верхняя краска с потёками
  const grad = g.createLinearGradient(0, 0, 0, SIZE);
  grad.addColorStop(0, '#59654c');
  grad.addColorStop(0.45, '#75836a');
  grad.addColorStop(1, '#8d8f84');
  g.fillStyle = grad;
  g.fillRect(0, 0, SIZE, SIZE);

  // кафельная панель в нижней половине
  g.fillStyle = '#b9b5a2';
  g.fillRect(0, 34, SIZE, 30);
  g.strokeStyle = 'rgba(70,74,62,.55)';
  g.lineWidth = 1;
  for (let x = 0; x <= SIZE; x += 8) {
    g.beginPath(); g.moveTo(x + 0.5, 34); g.lineTo(x + 0.5, SIZE); g.stroke();
  }
  for (let y = 34; y <= SIZE; y += 8) {
    g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(SIZE, y + 0.5); g.stroke();
  }
  // выбитые плитки
  for (let i = 0; i < 5; i++) {
    const x = ((Math.random() * 8) | 0) * 8;
    const y = 34 + ((Math.random() * 4) | 0) * 8;
    g.fillStyle = '#4a4f41';
    g.fillRect(x + 1, y + 1, 7, 7);
  }
  // граница панели
  g.fillStyle = 'rgba(40,44,36,.8)';
  g.fillRect(0, 33, SIZE, 2);

  grime(g, 'rgba(48,40,26,.45)', 10, 9);
  grime(g, 'rgba(90,20,16,.30)', 3, 6);
  noise(g, 500);
  return toTexture(c);
}

/** Затёртый линолеум */
export function floorTexture() {
  const { c, g } = canvas('#4c4f44');
  for (let y = 0; y < SIZE; y += 16) {
    for (let x = 0; x < SIZE; x += 16) {
      const v = 60 + ((Math.random() * 26) | 0);
      g.fillStyle = `rgb(${v},${v + 4},${v - 8})`;
      g.fillRect(x, y, 16, 16);
      g.strokeStyle = 'rgba(20,22,18,.6)';
      g.strokeRect(x + 0.5, y + 0.5, 15, 15);
    }
  }
  grime(g, 'rgba(18,20,14,.55)', 14, 11);
  grime(g, 'rgba(84,18,14,.35)', 4, 7);
  noise(g, 700, 0.12);
  return toTexture(c);
}

/** Потолок с пятнами протечек */
export function ceilingTexture() {
  const { c, g } = canvas('#8a8878');
  for (let y = 0; y < SIZE; y += 32) {
    for (let x = 0; x < SIZE; x += 32) {
      g.fillStyle = Math.random() > 0.5 ? '#827f6f' : '#8f8d7d';
      g.fillRect(x, y, 32, 32);
      g.strokeStyle = 'rgba(40,40,34,.5)';
      g.strokeRect(x + 0.5, y + 0.5, 31, 31);
    }
  }
  grime(g, 'rgba(70,52,22,.5)', 8, 13);
  noise(g, 400);
  return toTexture(c);
}

/** Белый халат — грязный, в пятнах */
export function coatTexture() {
  const { c, g } = canvas('#c9c6bb');
  grime(g, 'rgba(120,110,86,.4)', 9, 10);
  grime(g, 'rgba(96,12,10,.72)', 7, 9);   // кровь
  // пуговицы / полоса застёжки
  g.fillStyle = 'rgba(80,80,72,.55)';
  g.fillRect(30, 0, 2, SIZE);
  noise(g, 420, 0.1);
  return toTexture(c);
}

/** Голова мутировавшего врача: бледная кожа, чёрные провалы глаз */
export function headTexture() {
  const { c, g } = canvas('#9aa189');
  grime(g, 'rgba(60,70,50,.5)', 8, 9);
  grime(g, 'rgba(90,16,14,.5)', 4, 6);
  // глаза
  g.fillStyle = '#0a0a08';
  g.fillRect(12, 24, 12, 9);
  g.fillRect(40, 24, 12, 9);
  // рот-разрез
  g.fillStyle = '#2a0808';
  g.fillRect(20, 44, 24, 6);
  g.fillStyle = '#6e6252';
  for (let x = 21; x < 44; x += 4) g.fillRect(x, 44, 2, 6); // зубы
  noise(g, 300, 0.12);
  return toTexture(c);
}

/** Тёмные брюки */
export function trousersTexture() {
  const { c, g } = canvas('#2f3330');
  grime(g, 'rgba(10,12,10,.6)', 7, 10);
  noise(g, 300);
  return toTexture(c);
}

/** Металл каталок, дверей, рам */
export function metalTexture() {
  const { c, g } = canvas('#5c6060');
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(${90 + Math.random() * 40 | 0},${88 + Math.random() * 30 | 0},80,.35)`;
    g.fillRect(Math.random() * SIZE, Math.random() * SIZE, 1 + Math.random() * 8, 1);
  }
  grime(g, 'rgba(104,54,14,.6)', 10, 9); // ржавчина
  noise(g, 350);
  return toTexture(c);
}

/** Дверь выхода */
export function exitDoorTexture() {
  const { c, g } = canvas('#3f4a3c');
  g.fillStyle = '#4a5745';
  g.fillRect(4, 4, SIZE - 8, SIZE - 8);
  g.strokeStyle = 'rgba(16,20,14,.8)';
  g.strokeRect(4.5, 4.5, SIZE - 9, SIZE - 9);
  // табличка EXIT
  g.fillStyle = '#143d16';
  g.fillRect(16, 12, 32, 13);
  g.fillStyle = '#7ddc86';
  g.font = 'bold 10px monospace';
  g.textAlign = 'center';
  g.fillText('ВЫХОД', 32, 22);
  // ручка
  g.fillStyle = '#9a9684';
  g.fillRect(48, 36, 8, 3);
  grime(g, 'rgba(30,34,24,.5)', 6, 8);
  noise(g, 280);
  return toTexture(c);
}

/**
 * Лицо для скримера. Рисуется один раз в большом разрешении,
 * потом растягивается на весь экран жёсткими пикселями.
 */
export function jumpscareCanvas(w = 320, h = 320) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = false;

  g.fillStyle = '#000'; g.fillRect(0, 0, w, h);

  // череп-овал
  const cx = w / 2, cy = h * 0.52;
  const grad = g.createRadialGradient(cx, cy * 0.85, 10, cx, cy, w * 0.55);
  grad.addColorStop(0, '#b6bfa2');
  grad.addColorStop(0.55, '#79825f');
  grad.addColorStop(1, '#0b0d08');
  g.fillStyle = grad;
  g.beginPath();
  g.ellipse(cx, cy, w * 0.33, h * 0.44, 0, 0, Math.PI * 2);
  g.fill();

  // глазницы
  g.fillStyle = '#000';
  g.beginPath(); g.ellipse(cx - w * 0.14, cy - h * 0.09, w * 0.085, h * 0.075, 0.1, 0, 7); g.fill();
  g.beginPath(); g.ellipse(cx + w * 0.14, cy - h * 0.09, w * 0.085, h * 0.075, -0.1, 0, 7); g.fill();
  // зрачки-точки
  g.fillStyle = '#d9d2c0';
  g.beginPath(); g.arc(cx - w * 0.13, cy - h * 0.08, 3, 0, 7); g.fill();
  g.beginPath(); g.arc(cx + w * 0.15, cy - h * 0.08, 3, 0, 7); g.fill();

  // распахнутый рот
  g.fillStyle = '#1b0404';
  g.beginPath();
  g.ellipse(cx, cy + h * 0.19, w * 0.13, h * 0.17, 0, 0, Math.PI * 2);
  g.fill();
  // зубы
  g.fillStyle = '#cfc6ad';
  for (let i = -3; i <= 3; i++) {
    const tw = w * 0.028;
    g.fillRect(cx + i * tw * 1.25 - tw / 2, cy + h * 0.05, tw, h * 0.055);
    g.fillRect(cx + i * tw * 1.25 - tw / 2, cy + h * 0.29, tw, h * 0.05);
  }

  // кровавые потёки
  g.strokeStyle = 'rgba(128,10,10,.85)';
  for (let i = 0; i < 14; i++) {
    g.lineWidth = 1 + Math.random() * 3;
    const x = cx + (Math.random() - 0.5) * w * 0.6;
    const y = cy + (Math.random() - 0.4) * h * 0.5;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 8, y + 10 + Math.random() * 60); g.stroke();
  }

  // помехи
  const img = g.getImageData(0, 0, w, h);
  const d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 70;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);

  return c;
}
