import { defineConfig } from '@playwright/test';

// 每个测试进程都会装载这份配置：把自己的进程号传给它拉起的 Electron，测试进程没了 Electron 就退出（tests/owner-watch.mjs）
process.env.ALLAY_E2E_OWNER_PID = String(process.pid);

// pnpm test:engine：引擎的渲染测试，在 Electron 自带的 Chromium 里跑真实的 WebGL2（窗口不显示）。
export default defineConfig({
  testDir: 'tests/engine',
  testMatch: '*.spec.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 180_000,
  reporter: [['list']],
  outputDir: 'test-results/engine',
});
