import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

// 动画脚本（docs/animation-editor.md 第 15 节）在真实界面里：同意之前不跑，写错保留画面，死循环停得下来。

let launched: Launched | null = null;
let dir = '';
test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
const hash = (page: Page, t: number) => page.evaluate((time) => window.__allayTest!.previewHash(time), t);
async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}

const doc = (code: string) => ({
  ...newAnimationDoc('Scripted', 'B', { blank: true, duration: 2 }),
  layers: [{ id: 'box', name: 'box', type: 'rect', width: 200, height: 200, color: '#ff0000', props: {} }],
  script: { code },
});
const RIGHT = `onFrame((t) => { layer('box').x = 300 + t; });`;
const LEFT = `onFrame((t) => { layer('box').x = -300 - t; });`;
const setScript = (page: Page, code: string) => dispatch(page, 'animSetText', { text: JSON.stringify(doc(code)) });

test('T-ANIM-183 打开别人的动画：脚本先不跑，其余照常显示；同意后跑，存过的不再问，改了内容再问', async () => {
  test.setTimeout(120_000);
  dir = makeUserDataDir();
  const file = join(dir, 'shared.allay');
  const project = (code: string) => JSON.stringify({ formatVersion: 1, name: 'shared', template: { id: 'user.abc123.animation', version: '0.0.0' }, output: { width: 640, height: 360, fps: 30 }, animation: doc(code) });
  const open = async (page: Page) => {
    await page.getByTestId('project-menu').click();
    await page.getByTestId('project-open').click();
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await ready(page);
    // 哈希连尺寸一起比：时间轴长高时预览框在缩小，要等它停
    await layoutSettled(page);
  };
  writeFileSync(file, project(RIGHT));
  launched = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file });
  let { page } = launched;
  await ready(page);
  await open(page);
  const notice = page.getByTestId('script-notice');
  await expect(notice).toHaveAttribute('data-kind', 'waiting');
  const still = await hash(page, 1);
  expect((await page.evaluate(() => window.__allayTest!.previewStats(1))).maxAlpha).toBe(255);
  if (process.env.ALLAY_SHOT) await page.screenshot({ path: join(process.env.ALLAY_SHOT, 'script-waiting.png') });
  await page.getByTestId('script-allow').click();
  await expect(notice).toHaveCount(0);
  await expect.poll(() => hash(page, 1)).not.toBe(still);
  // 只记哈希
  await expect.poll(() => existsSync(join(dir, 'trusted-scripts.json'))).toBe(true);
  expect(readFileSync(join(dir, 'trusted-scripts.json'), 'utf8')).not.toContain('onFrame');

  await launched.app.close();
  launched = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: file });
  page = launched.page;
  await ready(page);
  await open(page);
  await expect.poll(() => hash(page, 1)).not.toBe(still);
  await expect(page.getByTestId('script-notice')).toHaveCount(0);
  writeFileSync(file, project(LEFT));
  await open(page);
  await expect(page.getByTestId('script-notice')).toHaveAttribute('data-kind', 'waiting');
  expect(await hash(page, 1)).toBe(still);
});

test('T-ANIM-183 自己写的不打扰；写错、出错、死循环都保留上一份的画面，改好就恢复', async () => {
  test.setTimeout(120_000);
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Mine' });
  await setScript(page, RIGHT);
  await ready(page);
  await layoutSettled(page);
  const notice = page.getByTestId('script-notice');
  await expect(notice).toHaveCount(0);
  const right = await hash(page, 1);
  await setScript(page, LEFT);
  await ready(page);
  const left = await hash(page, 1);
  expect(left).not.toBe(right);
  for (const [code, line] of [
    [`${LEFT}\nconst a = ;`, 2],
    [`// x\nonFrame(() => { layer('nope').x = 1; });`, 2],
    [`onFrame((t) => {\n  while (true) {}\n});`, 2],
  ] as const) {
    await setScript(page, code);
    await expect(notice).toHaveAttribute('data-kind', 'issue');
    await expect(notice).toContainText(String(line));
    await ready(page);
    expect(await hash(page, 1), code).toBe(left);
  }
  if (process.env.ALLAY_SHOT) await page.screenshot({ path: join(process.env.ALLAY_SHOT, 'script-issue.png') });
  // 卡在自带的函数里：看门狗停掉 Worker，新的接着用上一份
  await page.evaluate(() => window.__allayTest!.setPreviewTimeouts({ load: 1500 }));
  await setScript(page, `const n = /^(a+)+$/.test('a'.repeat(40) + 'b');\n${RIGHT}`);
  await expect(notice).toHaveAttribute('data-kind', 'issue');
  await page.evaluate(() => window.__allayTest!.setPreviewTimeouts({ load: 10_000 }));
  await ready(page);
  await expect.poll(() => hash(page, 1), { timeout: 20_000 }).toBe(left);
  await setScript(page, RIGHT);
  await expect(notice).toHaveCount(0);
  await expect.poll(() => hash(page, 1)).toBe(right);
});
