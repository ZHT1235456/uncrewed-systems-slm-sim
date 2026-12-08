import { defineConfig } from '@playwright/test';

const browserPort = 14723;

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 90000,
  expect: { timeout: 16000 },
  workers: 1,
  use: { baseURL: `http://127.0.0.1:${browserPort}`, channel: 'msedge', viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure' },
  webServer: { command: `npm run build -- --outDir .local/game-e2e && npx vite preview --outDir .local/game-e2e --host 127.0.0.1 --port ${browserPort} --strictPort`,
    url: `http://127.0.0.1:${browserPort}`, reuseExistingServer: false, timeout: 120000 },
});
