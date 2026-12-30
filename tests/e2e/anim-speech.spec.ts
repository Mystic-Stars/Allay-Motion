// 对白面板的完整路径。临时资源包只有测试生成的单色皮肤和两段正弦信号，无游戏文件、无外部请求。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';
import { sampleTrack } from '../../apps/desktop/src/shared/animation/edit';
import { resolveShared } from '../../apps/desktop/src/shared/animation/resolve';
import { isKeyed, parseAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { encodePng } from '../../scripts/mascot-bake/png';
import { packMcmeta, writeFiles } from '../unit/helpers/resource-fixtures';
import { archiveShot, launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' ' + result.message);
  return result.output;
}

async function readDoc(page: Page) {
  const result = await dispatch(page, 'animGet') as { text: string };
  const parsed = parseAnimation(result.text);
  if (!parsed.ok) throw new Error(parsed.issues[0]?.message);
  return parsed.doc;
}

function fixture(root: string) {
  const path = join(root, 'speech');
  const samples = Float32Array.from({ length: 96000 }, (_, i) => i > 30000 && i < 60000 ? 0 : 0.35 * Math.sin(i * 2 * Math.PI * 330 / 48000));
  writeFiles(path, {
    'pack.mcmeta': packMcmeta('dialogue'),
    'assets/minecraft/textures/entity/player/wide/steve.png': encodePng({ width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(255) }),
    'assets/minecraft/sounds.json': JSON.stringify({ 'test.dialogue': { sounds: ['test/voice'] }, 'test.alternate': { sounds: ['test/voice'] } }),
    'assets/minecraft/sounds/test/voice.wav': encodeWav([samples, samples], 48000),
  });
  writeFileSync(join(root, 'settings.json'), JSON.stringify({ formatVersion: 1,
    ui: { onboardingCompleted: true, language: 'zh-CN' },
    resources: { vanilla: { consent: false, enabled: true, dir: null }, packs: [{ id: 'folder:6b6b6b6b-0000-4000-8000-000000000082', name: 'dialogue', source: { kind: 'folder', path }, enabled: true }] },
  }));
}

test('T-ANIM-SPEECH 添加字幕、校对、生成口型并一步撤销', async () => {
  const dir = makeUserDataDir();
  fixture(dir);
  const { app, page } = await launchApp(dir);
  const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30000 });
  try {
    await ready();
    await dispatch(page, 'animNew', { name: 'Dialogue', blank: true });
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
    const actor = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
    await dispatch(page, 'animUpdateLayer', { layer: actor, fields: { name: '甲' } });
    await dispatch(page, 'animAddSound', { sound: 'minecraft:test.dialogue', at: 0 });
    await ready();
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-open-dialogue').click();
    await page.getByTestId('dialogue-page-import').click();
    await page.getByTestId('dialogue-srt').fill('1\n00:00:01,000 --> 00:00:00,000\n错位');
    await expect(page.getByTestId('dialogue-add')).toBeDisabled();
    const srt = '1\n00:00:00,000 --> 00:00:01,000\n【甲】回来了\n\n2\n00:00:01,000 --> 00:00:02,000\n【甲】你好';
    await page.getByTestId('dialogue-file').setInputFiles({ name: 'voice.srt', mimeType: 'application/x-subrip', buffer: Buffer.from(srt) });
    await page.getByTestId('dialogue-add').click();
    await page.getByTestId('dialogue-row-caption-1').click();
    await page.getByTestId('dialogue-text').fill('回来啦');
    await page.getByTestId('dialogue-update').click();
    await page.getByTestId('dialogue-all').click();
    await page.getByTestId('dialogue-style').click();
    await archiveShot(page, test.info().outputPath('caption-style.png'));
    await page.getByTestId('dialogue-apply-style').click();
    const before = await readDoc(page);
    expect(before.layers[1]).toMatchObject({ text: '回来啦', dialogue: { speaker: actor }, pinned: true });
    expect(before.layers[2]).toMatchObject({ text: '【甲】你好', dialogue: { speaker: actor }, from: 1, to: 2 });
    await ready();
    await page.getByTestId('dialogue-page-lip').click();
    await expect(page.getByTestId('dialogue-plot')).toBeVisible({ timeout: 15000 });
    await archiveShot(page, test.info().outputPath('lip-sync.png'));
    await page.getByTestId('dialogue-sync').click();
    await expect(page.getByTestId('dialogue-dialog')).toHaveCount(0);
    await ready();
    const after = resolveShared(await readDoc(page)).layers[0]!;
    const track = after.props.mouthOpen;
    if (!isKeyed(track)) throw new Error('missing mouth keys');
    expect(track.keys.some((k) => typeof k.v === 'number' && k.v > 0.2)).toBe(true);
    // 平坦的静音区间只在两头留键。逐帧验证整段保持闭口，区间前后都要有开口。
    const value = (t: number) => sampleTrack(track, 0, t, () => (x) => x);
    for (let frame = 42; frame <= 72; frame++) expect(value(frame / 60)).toBe(0);
    expect(value(0.3)).toBeGreaterThan(0.2);
    expect(value(1.6)).toBeGreaterThan(0.2);
    expect(after).toHaveProperty('lipSync');
    await dispatch(page, 'undo');
    expect(await readDoc(page)).toEqual(before);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-SPEECH-4 估算分段、导入定时音素、批量改映射、生成口型与撤销', async () => {
  const dir = makeUserDataDir();
  fixture(dir);
  const { app, page } = await launchApp(dir);
  const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30000 });
  try {
    await ready();
    await dispatch(page, 'animNew', { name: 'Timed labels', blank: true });
    await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
    const actor = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
    await dispatch(page, 'animSetKeyframe', { layer: actor, prop: 'mouthOpen', t: 0.48, v: 0.12 });
    await dispatch(page, 'animAddSound', { sound: 'minecraft:test.dialogue', at: 0 });
    await ready();
    const before = await readDoc(page);
    await dispatch(page, 'animOpenDialogue');
    await page.getByTestId('dialogue-page-lip').click();
    await page.getByTestId('dialogue-phoneme-estimate').click();
    const text = page.getByTestId('dialogue-phoneme-text');
    await expect(text).toHaveValue(/\tM\tm/);
    await page.getByTestId('dialogue-phoneme-clear').click();
    await text.fill('0 1 unknown');
    await expect(page.getByTestId('dialogue-phoneme-error')).toBeVisible();
    await expect(page.getByTestId('dialogue-sync')).toHaveCount(0);
    await page.getByTestId('dialogue-phoneme-clear').click();
    const labels = '0 0.25 AA1\n0.25 0.35 M\n0.35 0.58 IY1\n1.35 2 AA0';
    await page.getByTestId('dialogue-phoneme-file').setInputFiles({ name: 'labels.txt', mimeType: 'text/plain', buffer: Buffer.from(labels) });
    await expect(page.getByTestId('dialogue-phoneme-usage')).toContainText('4 / 4');
    const edge = page.getByTestId('dialogue-phoneme-to').getByRole('textbox');
    await edge.fill('0.24');
    await edge.press('Enter');
    await expect(text).toHaveValue(/0\t0\.24\tAA1\ta\n0\.24\t0\.35\tM\tm/);
    await page.getByTestId('dialogue-phoneme-shape').click();
    await page.getByRole('option', { name: /^U ·/ }).click();
    await page.getByTestId('dialogue-phoneme-map').click();
    await expect(text).toHaveValue(/AA1\tu[\s\S]*AA0\tu/);
    await page.getByTestId('dialogue-page-import').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(text).toHaveValue(/AA0\tu/);
    await archiveShot(page, test.info().outputPath('phoneme-draft.png'));
    await page.getByTestId('dialogue-sync').click();
    await expect(page.getByTestId('dialogue-dialog')).toHaveCount(0);
    await ready();
    const props = resolveShared(await readDoc(page)).layers[0]!.props;
    const width = (t: number) => sampleTrack(props.mouthWide, 0, t, () => (x) => x);
    expect(width(0.16)).toBeLessThan(-0.65);
    expect(width(0.3)).toBe(0);
    expect(width(0.45)).toBeGreaterThan(0.4);
    expect(width(1.6)).toBeLessThan(-0.65);
    expect(sampleTrack(props.mouthOpen, 0, 0.48, () => (x) => x)).toBeCloseTo(0.12);
    await dispatch(page, 'undo');
    expect(await readDoc(page)).toEqual(before);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-SPEECH-2 连续校对保留筛选、列表位置和样式页，换句和关闭前确认草稿', async () => {
  const dir = makeUserDataDir();
  const { app, page } = await launchApp(dir);
  try {
    await page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30000 });
    await dispatch(page, 'animNew', { name: 'Caption review', blank: true });
    await dispatch(page, 'animUpdateDoc', { duration: 32 });
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-open-dialogue').click();
    const clock = (n: number) => '00:00:' + String(n).padStart(2, '0') + ',000';
    const srt = Array.from({ length: 30 }, (_, i) =>
      `${i + 1}\n${clock(i)} --> ${clock(i + 1)}\n${i % 2 ? '乙' : '甲'}第${i + 1}句`).join('\n\n');
    await page.getByTestId('dialogue-srt').fill(srt);
    await page.getByTestId('dialogue-add').click();
    const query = page.getByTestId('dialogue-search');
    const list = page.getByTestId('dialogue-list');
    const body = page.getByTestId('dialogue-text');
    await query.fill('甲');
    await expect(page.getByTestId('dialogue-row-caption-2')).toHaveCount(0);
    await page.getByTestId('dialogue-row-caption-17').click();
    await expect(body).toHaveValue('甲第17句');
    const top = await list.evaluate((el) => el.scrollTop);
    expect(top).toBeGreaterThan(0);
    await body.fill('甲已经校对');
    await page.getByTestId('dialogue-update').click();
    await expect(page.getByTestId('dialogue-row-caption-17')).toContainText('甲已经校对');
    await expect(query).toHaveValue('甲');
    expect(await list.evaluate((el) => el.scrollTop)).toBe(top);
    await body.fill('甲再改一次');
    await page.getByTestId('dialogue-next').click();
    await page.getByTestId('confirm-cancel').click();
    await expect(body).toHaveValue('甲再改一次');
    await page.getByTestId('dialogue-next').click();
    await page.getByTestId('dialogue-apply-continue').click();
    await expect(body).toHaveValue('甲第19句');
    await expect(page.getByTestId('dialogue-row-caption-17')).toContainText('甲再改一次');
    await body.fill('');
    await page.getByTestId('dialogue-previous').click();
    await page.getByTestId('dialogue-apply-continue').click();
    await expect(page.getByTestId('dialogue-dialog').getByRole('alert')).toBeVisible();
    await expect(body).toHaveValue('');
    await page.getByTestId('dialogue-style').click();
    await page.getByTestId('dialogue-discard').click();
    const size = page.getByTestId('dialogue-size').getByRole('textbox');
    await size.fill('7');
    await size.press('Enter');
    await page.getByTestId('dialogue-apply-style').click();
    await expect.poll(async () => (await readDoc(page)).layers.find((l) => l.id === 'caption-19')).toMatchObject({ text: '甲第19句', size: 7 });
    await expect(page.getByTestId('dialogue-style')).toHaveAttribute('aria-pressed', 'true');
    await expect(query).toHaveValue('甲');
    await page.getByTestId('dialogue-edit').click();
    await body.fill('临时改动');
    await page.getByTestId('dialogue-close').click();
    await page.getByTestId('dialogue-discard').click();
    await expect(page.getByTestId('dialogue-dialog')).toHaveCount(0);
    expect((await readDoc(page)).layers.find((l) => l.id === 'caption-19')).toMatchObject({ text: '甲第19句' });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});

test('T-ANIM-SPEECH-3 口型和字幕按片段 ID 对齐，音轨重排不漂移，替换或删除后等待重选', async () => {
  const dir = makeUserDataDir();
  fixture(dir);
  const { app, page } = await launchApp(dir);
  const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30000 });
  try {
    await ready();
    await dispatch(page, 'animNew', { name: 'Voice selection', blank: true });
    await dispatch(page, 'animUpdateDoc', { duration: 5 });
    await dispatch(page, 'animAddLayer', { type: 'player' });
    const id = String(await dispatch(page, 'animAddSound', { sound: 'minecraft:test.dialogue', at: 1 }));
    await ready();
    await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
    await page.getByTestId('anim-add-layer').click();
    await page.getByTestId('anim-open-dialogue').click();
    await page.getByTestId('dialogue-page-lip').click();
    const voice = page.getByTestId('dialogue-voice');
    const picker = page.getByTestId('dialogue-audio');
    const changed = page.getByTestId('dialogue-voice-changed');
    const sync = page.getByTestId('dialogue-sync');
    const selectAgain = async () => {
      await picker.click();
      await page.getByRole('option', { name: /^2 ·/ }).click();
      await expect(voice).toHaveAttribute('data-clip', id);
    };
    await expect(sync).toBeVisible({ timeout: 15000 });
    await expect(voice).toHaveAttribute('data-clip', id);
    // 模拟另一端通过工程命令把新片段插到前面。排序改变，但目标仍是刚才的录音。
    await dispatch(page, 'animAddSound', { sound: 'minecraft:test.alternate', at: 0 });
    await ready();
    await expect(voice).toHaveAttribute('data-clip', id);
    await expect(picker).toContainText('2 ·');
    await expect(sync).toBeVisible();
    await dispatch(page, 'animUpdateSound', { id, patch: { sound: 'minecraft:test.alternate' } });
    await ready();
    await expect(changed).toBeVisible();
    await expect(sync).toHaveCount(0);
    await selectAgain();
    await expect(sync).toBeVisible();
    await page.getByTestId('dialogue-page-import').click();
    const anchor = page.getByTestId('dialogue-anchor');
    if (await anchor.getAttribute('role') === 'combobox') {
      await anchor.click();
      await page.getByRole('option', { name: '首句对齐音频' }).click();
    } else await anchor.getByText('首句对齐音频').click();
    await expect(voice).toHaveAttribute('data-clip', id);
    const text = '1\n00:00:00,000 --> 00:00:01,000\nHello';
    await page.getByTestId('dialogue-srt').fill(text);
    const add = page.getByTestId('dialogue-add');
    await expect(add).toBeEnabled();
    await dispatch(page, 'animRemoveSound', { id });
    await expect(changed).toBeVisible();
    await expect(add).toBeDisabled();
    await dispatch(page, 'undo');
    await ready();
    await expect(add).toBeDisabled();
    await expect(page.getByTestId('dialogue-srt')).toHaveValue(text);
    await selectAgain();
    await add.click();
    expect((await readDoc(page)).layers.find((l) => l.id === 'caption-1')).toMatchObject({ from: 1, to: 2, text: 'Hello' });
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
