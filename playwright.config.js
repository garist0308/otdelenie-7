import { defineConfig, devices } from '@playwright/test';

// Игре нужен настоящий WebGL, поэтому тесты гоняем только в Chromium.
export default defineConfig({
  testDir: './tests',
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,       // одна вкладка: игра держит WebGL-контекст
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5180',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        launchOptions: {
          // в headless по умолчанию нет GPU, а без него сцена не построится
          args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
          // Playwright перестал собирать Chromium для macOS 12, поэтому на
          // старых маках берём браузер из кэша. Путь можно задать руками:
          //   PLAYWRIGHT_CHROMIUM_PATH=/путь/к/Chromium npm test
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
        },
      },
    },
  ],
  webServer: {
    command: 'node server.js',
    url: 'http://127.0.0.1:5180',
    reuseExistingServer: !process.env.CI,
    stdout: 'ignore',
  },
});
