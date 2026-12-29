import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { _electron as electron, expect, test } from '@playwright/test';
import type { Harness } from './harness/harness';

test('T-ENG-LAYERS-1 同一模板两个时钟与相机，编辑器预览、转模板、取帧和运动模糊导出一致', async () => {
  test.setTimeout(90_000);
  const executablePath = createRequire(resolve(import.meta.dirname, '../../apps/desktop/package.json'))('electron') as string;
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) if (value !== undefined && key !== 'ELECTRON_RUN_AS_NODE' && key !== 'NODE_OPTIONS') env[key] = value;
  const app = await electron.launch({ executablePath, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  try {
    const page = await app.firstWindow();
    await page.waitForFunction(() => window.harnessReady);
    const result: Awaited<ReturnType<Harness['templateLayerFrames']>> = await page.evaluate(() => window.harness.templateLayerFrames());
    expect(result.delta).toBeLessThanOrEqual(1);
    expect(result.stable).toBe(true);
    expect(result.sameBlur).toBe(true);
    expect(result.left.slice(0, 3)).toEqual([255, 0, 0]);
    expect(Math.abs(result.left[3]! - 128)).toBeLessThanOrEqual(1);
    expect(result.right).toEqual([0, 255, 0, 255]);
    expect([result.center[3], result.early[3], result.late[3]]).toEqual([0, 0, 0]);
    expect(result.updatedLeft.slice(0, 2)).toEqual([0, 0]);
    expect(result.updatedLeft[2]).toBeGreaterThan(126);
    expect(result.updatedRight).toEqual(result.right);
    expect(result.previewCues).toEqual([0.5, 1.5]);
    expect(result.savedCues).toEqual(result.previewCues);
    expect(result.warnings.join(' ')).toContain('user.fixture.square@1.0.0');
    expect(result.refused).toBe(true);
  } finally {
    await app.close();
  }
});
