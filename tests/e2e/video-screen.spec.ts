// 真正导入一段现场生成的无损 RGBA 视频，经预览、保存重开、导出，再读像素。
// 仅替换系统选文件对话框；按键、文档、IPC、FFmpeg 及所有渲染进程走应用原路径。
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../scripts/mascot-bake/png';
import { launchApp, makeUserDataDir, removeUserDataDir, requirePinnedFfmpeg } from './helpers';

const colors = [[222, 20, 44, 128], [16, 202, 50, 255], [45, 71, 200, 255], [230, 182, 38, 255]];
function fixture(path: string) {
  const bytes = Buffer.from(colors.flatMap((color) => Array.from({ length: 32 * 32 }, (_, i) => i < 32 * 6 ? [30, 180, 220, 255] : color).flat()));
  const result = spawnSync(requirePinnedFfmpeg(), ['-nostdin', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', '32x32', '-r', '4', '-i', 'pipe:0',
    '-vf', 'scale=out_color_matrix=bt709:out_range=full,format=yuva444p', '-colorspace', 'bt709', '-color_range', 'full', '-c:v', 'ffv1', path],
  { input: bytes, windowsHide: true });
  expect(result.status, result.stderr?.toString()).toBe(0);
}

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate(), undefined, { timeout: 30_000 });
const pixel = (page: Page, time: number, x = 0.5, y = 0.5) => page.evaluate(([t, x, y]) => window.__allayTest!.previewPixel(t!, x!, y!), [time, x, y]);
function checkColor(rgb: readonly number[], expected: readonly number[]) {
  expect(rgb).toHaveLength(4);
  for (const [i, channel] of expected.entries()) expect(Math.abs(rgb[i]! - channel), JSON.stringify({ rgb, expected })).toBeLessThanOrEqual(4);
}

async function invoke<T>(page: Page, id: string, input?: unknown): Promise<T> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' ' + result.message);
  return result.output as T;
}

test('T-K3-26 方块显示器、卷轴、地图和菜单在预览与独立回读中显示指定视频帧，清空回到原画面', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const source = join(dir, 'video-colors.mkv');
  fixture(source);
  const { app, page } = await launchApp(dir, { ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
    }, source);
    await ready(page);
    for (const name of ['facecam-frame', 'illustrated-scroll', 'map-route', 'title-panorama']) {
      const chosen = await page.evaluate((id) => window.__allayTest!.selectTemplate('allay.builtin.' + id, '1.0.0', {
        position: 'center', name: '', anchor: 'center', points: '18,108\n40,88', motionBlur: false,
      }), name);
      expect(chosen, name).toBe(true);
      await ready(page);
      const original = await page.evaluate(() => window.__allayTest!.previewHash(2.25));
      await page.getByTestId('param-video-select').click();
      await page.getByTestId(name === 'facecam-frame' ? 'video-import' : 'video-pick').click();
      await expect(page.getByTestId('param-video-select')).toContainText('video-colors', { timeout: 20_000 });
      await ready(page);
      // 菜单在左侧取色，避开按钮。其他模板在图窗中央取色，路线特意放在地图的左下角。
      const x = name === 'title-panorama' ? 0.1 : 0.5;
      checkColor(await pixel(page, 2.25, x), colors[3]!);
      await page.getByTestId('param-video-loop').click();
      await ready(page);
      checkColor(await pixel(page, 2.4, x), colors[1]!);
      await page.getByTestId('param-video-reverse').click();
      await ready(page);
      checkColor(await pixel(page, 2.25, x), colors[2]!);
      const result = await page.evaluate(() => window.__allayTest!.reviewFrames([2.25, 0, window.__allayTest!.transport().duration], 320));
      expect(result.error, name).toBeNull();
      expect(result.frames).toHaveLength(3);
      const [body, first, last] = result.frames.map((f) => decodePng(Buffer.from(f.pngBase64, 'base64')));
      const at = 4 * (Math.floor(body!.height / 2) * body!.width + Math.floor(x * body!.width));
      checkColor(Array.from(body!.data.subarray(at, at + 4)), colors[2]!);
      for (const frame of [first!, last!]) expect(frame.data.some((v, i) => i % 4 === 3 && v > 0), name).toBe(false);
      await page.getByTestId('param-video-clear').click();
      await ready(page);
      expect(await page.evaluate(() => window.__allayTest!.previewHash(2.25)), name).toBe(original);
    }
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-K3-15 C243 与 C264 的参数控件能选择同一视频，改变源时间使画面变化，清空后恢复静图', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const source = join(dir, 'video-colors.mkv');
  fixture(source);
  const { app, page } = await launchApp(dir, { ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
    }, source);
    await ready(page);
    const hash = async () => {
      await ready(page);
      return page.evaluate(() => window.__allayTest!.previewHash(2.25));
    };
    for (const name of ['archive-evidence', 'night-slide']) {
      expect(await page.evaluate((id) => window.__allayTest!.selectTemplate('allay.builtin.' + id, '1.0.0', { motionBlur: false }), name)).toBe(true);
      const blank = await hash();
      await page.getByTestId('param-video-select').click();
      await page.getByTestId(name === 'archive-evidence' ? 'video-import' : 'video-pick').click();
      await expect(page.getByTestId('param-video-select')).toContainText('video-colors', { timeout: 20_000 });
      const last = await hash();
      expect(last).not.toBe(blank);
      const speed = page.getByTestId('param-video-speed').getByRole('textbox');
      await speed.focus();
      await speed.fill('0');
      await speed.press('Enter');
      const first = await hash();
      expect(first).not.toBe(last);
      expect(first).not.toBe(blank);
      if (name === 'night-slide') {
        // 仅库中副本被删，工程和参数的 revision 不变。缺失和恢复都须使 Worker 重新装载素材。
        await page.getByTestId('param-video-select').click();
        await page.getByTestId('video-remove').click();
        await page.getByTestId('video-remove-confirm').click();
        await expect(page.getByTestId('video-row')).toHaveCount(0);
        await page.getByTestId('video-library-close').click();
        await expect(page.getByTestId('param-video-select')).toContainText(/缺失|Missing/);
        await expect.poll(hash, { timeout: 15_000 }).toBe(blank);
        await page.getByTestId('param-video-select').click();
        await page.getByTestId('video-import').click();
        await expect(page.getByTestId('param-video-select')).toContainText('video-colors', { timeout: 20_000 });
        await expect.poll(hash, { timeout: 15_000 }).toBe(first);
      }
      await page.getByTestId('param-video-clear').click();
      expect(await hash()).toBe(blank);
    }
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-K3-13 视频屏和预览底片从库中取帧，保存重开后乱序预览一致，导出的逐帧颜色和透明度正确', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const source = join(dir, 'video-colors.mkv');
  const file = join(dir, 'video-screen.allay');
  const out = join(dir, 'export');
  mkdirSync(out);
  fixture(source);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file, ALLAY_E2E_EXPORT_TARGET: out, ALLAY_FFMPEG: requirePinnedFfmpeg() });
  try {
    await app.evaluate(({ dialog }, file) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
    }, source);
    await ready(page);
    await invoke(page, 'animNew', { blank: true, duration: 1, output: { width: 216, height: 216, fps: 24 } });
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-video-screen').click();
    const select = page.getByTestId('anim-layer-video-select');
    await select.click();
    await page.getByTestId('video-import').click();
    await expect(select).toContainText('video-colors', { timeout: 20_000 });
    await ready(page);
    checkColor(await pixel(page, 0.25), colors[1]!);
    checkColor(await pixel(page, 0.5), colors[2]!);
    // 向下的 UV 不能翻过来，顶端应为单独的青色条。
    checkColor(await pixel(page, 0.25, 0.5, 0.25), [30, 180, 220, 255]);
    expect((await pixel(page, 0.25, 0.1))[3]).toBe(0);
    unlinkSync(source);
    await select.click();
    await page.getByTestId('video-rename').click();
    await page.getByTestId('video-name').fill('Colors');
    await page.getByTestId('video-rename-confirm').click();
    await expect(page.getByTestId('video-pick')).toContainText('Colors');
    await page.getByTestId('video-pick').click();
    await page.getByTestId('anim-layer-video-reverse').click();
    await page.getByTestId('anim-layer-video-loop').click();
    await ready(page);
    const order = [12, 6, 0, 12, 6];
    const before = new Map<number, number[]>();
    for (const i of order) {
      const rgba = await pixel(page, i / 24);
      checkColor(rgba, colors[3 - i / 6]!);
      before.set(i, rgba);
    }
    await page.getByTestId('anim-layer-video-clear').click();
    await ready(page);
    expect((await pixel(page, 0.25))[3]).toBe(0);
    await invoke(page, 'undo');
    await ready(page);
    checkColor(await pixel(page, 0.25), colors[2]!);
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-video-reference').click();
    await expect(page.getByTestId('anim-video-reference')).toHaveAttribute('aria-checked', 'true');
    await select.click();
    await page.getByTestId('video-pick').click();
    await ready(page);
    checkColor(await pixel(page, 0.25, 0.1), colors[1]!);
    await invoke(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('video-screen');
    const raw = readFileSync(file, 'utf8');
    expect(raw).not.toContain(JSON.stringify(source));
    expect(JSON.parse(raw)).toMatchObject({ animation: { layers: [
      { type: 'image', referenceOnly: true, video: { speed: 1 } },
      { type: 'image', referenceOnly: false, video: { loop: true, speed: -1 } },
    ] } });
    await invoke(page, 'newProject');
    await invoke(page, 'openProject');
    await expect(page.getByTestId('project-name')).toHaveText('video-screen');
    await ready(page);
    for (const i of order) expect(await pixel(page, i / 24)).toEqual(before.get(i));
    checkColor(await pixel(page, 0.5, 0.1), colors[2]!);
    const { taskId } = await invoke<{ taskId: string }>(page, 'exportTask.start', { preset: 'png-sequence', quality: 'standard', shutterAngle: 180 });
    const status = () => invoke<{ status: string; result: { path: string } | null; error: unknown }>(page, 'exportTask.get', { taskId });
    await expect.poll(async () => (await status()).status, { timeout: 60_000 }).toMatch(/^(done|failed|canceled)$/);
    const task = await status();
    expect(task.status, JSON.stringify(task.error)).toBe('done');
    const paths = readdirSync(task.result!.path).sort();
    expect(paths).toHaveLength(25);
    for (const [i, sourceIndex] of [[0, 3], [6, 2], [12, 1], [18, 0]] as const) {
      const png = decodePng(readFileSync(join(task.result!.path, paths[i]!)));
      const offset = 4 * (108 * png.width + 108);
      checkColor(Array.from(png.data.subarray(offset, offset + 4)), colors[sourceIndex]!);
      expect(png.data[4 * (108 * png.width + 21) + 3]).toBe(0);
    }
    expect(await page.evaluate(() => window.__allayTest!.missingKeys().filter((key) => key.startsWith('videoFlow.')))).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
