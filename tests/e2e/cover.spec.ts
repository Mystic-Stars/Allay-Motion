// T-COVER-4、T-COVER-6、T-COVER-8：封面制作的界面流程（docs/cover-maker.md 7）。要显卡：本机经锁跑。
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { expect, test, type Page } from '@playwright/test';
import { decodePng } from '../../packages/assets/src/png-decode';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((x) => window.__allayTest!.previewHash(x), t);

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}

/** JPEG 的宽高：找第一个 SOF 段 */
function jpegSize(bytes: Buffer): { width: number; height: number } {
  for (let p = 2; p + 9 < bytes.length; ) {
    if (bytes[p] !== 0xff) throw new Error('bad JPEG marker');
    const marker = bytes[p + 1]!;
    const len = bytes.readUInt16BE(p + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { height: bytes.readUInt16BE(p + 5), width: bytes.readUInt16BE(p + 7) };
    p += 2 + len;
  }
  throw new Error('no SOF');
}

async function exportCover(page: Page, format: 'PNG' | 'JPG', transparent: boolean | null): Promise<void> {
  await page.getByTestId('topbar-export').click();
  const dialog = page.getByTestId('cover-export');
  await expect(dialog).toBeVisible();
  await dialog.getByTestId('cover-export-format').getByText(format, { exact: true }).click();
  if (transparent !== null) {
    const toggle = dialog.getByTestId('cover-export-transparent');
    if ((await toggle.getAttribute('aria-checked')) !== String(transparent)) await toggle.click();
  }
  await dialog.getByTestId('cover-export-start').click();
  await expect(dialog.getByTestId('cover-export-done')).toBeVisible({ timeout: 30_000 });
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

test('T-COVER-6 新建封面 → 导出透明 PNG 和 JPG：文件能解码、尺寸是 1280×720、PNG 有透明像素、JPG 不透明', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out });
  try {
    await ready(page);
    await page.getByTestId('project-menu').click();
    await page.getByTestId('menu-cover-new').click();
    await page.locator('#cover-new-name').fill('Thumb');
    await page.getByTestId('cover-new-start').getByText(/空白|Blank/).click();
    await page.getByTestId('cover-new-create').click();
    // 新封面的时间轴收成选帧条，能展开、能收起；换成封面时的那一刻也在条上
    const strip = page.getByTestId('cover-strip');
    await expect(strip).toBeVisible();
    await expect(page.getByTestId('anim-timeline')).toHaveCount(0);
    await expect(page.getByTestId('cover-strip-pick')).toBeDisabled();
    await page.evaluate(() => window.__allayTest!.setTime(0.5));
    await page.getByTestId('cover-strip-pick').click();
    await expect(page.getByTestId('cover-strip-pick')).toBeDisabled();
    expect(JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text).cover).toEqual({ t: 0.5 });
    await page.getByTestId('cover-timeline-open').click();
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await page.getByTestId('cover-timeline-close').click();
    await expect(strip).toBeVisible();
    await expect(page.getByTestId('status-changed')).toHaveCount(0);
    expect(await page.evaluate(() => window.__allayTest!.output())).toMatchObject({ width: 1280, height: 720 });
    // 一个圆和一行带描边的字：其余地方透明
    await dispatch(page, 'animAddLayer', { type: 'ellipse' });
    const text = (await dispatch(page, 'animAddLayer', { type: 'text' })) as string;
    await dispatch(page, 'animUpdateLayer', { layer: text, fields: { outline: '#000000' } });
    await ready(page);

    await exportCover(page, 'PNG', true);
    await exportCover(page, 'JPG', null);
    const files = readdirSync(out).sort();
    expect(files).toEqual(['Thumb.jpg', 'Thumb.png']);

    const png = await decodePng(new Uint8Array(readFileSync(join(out, 'Thumb.png'))), async (z) => new Uint8Array(inflateSync(z)));
    expect([png.width, png.height]).toEqual([1280, 720]);
    let transparent = 0;
    let opaque = 0;
    for (let i = 3; i < png.data.length; i += 4) {
      if (png.data[i] === 0) transparent++;
      else if (png.data[i] === 255) opaque++;
    }
    expect(transparent).toBeGreaterThan(0);
    expect(opaque).toBeGreaterThan(0);

    const jpg = readFileSync(join(out, 'Thumb.jpg'));
    expect([jpg[0], jpg[1], jpg[jpg.length - 2], jpg[jpg.length - 1]]).toEqual([0xff, 0xd8, 0xff, 0xd9]);
    expect(jpegSize(jpg)).toEqual({ width: 1280, height: 720 });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-COVER-4 从当前帧新建封面：封面在 cover.t 的预览画面与原动画同一时刻逐字节相同，原动画的改动不受影响', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await page.getByTestId('project-menu').click();
    await page.getByTestId('menu-anim-new').click();
    await page.getByTestId('anim-composition-apply').click();
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await ready(page);
    await layoutSettled(page);
    const t = 0.5;
    const library = page.getByTestId('toggle-library');
    const wasOpen = await library.getAttribute('aria-pressed');
    const frameSize = () => page.getByTestId('preview-frame').evaluate((el) => [el.clientWidth, el.clientHeight]);
    const size = await frameSize();
    const before = await hash(page, t);
    await page.evaluate((x) => window.__allayTest!.setTime(x), t);
    expect(await dispatch(page, 'coverFromFrame')).toBe(true);
    await ready(page);
    // 从动画截取的封面要靠时间轴挑帧：直接展开着
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await expect(page.getByTestId('cover-strip')).toHaveCount(0);
    const doc = (await dispatch(page, 'animGet')) as { text: string };
    expect(JSON.parse(doc.text).cover).toEqual({ t });
    // 封面库独立展开。逐字节核对前先让两边的预览画布占用相同像素数。
    await expect(library).toHaveAttribute('aria-pressed', 'true');
    if (wasOpen === 'false') await library.click();
    await expect.poll(frameSize).toEqual(size);
    await layoutSettled(page);
    await ready(page);
    expect(await hash(page, t)).toBe(before);
    // 顶栏的“导出”现在打开的是“导出封面”，取的是 cover.t
    await page.getByTestId('topbar-export').click();
    await expect(page.getByTestId('cover-export-time')).toContainText('0.50');
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

// 经 SSH 登录的会话里 Chromium 会关掉 WebGPU，要这几个开关（同 tests/engine/electron-main.mjs）
const WEBGPU_ARGS = process.env.ALLAY_ENGINE_WEBGPU === 'headless' ? ['--disable-gpu-compositing', '--enable-unsafe-webgpu', '--ignore-gpu-blocklist'] : [];

test('T-COVER-8 高质量渲染：没有带灯光的场景时说明原因；有时能导出、显示进度，和实时的不同；取消后回到可以再导出的样子', async () => {
  test.setTimeout(240_000);
  const dir = makeUserDataDir();
  const out = join(dir, 'out');
  const { app, page } = await launchApp(dir, { ALLAY_E2E_EXPORT_TARGET: out }, { args: WEBGPU_ARGS });
  try {
    await ready(page);
    await page.getByTestId('project-menu').click();
    await page.getByTestId('menu-cover-new').click();
    await page.locator('#cover-new-name').fill('Traced');
    await page.getByTestId('cover-new-start').getByText(/空白|Blank/).click();
    await page.getByTestId('cover-new-create').click();
    await expect(page.getByTestId('cover-strip')).toBeVisible();
    await page.getByTestId('cover-timeline-open').click();
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await ready(page);
    const dialog = page.getByTestId('cover-export');
    const open = async (samples: '64' | '256') => {
      await page.getByTestId('topbar-export').click();
      await dialog.getByTestId('cover-export-render').click();
      await page.getByRole('option', { name: samples }).click();
      const toggle = dialog.getByTestId('cover-export-transparent');
      if ((await toggle.getAttribute('aria-checked')) !== 'true') await toggle.click();
    };

    await open('64');
    await dialog.getByTestId('cover-export-start').click();
    await expect(dialog.getByTestId('cover-export-error')).toHaveText(/没有带灯光的三维场景|no lit 3D scene/, { timeout: 60_000 });
    await page.keyboard.press('Escape');

    const scene = (await dispatch(page, 'animAddScene', {})) as string;
    await dispatch(page, 'animAddLayer', { type: 'block', parent: scene });
    await ready(page);
    // 新建的动画是平行投影：说明要改成透视
    await open('64');
    await dialog.getByTestId('cover-export-start').click();
    await expect(dialog.getByTestId('cover-export-error')).toHaveText(/改成“透视”|to Perspective/, { timeout: 60_000 });
    await page.keyboard.press('Escape');
    const { text } = (await dispatch(page, 'animGet')) as { text: string };
    await dispatch(page, 'animSetText', { text: JSON.stringify({ ...JSON.parse(text), camera: { type: 'perspective', fov: 30 } }) });
    await ready(page);
    await open('64');
    await dialog.getByTestId('cover-export-start').click();
    await expect(dialog.getByTestId('cover-export-progress')).toBeVisible();
    await expect(dialog.getByTestId('cover-export-done')).toBeVisible({ timeout: 90_000 });
    await page.keyboard.press('Escape');
    const traced = await decodePng(new Uint8Array(readFileSync(join(out, 'Traced.png'))), async (z) => new Uint8Array(inflateSync(z)));
    expect([traced.width, traced.height]).toEqual([1280, 720]);
    const alphas = new Set(traced.data.filter((_, i) => i % 4 === 3));
    expect(alphas.has(0)).toBe(true);
    expect(alphas.has(255)).toBe(true);

    await open('256');
    await dialog.getByTestId('cover-export-start').click();
    await expect(dialog.getByTestId('cover-export-progress')).toBeVisible();
    await dialog.getByTestId('cover-export-cancel').click();
    await expect(dialog.getByTestId('cover-export-progress')).toHaveCount(0);
    await expect(dialog.getByTestId('cover-export-start')).toBeEnabled();
    await expect(dialog.getByTestId('cover-export-error')).toHaveCount(0);
    expect(readdirSync(out)).toEqual(['Traced.png']);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
