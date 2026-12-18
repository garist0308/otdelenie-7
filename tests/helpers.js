import { expect } from '@playwright/test';

/**
 * Открывает игру и ловит ошибки консоли.
 * Возвращает массив, который наполняется по ходу теста.
 */
export async function openGame(page) {
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(String(e)));
  // ?fast=1 выключает постобработку и тени: в headless без него единицы кадров в секунду
  await page.goto('/?fast=1');
  await expect(page.locator('#start')).toHaveClass(/on/);
  // ждём, пока модули поднимутся и уберут заставку загрузки
  await expect(page.locator('#loading')).toBeHidden();
  return errors;
}

/** Начинает забег; seed можно задать, чтобы уровень был предсказуемым. */
export async function startRun(page, seed) {
  // автопауза при уходе из вкладки мешает тестам
  await page.evaluate(() => { window.__noAutoPause = true; });
  if (seed !== undefined) await page.fill('#seed-input', String(seed));
  await page.click('#btn-start');
  await expect(page.locator('#hud')).toHaveClass(/on/);
  await page.waitForFunction(() => window.__dbg && window.__dbg.state === 'playing');
}

/**
 * Ждёт N отрисованных кадров.
 * В headless рендер программный и выдаёт единицы кадров в секунду,
 * поэтому все ожидания в тестах считаются кадрами, а не секундами.
 */
export async function frames(page, n) {
  await page.evaluate((count) => new Promise(res => {
    let i = 0;
    const tick = () => { if (++i >= count) return res(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }), n);
}

/**
 * Ставит игрока на клетку и удерживает, пока счётчик образцов не вырастет.
 * Удержание сделано таймером: цепочка из десятков кадров в программном
 * рендере упирается в таймаут теста.
 */
export async function standOn(page, tile, timeoutMs = 8000) {
  await page.evaluate(({ tile, timeoutMs }) => new Promise(res => {
    const d = window.__dbg;
    const p = d.level.tileToWorld(tile.x, tile.y);
    const before = d.collected;
    const iv = setInterval(() => {
      d.player.position.x = p.x;
      d.player.position.z = p.z;
      if (d.collected > before) { clearInterval(iv); clearTimeout(bail); res(); }
    }, 16);
    const bail = setTimeout(() => { clearInterval(iv); res(); }, timeoutMs);
  }), { tile, timeoutMs });
}

/** Уводит врача в дальний угол, чтобы он не мешал проверке. */
export async function parkMonster(page) {
  await page.evaluate(() => {
    const d = window.__dbg;
    const far = d.level.tileToWorld(17, 17);
    window.__park = setInterval(() => {
      d.monster.position.set(far.x, 0, far.z);
      d.monster.path = [];
    }, 16);
  });
}

export async function releaseMonster(page) {
  await page.evaluate(() => clearInterval(window.__park));
}

/** Пиксели кадра — чтобы отличить отрисованную сцену от чёрного экрана. */
export async function canvasIsNotBlank(page) {
  return page.evaluate(() => {
    const src = document.querySelector('#game canvas');
    const c = document.createElement('canvas');
    c.width = 64; c.height = 48;
    const g = c.getContext('2d');
    g.drawImage(src, 0, 0, 64, 48);
    const d = g.getImageData(0, 0, 64, 48).data;
    let lit = 0;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i] + d[i + 1] + d[i + 2] > 40) lit++;
    }
    return lit;
  });
}
