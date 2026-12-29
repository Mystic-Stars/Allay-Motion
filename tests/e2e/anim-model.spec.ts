// T-MDL-11：导入 .bbmodel、选动作、换文件后预览跟着变（docs/model-editor.md）。模型用脚本生成。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.previewHash(time), t);
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const layer = async (page: Page) => {
  const { text } = (await dispatch(page, 'animGet')) as { text: string };
  const l = AnimationDocSchema.parse(JSON.parse(text)).layers.find((x) => x.type === 'model');
  if (l?.type !== 'model') throw new Error('no model layer');
  return l;
};
/** 下一次打开文件对话框时选这个文件（不弹真的对话框） */
const choose = (app: ElectronApplication, file: string) => app.evaluate(({ dialog }, path) => {
  (dialog as unknown as Record<string, unknown>).showOpenDialog = () => Promise.resolve({ canceled: false, filePaths: [path] });
}, file);

test('T-MDL-11 导入模型、选动作、更新文件后预览跟着变，撤销历史不受影响；坏文件说明原因', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  const file = (name: string, content: unknown) => {
    const path = join(dir, name);
    writeFileSync(path, typeof content === 'string' ? content : JSON.stringify(content));
    return path;
  };
  const blue = robotModel();
  blue.elements.push({ type: 'locator', uuid: 'hook', name: 'hook', position: [0, 0, 0] });
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 2, output: { width: 480, height: 270, fps: 24 } });
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-add-model').click();
    const select = page.getByTestId('anim-layer-model');
    await expect(select).toBeVisible();
    await ready(page);
    const empty = await hash(page, 0);

    const pick = async (path: string) => {
      await choose(app, path);
      await select.click();
      await page.getByTestId('anim-layer-model-import').click();
    };
    await pick(file('broken.bbmodel', '{'));
    await expect(page.getByText(/文件内容损坏|damaged/).first()).toBeVisible();
    expect((await layer(page)).model).toBe('');

    await pick(file('robot.bbmodel', blue));
    await expect(select).toContainText('robot');
    await expect(page.getByTestId('anim-model-issues')).toContainText('locator');
    const id = (await layer(page)).model;
    expect(id).toMatch(/^[0-9a-f]{64}$/);
    await dispatch(page, 'animUpdateLayer', { layer: (await layer(page)).id, fields: { size: 300 } });
    await ready(page);
    const still = await hash(page, 0.25);
    expect(still).not.toBe(empty);
    expect(await hash(page, 0)).toBe(still);

    // 选动作：画面随时间动
    await page.getByTestId('anim-model-animation').click();
    await page.getByRole('option', { name: 'walk' }).click();
    await expect(page.getByTestId('anim-model-loop')).toBeVisible();
    expect(await layer(page)).toMatchObject({ animation: 'walk', loop: 'file', speed: 1 });
    await ready(page);
    const walking = await hash(page, 0.25);
    expect(walking).not.toBe(await hash(page, 0));
    await archiveShot(page, test.info().outputPath('model-layer.png'));

    // 两边有图、有差异，默认只影响当前图层。取消后模型库内容和工程都不动。
    await choose(app, file('robot-red.bbmodel', robotModel({ body: [220, 60, 50] })));
    await page.getByTestId('anim-layer-model-replace').click();
    await expect(page.getByTestId('media-comparison')).toBeVisible();
    await expect(page.getByTestId('media-scope-layer')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('media-comparison').locator('canvas')).toHaveCount(2);
    const posters = await page.getByTestId('media-comparison').locator('canvas').evaluateAll((nodes) => nodes.map((n) => (n as HTMLCanvasElement).toDataURL()));
    expect(posters[0]).not.toBe(posters[1]);
    await page.getByTestId('media-cancel').click();
    await expect(page.getByTestId('media-comparison')).toHaveCount(0);
    expect(await page.evaluate(() => window.allay.models!.list())).toHaveLength(1);
    expect(await hash(page, 0.25)).toBe(walking);
    // 明确选中共用库并二次确认后，ID 不变，预览自己变。
    await page.getByTestId('anim-layer-model-replace').click();
    await page.getByTestId('media-scope-library').click();
    await expect(page.getByTestId('media-confirm')).toBeDisabled();
    await page.getByTestId('media-confirm-shared').click();
    await page.getByTestId('media-confirm').click();
    await expect(page.getByTestId('media-comparison')).toHaveCount(0);
    await expect(page.getByTestId('anim-model-issues')).toHaveCount(0);
    await expect.poll(async () => {
      await ready(page);
      return hash(page, 0.25);
    }).not.toBe(walking);
    expect((await layer(page)).model).toBe(id);
    // 换文件不进撤销历史：撤销一步退掉的是选动作
    await dispatch(page, 'undo');
    expect((await layer(page)).animation).toBeUndefined();

    // 库里没有了：不画，检查器里写明
    await page.evaluate((model) => window.allay.models!.remove(model), id);
    await expect(select).toContainText(/没有这个模型|not on this computer/);
    await expect.poll(async () => {
      await ready(page);
      return hash(page, 0);
    }).toBe(empty);
    // 预览也提示，写出图层名（docs/02-engine.md 2.14）
    await expect(page.getByText(/不在库里，没有画出来|not in the library/).first()).toBeVisible();
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
