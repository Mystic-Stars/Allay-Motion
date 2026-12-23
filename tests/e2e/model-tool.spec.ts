// 用外部建模软件编辑（docs/model-editor.md 第 6 节，T-MDL-84）：下载走本机假服务，程序是假的，不联网、不弹窗
import { once } from 'node:events';
import { readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}
const modelOf = async (page: Page) => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { type: string; model?: string }[] }).layers.find((l) => l.type === 'model')?.model;

test('T-MDL-84 右键用外部软件编辑：先问再下载，假文件过不了校验；选本机的打开；保存后换掉，一步撤销；坏文件不动', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  let requests = 0;
  const server = createServer((_req, res) => { requests++; res.end('fake'); }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  // 假程序：Node 自己。拿到 .bbmodel 会立刻退出，没有窗口
  const { app, page } = await launchApp(dir, { ALLAY_E2E_MODEL_TOOL_ORIGIN: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, ALLAY_E2E_MODEL_TOOL_PROGRAM: process.execPath });
  try {
    await dispatch(page, 'animNew', { name: 'Model', blank: true });
    const model = await page.evaluate(async (text) => {
      const r = await window.allay.models!.save('robot', new TextEncoder().encode(text));
      return 'ok' in r && r.ok ? r.model.id : '';
    }, JSON.stringify(robotModel()));
    await dispatch(page, 'animAddLayer', { type: 'model' });
    const layer = (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; type: string }[] }).layers.find((l) => l.type === 'model')!.id;
    await dispatch(page, 'animSetModel', { layers: [layer], model });
    const item = page.getByTestId('anim-menu-model-tool');
    const menu = () => page.locator(`[data-testid="anim-track"][data-layer="${layer}"]`).click({ button: 'right' });
    await menu();
    await expect(page.getByTestId('anim-menu-edit-model')).toBeVisible();
    // 拆掉可选模块的构建没有这一项，别的照常
    if ((await page.evaluate(() => window.allay.modelTool!.state())) === null) return void (await expect(item).toHaveCount(0));
    await item.click();
    const panel = page.getByTestId('model-tool');
    await expect(panel).toContainText('100.5 MB');
    await expect(panel).toContainText('GPL-3.0-or-later');
    await expect(page.getByTestId('model-tool-open')).toBeDisabled();
    expect(requests).toBe(0);
    if (process.env.ALLAY_MODEL_SHOT) await archiveShot(page, process.env.ALLAY_MODEL_SHOT);
    if (process.platform === 'win32') {
      await page.getByTestId('model-tool-download').click();
      await expect(page.getByTestId('model-tool-error')).toBeVisible();
      expect(requests).toBe(1);
      await expect(page.getByTestId('model-tool-open')).toBeDisabled();
    }
    await page.getByTestId('model-tool-choose').click();
    await expect(page.getByTestId('model-tool-own')).toHaveText(process.execPath);
    await page.getByTestId('model-tool-open').click();
    await expect(page.getByTestId('model-tool-dialog')).toHaveCount(0);

    const work = join(dir, 'model-tool/work');
    await expect.poll(() => { try { return readdirSync(work).length; } catch { return 0; } }).toBe(1);
    const file = join(work, readdirSync(work)[0]!, 'robot.bbmodel');
    writeFileSync(file, JSON.stringify({ ...robotModel(), name: 'changed' }));
    await expect.poll(() => modelOf(page)).not.toBe(model);
    const next = await modelOf(page);
    writeFileSync(file, 'broken');
    await expect(page.locator('[data-testid="notice"][data-kind="error"]')).toBeVisible();
    expect(await modelOf(page)).toBe(next);
    await dispatch(page, 'undo');
    expect(await modelOf(page)).toBe(model);
  } finally {
    await app.close();
    server.close();
    removeUserDataDir(dir);
  }
});
