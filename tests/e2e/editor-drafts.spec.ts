// T-ARC-10、T-MDL-53：用重新加载页面模拟丢失整个渲染进程，真实检查落盘和恢复入口。
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

let launched: Launched | null = null;
let root: string;
test.beforeEach(() => {
  root = makeUserDataDir();
  test.setTimeout(90_000);
});
test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(root);
});

const files = () => readdirSync(join(root, 'editor-drafts')).filter((name) => name.endsWith('.draft'));
const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
async function command(page: Page, id: string, input?: unknown) {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(r.message);
  return r.output;
}

test('T-ARC-10 结构编辑中断，按原位置恢复成副本，正常保存后清理', async () => {
  launched = await launchApp(root);
  const { page } = launched;
  await command(page, 'structureEditor');
  const point = () => page.evaluate(() => window.__allayTest!.structureEditor.project(7.5, 0, 8.5));
  await expect.poll(point, { timeout: 30_000 }).not.toBeNull();
  const { clientX, clientY } = (await point())!;
  await page.mouse.click(clientX, clientY);
  const cell = () => page.evaluate(() => window.__allayTest!.structureEditor.cellState(7, 0, 8));
  await expect.poll(cell).toBe('minecraft:stone');
  await page.getByTestId('structure-editor-name').fill('Draft cottage');
  await expect(page.getByTestId('editor-draft-structure')).toHaveAttribute('data-state', 'saved', { timeout: 15_000 });
  expect(files()).toHaveLength(1);
  await page.evaluate(() => void window.allay.window.reload());
  await page.getByTestId('editor-draft-review').click({ timeout: 30_000 });
  const row = page.getByTestId('editor-draft-row-structure');
  await expect(row).toContainText('Draft cottage');
  await row.getByTestId('editor-draft-restore').click();
  await expect(page.getByTestId('structure-editor-name')).toHaveValue('Draft cottage');
  await expect.poll(cell).toBe('minecraft:stone');
  expect(await page.evaluate(() => window.__allayTest!.structureEditor.sourceId())).toBeNull();
  await page.getByTestId('structure-editor-save').click();
  await expect.poll(files).toHaveLength(0);
  expect(await page.evaluate(() => window.allay.structures.list().then((s) => s.user))).toMatchObject([{ name: 'Draft cottage', solid: 1 }]);
});

test('T-MDL-53 先恢复工程，再接回皮肤笔画，检查撤销和完成后入库', async () => {
  launched = await launchApp(root);
  const { page } = launched;
  await ready(page);
  await command(page, 'animNew', { name: 'Skin draft', blank: true });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  const layer = await command(page, 'animAddLayer', { type: 'player' });
  await ready(page);
  expect(await command(page, 'animEditSkin', { layer })).toBe(true);
  const map = page.getByTestId('skin-paint-map');
  const pixels = () => map.evaluate((el) => (el as HTMLCanvasElement).toDataURL());
  await expect(map).toBeVisible();
  const start = await pixels();
  const box = (await map.boundingBox())!;
  await map.click({ position: { x: box.width * 0.2, y: box.height * 0.2 } });
  await expect.poll(pixels).not.toBe(start);
  const edited = await pixels();
  await expect(page.getByTestId('editor-draft-paint')).toHaveAttribute('data-state', 'saved', { timeout: 15_000 });
  await expect.poll(() => existsSync(join(root, 'recovery', 'current.json')), { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => void window.allay.window.reload());
  await page.getByTestId('recovery-restore').click({ timeout: 30_000 });
  await ready(page);
  await page.getByTestId('editor-draft-review').click({ timeout: 30_000 });
  await page.getByTestId('editor-draft-row-skin').getByTestId('editor-draft-restore').click();
  await expect.poll(pixels).toBe(edited);
  await page.getByTestId('skin-paint-undo').click();
  await expect.poll(pixels).toBe(start);
  await page.getByTestId('skin-paint-redo').click();
  await expect.poll(pixels).toBe(edited);
  await page.getByTestId('skin-paint-done').click();
  await expect(page.getByTestId('skin-paint-panel')).toHaveCount(0);
  await expect.poll(files).toHaveLength(0);
  expect(await page.evaluate(() => window.allay.skins!.list())).toHaveLength(1);
});

test('T-MDL-53 模型未完成时中断，可不恢复工程而直接存入库，再明确丢弃草稿', async () => {
  launched = await launchApp(root);
  const { page } = launched;
  await ready(page);
  await command(page, 'animNew', { name: 'Model draft', blank: true });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  expect(await command(page, 'animNewModel')).toBe(true);
  await page.getByTestId('model-box-copy').click();
  await expect(page.getByTestId('editor-draft-paint')).toHaveAttribute('data-state', 'saved', { timeout: 15_000 });
  await expect.poll(() => existsSync(join(root, 'recovery', 'current.json')), { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => void window.allay.window.reload());
  await page.getByTestId('recovery-discard').click({ timeout: 30_000 });
  await page.getByTestId('editor-draft-review').click({ timeout: 30_000 });
  const count = () => page.evaluate(() => window.allay.models!.list().then((list) => list.length));
  const before = await count();
  const row = page.getByTestId('editor-draft-row-model');
  await row.getByTestId('editor-draft-copy').click();
  await expect.poll(count).toBe(before + 1);
  expect(files()).toHaveLength(1);
  await row.getByTestId('editor-draft-discard').click();
  await row.getByTestId('editor-draft-confirm').click();
  await expect(row).toHaveCount(0);
  expect(files()).toHaveLength(0);
});
