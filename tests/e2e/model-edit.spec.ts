// 新建模型：拼方块、画像素，做好就是当前动画的图层（docs/model-editor.md，T-MDL-44、T-MDL-45）
import { expect, test, type Page } from '@playwright/test';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

let dir: string;
let launched: Launched | null = null;
test.beforeEach(() => { dir = makeUserDataDir(); });
test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page) => page.evaluate(() => window.__allayTest!.previewHash(1));
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const layers = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; type: string; model?: string }[] }).layers;

test('T-MDL-44 T-MDL-45 新建模型：贴着面加方块、改大小、画；完成是一步撤销；取消什么都不留；再右键能接着改', async () => {
  test.setTimeout(90_000);
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Model', blank: true });
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  const empty = await hash(page);
  const panel = page.getByTestId('skin-paint-panel');

  // 取消：图层也没了
  await page.getByTestId('anim-add-layer').click();
  await page.getByTestId('anim-new-model').click();
  await expect(panel).toBeVisible();
  expect((await layers(page)).filter((l) => l.type === 'model')).toHaveLength(1);
  await page.getByTestId('skin-paint-cancel').click();
  await expect(panel).toHaveCount(0);
  expect((await layers(page)).filter((l) => l.type === 'model')).toHaveLength(0);

  // 画面空白处右键新建
  const stage = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  await page.mouse.click(stage.x + 8, stage.y + 8, { button: 'right' });
  await page.getByTestId('anim-menu-new-model').click();
  await expect(panel).toBeVisible();
  const title = panel.getByText(/（共 \d+ 个）|\(\d+ total\)/);
  await expect(title).toContainText('1');
  // 图层立在 y = −200：方块中心在它上面一点
  const [cx, cy] = [stage.x + stage.width / 2, stage.y + stage.height * (0.5 + 150 / 1080)];
  await page.getByTestId('skin-paint-add').click();
  await page.mouse.click(cx, cy);
  await expect(title).toContainText('2');
  const height = page.getByTestId('model-box-size-y').getByRole('textbox');
  await height.focus();
  await height.fill('14');
  await height.press('Enter');
  await expect(height).toHaveValue('14');
  await page.getByTestId('skin-paint-fill').click();
  await page.mouse.click(cx, cy);
  if (process.env.ALLAY_MODEL_SHOT) {
    await page.getByTestId('skin-paint-select').click();
    await archiveShot(page, process.env.ALLAY_MODEL_SHOT);
  }
  // 画、改大小、加方块各是一步
  for (let i = 0; i < 3; i++) await page.getByTestId('skin-paint-undo').click();
  await page.getByTestId('skin-paint-select').click();
  await expect(title).toContainText('1');
  for (let i = 0; i < 3; i++) await page.getByTestId('skin-paint-redo').click();
  await expect(title).toContainText('2');
  await page.getByTestId('skin-paint-done').click();
  await expect(panel).toHaveCount(0);
  await ready(page);
  const [made] = (await layers(page)).filter((l) => l.type === 'model');
  expect(made!.model).toMatch(/^[0-9a-f]{64}$/);
  const drawn = await hash(page);
  expect(drawn).not.toBe(empty);

  // 存下来的还能接着改形状；Delete 删的是方块，不是图层
  await dispatch(page, 'animEditModel', { layer: made!.id });
  await expect(title).toContainText('2');
  await page.keyboard.press('Delete');
  await expect(title).toContainText('1');
  await page.getByTestId('skin-paint-done').click();
  await expect(panel).toHaveCount(0);
  await ready(page);
  expect((await layers(page)).find((l) => l.id === made!.id)!.model).not.toBe(made!.model);
  await dispatch(page, 'undo');
  await ready(page);
  expect(await hash(page)).toBe(drawn);

  // 新建整个是一步
  await dispatch(page, 'undo');
  await ready(page);
  expect((await layers(page)).filter((l) => l.type === 'model')).toHaveLength(0);
  expect(await hash(page)).toBe(empty);
});

test('T-MDL-63 右键模型给骨骼加动作：骨骼是模型下面的一行，用时间轴打关键帧，画面跟着动；撤销回到原来', async () => {
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Bones', blank: true });
  const saved = await page.evaluate(async (text) => window.allay.models!.save('robot', new TextEncoder().encode(text)), JSON.stringify(robotModel()));
  if (!('ok' in saved) || !saved.ok) throw new Error(JSON.stringify(saved));
  const bot = (await dispatch(page, 'animAddModel', { model: saved.model.id, name: 'robot' })) as string;
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  const still = await hash(page);

  const open = async () => {
    await page.locator(`[data-testid="anim-layer"][data-layer="${bot}"]`).click({ button: 'right' });
    await page.getByTestId('anim-menu-bones').click();
    await page.getByTestId('anim-menu-bone').filter({ hasText: 'head' }).click();
  };
  await open();
  await expect(page.getByTestId('anim-bone-name')).toContainText('head');
  await expect(page.getByTestId('anim-prop-opacity')).toHaveCount(0);
  const bone = (await layers(page)).find((l) => l.type === 'bone')!;
  // 再点同一块：选中已有的，不再加一行
  await open();
  expect((await layers(page)).filter((l) => l.type === 'bone')).toHaveLength(1);

  await page.getByTestId('anim-key-toggle-rotZ').click();
  const value = page.getByTestId('anim-prop-rotZ').getByRole('textbox');
  await value.fill('60');
  await value.press('Enter');
  await ready(page);
  expect(await hash(page)).not.toBe(still);
  expect((await layers(page)).find((l) => l.id === bone.id)).toMatchObject({ props: { rotZ: { keys: [{ t: 1, v: 60 }] } } });
  if (process.env.ALLAY_MODEL_SHOT) await archiveShot(page, process.env.ALLAY_MODEL_SHOT.replace('.png', '-bones.png'));
  await dispatch(page, 'animRemoveLayer', { layer: bone.id });
  await ready(page);
  expect(await hash(page)).toBe(still);
});

test('T-MDL-53 画到一半取消、改去画别的、关窗口都先问；没画过不问；编辑时收起素材卡片', async () => {
  launched = await launchApp(dir, { ALLAY_E2E_CLOSE_GUARD: '1' });
  const { page, app } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Model', blank: true });
  await ready(page);
  const card = page.getByTestId('resources-onboarding');
  const panel = page.getByTestId('skin-paint-panel');
  const confirm = page.getByTestId('confirm-dialog');
  await expect(card).toBeVisible();
  await dispatch(page, 'animNewModel');
  await expect(panel).toBeVisible();
  await expect(card).toHaveCount(0);
  // 没画过：直接取消
  await page.getByTestId('skin-paint-cancel').click();
  await expect(panel).toHaveCount(0);
  await expect(card).toBeVisible();

  await dispatch(page, 'animNewModel');
  const height = page.getByTestId('model-box-size-y').getByRole('textbox');
  await height.fill('14');
  await height.press('Enter');
  await page.getByTestId('skin-paint-cancel').click();
  await page.getByTestId('confirm-cancel').click();
  await expect(height).toHaveValue('14');
  // 关窗口：先问画到一半的，再问工程；留下时什么都没丢
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
  await expect(confirm).toBeVisible();
  await page.getByTestId('confirm-cancel').click();
  await expect(confirm).toHaveCount(0);
  await expect(height).toHaveValue('14');
  await page.getByTestId('skin-paint-cancel').click();
  await page.getByTestId('confirm-ok').click();
  await expect(panel).toHaveCount(0);
  expect((await layers(page)).filter((l) => l.type === 'model')).toHaveLength(0);
  // 关闭守卫会拦住测试的收尾：答应不保存
  const gone = new Promise<void>((resolve) => app.process().once('exit', () => resolve()));
  await app.evaluate(({ app: a }) => a.quit());
  if (await confirm.isVisible().catch(() => false)) await page.getByTestId('confirm-discard').click();
  await gone;
  launched = null;
});
