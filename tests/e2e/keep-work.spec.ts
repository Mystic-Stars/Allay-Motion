import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type ElectronApplication, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// T-ARC-9 关窗口不丢工作、T-ARC-10 崩溃恢复（docs/decisions.md“关窗口不丢工作”）

const GUARD = { ALLAY_E2E_CLOSE_GUARD: '1' };
const cols = (page: Page) => page.evaluate(() => window.__allayTest!.project().params.cols);
const edit = async (page: Page, value: number) => {
  await page.evaluate((v) => window.__allayTest!.setParams({ cols: v }), value);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
};
const closeWindow = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.close());
const windows = (app: ElectronApplication) => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length);
type Child = ReturnType<ElectronApplication['process']>;
/** 启动时就记下进程：应用退出后 app.process() 取不到了 */
const children = new WeakMap<ElectronApplication, Child>();
const running = (child: Child) => child.exitCode === null && child.signalCode === null;
const exited = (app: ElectronApplication) => {
  const child = children.get(app)!;
  return running(child) ? new Promise<void>((resolve) => child.once('exit', () => resolve())) : Promise.resolve();
};
/** 连同子进程一起直接结束，相当于崩溃、断电 */
const kill = async ({ app }: Launched) => {
  const child = children.get(app)!;
  if (!running(child)) return;
  const gone = exited(app);
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
  else child.kill('SIGKILL');
  await gone;
};
const currentCopy = (dir: string) => join(dir, 'recovery', 'current.json');

let dir: string;
let last: Launched | null = null;
const launch = async (env: Record<string, string> = {}): Promise<Launched> => {
  last = await launchApp(dir, { ...GUARD, ...env });
  children.set(last.app, last.app.process());
  return last;
};
test.beforeEach(() => {
  dir = makeUserDataDir();
});
test.afterEach(async () => {
  if (last) await kill(last);
  last = null;
  removeUserDataDir(dir);
});

test('T-ARC-9 打开请求返回前继续编辑，保留修改、撤销和磁盘上的原稿', async () => {
  const { app, page } = await launch();
  const original = join(dir, 'slow.allay');
  await app.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: path })) as typeof dialog.showSaveDialog;
    (dialog as unknown as Record<string, unknown>).showOpenDialog = () => new Promise((resolve) => {
      (globalThis as { finishOpen?: () => void }).finishOpen = () => resolve({ canceled: false, filePaths: [path] });
    });
  }, original);
  await edit(page, 20);
  await page.evaluate(() => window.__allayTest!.dispatch('saveProject'));
  await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  const bytes = readFileSync(original);
  const opening = page.evaluate(() => window.__allayTest!.dispatch('openProject'));
  await expect.poll(() => app.evaluate(() => !!(globalThis as { finishOpen?: () => void }).finishOpen)).toBe(true);
  await edit(page, 27);
  await app.evaluate(() => (globalThis as { finishOpen?: () => void }).finishOpen!());
  expect(await opening).toMatchObject({ ok: true });
  await expect(page.getByTestId('notice')).toContainText(/project changed|当前工程有变化/);
  expect(await cols(page)).toBe(27);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  await expect.poll(() => existsSync(currentCopy(dir))).toBe(true);
  await page.evaluate(() => window.__allayTest!.dispatch('undo'));
  expect(await cols(page)).toBe(20);
  expect(readFileSync(original)).toEqual(bytes);
});

test('T-ARC-9 连续等待保存、新建、打开，每个命令完成时都能读到对应的工程', async () => {
  const file = join(dir, 'ordered.allay');
  const { page } = await launch({ ALLAY_E2E_PROJECT_PATH: file });
  await edit(page, 26);
  const results = await page.evaluate(async () => {
    const api = window.__allayTest!;
    const steps = [];
    for (const id of ['saveProject', 'newProject', 'openProject']) {
      const { ok } = await api.dispatch(id);
      steps.push({ ok, value: api.project().params.cols });
    }
    return steps;
  });
  expect(results).toEqual([{ ok: true, value: 26 }, { ok: true, value: 12 }, { ok: true, value: 26 }]);
  expect(JSON.parse(readFileSync(file, 'utf8')).params.cols).toBe(26);
  await expect(page.getByTestId('project-name')).toHaveText('ordered');
  await expect(page.getByTestId('project-dirty')).toHaveCount(0);
});

test('T-ARC-11 从文件菜单打开保存历史，取消保持改动，恢复的副本另存且原稿不变', async () => {
  const original = join(dir, 'original.allay');
  const copy = join(dir, 'copy.allay');
  const { app, page } = await launch();
  await app.evaluate(({ dialog }, files) => {
    dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: files.shift()! })) as typeof dialog.showSaveDialog;
  }, [original, copy]);
  const save = async () => {
    await page.evaluate(() => window.__allayTest!.dispatch('saveProject'));
    await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  };
  await edit(page, 17);
  await save();
  await edit(page, 23);
  await save();
  const previous = readFileSync(original);
  await edit(page, 25);
  await page.getByTestId('project-menu').click();
  await page.getByTestId('project-save-history').click();
  const entry = page.getByTestId('project-history').locator('ol button');
  await entry.click();
  await page.getByTestId('confirm-cancel').click();
  expect(await cols(page)).toBe(25);
  await entry.click();
  await page.getByTestId('confirm-discard').click();
  await expect.poll(() => cols(page)).toBe(17);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  await save();
  expect(readFileSync(original)).toEqual(previous);
  expect(JSON.parse(readFileSync(copy, 'utf8')).params.cols).toBe(17);
});

test('T-UI-9 没有游戏素材时，动画画布默认不被引导挡住，仍能手动展开并收起', async () => {
  const { page } = await launch();
  await page.evaluate(() => window.__allayTest!.dispatch('animNew', { name: 'Test', blank: true }));
  const button = page.getByTestId('resources-onboarding');
  await expect(button).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByTestId('onboarding-add-pack')).toHaveCount(0);
  await button.click();
  await expect(page.getByTestId('onboarding-add-pack')).toBeVisible();
  await page.getByTestId('resources-collapse').click();
  await expect(button).toHaveAttribute('aria-expanded', 'false');
});

test('T-ARC-9 没有改动、只是换了模板：直接关', async () => {
  const { app, page } = await launch();
  const other = (await page.evaluate(() => window.__allayTest!.templates())).find((t) => t.id !== 'allay.builtin.block-wipe')!;
  await page.evaluate(([id, v]) => window.__allayTest!.selectTemplate(id!, v!), [other.id, other.version]);
  await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  const gone = exited(app);
  await closeWindow(app).catch(() => undefined);
  await gone;
});

test('T-ARC-9 有改动时关窗口：取消留下；不保存就退出，不留恢复文件', async () => {
  const { app, page } = await launch();
  await edit(page, 20);
  await expect.poll(() => existsSync(currentCopy(dir)), { timeout: 15_000 }).toBe(true);
  await closeWindow(app);
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await expect(page.getByTestId('confirm-save')).toBeFocused();
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  expect(await windows(app)).toBe(1);
  expect(await cols(page)).toBe(20);
  // 退出（不只是关窗口）走同一条路
  await app.evaluate(({ app: a }) => a.quit());
  const gone = exited(app);
  await page.getByTestId('confirm-discard').click();
  await gone;
  expect(existsSync(currentCopy(dir))).toBe(false);
});

test('T-ARC-9 改了参数再换模板：关窗口仍会问，恢复文件留着换掉的那份', async () => {
  const { app, page } = await launch();
  const other = (await page.evaluate(() => window.__allayTest!.templates())).find((t) => t.id !== 'allay.builtin.block-wipe')!;
  await edit(page, 20);
  await page.evaluate(([id, v]) => window.__allayTest!.selectTemplate(id!, v!), [other.id, other.version]);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  await expect.poll(() => existsSync(currentCopy(dir))).toBe(true);
  expect(readFileSync(currentCopy(dir), 'utf8')).toContain('allay.builtin.block-wipe');
  await closeWindow(app);
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await expect(page.getByTestId('confirm-save')).toHaveCount(0);
  await page.getByTestId('confirm-cancel').click();
  // 照提示撤销，改动回来了
  await page.evaluate(() => window.__allayTest!.dispatch('undo'));
  await expect.poll(() => cols(page)).toBe(20);
  await closeWindow(app);
  await expect(page.getByTestId('confirm-save')).toBeVisible();
  const gone = exited(app);
  await page.getByTestId('confirm-discard').click();
  await gone;
  expect(existsSync(currentCopy(dir))).toBe(false);
});

test('T-ARC-9 选保存：保存对话框里取消、写不进去都不关；存好了才关', async () => {
  const { app, page } = await launch();
  const target = join(dir, 'kept.allay');
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { __savePath: string | null };
    g.__savePath = null;
    dialog.showSaveDialog = (() => Promise.resolve(g.__savePath ? { canceled: false, filePath: g.__savePath } : { canceled: true, filePath: '' })) as typeof dialog.showSaveDialog;
  });
  const pick = (path: string | null) => app.evaluate((_e, p) => void ((globalThis as unknown as { __savePath: string | null }).__savePath = p), path);
  await edit(page, 20);
  const saveFromDialog = async () => {
    await closeWindow(app);
    await page.getByTestId('confirm-save').click();
  };
  await saveFromDialog();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  expect(await windows(app)).toBe(1);
  // 上级是一个文件，写不进去
  writeFileSync(join(dir, 'blocked'), 'x');
  await pick(join(dir, 'blocked', 'a.allay'));
  await saveFromDialog();
  await expect(page.getByText(/Can’t write to this location|无法写入这个位置/).first()).toBeVisible();
  expect(await windows(app)).toBe(1);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  await pick(target);
  const gone = exited(app);
  await saveFromDialog();
  await gone;
  expect(JSON.parse(readFileSync(target, 'utf8')).params).toEqual({ cols: 20 });
  expect(existsSync(currentCopy(dir))).toBe(false);
});

test('T-ARC-9 动画代码写到一半就关窗：默认继续编辑，无法保存时保留原件，修复后才保存退出', async () => {
  const path = join(dir, 'animation.allay');
  const { app, page } = await launch({ ALLAY_E2E_PROJECT_PATH: path });
  const command = (id: string, input?: unknown) => page.evaluate(async ({ id, input }) => {
    const result = await window.__allayTest!.dispatch(id, input);
    if (!result.ok) throw new Error(result.message);
    return result.output;
  }, { id, input });
  await command('animNew', { name: 'Draft', blank: true });
  await command('animAddLayer', { type: 'rect' });
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  await command('saveProject');
  await expect(page.getByTestId('project-dirty')).toHaveCount(0);
  const original = readFileSync(path);
  const { text } = await command('animGet') as { text: string };
  await command('animToggleCode');
  const editor = page.getByTestId('anim-code-editor').locator('.cm-content, textarea');
  await editor.click();
  await page.keyboard.press('Control+a');
  await page.keyboard.insertText('{ "unfinished":');
  // 让上一条 IPC 到达主进程，不等待代码解析或已修改标记。
  await page.evaluate(() => window.allay.app.info().then(() => undefined));
  await closeWindow(app);
  await expect(page.getByTestId('confirm-dialog')).toContainText(/动画代码有错误|animation code has errors/);
  await expect(page.getByTestId('confirm-save')).toHaveCount(0);
  await expect(page.getByTestId('confirm-cancel')).toBeFocused();
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  await expect(page.getByTestId('anim-code-issues')).toBeVisible();
  await command('saveProject');
  await expect(page.getByTestId('notice')).toContainText(/工程未保存|project wasn’t saved/);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  expect(await command('animGet')).toMatchObject({ text: '{ "unfinished":', valid: false });
  expect(readFileSync(path)).toEqual(original);
  await command('animSetText', { text: JSON.stringify({ ...JSON.parse(text), duration: 3 }) });
  await expect(page.getByTestId('anim-code-issues')).toHaveCount(0);
  await closeWindow(app);
  const gone = exited(app);
  await page.getByTestId('confirm-save').click();
  await gone;
  expect(JSON.parse(readFileSync(path, 'utf8')).animation.duration).toBe(3);
});

test('T-ARC-9 界面卡死：能强制关，改动下次能恢复', async () => {
  const { app, page } = await launch();
  await edit(page, 21);
  await expect.poll(() => existsSync(currentCopy(dir)), { timeout: 15_000 }).toBe(true);
  await app.evaluate(({ dialog }) => {
    const g = globalThis as unknown as { __forceAsked: number };
    g.__forceAsked = 0;
    dialog.showMessageBox = (() => Promise.resolve({ response: g.__forceAsked++ === 0 ? 0 : 1, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox;
  });
  // 主线程空转，不再回应任何消息（等它真的卡住了再关）
  await page.evaluate(() => void setTimeout(() => { for (;;); }, 50));
  await new Promise((resolve) => setTimeout(resolve, 300));
  await closeWindow(app);
  const asked = () => app.evaluate(() => (globalThis as unknown as { __forceAsked: number }).__forceAsked);
  // 第一次选“继续等待”：窗口还在
  await expect.poll(asked, { timeout: 15_000 }).toBe(1);
  expect(await windows(app)).toBe(1);
  const gone = exited(app);
  await closeWindow(app);
  await gone;
  expect(existsSync(currentCopy(dir))).toBe(true);
  const next = await launch();
  await next.page.getByTestId('recovery-restore').click();
  await expect.poll(() => cols(next.page)).toBe(21);
});

test('T-ARC-10 进程被结束：重开后问要不要恢复；恢复后仍算没保存，不恢复就清掉', async () => {
  const project = join(dir, 'mine.allay');
  const first = await launch({ ALLAY_E2E_PROJECT_PATH: project });
  await edit(first.page, 18);
  await first.page.evaluate(() => window.__allayTest!.dispatch('saveProject'));
  await expect(first.page.getByTestId('project-dirty')).toHaveCount(0);
  await edit(first.page, 19);
  await expect.poll(() => existsSync(currentCopy(dir)), { timeout: 15_000 }).toBe(true);
  await kill(first);

  const second = await launch({ ALLAY_E2E_PROJECT_PATH: project });
  await expect(second.page.getByTestId('confirm-dialog')).toContainText('mine');
  await second.page.getByTestId('recovery-restore').click();
  await expect.poll(() => cols(second.page)).toBe(19);
  await expect(second.page.getByTestId('project-name')).toHaveText('mine');
  await expect(second.page.getByTestId('project-dirty')).toBeVisible();
  expect(JSON.parse(readFileSync(project, 'utf8')).params).toEqual({ cols: 18 });
  // 恢复之后马上又崩：还找得回来
  await expect.poll(() => existsSync(currentCopy(dir)) && !existsSync(join(dir, 'recovery', 'previous.json'))).toBe(true);
  await kill(second);

  const third = await launch({ ALLAY_E2E_PROJECT_PATH: project });
  await third.page.getByTestId('recovery-discard').click();
  await expect(third.page.getByTestId('confirm-dialog')).toHaveCount(0);
  await expect.poll(() => existsSync(join(dir, 'recovery', 'previous.json'))).toBe(false);
  expect(await cols(third.page)).toBe(12);
});

test('T-ARC-10 重新载入界面：没保存的改动从副本找回', async () => {
  const { page } = await launch();
  await edit(page, 23);
  await expect.poll(() => existsSync(currentCopy(dir)), { timeout: 15_000 }).toBe(true);
  await page.evaluate(() => void window.allay.window.reload());
  await page.getByTestId('recovery-restore').click();
  await expect.poll(() => cols(page)).toBe(23);
});

test('T-ARC-10 启动只提示最新稿，保存历史可直接恢复中间一份，取消与成功都不误清其他记录', async () => {
  const folder = join(dir, 'recovery');
  mkdirSync(folder);
  const slots = ['previous.json', 'earlier-1.json', 'earlier-2.json'];
  const names = ['Latest', 'Middle', 'Oldest'];
  for (const [i, file] of slots.entries()) {
    writeFileSync(join(folder, file), JSON.stringify({
      formatVersion: 1, savedAt: new Date(1700000000000 - i * 60000).toISOString(), path: null,
      project: { formatVersion: 1, name: names[i], template: { id: 'allay.builtin.block-wipe', version: '1.0.0' }, params: { cols: 22 - i } },
    }));
  }
  const { page } = await launch();
  await expect(page.getByTestId('confirm-dialog')).toContainText('Latest');
  await expect(page.getByTestId('confirm-dialog')).not.toContainText('Middle');
  await page.getByTestId('confirm-cancel').click();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  await edit(page, 17);
  const open = async () => {
    await page.getByTestId('project-menu').click();
    await page.getByTestId('project-save-history').click();
    await expect(page.getByTestId('project-history')).toBeVisible();
  };
  await open();
  const rows = page.getByTestId('history-recovery-item');
  await expect(rows).toHaveCount(3);
  for (const [i, name] of names.entries()) await expect(rows.nth(i)).toContainText(name);
  const middle = rows.nth(1).getByTestId('history-recover');
  await middle.click();
  await page.getByTestId('confirm-cancel').click();
  expect(await cols(page)).toBe(17);
  expect(slots.map((file) => existsSync(join(folder, file)))).toEqual([true, true, true]);
  await middle.click();
  await page.getByTestId('confirm-discard').click();
  await expect(page.getByTestId('project-history')).toHaveCount(0);
  await expect.poll(() => cols(page)).toBe(21);
  await expect(page.getByTestId('project-dirty')).toBeVisible();
  expect(JSON.parse(readFileSync(currentCopy(dir), 'utf8')).project.params.cols).toBe(21);
  expect(slots.map((file) => existsSync(join(folder, file)))).toEqual([true, false, true]);
  await open();
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Latest');
  await expect(rows.last()).toContainText('Oldest');
});
