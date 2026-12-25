import { defineConfig } from '@playwright/test';

// 每个测试进程都会装载这份配置：把自己的进程号传给它拉起的 Electron，测试进程没了 Electron 就退出（tests/owner-watch.mjs）
process.env.ALLAY_E2E_OWNER_PID = String(process.pid);

// pnpm test:website：官网的冒烟测试。先构建官网，再用 vite preview 起本机服务，在 Electron 自带的 Chromium 里打开（窗口不显示）。
export default defineConfig({
  testDir: 'tests/website',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  reporter: [['list']],
  outputDir: 'test-results/website',
  webServer: {
    command: 'pnpm --filter @allay/website preview',
    url: 'http://localhost:4180/',
    reuseExistingServer: true,
    timeout: 60_000,
  },
});
