// 新建模型：拼方块、画像素，做好就是当前动画的图层（docs/model-editor.md，T-MDL-44、T-MDL-45）
import { expect, test, type Page } from '@playwright/test';
import { robotModel } from '../unit/helpers/bbmodel-fixtures';
import { archiveShot, launchApp, layoutSettled, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';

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
  await layoutSettled(page);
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

test('T-MDL-68 在画面上摆姿势：双击模型、点关节、拖转环和箭头；第一次拖动连同骨骼图层是一步撤销，录制时落关键帧', async () => {
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Pose', blank: true });
  const saved = await page.evaluate(async (text) => window.allay.models!.save('robot', new TextEncoder().encode(text)), JSON.stringify(robotModel()));
  if (!('ok' in saved) || !saved.ok) throw new Error(JSON.stringify(saved));
  const bot = (await dispatch(page, 'animAddModel', { model: saved.model.id, name: 'robot' })) as string;
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  const bones = async () => (await layers(page)).filter((l) => l.type === 'bone') as unknown as { id: string; bone: string; props: Record<string, unknown> }[];
  const joint = (name: string) => page.locator(`[data-testid="anim-stage-bone"][data-bone="${name}"]`);

  await dispatch(page, 'animPoseModel', { layer: bot });
  await expect(page.getByTestId('anim-stage-bone')).toHaveCount(6);
  await joint('armR').click();
  await expect(joint('armR')).toHaveAttribute('data-selected', 'true');
  expect(await bones()).toHaveLength(0);
  if (process.env.ALLAY_MODEL_SHOT) await archiveShot(page, process.env.ALLAY_MODEL_SHOT.replace('.png', '-pose.png'));

  // 正面看，rotZ 的环是正圆：从正下方拖到正右方，是逆时针 90 度
  const drag = async (from: [number, number], to: [number, number], shift = false) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    if (shift) await page.keyboard.down('Shift');
    const mid = [(from[0] + to[0]) / 2 + 8, (from[1] + to[1]) / 2 + 8] as const;
    await page.mouse.move(...mid, { steps: 4 });
    await page.mouse.move(...to, { steps: 4 });
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
    await ready(page);
  };
  const centre = async (name: string): Promise<[number, number]> => {
    const b = (await joint(name).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const [x, y] = await centre('armR');
  const r = 62;
  await drag([x + r * Math.SQRT1_2, y + r * Math.SQRT1_2], [x + r * Math.SQRT1_2, y - r * Math.SQRT1_2], true);
  const [made] = await bones();
  expect(made).toMatchObject({ bone: 'armR' });
  expect(Math.abs(made!.props.rotZ as number)).toBe(90);
  await expect(joint('armR')).toHaveAttribute('data-selected', 'true');
  // 一步撤销：骨骼图层也没了；重做回来
  await dispatch(page, 'undo');
  expect(await bones()).toHaveLength(0);
  await dispatch(page, 'redo');
  await ready(page);

  // 已经有关键帧的照常落关键帧；往上的箭头只改 y
  await joint('head').click();
  await page.waitForTimeout(100);
  const tip = (await page.getByTestId('anim-bone-y').boundingBox())!;
  const at: [number, number] = [tip.x + tip.width / 2, tip.y + tip.height / 2];
  await drag(at, [at[0], at[1] - 40]);
  const head = (await bones()).find((b) => b.bone === 'head')!;
  expect(head.props.y as number).toBeGreaterThan(0);
  expect(Object.keys(head.props)).toEqual(['y']);
  await page.getByTestId('anim-key-toggle-y').click();
  await page.evaluate(() => window.__allayTest!.setTime(2));
  await ready(page);
  const again = (await page.getByTestId('anim-bone-y').boundingBox())!;
  await drag([again.x + again.width / 2, again.y + again.height / 2], [again.x + again.width / 2, again.y + 60]);
  expect(((await bones()).find((b) => b.bone === 'head')!.props.y as { keys: { t: number }[] }).keys.map((k) => k.t)).toEqual([1, 2]);

  // 点身体选那块骨骼；点空白处退出
  const [lx, ly] = await centre('legL');
  await page.mouse.click(lx, ly + 25);
  await expect(joint('legL')).toHaveAttribute('data-selected', 'true');
  const stage = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  await page.mouse.click(stage.x + 12, stage.y + 12);
  await expect(page.getByTestId('anim-stage-bones')).toHaveCount(0);
});

test('T-MDL-70 够目标的骨骼在画面上拖：目标点跟着指针、开头不跳，转环改弯曲朝向，上一层的骨骼也有反应', async () => {
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Reach', blank: true });
  const saved = await page.evaluate(async (text) => window.allay.models!.save('robot', new TextEncoder().encode(text)), JSON.stringify(robotModel()));
  if (!('ok' in saved) || !saved.ok) throw new Error(JSON.stringify(saved));
  const bot = (await dispatch(page, 'animAddModel', { model: saved.model.id, name: 'robot' })) as string;
  await dispatch(page, 'animPoseModel', { layer: bot });
  const joint = (name: string) => page.locator(`[data-testid="anim-stage-bone"][data-bone="${name}"]`);
  await expect(page.getByTestId('anim-stage-bone')).toHaveCount(6);
  await joint('armR').click();
  const middle = async (id: string): Promise<[number, number]> => {
    const b = (await page.getByTestId(id).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  const goal = page.getByTestId('anim-bone-goal');
  await dispatch(page, 'animAddBone', { layer: bot, bone: 'armR' });
  await ready(page);
  const bone = async () => (await layers(page)).find((l) => l.type === 'bone') as unknown as { id: string; props: Record<string, number> };
  const id = (await bone()).id;
  await expect(goal).toHaveCount(0);
  // 打开的那一下不动：目标点就在末端现在的位置，两块骨骼都没有转
  await dispatch(page, 'animSetPropValues', { layer: id, values: { rotX: -40, rotZ: 30 } });
  await dispatch(page, 'animSetPropValues', { layer: bot, values: { rotY: 25, x: 60 } });
  await ready(page);
  const seen = async (name: string): Promise<[number, number]> => {
    const b = (await joint(name).boundingBox())!;
    return [b.x + b.width / 2, b.y + b.height / 2];
  };
  // 关节点是问过引擎才画的，比画面晚一点：等它停下来再量
  const settled = async (): Promise<[number, number][]> => {
    let last = '';
    let now: [number, number][] = [];
    await expect.poll(async () => {
      now = [await seen('head'), await seen('armR')];
      const same = JSON.stringify(now) === last;
      last = JSON.stringify(now);
      return same;
    }, { intervals: [300] }).toBe(true);
    return now;
  };
  const was = await settled();
  await page.getByTestId('anim-limb-on').click();
  await expect(goal).toBeVisible();
  await ready(page);
  for (const [i, now] of (await settled()).entries()) {
    expect(Math.hypot(now[0] - was[i]![0], now[1] - was[i]![1]), `${i}`).toBeLessThan(0.5);
  }
  const tip = await middle('anim-bone-goal');
  const pivot = await seen('armR');
  expect(Math.hypot(tip[0] - pivot[0], tip[1] - pivot[1])).toBeGreaterThan(5);
  await expect(page.getByTestId('anim-bone-rotX')).toHaveCount(0);

  // 目标点跟着指针：刚过起拖的几个像素不跳，松手时落在指针下面；一次一步撤销
  const start = await middle('anim-bone-goal');
  const still = await hash(page);
  const near = async (x: number, y: number) => expect.poll(async () => { const [gx, gy] = await middle('anim-bone-goal'); return Math.hypot(gx - x, gy - y); }).toBeLessThan(3);
  await page.mouse.move(...start);
  await page.mouse.down();
  await page.mouse.move(start[0] - 5, start[1], { steps: 2 });
  await ready(page);
  await near(start[0] - 5, start[1]);
  await page.mouse.move(start[0] - 60, start[1] - 40, { steps: 6 });
  await page.mouse.up();
  await ready(page);
  await near(start[0] - 60, start[1] - 40);
  expect(await hash(page)).not.toBe(still);
  const moved = (await bone()).props;
  await dispatch(page, 'undo');
  await ready(page);
  expect(await hash(page)).toBe(still);
  await dispatch(page, 'redo');
  await ready(page);

  // 剩下的一个环改弯曲朝向；选上一层的骨骼时也是它
  const turn = async () => {
    const [x, y] = await page.getByTestId('anim-bone-pole').evaluate((o) => {
      const line = o as SVGPolylineElement;
      const p = line.points[3]!;
      const at = new DOMPoint(p.x, p.y).matrixTransform(line.getScreenCTM()!);
      return [at.x, at.y] as [number, number];
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 25, y + 25, { steps: 5 });
    await page.mouse.up();
    await ready(page);
  };
  let before = await hash(page);
  await turn();
  const pole = (await bone()).props.pole!;
  expect(Math.abs(pole)).toBeGreaterThan(1);
  expect(await hash(page)).not.toBe(before);
  expect((await bone()).props).toMatchObject({ goalX: moved.goalX, goalY: moved.goalY });
  await joint('root').click();
  await expect(joint('root')).toHaveAttribute('data-selected', 'true');
  await expect(page.getByTestId('anim-bone-rotX')).toHaveCount(0);
  before = await hash(page);
  await turn();
  expect((await bone()).props.pole).not.toBe(pole);
  expect(await hash(page)).not.toBe(before);
  expect((await layers(page)).filter((l) => l.type === 'bone')).toHaveLength(1);

  // 强度为 0 时照常摆姿势
  await dispatch(page, 'animSetPropValues', { layer: id, values: { ik: 0 } });
  await ready(page);
  await joint('armR').click();
  await expect(page.getByTestId('anim-bone-rotX')).toHaveCount(1);
  await expect(goal).toHaveCount(0);
});

test('T-MDL-69 拼的模型加骨骼：给方块加骨骼、改名、挪轴心、设父级；改名后做好的骨骼图层跟着改', async () => {
  launched = await launchApp(dir);
  const { page } = launched;
  await ready(page);
  await dispatch(page, 'animNew', { name: 'Rig', blank: true });
  await dispatch(page, 'animNewModel');
  const panel = page.getByTestId('skin-paint-panel');
  await expect(panel).toBeVisible();
  const type = async (testId: string, value: string) => {
    const field = page.getByTestId(testId);
    const box = (await field.evaluate((e) => e.tagName)) === 'INPUT' ? field : field.getByRole('textbox');
    await box.fill(value);
    await box.press('Enter');
  };
  await page.getByTestId('model-bone-add').click();
  await type('model-bone-name', 'base');
  await page.getByTestId('model-box-copy').click();
  await page.getByTestId('model-bone-add').click();
  await type('model-bone-name', 'arm');
  await type('model-bone-pivot-y', '8');
  if (process.env.ALLAY_MODEL_SHOT) await archiveShot(page, process.env.ALLAY_MODEL_SHOT.replace('.png', '-rig.png'));
  await page.getByTestId('skin-paint-done').click();
  await expect(panel).toHaveCount(0);
  await ready(page);
  const model = async () => (await layers(page)).find((l) => l.type === 'model')!;
  const file = async () => {
    const id = (await model()).model!;
    return JSON.parse(await page.evaluate(async (m) => new TextDecoder().decode((await window.allay.models!.read(m))!), id)) as { outliner: { name: string; children: unknown[] }[] };
  };
  const [base] = (await file()).outliner;
  expect(base).toMatchObject({ name: 'base', children: [expect.any(String), { name: 'arm', origin: [0, 8, 0] }] });

  const id = (await model()).id;
  await dispatch(page, 'animAddBone', { layer: id, bone: 'arm' });
  await page.locator(`[data-testid="anim-layer"][data-layer="${id}"]`).click({ button: 'right' });
  await page.getByTestId('anim-menu-edit-model').click();
  await expect(panel).toBeVisible();
  await page.getByTestId('model-bone-pick').click();
  await page.getByText('arm', { exact: true }).last().click();
  await type('model-bone-name', 'lid');
  await page.getByTestId('skin-paint-done').click();
  await expect(panel).toHaveCount(0);
  expect((await layers(page)).find((l) => l.type === 'bone')).toMatchObject({ bone: 'lid', parent: id });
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
