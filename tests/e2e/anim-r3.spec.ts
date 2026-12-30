import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir, type Launched } from './helpers';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';

// 动画编辑器第三轮（docs/animation-editor.md 第 6 节）的交互：暴露为参数、音效轨、多个关键帧、曲线视图。
// 判定看文档本身（animGet 的原文）和预览画面的哈希，不依赖固定的等待时间。窗口不显示、不抢焦点。

let launched: Launched | null = null;
let dir = '';

test.afterEach(async () => {
  await launched?.app.close();
  launched = null;
  removeUserDataDir(dir);
});

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(`${id}: ${r.message}`);
  return r.output;
}

interface DocJson {
  params: { key: string; type: string; default: unknown }[];
  layers: { id: string; name: string; type: string; parent?: string; to?: number; block?: unknown; props: Record<string, unknown> }[];
  sounds: { id: string; at: number; sound: string; position?: unknown; track?: number; offset?: number; duration?: number }[];
  markers?: { t: number }[];
}

async function docJson(page: Page): Promise<DocJson> {
  const r = (await dispatch(page, 'animGet')) as { text: string };
  return JSON.parse(r.text) as DocJson;
}

const hash = (page: Page, t: number) => page.evaluate((x) => window.__allayTest!.previewHash(x), t);

/** EnumField：分段控件时直接点那一项，放不下时是下拉 */
async function pickEnum(page: Page, testId: string, name: RegExp): Promise<void> {
  const el = page.getByTestId(testId);
  if ((await el.getByText(name).count()) > 0 && (await el.getAttribute('role')) !== 'combobox') await el.getByText(name).click();
  else {
    await el.click();
    await page.getByRole('option', { name }).click();
  }
}

async function newAnimation(page: Page): Promise<void> {
  await ready(page);
  await dispatch(page, 'animNew', { name: 'R3' });
  await expect(page.getByTestId('anim-timeline')).toBeVisible();
  // 等界面变形做完（时间轴长高的过渡结束），之后再量位置、拖动
  await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
  await page.waitForTimeout(150);
  await ready(page);
}

test('T-ANIM-16 暴露为参数：在属性面板里把方块暴露成参数，参数表里出现；转成模板后属性面板里能改，画面跟着变', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.getByTestId('anim-layer').first().click();
  await page.getByTestId('anim-bind-block').click();
  await page.getByTestId('anim-bind-block-expose').click();
  await expect.poll(async () => (await docJson(page)).params.map((p) => `${p.key}:${p.type}`)).toEqual(['block:block']);
  expect((await docJson(page)).layers[0]!.block).toEqual({ $param: 'block' });
  await expect(page.getByTestId('anim-bind-block')).toHaveAttribute('data-bound', 'block');
  // 回到整段动画：参数表里有它
  await page.getByTestId('anim-back-to-doc').click();
  await expect(page.getByTestId('anim-param')).toHaveCount(1);

  // 转成模板：属性面板里有这个参数；改它，画面变
  const ref = (await dispatch(page, 'animConvertToTemplate')) as { id: string; version: string };
  expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), ref)).toBe(true);
  await ready(page);
  await expect(page.getByTestId('param-row-block')).toBeVisible();
  const before = await hash(page, 1);
  await page.evaluate(() => window.__allayTest!.setParams({ block: 'minecraft:gold_block' }));
  await ready(page);
  expect(await hash(page, 1)).not.toBe(before);
});

test('T-ANIM-17 音效轨：在播放头处加音效，选中后改音量、打开空间位置；拖动标记改时刻；删除', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('anim-sound-add').click();
  await expect(page.getByTestId('anim-sound')).toHaveCount(1);
  await expect.poll(async () => (await docJson(page)).sounds.map((s) => s.at)).toEqual([0.5]);
  // 检查器显示音效
  await expect(page.getByTestId('anim-sound-pick')).toBeVisible();
  await page.getByTestId('anim-sound-positional').click();
  await expect.poll(async () => (await docJson(page)).sounds[0]!.position).toEqual({ x: 0, y: 0, z: -4 });
  // 拖动标记：往右拖，时刻变大（吸附到帧）
  const marker = page.getByTestId('anim-sound');
  const box = (await marker.boundingBox())!;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + ruler.width * 0.25, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await docJson(page)).sounds[0]!.at).toBeGreaterThan(0.9);
  // 一次拖动一步撤销
  await dispatch(page, 'undo');
  await expect.poll(async () => (await docJson(page)).sounds[0]!.at).toBe(0.5);
  await page.getByTestId('anim-sound-remove').click();
  await expect(page.getByTestId('anim-sound')).toHaveCount(0);
});

test('T-ANIM-AUDIO-3 录音导入、波形、剪裁、跨轨独听与标记，能从录音中间接着播', async () => {
  dir = makeUserDataDir();
  const file = join(dir, 'voice.wav');
  const broken = join(dir, 'broken.ogg');
  const data = new Float32Array(4 * 48000);
  for (let i = 0; i < 8; i++) {
    const at = 12000 + 24000 * i;
    data.fill(0.5, at, at + 1200);
  }
  writeFileSync(file, encodeWav([data, data], 48000));
  writeFileSync(broken, 'invalid');
  launched = await launchApp(dir);
  const { page, app } = launched;
  await newAnimation(page);
  await dispatch(page, 'animUpdateDoc', { duration: 5 });
  // 只替代系统选文件对话框，实际导入、解码、轨道设置和命令走产品代码。
  await app.evaluate(({ dialog }, files) => {
    (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: files });
  }, [broken, file]);
  await page.getByTestId('audio-track-add').click();
  await page.getByTestId('audio-track-import-2').click();
  await expect(page.getByTestId('audio-waveform').locator('path')).toHaveAttribute('d', /M/, { timeout: 15000 });
  expect((await docJson(page)).sounds).toMatchObject([{ sound: 'allay_user:imported.voice', track: 2, at: 0 }]);
  await ready(page);
  const listen = page.getByTestId('anim-sound-pick-preview');
  await listen.click();
  await expect(listen).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('audio-stop-audition')).toBeVisible();
  await listen.click();
  await expect.poll(() => page.evaluate(() => window.__allayTest!.audioState().auditioning)).toBe(false);
  const gains = () => page.evaluate(() => window.__allayTest!.audioCues().map((c) => c.gain));
  await page.getByTestId('audio-track-solo-1').click();
  await expect.poll(gains).toEqual([0]);
  await page.getByTestId('audio-track-solo-2').click();
  await expect.poll(gains).toEqual([1]);
  await page.getByTestId('audio-track-mute-2').click();
  await expect.poll(gains).toEqual([0]);
  await page.getByTestId('audio-track-mute-2').click();
  await expect.poll(gains).toEqual([1]);
  await page.getByTestId('audio-beat-add').click();
  await expect.poll(async () => (await docJson(page)).markers?.map((m) => m.t)).toEqual([0.25, 0.75, 1.25, 1.75, 2.25, 2.75, 3.25, 3.75]);
  await archiveShot(page, test.info().outputPath('audio-tracks.png'));
  await dispatch(page, 'undo');
  expect((await docJson(page)).markers ?? []).toEqual([]);
  const handle = page.getByTestId('audio-trim-in');
  await handle.scrollIntoViewIfNeeded();
  const left = (await handle.boundingBox())!;
  const width = (await page.getByTestId('anim-ruler').boundingBox())!.width;
  await page.mouse.move(left.x + left.width / 2, left.y + left.height / 2);
  await page.mouse.down();
  await page.mouse.move(left.x + left.width / 2 + width / 5, left.y + left.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => (await docJson(page)).sounds[0]?.offset).toBeCloseTo(1, 1);
  await ready(page);
  await page.evaluate(() => window.__allayTest!.setTime(2));
  await page.getByTestId('transport-play').click();
  await expect.poll(() => page.evaluate(() => window.__allayTest!.audioState().scheduled)).toBe(1);
  expect(await page.evaluate(() => window.__allayTest!.audioState().from)).toBeGreaterThanOrEqual(2);
  await page.getByTestId('transport-play').click();
  await dispatch(page, 'undo');
  expect((await docJson(page)).sounds[0]?.offset).toBeUndefined();
});

test('T-ANIM-AUDIO-5 选中波形后拆分和复制只改声音，保留变速入点与淡化，操作可单独撤销', async () => {
  dir = makeUserDataDir();
  const file = join(dir, 'line.wav');
  const pcm = new Float32Array(3 * 48000).fill(0.25);
  writeFileSync(file, encodeWav([pcm, pcm], 48000));
  launched = await launchApp(dir);
  const { page, app } = launched;
  await newAnimation(page);
  await dispatch(page, 'animUpdateDoc', { duration: 8 });
  await ready(page);
  await app.evaluate(({ dialog }, path) => {
    (dialog as unknown as Record<string, unknown>).showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
  }, file);
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('audio-track-import-1').click();
  await expect(page.getByTestId('audio-waveform')).toBeVisible({ timeout: 15000 });
  const id = (await docJson(page)).sounds[0]!.id;
  await dispatch(page, 'animUpdateSound', { id, patch: { offset: 0.25, duration: 1.5, rate: 1.5, fadeIn: 0.1, fadeOut: 0.2 } });
  await ready(page);
  const original = await docJson(page);
  await page.getByTestId('anim-layer').first().click();
  await page.getByTestId('anim-sound').click();
  await expect(page.getByTestId('anim-layers-duplicate')).toBeDisabled();
  await expect(page.getByTestId('anim-remove-layer')).toBeDisabled();
  await page.evaluate(() => window.__allayTest!.setTime(0.55));
  await expect(page.getByTestId('audio-clip-split')).toBeDisabled();
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await expect(page.getByTestId('audio-clip-split')).toBeEnabled();
  await page.keyboard.press('Alt+BracketLeft');
  await page.keyboard.press('Control+Shift+d');
  await expect.poll(async () => (await docJson(page)).sounds).toMatchObject([
    { id, at: 0.5, offset: 0.25, duration: 0.5, fadeIn: 0.1 }, { at: 1, offset: 1, duration: 1, fadeOut: expect.closeTo(0.2, 8) },
  ]);
  const split = await docJson(page);
  expect(split.layers).toEqual(original.layers);
  expect(split.sounds[0]).not.toHaveProperty('fadeOut');
  expect(split.sounds[1]).not.toHaveProperty('fadeIn');
  await dispatch(page, 'undo');
  expect(await docJson(page)).toEqual(original);
  await ready(page);
  await page.getByTestId('anim-sound').click();
  await expect(page.getByTestId('audio-clip-duplicate')).toBeEnabled();
  await page.keyboard.press('Control+d');
  await expect.poll(async () => (await docJson(page)).sounds).toMatchObject([
    original.sounds[0]!, { at: 2, offset: 0.25, duration: 1.5, rate: 1.5, fadeIn: 0.1, fadeOut: 0.2 },
  ]);
  expect((await docJson(page)).layers).toEqual(original.layers);
  await dispatch(page, 'undo');
  expect(await docJson(page)).toEqual(original);
});

test('T-ANIM-18 多个关键帧：框选、整体拖动、复制粘贴、删除', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.getByTestId('anim-track-expand').first().click();
  const keys = page.getByTestId('anim-key');
  // 新动画里方块有 y、rotY、opacity 三条轨道，共 6 个关键帧
  await expect(keys).toHaveCount(6);
  // 框选全部属性行
  const tracks = (await page.getByTestId('anim-prop-track').first().boundingBox())!;
  const last = (await page.getByTestId('anim-prop-track').last().boundingBox())!;
  // 从名字那一列开始拖，盖住 t = 0 的关键帧
  await page.mouse.move(tracks.x + 120, tracks.y + 2);
  await page.mouse.down();
  // 末尾的关键帧（t = 时长）正好在轨道的右边缘：框碰到它就算选中，不用拖出轨道
  await page.mouse.move(last.x + last.width - 4, last.y + last.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect(page.getByTestId('anim-selection-count')).toBeVisible();
  const count = Number((await page.getByTestId('anim-selection-count').textContent())!.match(/\d+/)![0]);
  expect(count).toBe(6);

  // 只选 y 的两个，整体往右拖一点（第二个落在 0.6 之后）
  const yKeys = page.locator('[data-testid="anim-key"][data-key-prop="y"]');
  await yKeys.first().click();
  await yKeys.last().click({ modifiers: ['Shift'] });
  const before = (await docJson(page)).layers[0]!.props.y as { keys: { t: number }[] };
  const k = (await yKeys.first().boundingBox())!;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  await page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
  await page.mouse.down();
  await page.mouse.move(k.x + k.width / 2 + ruler.width * 0.1, k.y + k.height / 2, { steps: 6, });
  await page.mouse.up({});
  const after = (await docJson(page)).layers[0]!.props.y as { keys: { t: number }[] };
  const shift0 = after.keys[0]!.t - before.keys[0]!.t;
  const shift1 = after.keys[1]!.t - before.keys[1]!.t;
  expect(shift0).toBeGreaterThan(0.05);
  expect(Math.abs(shift0 - shift1)).toBeLessThan(1e-6);

  // 复制、到播放头粘贴（同一条属性上多出两个）
  await page.keyboard.press('Control+c');
  await page.evaluate(() => window.__allayTest!.setTime(1.2));
  await page.keyboard.press('Control+v');
  await expect.poll(async () => ((await docJson(page)).layers[0]!.props.y as { keys: unknown[] }).keys.length).toBe(4);
  // 删除选中（粘出来的两个）
  await page.keyboard.press('Delete');
  await expect.poll(async () => ((await docJson(page)).layers[0]!.props.y as { keys: unknown[] }).keys.length).toBe(2);
});

test('T-ANIM-19 曲线视图：显示有关键帧的属性的曲线；选中关键帧出现贝塞尔手柄，拖手柄把这一段的缓动改成贝塞尔', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.getByTestId('anim-layer').first().click();
  await page.getByTestId('anim-view-graph').click();
  await expect(page.getByTestId('anim-graph')).toBeVisible();
  await expect(page.getByTestId('anim-graph-curve')).toHaveCount(3);
  await expect(page.getByTestId('anim-graph-path')).toHaveCount(3);
  // 只看 rotY（cubicOut，有对应的贝塞尔）
  await page.locator('[data-curve="block-1.y"]').click();
  await page.locator('[data-curve="block-1.opacity"]').click();
  await expect(page.getByTestId('anim-graph-path')).toHaveCount(1);
  await page.locator('[data-testid="anim-graph-key"][data-key-prop="rotY"]').first().click();
  const handle = page.locator('[data-testid="anim-graph-handle"][data-handle="out"]');
  await expect(handle).toHaveCount(1);
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 30, hb.y + hb.height / 2 + 10, { steps: 5 });
  await page.mouse.up();
  const rotY = (await docJson(page)).layers[0]!.props.rotY as { keys: { ease?: unknown }[] };
  expect(Array.isArray(rotY.keys[0]!.ease)).toBe(true);
  // 速度曲线只看
  await page.getByTestId('anim-graph-speed').click();
  await expect(page.getByTestId('anim-graph')).toHaveAttribute('data-mode', 'speed');
  await expect(page.locator('[data-testid="anim-graph-handle"]')).toHaveCount(0);
});

test('T-ANIM-110 关键帧循环：检查器里选末键之后来回，时间轴和曲线画出循环的部分，一步撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.getByTestId('anim-layer').first().click();
  await page.getByTestId('anim-track-expand').first().click();
  await page.locator('[data-testid="anim-key"][data-key-prop="y"]').last().click();
  await expect(page.getByTestId('anim-loop-key')).toHaveCount(0);
  // 中文界面里四个短标签排成一排按钮：保持、重复、来回、累加
  await page.getByTestId('anim-loop-after').getByRole('button').nth(2).click();
  expect((await docJson(page)).layers[0]!.props.y).toMatchObject({ loop: { after: 'pingpong' } });
  await expect(page.getByTestId('anim-loop-range')).toHaveCount(1);
  // y 的键在 0 和 0.6 秒，时长 2 秒：后面的键落在 1.2 和 1.8 秒
  await expect(page.getByTestId('anim-loop-key')).toHaveCount(2);
  await page.screenshot({ path: test.info().outputPath('loop-timeline.png') });
  await page.getByTestId('anim-view-graph').click();
  await expect(page.getByTestId('anim-graph-loop')).toHaveCount(1);
  await expect(page.getByTestId('anim-graph-path')).toHaveCount(3);
  await page.screenshot({ path: test.info().outputPath('loop-graph.png') });
  await page.keyboard.press('Control+z');
  await expect(page.getByTestId('anim-graph-loop')).toHaveCount(0);
  expect((await docJson(page)).layers[0]!.props.y).not.toHaveProperty('loop');
});

test('T-ANIM-111 动作片段：放到播放头，存选中范围为片段，放到另一个角色，逐步撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const doc = async () => JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as DocJson & { clips?: { id: string; name: string }[] };
  const first = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  const props = async (id: string) => (await doc()).layers.find((l) => l.id === id)!.props;
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('anim-clip-place').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('clips-panel.png') });
  await page.getByTestId('anim-clip-place').click();
  await expect.poll(() => props(first)).toHaveProperty('rightArmX.keys');
  const keys = ((await props(first)).rightArmX as { keys: { t: number }[] }).keys;
  expect(keys[0]!.t).toBeCloseTo(0.5);
  // 存成片段
  await page.getByTestId('anim-clip-save').click();
  await page.getByTestId('anim-clip-dialog').getByRole('textbox').fill('Chop');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await doc()).clips).toMatchObject([{ id: 'clip-1', name: 'Chop' }]);
  // 放到另一个角色
  const second = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  await page.getByTestId('anim-clip').click();
  await page.getByRole('option', { name: 'Chop' }).click();
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await page.getByTestId('anim-clip-place').click();
  await expect.poll(() => props(second)).toHaveProperty('rightArmX.keys');
  // 撤销：先是第二个角色的动作，再是图层，再是存的片段，最后是第一次放的动作
  await dispatch(page, 'undo');
  expect(await props(second)).not.toHaveProperty('rightArmX');
  await dispatch(page, 'undo');
  await dispatch(page, 'undo');
  expect(await doc()).not.toHaveProperty('clips');
  await dispatch(page, 'undo');
  expect(await props(first)).not.toHaveProperty('rightArmX');
});

test('T-ANIM-111-ARR 编排片段：从动作库插入、时间条移动、左右镜像、烘焙与逐步撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const id = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  const role = async () => (await docJson(page)).layers.find((l) => l.id === id)! as DocJson['layers'][number] & {
    motionClips?: { id: string; at: number; mirror: boolean; source: string }[];
  };
  const before = (await role()).props;
  await ready(page);
  const rest = await hash(page, 0.78);
  await page.evaluate(() => window.__allayTest!.setTime(0.25));
  await page.getByTestId('anim-view-clips').click();
  await page.getByTestId('motion-place-instance').click();
  await page.getByTestId('clip-item-wave').click();
  await expect(page.getByTestId('motion-bar')).toHaveCount(1);
  await expect(page.getByTestId('motion-inspector')).toBeVisible();
  expect((await role()).props).toEqual(before);
  const clip = (await role()).motionClips![0]!;
  expect(clip).toMatchObject({ source: 'wave', mirror: false });
  await ready(page);
  expect(await hash(page, 0.78)).not.toBe(rest);
  await page.getByTestId('motion-enabled').click();
  await ready(page);
  expect(await hash(page, 0.78)).toBe(rest);
  await dispatch(page, 'undo');
  await expect(page.getByTestId('motion-enabled')).toHaveAttribute('aria-checked', 'true');
  const bar = page.getByTestId('motion-bar');
  await bar.focus();
  await page.keyboard.press('ArrowRight');
  await expect.poll(async () => (await role()).motionClips?.[0]?.at ?? 0).toBeGreaterThan(clip.at);
  await page.getByTestId('motion-mirror').click();
  await expect.poll(async () => (await role()).motionClips?.[0]?.mirror).toBe(true);
  await page.getByTestId('motion-bake').click();
  await expect(bar).toHaveCount(0);
  await expect.poll(async () => (await role()).props).toHaveProperty('leftArmZ.keys');
  await dispatch(page, 'undo');
  await expect(bar).toHaveCount(1);
  expect((await role()).props).toEqual(before);
  await dispatch(page, 'undo');
  expect((await role()).motionClips![0]!.mirror).toBe(false);
  await dispatch(page, 'undo');
  expect((await role()).motionClips![0]!.at).toBe(clip.at);
  await dispatch(page, 'undo');
  expect(await role()).not.toHaveProperty('motionClips');
});

test('T-ANIM-111-LEN 动作超出片尾可一步延长合成和撤销，超过上限只显示处理建议', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await dispatch(page, 'animUpdateDoc', { duration: 2 });
  const layer = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  expect(await dispatch(page, 'animInsertMotionClip', {
    layer, clip: 'wave', name: 'Wave', at: 1, speed: 1, repeat: 1, hold: 0.1, fadeOut: 0.2,
  })).toBe(true);
  const before = await docJson(page);
  const extend = page.getByTestId('motion-extend-duration');
  await extend.click();
  // 挥手本体 1.7 秒，另有停留、淡出共 0.3 秒。从第 1 秒开始，正好需要 3 秒。
  expect(await docJson(page)).toEqual({ ...before, duration: 3 });
  await expect(extend).toHaveCount(0);
  await dispatch(page, 'undo');
  expect(await docJson(page)).toEqual(before);
  await expect(extend).toBeVisible();
  expect(await dispatch(page, 'animInsertMotionClip', { layer, clip: 'wave', name: 'Long', at: 1, speed: 0.1, repeat: 100 })).toBe(true);
  await expect(extend).toHaveCount(0);
  await expect(page.getByTestId('motion-extend-hint')).toContainText('300');
});

test('T-ANIM-111-ARR 动作包：文件导出、跨工程重绑、取消与应用、撤销恢复', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  const path = join(dir, 'test.allaymoves');
  await launched.app.evaluate(({ dialog }, file) => {
    dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: file })) as typeof dialog.showSaveDialog;
  }, path);
  await newAnimation(page);
  const original = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  for (const [clip, at] of [['wave', 0.5], ['wink', 1]] as const) {
    expect(await dispatch(page, 'animInsertMotionClip', { layer: original, clip, name: clip, at, mirror: true })).toBe(true);
  }
  await page.getByTestId('motion-pack-save').click();
  await expect.poll(() => existsSync(path)).toBe(true);
  await launched.app.close();
  launched = await launchApp(dir);
  // 重启后是新的主进程，打开文件的选择器要在这里注册。
  await launched.app.evaluate(({ dialog }, file) => {
    dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [file] })) as typeof dialog.showOpenDialog;
  }, path);
  const next = launched.page;
  await newAnimation(next);
  const target = String(await dispatch(next, 'animAddLayer', { type: 'player' }));
  const role = async () => (await docJson(next)).layers.find((l) => l.id === target)!;
  const before = await role();
  await next.evaluate(() => window.__allayTest!.setTime(0.25));
  await next.getByTestId('motion-pack-open').click();
  await expect(next.getByTestId('motion-pack-bindings')).toBeVisible();
  await next.keyboard.press('Escape');
  await expect(next.getByTestId('motion-pack-bindings')).toHaveCount(0);
  expect(await role()).toEqual(before);
  await next.getByTestId('motion-pack-open').click();
  await next.getByTestId('motion-pack-apply').click();
  await expect.poll(role).toMatchObject({ motionClips: [{ source: 'wave', mirror: true }, { source: 'wink', mirror: true }] });
  await expect(next.getByTestId('motion-bar')).toHaveCount(2);
  await dispatch(next, 'undo');
  expect(await role()).toEqual(before);
});

test('T-ANIM-MLIB 动作库：存进去，换一个工程还在；搜索、预览、改名、放上去、删除', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  let { page } = launched;
  await newAnimation(page);
  const doc = async () => JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as DocJson & { clips?: unknown[] };
  await dispatch(page, 'animAddLayer', { type: 'player' });
  await page.getByTestId('anim-clip-place').click();
  await page.getByTestId('anim-clip-save').click();
  const dialog = page.getByTestId('anim-clip-dialog');
  await page.getByTestId('motion-name').fill('巡逻');
  await page.getByTestId('motion-to').getByRole('button', { name: '动作库' }).click();
  await page.getByTestId('motion-category').fill('走动');
  await page.screenshot({ path: test.info().outputPath('motion-save.png') });
  await dialog.getByRole('button', { name: '确定' }).click();
  await expect(dialog).toHaveCount(0);
  expect(await doc()).not.toHaveProperty('clips');
  // 重开应用、新建一个工程：工程里没有片段，库里有
  await launched.app.close();
  launched = await launchApp(dir);
  page = launched.page;
  await newAnimation(page);
  const id = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  await page.getByTestId('anim-view-clips').click();
  const library = page.getByTestId('clip-library');
  await expect(library.getByTestId('clip-group-motions:走动').getByText('巡逻')).toBeVisible();
  await page.screenshot({ path: test.info().outputPath('motion-library.png') });
  await library.getByTestId('clip-item-wave').hover();
  await expect(page.getByTestId('motion-popover').getByTestId('motion-preview')).toBeVisible();
  const picture = () => page.getByTestId('motion-popover').getByTestId('motion-preview').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
  const still = await picture();
  await expect.poll(picture).not.toBe(still);
  await page.screenshot({ path: test.info().outputPath('motion-preview.png') });
  await page.getByTestId('clip-search').fill('走动');
  await expect(library.getByRole('listitem')).toHaveCount(1);
  await library.getByText('巡逻').click();
  await expect.poll(async () => (await doc()).layers.find((l) => l.id === id)!.props).toHaveProperty('rightLegX.keys');
  expect(await doc()).not.toHaveProperty('clips');
  await library.getByText('巡逻').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '改名和分类' }).click();
  await page.getByTestId('motion-name').fill('走动巡逻');
  await page.keyboard.press('Enter');
  await library.getByText('走动巡逻').click({ button: 'right' });
  await page.getByRole('menuitem', { name: '删除' }).click();
  await page.getByTestId('motion-remove-confirm').click();
  await expect(library.getByRole('listitem')).toHaveCount(0);
});

test('T-ANIM-MOVL 动作叠加层：走路时叠一段挥手，去掉一个部位，关掉，合并，逐步撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const id = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  const layer = async () => (await docJson(page)).layers.find((l) => l.id === id) as unknown as { props: Record<string, unknown>; overlays?: { slot: number; parts?: string[]; off?: boolean }[] };
  await page.getByTestId('anim-clip-place').click();
  await expect.poll(async () => (await layer()).props).toHaveProperty('rightArmX.keys');
  const walking = (await layer()).props;
  await page.getByTestId('anim-clip').click();
  await page.getByRole('option', { name: '挥手' }).click();
  await page.getByTestId('anim-overlay-add').click();
  const row = page.getByTestId('anim-overlay-1');
  await expect(row).toBeVisible();
  await row.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('overlay.png') });
  const { overlay1, ...rest } = (await layer()).props;
  expect(rest).toEqual(walking);
  expect(overlay1).toHaveProperty('keys');
  await row.getByTestId('anim-overlay-part-head').click();
  await expect.poll(async () => (await layer()).overlays![0]!.parts).not.toContain('head');
  await row.getByTestId('anim-overlay-on').click();
  await expect.poll(async () => (await layer()).overlays![0]!.off).toBe(true);
  await expect(row.getByTestId('anim-overlay-merge')).toBeDisabled();
  await row.getByTestId('anim-overlay-on').click();
  await row.getByTestId('anim-overlay-merge').click();
  await expect(row).toHaveCount(0);
  expect((await layer()).props.rightArmZ).not.toEqual(walking.rightArmZ);
  expect((await layer()).props.leftLegX).toEqual(walking.leftLegX);
  for (let i = 0; i < 5; i++) await dispatch(page, 'undo');
  expect(await layer()).not.toHaveProperty('overlays');
  expect((await layer()).props).toEqual(walking);
});

test('T-ANIM-112 手脚目标：在检查器里打开、建目标、按住、松开、踩实步伐，每一步都能撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const id = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  const layers = async () => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; type: string; ik?: Record<string, unknown>; props: Record<string, unknown> }[] }).layers;
  const me = async () => (await layers()).find((l) => l.id === id)!;
  const joint = async (name: string) => {
    await page.getByTestId('anim-role-joint').click();
    await page.getByRole('option', { name, exact: true }).click();
  };
  await joint('右臂');
  await page.getByTestId('anim-limb-on').click();
  await expect.poll(async () => (await me()).ik).toEqual({ rightHand: {} });
  await expect(page.getByTestId('anim-prop-rightHandGoalX')).toBeVisible();
  await page.getByTestId('anim-prop-rightHandGoalX').scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('limb-panel.png') });
  await page.getByTestId('anim-limb-target').click();
  await page.getByRole('option', { name: '新建空对象' }).click();
  await expect.poll(async () => (await me()).ik).toEqual({ rightHand: { target: 'target-1' } });
  expect((await layers()).find((l) => l.id === 'target-1')).toMatchObject({ type: 'null' });
  await dispatch(page, 'undo');
  expect((await me()).ik).toEqual({ rightHand: {} });
  await dispatch(page, 'undo');
  expect(await me()).not.toHaveProperty('ik');
  // 走一段路，两只脚一起踩实
  await dispatch(page, 'animUpdateLayer', { layer: id, fields: { action: 'walk' } });
  await dispatch(page, 'animSetKeyframe', { layer: id, prop: 'z', t: 0, v: 0 });
  await dispatch(page, 'animSetKeyframe', { layer: id, prop: 'z', t: 1, v: 200 });
  await joint('左腿');
  await page.getByTestId('anim-limb-walk').click();
  await expect.poll(async () => (await me()).ik).toEqual({ rightFoot: {}, leftFoot: {}, settle: true });
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('anim-limb-release').click();
  await expect.poll(async () => (await me()).props).toHaveProperty('leftFootIk.keys');
  await dispatch(page, 'undo');
  await dispatch(page, 'undo');
  expect(await me()).not.toHaveProperty('ik');
});

test('T-ANIM-117 算式：选输入、写算式，写错不存并说明，算不出来的时刻有提示，每一步都能撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const ball = String(await dispatch(page, 'animAddLayer', { type: 'rect' }));
  await dispatch(page, 'animSetKeyframe', { layer: ball, prop: 'x', t: 0, v: 0 });
  await dispatch(page, 'animSetKeyframe', { layer: ball, prop: 'x', t: 1, v: 100 });
  const id = String(await dispatch(page, 'animAddLayer', { type: 'rect' }));
  const link = async () => (JSON.parse(((await dispatch(page, 'animGet')) as { text: string }).text) as { layers: { id: string; links?: Record<string, unknown> }[] }).layers.find((l) => l.id === id)!.links?.x;
  await page.getByTestId('anim-link-x').click();
  await page.getByTestId('anim-link-mode-x').getByText('算式', { exact: true }).click();
  await expect.poll(link).toEqual({ formula: '0', inputs: {} });
  await page.getByTestId('anim-source-x-new').click();
  await page.getByTestId(`anim-source-option-${ball}`).click();
  await expect.poll(link).toEqual({ formula: '0', inputs: { a: { source: ball, prop: 'x' } } });
  const text = page.getByTestId('anim-formula-x');
  const status = page.getByTestId('anim-formula-status-x');
  await text.fill('a * 2 +');
  await text.press('Enter');
  await expect(status).toHaveText('算式没有写完');
  await expect.poll(link).toMatchObject({ formula: '0' });
  await text.fill('delay(a, 0.25) * 2');
  await text.press('Enter');
  await expect.poll(link).toMatchObject({ formula: 'delay(a, 0.25) * 2' });
  await expect(status).toHaveCount(0);
  await page.evaluate(() => window.__allayTest!.setTime(0.75));
  await expect(page.getByTestId('anim-linked-x')).toHaveText('100');
  await text.fill('10 / (a - 50)');
  await text.press('Enter');
  await expect(status).toContainText('0.50');
  await text.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('formula.png') });
  await dispatch(page, 'undo');
  await expect(text).toHaveValue('delay(a, 0.25) * 2');
  await page.getByTestId('anim-formula-limit-x').click();
  await expect.poll(link).toMatchObject({ formula: 'clamp(a, 0, 100)' });
  await page.getByTestId('anim-unlink-x').click();
  await expect.poll(link).toBeUndefined();
});

test('T-ANIM-20 曲线视图的“各自的纵轴”：量程差很大的属性（y 几百、不透明度 0–1）叠在一起时，小量程的那条不再被压平', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.getByTestId('anim-layer').first().click();
  await page.getByTestId('anim-view-graph').click();
  // 只看 y 和不透明度
  await page.locator('[data-curve="block-1.rotY"]').click();
  await expect(page.getByTestId('anim-graph-path')).toHaveCount(2);
  const opacityHeight = async () => {
    const paths = page.getByTestId('anim-graph-path');
    const boxes = await Promise.all([0, 1].map(async (i) => (await paths.nth(i).boundingBox())!.height));
    return Math.min(...boxes);
  };
  const flat = await opacityHeight();
  // 共用纵轴时 0–1 的不透明度只占描边那么高
  expect(flat).toBeLessThan(10);
  await page.getByTestId('anim-graph-separate').click();
  await expect.poll(opacityHeight).toBeGreaterThan(60);
});

test('T-ANIM-23 图层：多选、成组（子图层缩进）、复制、重命名、隐藏和独显改变画面、锁定后检查器不能改、拖动排序、拖可见区间的一端', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await dispatch(page, 'animAddLayer', { type: 'rect' });
  await expect(page.getByTestId('anim-layer')).toHaveCount(2);
  const rows = page.getByTestId('anim-layer');
  // 多选：点第一个，Ctrl 点第二个，成组
  await rows.nth(0).click();
  await rows.nth(1).click({ modifiers: ['Control'] });
  await page.getByTestId('anim-layers-group').click();
  await expect(rows).toHaveCount(3);
  await expect(page.locator('[data-testid="anim-layer"][data-depth="1"]')).toHaveCount(2);
  const groupId = (await docJson(page)).layers.find((l) => l.type === 'group')!.id;
  expect((await docJson(page)).layers.filter((l) => l.parent === groupId)).toHaveLength(2);

  // 复制组（Ctrl+D）：连同两个子图层
  await page.locator(`[data-testid="anim-layer"][data-layer="${groupId}"]`).click();
  await page.keyboard.press('Control+d');
  await expect(rows).toHaveCount(6);
  await dispatch(page, 'undo');
  await expect(rows).toHaveCount(3);

  // 重命名：双击名字
  await page.locator(`[data-testid="anim-layer"][data-layer="${groupId}"]`).dblclick();
  await page.getByTestId('anim-layer-rename').fill('Scene');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await docJson(page)).layers.find((l) => l.id === groupId)!.name).toBe('Scene');

  // 隐藏组：画面变（两个子图层都不画了）；再显示回来
  await ready(page);
  const shown = await hash(page, 1);
  const groupRow = page.locator(`[data-testid="anim-layer"][data-layer="${groupId}"]`);
  await groupRow.hover();
  await groupRow.getByTestId('anim-layer-hide').click();
  await ready(page);
  expect(await hash(page, 1)).not.toBe(shown);
  await groupRow.getByTestId('anim-layer-hide').click();
  await ready(page);
  expect(await hash(page, 1)).toBe(shown);

  // 锁定方块：检查器不能改
  const blockRow = page.locator('[data-testid="anim-layer"][data-layer="block-1"]');
  await blockRow.click();
  await blockRow.hover();
  await blockRow.getByTestId('anim-layer-lock').click();
  await expect(page.getByTestId('anim-layer-locked')).toBeVisible();
  await expect(page.getByTestId('anim-layer-editor')).toHaveAttribute('inert', '');
  await page.getByTestId('anim-layer-locked').getByRole('button').click();
  await expect(page.getByTestId('anim-layer-locked')).toHaveCount(0);

  // 拖动排序：把方块拖到色块的上面（同一个组里），画的顺序跟着变
  const order = async () => (await docJson(page)).layers.map((l) => l.id);
  const before = await order();
  const rect = page.locator('[data-testid="anim-layer"][data-layer="rect-1"]');
  const from = (await blockRow.boundingBox())!;
  const to = (await rect.boundingBox())!;
  await page.mouse.move(from.x + 40, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + 40, to.y + 3, { steps: 8 });
  await page.mouse.up();
  await expect.poll(order).not.toEqual(before);
  const after = await order();
  expect(after.indexOf('block-1')).toBeGreaterThan(after.indexOf('rect-1'));

  // 拖可见区间的终点往左：to 变小
  const end = page.locator('[data-testid="anim-interval-to"]').first();
  const eb = (await end.boundingBox())!;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  await page.mouse.move(eb.x + eb.width / 2, eb.y + eb.height / 2);
  await page.mouse.down();
  await page.mouse.move(eb.x + eb.width / 2 - ruler.width * 0.25, eb.y + eb.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await docJson(page)).layers.some((l) => l.to !== undefined && l.to < 1.6)).toBe(true);
});

test('T-ANIM-25 预览里直接变换：点画面选中方块，拖动移动（靠近中线时吸附并画参考线），拖角缩放，拖上方手柄旋转', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  // 停在方块已经落定的时刻
  await page.evaluate(() => window.__allayTest!.setTime(1));
  const overlay = page.getByTestId('anim-stage-overlay');
  await expect(overlay).toBeVisible();
  const ob = (await overlay.boundingBox())!;
  const cx = ob.x + ob.width / 2;
  const cy = ob.y + ob.height / 2;
  // 点画面中央（方块在中心）：选中
  await page.mouse.click(cx, cy);
  await expect(page.locator('[data-testid="anim-stage-outline"][data-layer="block-1"]')).toBeVisible();
  // 拖着往右上挪一段：x、y 变成常量
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + ob.width * 0.2, cy - ob.height * 0.1, { steps: 8 });
  await page.mouse.up();
  const props = async () => (await docJson(page)).layers[0]!.props as Record<string, unknown>;
  await expect.poll(async () => (await props()).x as number).toBeGreaterThan(200);
  // y 有关键帧：在 t = 1 落了一个关键帧
  const y = (await props()).y as { keys: { t: number }[] };
  expect(y.keys.some((k) => Math.abs(k.t - 1) < 1e-6)).toBe(true);
  // 拖回到离中线几个像素的地方：吸附到 x = 0，画出参考线
  const now = (await page.locator('[data-testid="anim-stage-outline"][data-layer="block-1"]').boundingBox())!;
  const bx = now.x + now.width / 2;
  const by = now.y + now.height / 2;
  await page.mouse.move(bx, by);
  await page.mouse.down();
  await page.mouse.move(cx + 3, by, { steps: 10 });
  // 竖着的参考线宽 0（SVG 的 line），按“在页面上”判断
  await expect(page.getByTestId('anim-stage-guide').first()).toBeAttached();
  await page.mouse.up();
  await expect.poll(async () => (await props()).x).toBe(0);
  // 缩放：拖一个角往外
  const handle = page.getByTestId('anim-stage-scale').nth(1);
  const hb = (await handle.boundingBox())!;
  await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
  await page.mouse.down();
  await page.mouse.move(hb.x + hb.width / 2 + 60, hb.y + hb.height / 2 - 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await props()).scale as number).toBeGreaterThan(1.2);
  // 旋转：拖上方的圆点往右
  const rot = page.getByTestId('anim-stage-rotate');
  const rb = (await rot.boundingBox())!;
  await page.mouse.move(rb.x + rb.width / 2, rb.y + rb.height / 2);
  await page.mouse.down();
  await page.mouse.move(rb.x + rb.width / 2 + 80, rb.y + rb.height / 2 + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => Math.abs(((await props()).rotZ as number | undefined) ?? 0)).toBeGreaterThan(10);
  // 点空白处取消选择
  await page.mouse.click(ob.x + 10, ob.y + 10);
  await expect(page.getByTestId('anim-stage-outline')).toHaveCount(0);
});

test('T-ANIM-27 复制器：在检查器里打开，画面变成一组；换成一圈；关掉回到一份', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await page.getByTestId('anim-layer').first().click();
  await ready(page);
  const single = await hash(page, 1);
  await page.getByTestId('anim-repeat-on').click();
  await expect.poll(async () => ((await docJson(page)).layers[0] as { repeat?: { mode: string } }).repeat?.mode).toBe('grid');
  await ready(page);
  const grid = await hash(page, 1);
  expect(grid).not.toBe(single);
  // 第三个方向：第一次加层时自动给间距
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await page.getByTestId('anim-repeat-layers').getByRole('textbox').fill('3');
  await page.keyboard.press('Enter');
  await expect.poll(async () => { const r = ((await docJson(page)).layers[0] as { repeat?: { layers: number; spacing: { z: number } } }).repeat; return [r?.layers, r?.spacing.z]; }).toEqual([3, 200]);
  await page.getByTestId('anim-repeat-mode').getByText(/一圈|Circle/).click();
  await expect.poll(async () => ((await docJson(page)).layers[0] as { repeat?: { mode: string } }).repeat?.mode).toBe('radial');
  await ready(page);
  expect(await hash(page, 1)).not.toBe(grid);
  await page.getByTestId('anim-repeat-on').click();
  await expect.poll(async () => ((await docJson(page)).layers[0] as { repeat?: unknown }).repeat).toBeUndefined();
  await ready(page);
  expect(await hash(page, 1)).toBe(single);
});

test('T-ANIM-28 路径动画：在检查器里打开路径，画面沿路径走；在预览里拖路径上的点改路径；撤销回到原样', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await page.getByTestId('anim-layer').first().click();
  await ready(page);
  const before = await hash(page, 1);
  type L = { path?: { points: { x: number; y: number }[] }; props: Record<string, unknown> };
  const layer = async () => (await docJson(page)).layers[0] as L;
  await page.getByTestId('anim-path-on').click();
  await expect.poll(async () => (await layer()).path?.points.length).toBe(3);
  // progress 从 0 走到 1
  expect((await layer()).props.progress).toMatchObject({ keys: [{ v: 0 }, { v: 1 }] });
  await ready(page);
  expect(await hash(page, 1)).not.toBe(before);
  // 预览里画出路径和三个点
  await expect(page.getByTestId('anim-stage-path')).toBeAttached();
  await expect(page.getByTestId('anim-stage-path-point')).toHaveCount(3);
  // 拖第一个点往下：路径的第一个点 y 变小
  const pt = (await page.getByTestId('anim-stage-path-point').first().boundingBox())!;
  await page.mouse.move(pt.x + pt.width / 2, pt.y + pt.height / 2);
  await page.mouse.down();
  await page.mouse.move(pt.x + pt.width / 2, pt.y + pt.height / 2 + 60, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => (await layer()).path!.points[0]!.y).toBeLessThan(-50);
  // 加一个点
  await page.getByTestId('anim-path-add').click();
  await expect.poll(async () => (await layer()).path?.points.length).toBe(4);
  // 一次拖动一步撤销：撤销两次回到刚打开时的路径
  await dispatch(page, 'undo');
  await dispatch(page, 'undo');
  await expect.poll(async () => (await layer()).path!.points[0]!.y).toBe(0);
  // 关掉路径：progress 一起去掉，画面回到原样
  await page.getByTestId('anim-path-on').click();
  await expect.poll(async () => (await layer()).path).toBeUndefined();
  expect((await layer()).props.progress).toBeUndefined();
  await ready(page);
  expect(await hash(page, 1)).toBe(before);
});

test('T-ANIM-29 形状：加一个椭圆，改成径向渐变、加描边、换混合方式，每一步画面都变', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  const before = await hash(page, 1);
  await page.getByTestId('anim-add-layer').click();
  await page.getByTestId('anim-add-ellipse').click();
  type L = { type: string; gradient?: { type: string }; stroke?: unknown; blend?: string };
  const last = async () => (await docJson(page)).layers.at(-1) as L;
  await expect.poll(async () => (await last()).type).toBe('ellipse');
  await ready(page);
  const plain = await hash(page, 1);
  expect(plain).not.toBe(before);
  await pickEnum(page, 'anim-shape-fill', /径向渐变|Radial gradient/);
  await expect.poll(async () => (await last()).gradient?.type).toBe('radial');
  await ready(page);
  const grad = await hash(page, 1);
  expect(grad).not.toBe(plain);
  await page.getByTestId('anim-shape-stroke').click();
  await expect.poll(async () => (await last()).stroke).toBeTruthy();
  await ready(page);
  const stroked = await hash(page, 1);
  expect(stroked).not.toBe(grad);
  await pickEnum(page, 'anim-layer-blend', /相加|^Add$/);
  await expect.poll(async () => (await last()).blend).toBe('add');
  await ready(page);
  expect(await hash(page, 1)).not.toBe(stroked);
});

test('T-ANIM-30 图片图层：加一个，空的时候不画；代码里写上贴图 ID 后画出来；打开九宫格、换宽度，画面跟着变', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await ready(page);
  const before = await hash(page, 1);
  await page.getByTestId('anim-add-layer').click();
  await page.getByTestId('anim-add-image').click();
  type L = { type: string; image?: string; nineSlice?: number[]; width?: number };
  const last = async () => (await docJson(page)).layers.at(-1) as L;
  await expect.poll(async () => (await last()).type).toBe('image');
  await expect(page.getByTestId('anim-layer-image')).toBeVisible();
  await ready(page);
  expect(await hash(page, 1)).toBe(before);
  // 代码里写上贴图（没有原版素材时画占位图）
  const text = ((await dispatch(page, 'animGet')) as { text: string }).text;
  const r = (await dispatch(page, 'animSetText', { text: text.replace('"image": ""', '"image": "minecraft:gui/sprites/widget/button"') })) as { ok: boolean };
  expect(r.ok).toBe(true);
  await expect.poll(async () => (await last()).image).toBe('minecraft:gui/sprites/widget/button');
  await ready(page);
  const drawn = await hash(page, 1);
  expect(drawn).not.toBe(before);
  await page.getByTestId('anim-image-nine').click();
  await expect.poll(async () => (await last()).nineSlice).toEqual([4, 4, 4, 4]);
  await page.getByTestId('anim-image-width').getByRole('textbox').fill('600');
  await page.getByTestId('anim-image-width').getByRole('textbox').press('Enter');
  await expect.poll(async () => (await last()).width).toBe(600);
  await ready(page);
  expect(await hash(page, 1)).not.toBe(drawn);
});

test('T-ANIM-31 逐字动画：给文字图层打开逐字，画面变；复制器的开关这时不能打开；关掉回到原样', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await dispatch(page, 'animAddLayer', { type: 'text' });
  type L = { type: string; chars?: { stagger: number } };
  const last = async () => (await docJson(page)).layers.at(-1) as L;
  await expect.poll(async () => (await last()).type).toBe('text');
  // 给文字一个从下往上的动画，逐字时每个字错开
  const text = ((await dispatch(page, 'animGet')) as { text: string }).text;
  const doc = JSON.parse(text) as { layers: { props: Record<string, unknown> }[] };
  doc.layers.at(-1)!.props.y = { keys: [{ t: 0, v: -200 }, { t: 1, v: 0 }] };
  expect(((await dispatch(page, 'animSetText', { text: JSON.stringify(doc, null, 2) })) as { ok: boolean }).ok).toBe(true);
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await ready(page);
  const before = await hash(page, 0.5);
  await page.getByTestId('anim-text-chars').click();
  await expect.poll(async () => (await last()).chars?.stagger).toBe(0.05);
  await expect(page.getByTestId('anim-repeat-on')).toBeDisabled();
  await ready(page);
  expect(await hash(page, 0.5)).not.toBe(before);
  await page.getByTestId('anim-text-chars').click();
  await expect.poll(async () => (await last()).chars).toBeUndefined();
  await ready(page);
  expect(await hash(page, 0.5)).toBe(before);
});

test('T-ANIM-33 转出来的模板重新打开继续编辑：“在动画编辑器里打开”（开发页、命令面板），改完“更新原模板”，模板库里还是同一个模板、画面是改过的', async () => {
  dir = makeUserDataDir();
  // 预览按原尺寸画：两种模式的面板宽度不同，适应窗口时画布大小不一样，逐像素比不了
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({ formatVersion: 1, ui: { onboardingCompleted: true, editor: { zoom: '100' } } }));
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await page.evaluate(() => window.__allayTest!.setTime(1));
  const ref = (await dispatch(page, 'animConvertToTemplate')) as { id: string; version: string };
  expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), ref)).toBe(true);
  await ready(page);
  const before = await hash(page, 1);
  // 开发页“在动画编辑器里打开”（命令面板里同一条命令）
  // 当前是刚选中、没改过的模板，没有东西可丢，不问（features/project/unsaved.ts）
  expect(await dispatch(page, 'animEditTemplate')).toBe(true);
  await expect(page.getByTestId('confirm-dialog')).toHaveCount(0);
  await expect(page.getByTestId('anim-timeline')).toBeVisible();
  await ready(page);
  expect(await hash(page, 1)).toBe(before);
  // 改：加一个矩形，更新原模板
  await dispatch(page, 'animAddLayer', { type: 'rect' });
  await ready(page);
  const edited = await hash(page, 1);
  expect(edited).not.toBe(before);
  // 检查器的“整段动画”里（没选图层时）有“更新原模板”；这里经同一条命令
  expect(await dispatch(page, 'animUpdateTemplate')).toBe(true);
  await expect.poll(async () => (await page.evaluate((r) => window.allay.templates.readAnimation(r.id, r.version), ref)) as { ok: boolean; text?: string }).toMatchObject({ ok: true });
  const read = (await page.evaluate((r) => window.allay.templates.readAnimation(r.id, r.version), ref)) as { ok: true; text: string; inSync: boolean };
  expect(read.inSync).toBe(true);
  expect((JSON.parse(read.text) as { layers: { type: string }[] }).layers.map((l) => l.type)).toContain('rect');
  // 模板库里还是同一个 id 和版本，选中它画面是改过的
  const entries = await page.evaluate(() => window.__allayTest!.templates());
  expect(entries.filter((e) => e.id === ref.id)).toHaveLength(1);
  expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), ref)).toBe(true);
  await ready(page);
  await expect.poll(async () => hash(page, 1)).toBe(edited);
});

test('T-ANIM-35 时间轴缩放：放大按钮、Ctrl+滚轮在指针处放大，关键帧跟着散开；拖缩略条滚动；显示整段回到原样', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  // 新动画的方块在 0 和 1 秒有关键帧：展开它看属性轨上的菱形
  await page.getByTestId('anim-track-expand').first().click();
  const keyX = async (i: number) => (await page.getByTestId('anim-key').nth(i).boundingBox())!.x;
  const gap0 = (await keyX(1)) - (await keyX(0));
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('anim-zoom-in').click();
  await page.getByTestId('anim-zoom-in').click();
  await expect.poll(async () => (await keyX(1)) - (await keyX(0))).toBeGreaterThan(gap0 * 1.4);
  await expect(page.getByTestId('anim-zoom-bar')).toBeVisible();
  // Ctrl+滚轮再放大
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  const gap1 = (await keyX(1)) - (await keyX(0));
  await page.mouse.move(ruler.x + ruler.width / 2, ruler.y + 40);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(async () => (await keyX(1)) - (await keyX(0))).toBeGreaterThan(gap1 * 1.1);
  // 拖缩略条往右：菱形往左走
  const thumb = (await page.getByTestId('anim-zoom-thumb').boundingBox())!;
  const before = await keyX(0);
  await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2);
  await page.mouse.down();
  await page.mouse.move(thumb.x + thumb.width / 2 + 40, thumb.y + thumb.height / 2, { steps: 4 });
  await page.mouse.up();
  await expect.poll(async () => keyX(0)).toBeLessThan(before);
  // 显示整段
  await page.getByTestId('anim-zoom-fit').click();
  await expect(page.getByTestId('anim-zoom-bar')).toHaveCount(0);
  await expect.poll(async () => Math.round((await keyX(1)) - (await keyX(0)))).toBe(Math.round(gap0));
});

test('T-ANIM-36 标记点和工作区：Shift+M 加标记、拖动改时刻、点击跳过去；B / N 设工作区，播放在工作区里循环', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  type D = { markers?: { id: string; t: number }[]; workArea?: { from: number; to: number } };
  const d = async () => (await docJson(page)) as unknown as D;
  // 播放头放到 0.5 秒，Shift+M
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  await page.getByTestId('anim-timeline').click({ position: { x: 5, y: 5 } });
  await page.keyboard.press('Shift+M');
  await expect.poll(async () => (await d()).markers?.map((m) => m.t)).toEqual([0.5]);
  await expect(page.getByTestId('anim-marker')).toHaveCount(1);
  // 拖标记往右
  const mk = (await page.getByTestId('anim-marker').boundingBox())!;
  await page.mouse.move(mk.x + mk.width / 2, mk.y + mk.height / 2);
  await page.mouse.down();
  await page.mouse.move(mk.x + mk.width / 2 + 60, mk.y + mk.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect.poll(async () => (await d()).markers![0]!.t).toBeGreaterThan(0.6);
  const mt = (await d()).markers![0]!.t;
  // 点一下标记：播放头跳过去
  await page.evaluate(() => window.__allayTest!.setTime(0));
  await page.getByTestId('anim-marker').click();
  await expect.poll(async () => (await page.evaluate(() => window.__allayTest!.transport())).time).toBeCloseTo(mt, 5);
  // 工作区：0.25 秒按 B，1 秒按 N
  await page.evaluate(() => window.__allayTest!.setTime(0.25));
  await page.keyboard.press('B');
  await page.evaluate(() => window.__allayTest!.setTime(1));
  await page.keyboard.press('N');
  await expect.poll(async () => (await d()).workArea).toEqual({ from: 0.25, to: 1 });
  await expect(page.getByTestId('anim-work-area')).toBeVisible();
  // 播放一会儿：时间一直在工作区里
  await page.evaluate(() => window.__allayTest!.setTime(0.3));
  await page.getByTestId('transport-play').click();
  const seen: number[] = [];
  for (let i = 0; i < 25; i++) {
    seen.push((await page.evaluate(() => window.__allayTest!.transport())).time);
    await page.waitForTimeout(60);
  }
  await page.getByTestId('transport-play').click();
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(0.25 - 1e-6);
  expect(Math.max(...seen)).toBeLessThanOrEqual(1 + 1e-6);
  // 绕回过（播放超过 0.75 秒）
  expect(seen.some((t, i) => i > 0 && t < seen[i - 1]!)).toBe(true);
});

test('T-ANIM-37 跳转快捷键：K / J 跳到下一个 / 上一个关键帧，Shift+K 跳到下一个标记；方向键一帧一帧走', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const now = async () => (await page.evaluate(() => window.__allayTest!.transport())).time;
  await page.evaluate(() => window.__allayTest!.setTime(0));
  await page.getByTestId('anim-timeline').click({ position: { x: 5, y: 5 } });
  // 新动画的关键帧时刻（从文档里取）
  const times = [...new Set((await docJson(page)).layers.flatMap((l) => Object.values(l.props).flatMap((p) => (p && typeof p === 'object' && 'keys' in p ? (p as { keys: { t: number }[] }).keys.map((k) => k.t) : []))))].sort((a, b) => a - b);
  const after0 = times.find((t) => t > 1e-6)!;
  await page.keyboard.press('K');
  await expect.poll(now).toBeCloseTo(after0, 5);
  await page.keyboard.press('J');
  await expect.poll(now).toBeCloseTo(times.filter((t) => t < after0 - 1e-6).at(-1) ?? after0, 5);
  await dispatch(page, 'animAddMarker', { t: 1.5 });
  await page.keyboard.press('Shift+K');
  await expect.poll(now).toBeCloseTo(1.5, 5);
  // 方向键一帧（输出默认 60 帧每秒）
  await page.keyboard.press('ArrowRight');
  await expect.poll(now).toBeCloseTo(1.5 + 1 / 60, 5);
});

test('T-ANIM-38 撤销历史列表：每一步列出来，点开头回到开始，再点最新一步回来', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const count = async () => (await docJson(page)).layers.length;
  const n0 = await count();
  await dispatch(page, 'animAddLayer', { type: 'rect' });
  await dispatch(page, 'animAddLayer', { type: 'ellipse' });
  await page.getByTestId('anim-history').click();
  const list = page.getByTestId('anim-history-list');
  await expect(list).toBeVisible();
  const entries = list.getByTestId('anim-history-entry');
  const total = await entries.count();
  expect(total).toBeGreaterThanOrEqual(3);
  await list.locator('[data-testid="anim-history-entry"][data-index="0"]').click();
  await expect.poll(count).toBeLessThan(n0 + 2);
  await page.getByTestId('anim-history').click();
  await list.locator(`[data-testid="anim-history-entry"][data-index="${total - 1}"]`).click();
  await expect.poll(count).toBe(n0 + 2);
});

test('T-ANIM-39 时间轴的右键菜单：刻度上加标记和设工作区，标记上重命名和删除，关键帧上改缓动，图层上隐藏', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  type D = { markers?: { id: string; t: number; label?: string }[]; workArea?: { from: number; to: number }; layers: { hidden?: boolean; props: Record<string, { keys?: { ease?: unknown }[] }> }[] };
  const d = async () => (await docJson(page)) as unknown as D;
  const ruler = (await page.getByTestId('anim-ruler').boundingBox())!;
  const menu = page.getByTestId('anim-context-menu');
  // 刻度中间右键 → 在这里加标记
  await page.mouse.click(ruler.x + ruler.width / 2, ruler.y + ruler.height / 2, { button: 'right' });
  await expect(menu).toHaveAttribute('data-kind', 'time');
  await page.getByTestId('anim-menu-add-marker').click();
  await expect.poll(async () => (await d()).markers?.length).toBe(1);
  // 刻度四分之一处右键 → 工作区从这里开始
  await page.mouse.click(ruler.x + ruler.width / 4, ruler.y + ruler.height / 2, { button: 'right' });
  await page.getByTestId('anim-menu-work-start').click();
  await expect.poll(async () => (await d()).workArea?.from).toBeGreaterThan(0);
  // 标记右键 → 重命名
  await page.getByTestId('anim-marker').click({ button: 'right' });
  await expect(menu).toHaveAttribute('data-kind', 'marker');
  await page.getByTestId('anim-menu-rename-marker').click();
  const dialog = page.getByTestId('anim-rename-marker');
  await dialog.getByRole('textbox').fill('Impact');
  await dialog.getByRole('textbox').press('Enter');
  await expect.poll(async () => (await d()).markers![0]!.label).toBe('Impact');
  // 关键帧右键 → 缓动：保持
  await page.getByTestId('anim-track-expand').first().click();
  await page.getByTestId('anim-key').first().click({ button: 'right' });
  await expect(menu).toHaveAttribute('data-kind', 'key');
  await page.getByTestId('anim-menu-ease-hold').click();
  await expect.poll(async () => JSON.stringify((await d()).layers[0]!.props)).toContain('"hold"');
  // 图层名右键 → 隐藏
  await page.locator('[data-layer-row]').first().click({ button: 'right' });
  await expect(menu).toHaveAttribute('data-kind', 'layer');
  await page.getByTestId('anim-menu-hide').click();
  await expect.poll(async () => (await d()).layers.some((l) => l.hidden)).toBe(true);
  // 标记右键 → 删除
  await page.getByTestId('anim-marker').click({ button: 'right' });
  await page.getByTestId('anim-menu-remove-marker').click();
  await expect.poll(async () => (await d()).markers).toBeUndefined();
});

test('T-ANIM-41 透视相机、带 z 的图层：点它在画面上的位置能选中，拖动时框跟着指针', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  const text = ((await dispatch(page, 'animGet')) as { text: string }).text;
  const d = JSON.parse(text) as Record<string, unknown>;
  d.camera = { type: 'perspective', fov: 30 };
  d.layers = [{ id: 'near', name: 'Near', type: 'rect', width: 160, height: 160, color: '#3CB7F4', props: { x: 300, y: 100, z: 400 } }];
  expect(((await dispatch(page, 'animSetText', { text: JSON.stringify(d, null, 2) })) as { ok: boolean }).ok).toBe(true);
  await ready(page);
  const ob = (await page.getByTestId('anim-stage-overlay').boundingBox())!;
  // z = 400、fov 30 时 k = D / (D − 400)
  const D = 540 / Math.tan((30 * Math.PI) / 360);
  const k = D / (D - 400);
  // 舞台短边 1080，宽按画框的比例
  const SW = (1080 * ob.width) / ob.height;
  const toPx = (x: number, y: number) => ({ x: ob.x + ((x + SW / 2) / SW) * ob.width, y: ob.y + ((540 - y) / 1080) * ob.height });
  const c = toPx(300 * k, 100 * k);
  await page.mouse.click(c.x, c.y);
  const outline = page.locator('[data-testid="anim-stage-outline"][data-layer="near"]');
  await expect(outline).toBeVisible();
  const box = (await outline.boundingBox())!;
  // 框的中心就在投影的位置，大小是 160 × k
  expect(Math.abs(box.x + box.width / 2 - c.x)).toBeLessThan(3);
  // 宽度按多边形的顶点量（元素的外框含描边）
  const xs = ((await outline.getAttribute('points')) ?? '').split(' ').map((p) => Number(p.split(',')[0]));
  expect(Math.abs(Math.max(...xs) - Math.min(...xs) - (160 * k * ob.width) / SW)).toBeLessThan(1);
  expect(Math.abs(box.y + box.height / 2 - c.y)).toBeLessThan(3);
  // 拖动 60 像素：框的中心跟着指针走 60 像素
  await page.mouse.move(c.x, c.y);
  await page.mouse.down();
  await page.mouse.move(c.x + 60, c.y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(async () => {
    const b = (await outline.boundingBox())!;
    return Math.round(b.x + b.width / 2 - c.x);
  }).toBeGreaterThan(55);
});

test('T-ANIM-111-PAIR 双人配对、同步标记和自动衔接，在真实检查器里预览、取消、整体撤销', async () => {
  dir = makeUserDataDir();
  launched = await launchApp(dir);
  const { page } = launched;
  await newAnimation(page);
  await dispatch(page, 'animUpdateDoc', { duration: 2 });
  const receiver = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  const giver = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
  await page.evaluate(() => window.__allayTest!.setTime(0.5));
  type Clip = { source: string; at: number; fadeIn: number; fadeOut: number; mirror: boolean };
  const read = async () => await docJson(page) as DocJson & { duration: number; markers?: { t: number }[] };
  const clips = (doc: DocJson, id: string) => (doc.layers.find((l) => l.id === id) as DocJson['layers'][number] & { motionClips: Clip[] }).motionClips;
  const before = await read();
  const dialog = page.getByTestId('motion-coordination');
  const preview = dialog.getByTestId('motion-coord-preview');
  const apply = dialog.getByTestId('motion-coord-apply');
  await page.getByTestId('motion-pair').click();
  await expect(preview).toBeVisible();
  await expect(apply).toContainText('延长');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  expect(await read()).toEqual(before);
  await page.getByTestId('motion-pair').click();
  await dialog.getByTestId('motion-coord-otherMirror').click();
  await dialog.getByTestId('motion-coord-mark').click();
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const after = await read();
  expect(after.duration).toBeGreaterThanOrEqual(2.25);
  expect(clips(after, giver)).toMatchObject([{ source: 'offer', at: 0.5 }]);
  expect(clips(after, receiver)).toMatchObject([{ source: 'receive', at: 0.5, mirror: true }]);
  expect(after.markers?.[0]?.t).toBeCloseTo(1.22, 6);
  await expect(page.getByTestId('motion-bar')).toHaveCount(2);
  await dispatch(page, 'undo');
  expect(await read()).toEqual(before);

  for (const [clip, at] of [['wave', 0.25], ['salute', 1]] as const) {
    expect(await dispatch(page, 'animInsertMotionClip', { layer: giver, clip, name: clip, at })).toBe(true);
  }
  const placed = await read();
  await page.getByTestId('motion-transition').click();
  await expect(preview).toContainText('wave');
  await expect(preview).toContainText('salute');
  expect(await read()).toEqual(placed);
  await apply.click();
  await expect(dialog).toHaveCount(0);
  const blended = await read();
  const [one, two] = clips(blended, giver);
  expect(one!.fadeOut).toBeGreaterThan(0);
  expect(two!.fadeIn).toBe(one!.fadeOut);
  expect(two!.at + two!.fadeIn).toBeCloseTo(1.95, 6);
  expect(blended.duration).toBeGreaterThan(3);
  await dispatch(page, 'undo');
  expect(await read()).toEqual(placed);
});
