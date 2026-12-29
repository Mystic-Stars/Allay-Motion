import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { launchApp, makeUserDataDir, removeUserDataDir, type Launched, type LaunchOptions } from './helpers';

// T-UX-12 “新建”页（docs/06-ui-design.md 6.17）。后台测试缺省直接进编辑器，这里用开关打开

let dir: string;
let last: Launched | null = null;
const launch = async (env: Record<string, string> = {}, opts: LaunchOptions = {}): Promise<Page> => {
  last = await launchApp(dir, { ALLAY_E2E_START_PAGE: '1', ...env }, opts);
  return last.page;
};
test.beforeEach(() => {
  dir = makeUserDataDir();
});
test.afterEach(async () => {
  await last?.app.close();
  last = null;
  removeUserDataDir(dir);
});
const project = (page: Page) => page.evaluate(() => window.__allayTest!.project());
const start = (page: Page) => page.getByTestId('start-page');

test('T-UX-12 没有原版素材时，模板卡片播的是不缺贴图的模板', async () => {
  const page = await launch();
  await expect(start(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.__allayTest!.coverStats().sheets), { timeout: 60_000 }).toEqual([expect.stringContaining('allay.builtin.ice-shatter')]);
  await expect(page.getByTestId('start-template-card').locator('canvas')).toBeVisible();
});

test('T-UX-12 启动先显示；两条路都是两次点击；打开它不动工程，换工程前才问；从动画一次点击回到模板库', async () => {
  const page = await launch();
  await expect(start(page)).toBeVisible();
  // 盖着编辑器时，顶栏不显示下面那个工程的名字和操作
  await expect(page.getByTestId('project-name')).toHaveCount(0);
  await expect(page.getByTestId('topbar-export')).toHaveCount(0);
  // 整块都被它盖住：下面自带层级的工具条、播放头也不能穿上来（inert 的元素不参与命中，先临时去掉）
  expect(await page.evaluate(() => {
    const cover = document.querySelector('[data-testid="start-page"]')!;
    const below = cover.previousElementSibling as HTMLElement;
    below.inert = false;
    const r = cover.getBoundingClientRect();
    let through = 0;
    for (let x = r.left + 5; x < r.right; x += 10) for (let y = r.top + 5; y < r.bottom; y += 10) if (below.contains(document.elementFromPoint(x, y))) through++;
    below.inert = true;
    return through;
  })).toBe(0);
  await expect(page.getByTestId('start-template')).toBeFocused();
  // 模板：一次点击进编辑器，焦点在搜索框，再点一张卡片就开始编辑
  await page.keyboard.press('Enter');
  await expect(start(page)).toHaveCount(0);
  await expect(page.locator('#gallery-search')).toBeFocused();
  await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', 'template');

  // 有没保存的改动：打开这一页不问，单键快捷键不碰下面的工程，Esc 原样回去
  await page.evaluate(() => window.__allayTest!.setParams({ cols: 20 }));
  await page.getByTestId('topbar-new').click();
  await expect(start(page)).toBeVisible();
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  await page.locator('body').press('KeyR');
  await page.keyboard.press('Control+KeyZ');
  await page.keyboard.press('Escape');
  await expect(start(page)).toHaveCount(0);
  expect((await project(page)).params.cols).toBe(20);

  // 动画：展开表单，Esc 先收起表单；回车创建时才问，取消就留在这一页
  await page.keyboard.press('Control+KeyN');
  await page.getByTestId('start-animation').click();
  await expect(page.locator('#anim-new-name')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('start-animation')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page.getByTestId('confirm-dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  await expect(page.getByTestId('start-animation-form')).toBeVisible();
  expect((await project(page)).params.cols).toBe(20);
  await page.locator('#anim-new-name').fill('标题飞入');
  await page.getByTestId('anim-composition-apply').click();
  await page.getByTestId('confirm-discard').click();
  await expect(start(page)).toHaveCount(0);
  // 填的名字就是工程名，保存时也用它当文件名
  await expect(page.getByTestId('project-name')).toHaveText('标题飞入');
  await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', 'animation');

  // 动画里模板库还在。卡片的更多选项提供新建工程，取消不动动画。
  await expect(page.getByTestId('panel-outliner')).toBeVisible();
  await page.keyboard.press('Control+KeyF');
  await expect(page.locator('#gallery-search')).toBeFocused();
  await page.getByTestId('left-tab-templates').click();
  const card = page.getByTestId('template-allay.builtin.block-wipe');
  await card.scrollIntoViewIfNeeded();
  const more = page.getByTestId('gallery-more-allay.builtin.block-wipe');
  await card.hover();
  await more.click();
  await expect(page.getByTestId('pick-new-project')).toBeVisible();
  await expect(page.getByTestId('pick-open-animation')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', 'animation');
  await card.hover();
  await more.click();
  // 刚建好、没动过的动画没有东西可丢，不再多问一次
  await page.getByTestId('pick-new-project').click();
  await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', 'template');
});

test('T-UX-12 封面、最近的工程、直接进编辑器的开关', async () => {
  const file = join(dir, 'demo.allay');
  let page = await launch({ ALLAY_E2E_PROJECT_PATH: file });
  await expect(page.getByTestId('start-no-recents')).toBeVisible();
  await page.getByTestId('start-cover').click();
  await page.getByTestId('cover-new-create').click();
  await expect(start(page)).toHaveCount(0);
  await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', 'cover');
  await page.keyboard.press('Control+KeyS');
  await expect(page.getByTestId('project-name')).toHaveText('demo');
  await last!.app.close();

  page = await launch({ ALLAY_E2E_PROJECT_PATH: file });
  const recent = page.getByTestId('start-recents').getByRole('button');
  await expect(recent).toHaveCount(1);
  await expect(recent).toHaveAttribute('data-kind', 'cover');
  await recent.click();
  await expect(page.getByTestId('project-name')).toHaveText('demo');
  await page.evaluate(() => window.__allayTest!.dispatch('settings', { page: 'general' }));
  await page.getByTestId('settings-start-in-editor').click();
  await expect.poll(() => page.evaluate(() => window.allay.settings.get().then((s) => s.startInEditor))).toBe(true);
  await last!.app.close();

  page = await launch();
  await expect(page.getByTestId('project-name')).toBeVisible();
  await expect(start(page)).toHaveCount(0);
});

test('T-UX-12 双击工程文件启动时跳过；开着这一页时第二实例打开文件，这一页自己关掉', async () => {
  const file = join(dir, 'demo.allay');
  let page = await launch({ ALLAY_E2E_PROJECT_PATH: file });
  await page.getByTestId('start-template').click();
  await page.evaluate(() => window.__allayTest!.setParams({ cols: 20 }));
  await page.keyboard.press('Control+KeyS');
  await expect(page.getByTestId('project-name')).toHaveText('demo');
  await last!.app.close();

  page = await launch({}, { args: [file] });
  // 从第一次画出来到打开完都没有出现过
  await expect(page.getByTestId('project-name')).toHaveText('demo');
  await expect(start(page)).toHaveCount(0);
  expect((await project(page)).params.cols).toBe(20);

  await page.keyboard.press('Control+KeyN');
  await expect(start(page)).toBeVisible();
  await last!.app.evaluate(({ app }, [path, cwd]) => app.emit('second-instance', {}, ['app', path], cwd), [file, dir] as const);
  await expect(start(page)).toHaveCount(0);
  await expect(page.getByTestId('project-name')).toHaveText('demo');
});

test('T-UX-12 有要恢复的工程时先问：恢复了就不出现，不恢复才出现', async () => {
  let page = await launch();
  await page.getByTestId('start-template').click();
  await page.evaluate(() => window.__allayTest!.setParams({ cols: 20 }));
  await expect.poll(() => page.evaluate(() => window.__allayTest!.project().params.cols)).toBe(20);
  await expect.poll(() => existsSync(join(dir, 'recovery', 'current.json'))).toBe(true);
  const copy = readFileSync(join(dir, 'recovery', 'current.json'));
  await last!.app.close();
  const leave = () => { mkdirSync(join(dir, 'recovery'), { recursive: true }); writeFileSync(join(dir, 'recovery', 'current.json'), copy); };

  leave();
  page = await launch();
  await expect(page.getByTestId('recovery-restore')).toBeVisible();
  await expect(start(page)).toHaveCount(0);
  await page.getByTestId('recovery-restore').click();
  await expect.poll(async () => (await project(page)).params.cols).toBe(20);
  await expect(start(page)).toHaveCount(0);
  await last!.app.close();

  leave();
  page = await launch();
  await page.getByTestId('recovery-discard').click();
  await expect(start(page)).toBeVisible();
});

for (const language of ['zh-CN', 'en']) {
  test(`T-UX-12 ${language}：1120×700 下没有截断的文字、没有缺的文案`, async () => {
    writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, language } }));
    const page = await launch();
    await last!.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.setContentSize(1120, 700));
    await expect(page.getByTestId('start-template')).toBeEnabled();
    const clipped = () => page.evaluate(() => [...document.querySelectorAll('[data-testid="start-page"] :is(h1,h2,p,button,label,span)')].filter((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map((e) => e.textContent));
    expect(await clipped()).toEqual([]);
    await page.getByTestId('start-animation').click();
    await expect(page.getByTestId('anim-composition-apply')).toBeInViewport();
    expect(await clipped()).toEqual([]);
    expect(await page.evaluate(() => window.__allayTest!.missingKeys())).toEqual([]);
  });
}
