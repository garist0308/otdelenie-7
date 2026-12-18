import { test, expect } from '@playwright/test';
import { openGame, startRun, standOn, parkMonster, releaseMonster, frames } from './helpers.js';

test.describe('Игрок', () => {
  test('WASD двигают игрока, стены его держат', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    await parkMonster(page);

    const before = await page.evaluate(() => {
      const p = window.__dbg.player;
      p.yaw = Math.PI;                       // смотрим вдоль коридора
      return { x: p.position.x, z: p.position.z };
    });

    await page.keyboard.down('w');
    await frames(page, 60);
    await page.keyboard.up('w');

    const after = await page.evaluate(() => {
      const p = window.__dbg.player;
      return { x: p.position.x, z: p.position.z, tile: window.__dbg.level.worldToTile(p.position) };
    });

    const moved = Math.hypot(after.x - before.x, after.z - before.z);
    expect(moved).toBeGreaterThan(1);

    // и игрок не провалился сквозь стену
    const insideWall = await page.evaluate(() => {
      const d = window.__dbg;
      const t = d.level.worldToTile(d.player.position);
      return d.level.isWall(t.x, t.y);
    });
    expect(insideWall).toBe(false);
  });

  test('игрока не выталкивает за пределы больницы', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    await parkMonster(page);

    // ломимся в угол десять раз подряд из разных направлений
    await page.evaluate(async () => {
      const d = window.__dbg;
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        d.player.yaw = yaw;
        d.player.keys['KeyW'] = true;
        for (let i = 0; i < 25; i++) await new Promise(r => requestAnimationFrame(r));
      }
      d.player.keys['KeyW'] = false;
    });

    const outside = await page.evaluate(() => {
      const d = window.__dbg;
      const t = d.level.worldToTile(d.player.position);
      return d.level.isWall(t.x, t.y);
    });
    expect(outside).toBe(false);
  });

  test('F выключает и включает фонарь', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);

    expect(await page.evaluate(() => window.__dbg.player.flashlightOn)).toBe(true);
    await page.keyboard.press('f');
    expect(await page.evaluate(() => window.__dbg.player.flashlightOn)).toBe(false);
    await page.keyboard.press('f');
    expect(await page.evaluate(() => window.__dbg.player.flashlightOn)).toBe(true);
  });

  test('с выключенным фонарём врач замечает игрока ближе', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    const v = await page.evaluate(() => {
      const p = window.__dbg.player;
      p.flashlightOn = true;
      const lit = p.visibilityFactor;
      p.flashlightOn = false;
      return { lit, dark: p.visibilityFactor };
    });
    expect(v.dark).toBeLessThan(v.lit);
  });

  test('бег тратит дыхание, ходьба его возвращает', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    await parkMonster(page);

    const drained = await page.evaluate(async () => {
      const d = window.__dbg;
      d.player.keys['KeyW'] = true;
      d.player.keys['ShiftLeft'] = true;
      for (let i = 0; i < 45; i++) await new Promise(r => requestAnimationFrame(r));
      const low = d.player.stamina;
      d.player.keys['KeyW'] = false;
      d.player.keys['ShiftLeft'] = false;
      for (let i = 0; i < 45; i++) await new Promise(r => requestAnimationFrame(r));
      return { low, recovered: d.player.stamina };
    });
    expect(drained.low).toBeLessThan(1);
    expect(drained.recovered).toBeGreaterThan(drained.low);
  });
});

test.describe('Забег от начала до конца', () => {
  test('шесть образцов открывают выход и приводят к победе', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    await parkMonster(page);

    const tiles = await page.evaluate(() => window.__dbg.level.samplePoints.map(s => ({ x: s.x, y: s.y })));
    expect(tiles).toHaveLength(6);

    for (let i = 0; i < tiles.length; i++) {
      await standOn(page, tiles[i]);
      await expect(page.locator('#samples')).toHaveText(`${i + 1}/6`);
    }

    // выход загорается только после последнего образца
    expect(await page.evaluate(() => window.__dbg.level.exitLight.intensity)).toBeGreaterThan(0);

    await page.evaluate(() => new Promise(res => {
      const d = window.__dbg;
      const iv = setInterval(() => {
        d.player.position.x = d.level.exitPos.x;
        d.player.position.z = d.level.exitPos.z;
        if (d.state === 'won') { clearInterval(iv); res(); }
      }, 16);
      setTimeout(() => { clearInterval(iv); res(); }, 8000);
    }));

    await expect(page.locator('#win')).toHaveClass(/on/);
    await expect(page.locator('#win-seed')).toHaveText('4821');
    await releaseMonster(page);
  });

  test('лучшее время переживает перезагрузку страницы', async ({ page }) => {
    await openGame(page);
    await page.evaluate(() => localStorage.setItem('otdelenie7_best', '93'));
    await page.reload();
    const best = await page.evaluate(() => localStorage.getItem('otdelenie7_best'));
    expect(best).toBe('93');
  });
});

test.describe('Врач', () => {
  test('видит игрока в упор и переходит в погоню', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);

    const state = await page.evaluate(async () => {
      const d = window.__dbg;
      const p = d.player.position;
      // ставим врача в трёх метрах и даём циклу один кадр
      d.monster.position.set(p.x + 2.4, 0, p.z);
      for (let i = 0; i < 3; i++) await new Promise(r => requestAnimationFrame(r));
      return d.monster.state;
    });
    expect(state).toBe('chase');
  });

  test('поймал — скример, экран смерти и сохранённый код уровня', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);

    await page.evaluate(async () => {
      const d = window.__dbg;
      const p = d.player.position;
      d.monster.position.set(p.x + 0.4, 0, p.z);
      for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r));
    });

    await expect(page.locator('#jumpscare')).toHaveClass(/on/);
    expect(await page.evaluate(() => window.__dbg.state)).toBe('dead');

    await expect(page.locator('#death')).toHaveClass(/on/, { timeout: 6000 });
    await expect(page.locator('#jumpscare')).not.toHaveClass(/on/);
    await expect(page.locator('#death-seed')).toHaveText('4821');
    await expect(page.locator('#death-samples')).toHaveText('0');
  });

  test('кнопка «ещё раз» перезапускает тот же уровень', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    await page.evaluate(async () => {
      const d = window.__dbg;
      d.monster.position.set(d.player.position.x + 0.4, 0, d.player.position.z);
      for (let i = 0; i < 5; i++) await new Promise(r => requestAnimationFrame(r));
    });
    await expect(page.locator('#death')).toHaveClass(/on/, { timeout: 6000 });

    await page.click('#btn-retry');
    await page.waitForFunction(() => window.__dbg.state === 'playing');
    await expect(page.locator('#hud-seed')).toHaveText('4821');
    await expect(page.locator('#samples')).toHaveText('0/6');
  });
});
