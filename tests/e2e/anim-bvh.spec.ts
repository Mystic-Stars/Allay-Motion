// 只用测试自己写的 UTF-8 动捕数据，走真实文件选择控件、Worker、预览、撤销。
import { expect, test, type Page } from '@playwright/test';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

const data = [
  'HIERARCHY ROOT Hips { OFFSET 0 0 0 CHANNELS 1 Zposition',
  'JOINT Spine { OFFSET 0 15 0 CHANNELS 1 Xrotation',
  'JOINT Head { OFFSET 0 35 0 CHANNELS 1 Yrotation End Site { OFFSET 0 12 0 } }',
  'JOINT RightArm { OFFSET -10 30 0 CHANNELS 1 Xrotation End Site { OFFSET 0 -30 0 } } } }',
  'MOTION', 'Frames: 3', 'Frame Time: 0.25',
  '0 0 0 0', '3 10 15 -70', '6 0 0 -10',
].join('\n');

async function dispatch(page: Page, id: string, input?: unknown) {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(id + ' ' + r.message);
  return r.output;
}

test('T-ANIM-BVH 本地动捕文件：拒绝坏帧、改映射和朝向、预览、写入、整步撤销', async () => {
  const dir = makeUserDataDir();
  let launched: Launched | undefined;
  try {
    launched = await launchApp(dir);
    const { page } = launched;
    const ready = () => page.waitForFunction(() => window.__allayTest!.previewUpToDate(), undefined, { timeout: 30_000 });
    const text = async () => ((await dispatch(page, 'animGet')) as { text: string }).text;
    const hash = () => page.evaluate(() => window.__allayTest!.previewHash(0.75));
    await ready();
    await dispatch(page, 'animNew', { name: 'BVH', blank: true, duration: 2 });
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await dispatch(page, 'animAddLayer', { type: 'player' });
    await ready();
    await page.evaluate(() => window.__allayTest!.setTime(0.5));
    const before = await text();
    // 文档已装载时，时间轴仍可能在展开，画布的设备像素尺寸会随布局改变。
    await layoutSettled(page);
    const plain = await hash();
    await page.evaluate(() => window.__allayTest!.previewKeep(0.75, 'before-bvh'));
    await page.getByTestId('pose-import').click();
    const dialog = page.getByTestId('pose-dialog');
    const file = dialog.getByTestId('pose-file');
    const select = (value: string) => file.setInputFiles({ name: 'walk.bvh', mimeType: 'text/plain', buffer: Buffer.from(value) });
    const apply = dialog.getByTestId('pose-apply');
    await select(data.replace('Frames: 3', 'Frames: 4'));
    await expect(dialog.getByTestId('pose-error')).toBeVisible();
    await expect(apply).toBeDisabled();
    await select(data);
    await expect(dialog.getByTestId('pose-preview')).toBeVisible();
    await dialog.getByTestId('pose-map-head').click();
    await page.getByRole('option', { name: /1 · Hips/ }).click();
    await expect(dialog.getByTestId('pose-error')).toBeVisible();
    await expect(apply).toBeDisabled();
    await dialog.getByTestId('pose-reset').click();
    await expect(apply).toBeEnabled();
    const heading = dialog.getByTestId('pose-heading').locator('input:visible').first();
    await heading.fill('90');
    await heading.press('Tab');
    await expect(apply).toBeEnabled();
    await dialog.getByTestId('pose-play').click();
    await expect(dialog.getByTestId('motion-preview')).toHaveAttribute('data-playing', 'true');
    await dialog.getByTestId('pose-play').click();
    expect(await text()).toBe(before);
    await page.screenshot({ path: test.info().outputPath('bvh-preview.png') });
    await apply.click();
    await expect(dialog).toBeHidden();
    expect(JSON.parse(await text())).toMatchObject({
      layers: [{ type: 'player', props: {
        rotY: { keys: expect.arrayContaining([expect.objectContaining({ t: 0.5, v: 90 })]) },
        rightArmX: { keys: expect.arrayContaining([expect.objectContaining({ t: 0.75, v: -60 })]) },
      } }],
    });
    await ready();
    await layoutSettled(page);
    expect(await hash()).not.toBe(plain);
    expect(await page.evaluate(() => window.__allayTest!.previewMaxDiff(0.75, 'before-bvh'))).toBeGreaterThan(0);
    await dispatch(page, 'undo');
    expect(await text()).toBe(before);
    await ready();
    await layoutSettled(page);
    expect(await hash()).toBe(plain);
    expect(await page.evaluate(() => window.__allayTest!.previewMaxDiff(0.75, 'before-bvh'))).toBe(0);
    await page.getByTestId('pose-import').click();
    await select(data);
    await expect(apply).toBeEnabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(await text()).toBe(before);
    expect((await page.evaluate(() => window.__allayTest!.missingKeys())).filter((key) => key.startsWith('poseFlow.'))).toEqual([]);
  } finally {
    await launched?.app.close();
    removeUserDataDir(dir);
  }
});
