import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  use: { baseURL: 'http://localhost:3000', acceptDownloads: true },
  webServer: [
    { command: 'npx vite --port 3000', url: 'http://localhost:3000', reuseExistingServer: true },
    { command: 'npx tsx e2e/servers.ts', url: 'http://127.0.0.1:4011/api/health', reuseExistingServer: true },
  ],
});
