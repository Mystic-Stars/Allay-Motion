// 内嵌的建模组件（docs/model-editor.md 第 6 节，T-MDL-84）：组件是假的，从本机假服务下载，不访问真实网络
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import { startFakeModeler } from './fake-modeler';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const modelOf = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { type: string; model?: string }[] }).layers.find((l) => l.type === 'model')?.model;
/** 在组件自己的页面里执行 */
const inside = (app: ElectronApplication, code: string) =>
  app.evaluate(({ webContents }, code) => webContents.getAllWebContents().find((c) => c.getURL().startsWith('app://modeler/'))?.executeJavaScript(code) as Promise<unknown>, code);
/** 组件的视图：没有开着时为 null */
const view = (app: ElectronApplication) =>
  app.evaluate(({ BaseWindow }) => {
    const child = BaseWindow.getAllWindows().flatMap((w) => w.contentView.children).find((c) => 'webContents' in c && (c as Electron.WebContentsView).webContents?.getURL().startsWith('app://modeler/'));
    return child ? { visible: child.getVisible(), ...child.getBounds() } : null;
  });

test('T-MDL-84 右键用内嵌组件编辑：点了才下载，坏文件过不了校验；就地打开且隔离；取消先问；完成是一步撤销；坏结果留在编辑里；崩溃和删除', async () => {
  test.setTimeout(60_000);
  const dir = makeUserDataDir();
  const fake = await startFakeModeler();
  const { app, page } = await launchApp(dir, fake.env);
  try {
    await dispatch(page, 'animNew', { name: 'Model', blank: true });
    const model = await page.evaluate(async (text) => {
      const r = await window.allay.models!.save('robot', new TextEncoder().encode(text));
      return 'ok' in r && r.ok ? r.model.id : '';
    }, JSON.stringify(robotModel()));
    await dispatch(page, 'animAddLayer', { type: 'model' });
    const layer = (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; type: string }[] }).layers.find((l) => l.type === 'model')!.id;
    await dispatch(page, 'animSetModel', { layers: [layer], model });
    const editor = page.getByTestId('model-tool-editor');
    const enter = async () => {
      await page.locator(`[data-testid="anim-layer"][data-layer="${layer}"]`).click({ button: 'right' });
      await page.getByTestId('anim-menu-model-tool').click();
    };

    // 下载：打开对话框不联网；坏文件不留下
    await enter();
    const panel = page.getByTestId('model-tool');
    await expect(panel).toContainText('GPL-3.0-or-later');
    await expect(page.getByTestId('model-tool-open')).toBeDisabled();
    expect(fake.requests).toEqual([]);
    if (process.env.ALLAY_MODEL_SHOT) await archiveShot(page, process.env.ALLAY_MODEL_SHOT);
    fake.breakDownloads(true);
    await page.getByTestId('model-tool-download').click();
    await expect(page.getByTestId('model-tool-error')).toBeVisible();
    fake.breakDownloads(false);
    await page.getByTestId('model-tool-download').click();
    await expect(panel).toHaveAttribute('data-status', 'downloaded');
    await page.getByTestId('model-tool-open').click();

    // 就地打开，不另开窗口；隔离该拦的都拦下了
    await expect(editor).toHaveAttribute('data-phase', 'ready');
    await expect.poll(() => view(app)).toMatchObject({ visible: true, x: 0 });
    expect((await view(app))!.y).toBeGreaterThan(60);
    expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1);
    expect(await inside(app, 'probe')).toEqual({ bridge: 'undefined', node: 'undefinedundefined', network: true, app: true, evaluated: true, popup: true, camera: true, unknown: 404 });
    expect(fake.requests.some((url) => url.includes('leak'))).toBe(false);

    // 没改过：直接关；改过：先问，问的时候视图藏起来，不会盖住对话框
    await page.getByTestId('model-tool-leave').click();
    await expect(editor).toHaveCount(0);
    await expect.poll(() => view(app)).toBeNull();
    await enter();
    await expect(editor).toHaveAttribute('data-phase', 'ready');
    await inside(app, 'change("one")');
    await page.getByTestId('model-tool-leave').click();
    await expect(page.getByTestId('confirm-ok')).toBeVisible();
    await expect.poll(async () => (await view(app))?.visible).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await view(app))?.visible).toBe(true);

    // 坏结果：留在编辑里；好结果：换掉模型，一步撤销
    await inside(app, 'window.broken = true');
    await page.getByTestId('model-tool-done').click();
    await expect(page.getByTestId('model-tool-editor-error')).not.toBeEmpty();
    expect(await modelOf(page)).toBe(model);
    await inside(app, 'window.broken = false');
    await page.getByTestId('model-tool-done').click();
    await expect(editor).toHaveCount(0);
    expect(await modelOf(page)).not.toBe(model);
    await dispatch(page, 'undo');
    expect(await modelOf(page)).toBe(model);

    // 组件自己崩溃：动画不受影响，回到原来的界面
    await enter();
    await expect(editor).toHaveAttribute('data-phase', 'ready');
    await inside(app, 'change("manual draft")');
    const record = page.getByTestId('model-tool-record-draft');
    await record.click();
    await expect(editor.getByRole('status')).not.toBeEmpty();
    await expect(record).toBeEnabled();
    expect(await page.evaluate(() => window.allay.editorDrafts!.list())).toEqual([]);
    await app.evaluate(({ webContents }) => webContents.getAllWebContents().find((c) => c.getURL().startsWith('app://modeler/'))!.forcefullyCrashRenderer());
    await expect(editor).toHaveCount(0);
    await expect(page.locator('[data-testid="notice"][data-kind="error"]')).toBeVisible();
    expect(await modelOf(page)).toBe(model);
    expect(await page.evaluate(() => window.allay.editorDrafts!.list())).toMatchObject([{ kind: 'component', name: 'robot' }]);
    await dispatch(page, 'editorDrafts');
    const row = page.getByTestId('editor-draft-row-component');
    const models = () => page.evaluate(() => window.allay.models!.list().then((list) => list.length));
    const before = await models();
    await row.getByTestId('editor-draft-copy').click();
    await expect.poll(models).toBe(before + 1);
    await page.keyboard.press('Escape');

    expect(await page.evaluate(() => window.allay.modelTool!.act('remove'))).toMatchObject({ status: 'absent' });
    expect(existsSync(join(dir, 'model-tool/test'))).toBe(false);
  } finally {
    await app.close();
    fake.close();
    removeUserDataDir(dir);
  }
});
