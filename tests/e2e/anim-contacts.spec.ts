// T-ANIM-CONTACTS。测试皮肤、贴图、声音均为程序生成的临时数据，使用独立应用目录。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { encodeWav } from '../../apps/desktop/src/renderer/audio/wav';
import { parseAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { encodePng } from '../../scripts/mascot-bake/png';
import { packMcmeta, writeFiles } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

function fixture(dir: string): void {
  const path = join(dir, 'contacts');
  const samples = Float32Array.from({ length: 2400 }, (_, i) => i < 480 ? Math.sin(i / 29) * 0.3 : 0);
  const image = (width: number) => encodePng({ width, height: width, data: new Uint8Array(width * width * 4).fill(255) });
  writeFiles(path, {
    'pack.mcmeta': packMcmeta('contacts'),
    'assets/minecraft/textures/entity/player/wide/steve.png': image(64),
    'assets/minecraft/textures/item/diamond_sword.png': image(16),
    'assets/minecraft/sounds.json': JSON.stringify({ 'block.stone.step': { sounds: ['test/foot'] } }),
    'assets/minecraft/sounds/test/foot.wav': encodeWav([samples, samples], 48000),
  });
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({
    formatVersion: 1, ui: { onboardingCompleted: true, language: 'zh-CN' },
    resources: { vanilla: { consent: false, enabled: true, dir: null }, packs: [
      { id: 'folder:6b6b6b6b-0000-4000-8000-000000000084', name: 'contacts', source: { kind: 'folder', path }, enabled: true },
    ] },
  }));
}

async function dispatch(page: Page, id: string, input?: unknown): Promise<unknown> {
  const result = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!result.ok) throw new Error(id + ' ' + result.message);
  return result.output;
}

async function readDoc(page: Page) {
  const source = await dispatch(page, 'animGet') as { text: string };
  const parsed = parseAnimation(source.text);
  if (!parsed.ok) throw new Error(parsed.issues[0]?.message);
  return parsed.doc;
}

test('T-ANIM-CONTACTS 生成声音与标记、识别过期、拿放道具、撤销、保存重开', async () => {
  const dir = makeUserDataDir();
  fixture(dir);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: join(dir, 'contacts.allay') });
  const ready = () => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30000 });
  const click = (id: string) => page.getByTestId(id).click();
  try {
    await ready();
    await dispatch(page, 'animNew', { blank: true, duration: 2, name: 'Contacts' });
    await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
    await dispatch(page, 'animAddLayer', { type: 'item' });
    const layer = String(await dispatch(page, 'animAddLayer', { type: 'player' }));
    await dispatch(page, 'animUpdateLayer', { layer, fields: { action: 'walk', speed: 1 } });
    await dispatch(page, 'animSetKeyframe', { layer, prop: 'z', t: 0, v: 0 });
    await dispatch(page, 'animSetKeyframe', { layer, prop: 'z', t: 2, v: 400 });
    await ready();
    const before = await readDoc(page);
    await click('anim-foot-options');
    await click('anim-foot-sounds');
    await click('anim-foot-markers');
    await click('anim-foot-apply');
    await expect.poll(async () => (await readDoc(page)).sounds.map((s) => s.at)).toEqual([0, 0.5, 1, 1.5]);
    const planted = await readDoc(page);
    expect(planted.markers!.map((m) => m.t)).toEqual(planted.sounds.map((s) => s.at));
    expect(planted.layers.find((l) => l.id === layer)).toHaveProperty('props.leftFootGoalZ.keys');
    await ready();
    await expect.poll(() => page.evaluate(() => window.__allayTest!.audioCues().length)).toBe(4);
    await dispatch(page, 'undo');
    expect(await readDoc(page)).toEqual(before);
    await dispatch(page, 'redo');
    await dispatch(page, 'animSetKeyframe', { layer, prop: 'z', t: 2, v: 300 });
    await expect(page.getByTestId('anim-foot-stale')).toBeVisible();
    await dispatch(page, 'undo');
    expect(await readDoc(page)).toEqual(planted);
    await expect(page.getByTestId('anim-foot-stale')).toHaveCount(0);
    await ready();
    await click('anim-role-joint');
    await page.getByRole('option', { name: '右臂', exact: true }).click();
    await click('anim-hand-options');
    await page.evaluate(() => window.__allayTest!.setTime(0.5));
    await click('anim-hand-from-head');
    await page.evaluate(() => window.__allayTest!.setTime(1.5));
    await click('anim-hand-to-head');
    await click('anim-hand-apply');
    await expect.poll(async () => (await readDoc(page)).layers.filter((l) => l.type === 'item').length).toBe(3);
    const carried = await readDoc(page);
    expect(carried.layers.find((l) => l.attach)).toMatchObject({ attach: 'rightHand', from: 0.5, to: 1.5 });
    expect(carried.markers).toHaveLength(6);
    await dispatch(page, 'undo');
    expect(await readDoc(page)).toEqual(planted);
    await dispatch(page, 'redo');
    await dispatch(page, 'saveProject');
    await expect(page.getByTestId('project-name')).toHaveText('contacts');
    // 文件命令会在后台读模板和工程。确认已经离开动画再打开，等动画重新装好再比对。
    await dispatch(page, 'newProject');
    await expect.poll(() => dispatch(page, 'animGet')).toBeNull();
    await dispatch(page, 'openProject');
    await expect(page.getByTestId('project-name')).toHaveText('contacts');
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await ready();
    expect(await readDoc(page)).toEqual(carried);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
