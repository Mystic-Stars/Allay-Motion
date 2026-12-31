// 从真的引擎取场景，导出成 SpectralGI 的录制（docs/spectral-gi.md，T-ENG-SGI-5）。格式和换算的细节在 tests/unit/T-ENG-SGI.spectral.test.ts。
// 不运行 SpectralGI。场景在 tests/fixtures/templates/path-trace.js。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { _electron as electron, expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { decodeFrames, decodeScene, QUAD_BYTES } from '../../packages/engine/src/path-trace/spectral-format';
import type { Harness } from './harness/harness';

const ROOT = resolve(import.meta.dirname, '../..');
const ELECTRON = createRequire(join(ROOT, 'apps/desktop/package.json'))('electron') as string;
const CODE = readFileSync(join(ROOT, 'tests/fixtures/templates/path-trace.js'), 'utf8');
const OUT = { width: 320, height: 180, fps: 30 };

let app: ElectronApplication;
let page: Page;
test.beforeAll(async () => {
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) if (v !== undefined && k !== 'ELECTRON_RUN_AS_NODE' && k !== 'NODE_OPTIONS') env[k] = v;
  app = await electron.launch({ executablePath: ELECTRON, args: [join(import.meta.dirname, 'electron-main.mjs')], env });
  page = await app.firstWindow();
  await page.waitForFunction(() => window.harnessReady === true);
});
test.afterAll(async () => {
  await app?.close();
});

const record = (scenario: string, times: number[]): Promise<Awaited<ReturnType<Harness['spectral']>>> =>
  page.evaluate(([code, s, out, t]) => window.harness.spectral(code, s, out, t, 80), [CODE, scenario, OUT, times] as const);

test('T-ENG-SGI-5 从引擎导出：天空、地面和转动的方块都在；重复导出逐字节相同，导完引擎照常能画', async () => {
  const a = await record('box sky', [0, 0.1, 0.2]);
  const scene = decodeScene(gunzipSync(Buffer.from(a.files['base.sgscene']!, 'base64')));
  expect([scene.width, scene.height]).toEqual([320, 180]);
  // 地面和方块各六个面；卡片没有登记灯光，雾没有对应
  expect(a.quads).toBe(12);
  expect(a.lens?.focus).toBeCloseTo(1400 / 80);
  expect(a.notes).toEqual(expect.arrayContaining(['fog', 'untraced']));
  expect(a.notes).not.toContain('background');
  expect([...scene.camera.slice(0, 3)]).toEqual([0, 500 / 80, 1400 / 80]);
  // 天空的上下：场景里地平线偏橙，头顶偏蓝
  const { width, height, data } = scene.sky!;
  const at = (row: number) => [...data.subarray((row * width + 100) * 3, (row * width + 100) * 3 + 3)];
  const [top, horizon] = [at(4), at(Math.floor(height / 2) - 8)];
  expect(top[2]!).toBeGreaterThan(top[0]!);
  expect(horizon[0]!).toBeGreaterThan(horizon[2]!);
  const frames = decodeFrames(gunzipSync(Buffer.from(a.files['frames.bin.gz']!, 'base64')));
  expect(frames.map((f) => +f.seconds.toFixed(3))).toEqual([0, 0.1, 0.2]);
  // 只有方块在转
  for (const f of frames.slice(1)) expect(f.changes.reduce((n, c) => n + c.quads.length / QUAD_BYTES, 0)).toBeLessThanOrEqual(12);
  expect(frames[1]!.changes.length).toBeGreaterThan(0);
  const b = await record('box sky', [0, 0.1, 0.2]);
  expect(b).toEqual(a);
});

test('T-ENG-SGI-5 没有带灯光的场景时说明原因', async () => {
  await expect(record('flat', [0])).rejects.toThrow('nothing in this frame can be path traced');
});
