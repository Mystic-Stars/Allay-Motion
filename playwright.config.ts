import { defineConfig } from '@playwright/test';
import { e2eShardFilter } from './tests/e2e/shard';

// Playwright 驱动 Electron 的端到端测试。先 pnpm build，测试启动 apps/desktop/out 里的构建产物。
// CI 上设 ALLAY_E2E_SHARD="i/n" 只跑其中一份（tests/e2e/shard.ts）；不设时跑全部。
export default defineConfig({
  testDir: 'tests/e2e',
  ...e2eShardFilter(process.env.ALLAY_E2E_SHARD),
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  reporter: [['list']],
  outputDir: 'test-results',
  // T-UI-5 的截图基线：由 pnpm test:e2e:baselines 在本机渲染（假原版层、纯色色块），登记为 origin: rendered
  snapshotPathTemplate: 'tests/fixtures/ui-baselines/{arg}{ext}',
});
