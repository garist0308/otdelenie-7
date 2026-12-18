import { test, expect } from '@playwright/test';
import { openGame, startRun, canvasIsNotBlank } from './helpers.js';

test.describe('Стартовый экран и запуск', () => {
  test('меню показывает название и управление', async ({ page }) => {
    await openGame(page);
    await expect(page).toHaveTitle('ОТДЕЛЕНИЕ 7');
    await expect(page.locator('#start h1')).toContainText('ОТДЕЛЕНИЕ');
    await expect(page.getByRole('button', { name: 'НАЧАТЬ СПУСК' })).toBeVisible();
    await expect(page.locator('#start .controls')).toContainText('WASD');
    await expect(page.locator('#hud')).not.toHaveClass(/on/);
  });

  test('запуск прячет меню, показывает HUD и рисует сцену', async ({ page }) => {
    const errors = await openGame(page);
    await startRun(page, 4821);

    await expect(page.locator('#start')).not.toHaveClass(/on/);
    await expect(page.locator('#samples')).toHaveText('0/6');
    await expect(page.locator('#hud-seed')).toHaveText('4821');

    // сцена действительно отрисована, а не осталась чёрным прямоугольником
    expect(await canvasIsNotBlank(page)).toBeGreaterThan(50);

    // захват курсора во встроенном окне запрещён — эту ошибку игнорируем
    const real = errors.filter(e => !/pointer lock/i.test(e));
    expect(real).toEqual([]);
  });

  test('таймер идёт во время забега', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);
    await page.waitForFunction(() => document.getElementById('timer').textContent !== '00:00');
    await expect(page.locator('#timer')).not.toHaveText('00:00');
  });

  test('Escape ставит паузу, кнопка возвращает в игру', async ({ page }) => {
    await openGame(page);
    await startRun(page, 4821);

    await page.keyboard.press('Escape');
    await expect(page.locator('#pause')).toHaveClass(/on/);
    expect(await page.evaluate(() => window.__dbg.state)).toBe('paused');

    await page.click('#btn-resume');
    await expect(page.locator('#pause')).not.toHaveClass(/on/);
    expect(await page.evaluate(() => window.__dbg.state)).toBe('playing');
  });
});
