import { test, expect } from '@playwright/test';
import { openGame, startRun } from './helpers.js';

test.describe('Генерация больницы по коду уровня', () => {
  test('один код даёт одну и ту же планировку, разные коды — разные', async ({ page }) => {
    await openGame(page);
    const res = await page.evaluate(async () => {
      const { Level } = await import('/src/level.js');
      const sig = (L) => JSON.stringify({ g: L.grid, s: L.samplePoints, m: L.monsterStart });
      return {
        same: sig(new Level(4821)) === sig(new Level(4821)),
        different: sig(new Level(4821)) !== sig(new Level(777)),
      };
    });
    expect(res.same).toBe(true);
    expect(res.different).toBe(true);
  });

  test('пустое поле кода даёт случайный уровень', async ({ page }) => {
    await openGame(page);
    await startRun(page);
    const seed = await page.locator('#hud-seed').textContent();
    expect(Number(seed)).toBeGreaterThan(0);
  });

  test('образцов ровно шесть и ни один не лежит на старте', async ({ page }) => {
    await openGame(page);
    const checks = await page.evaluate(async () => {
      const { Level } = await import('/src/level.js');
      const out = [];
      for (const seed of [1, 42, 777, 4821, 9999]) {
        const L = new Level(seed);
        out.push({
          seed,
          count: L.samplePoints.length,
          minDistanceFromStart: Math.min(
            ...L.samplePoints.map(s => Math.abs(s.x - 1) + Math.abs(s.y - 1)),
          ),
          unique: new Set(L.samplePoints.map(s => `${s.x},${s.y}`)).size,
        });
      }
      return out;
    });
    for (const c of checks) {
      expect(c.count, `код ${c.seed}`).toBe(6);
      expect(c.unique, `код ${c.seed}`).toBe(6);
      expect(c.minDistanceFromStart, `код ${c.seed}`).toBeGreaterThan(7);
    }
  });

  test('до каждого образца и до врача есть путь от старта', async ({ page }) => {
    await openGame(page);
    const unreachable = await page.evaluate(async () => {
      const { Level } = await import('/src/level.js');
      const bad = [];
      for (const seed of [1, 42, 777, 4821, 9999]) {
        const L = new Level(seed);
        const targets = [...L.samplePoints, L.monsterStart];
        for (const t of targets) {
          if (L.findPath(L.startTile, { x: t.x, y: t.y }).length === 0) {
            bad.push({ seed, t });
          }
        }
      }
      return bad;
    });
    expect(unreachable).toEqual([]);
  });

  test('лабиринт обнесён стеной по периметру', async ({ page }) => {
    await openGame(page);
    const leaks = await page.evaluate(async () => {
      const { Level, GRID } = await import('/src/level.js');
      const L = new Level(4821);
      const holes = [];
      for (let i = 0; i < GRID; i++) {
        if (!L.isWall(i, 0)) holes.push(['top', i]);
        if (!L.isWall(i, GRID - 1)) holes.push(['bottom', i]);
        if (!L.isWall(0, i)) holes.push(['left', i]);
        if (!L.isWall(GRID - 1, i)) holes.push(['right', i]);
      }
      return holes;
    });
    expect(leaks).toEqual([]);
  });
});
