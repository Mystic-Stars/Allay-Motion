// T-ANIM-EVENTS：通过真实的添加菜单放置战斗、更新、撤销，再切到采矿并检查乱序渲染。测试图案在临时目录生成。
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { AnimationDocSchema } from '../../apps/desktop/src/shared/animation/schema';
import { encodePng } from '../../scripts/mascot-bake/png';
import { packMcmeta, tex, writeFiles } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });
async function dispatch(page: Page, id: string, input?: unknown) {
  const r = await page.evaluate(({ id, input }) => window.__allayTest!.dispatch(id, input), { id, input });
  if (!r.ok) throw new Error(r.message);
  return r.output;
}
async function read(page: Page) {
  const { text } = await dispatch(page, 'animGet') as { text: string };
  return AnimationDocSchema.parse(JSON.parse(text));
}

function seed(dir: string) {
  const pack = join(dir, 'event-pack');
  const pattern = (side: number, pixel: (x: number, y: number) => number | null) => {
    const data = new Uint8Array(side * side * 4);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const n = pixel(x, y);
      if (n !== null) data.set([n >> 16, (n >> 8) & 255, n & 255, 255], (x + y * side) * 4);
    }
    return encodePng({ width: side, height: side, data });
  };
  const skin = (color: number) => pattern(64, (x, y) => {
    if ((y < 16 && x >= 32) || (y >= 32 && (y < 48 || x < 16 || x >= 48))) return null;
    if (y < 16) return x >= 8 && x < 16 && y >= 11 ? (y === 12 && (x === 9 || x === 14) ? 0x201916 : 0xe6bb87) : 0x473731;
    if (y >= 48 ? x < 32 : x < 16) return 0x223448;
    return y % 16 === 12 ? 0xffdd89 : color;
  });
  const sword = (color: number) => pattern(16, (x, y) => Math.abs(15 - x - y) < 2 ? (x < 5 ? 0x643819 : color) : x - y === -6 && x > 1 && x < 8 ? 0xffcc55 : null);
  const star = pattern(16, (x, y) => (x === 8 && Math.abs(y - 8) < 7) || (y === 8 && Math.abs(x - 8) < 7) || Math.abs(x - 8) + Math.abs(y - 8) < 4 ? 0xffffff : null);
  const sprite = (id: string) => 'assets/minecraft/textures/item/' + id + '.png';
  const files: Record<string, Uint8Array | string> = {
    'pack.mcmeta': packMcmeta('event'),
    'assets/minecraft/textures/entity/player/wide/steve.png': skin(0x007c8c),
    'assets/minecraft/textures/entity/player/slim/alex.png': skin(0xb23f3b),
    [sprite('diamond_sword')]: sword(0x21fdfd), [sprite('iron_sword')]: sword(0xcbe5fd),
    [sprite('iron_pickaxe')]: pattern(16, (x, y) => Math.abs(x - y - 5) <= 1 && x >= 6 ? 0xbac3d5 : Math.abs(x + y - 15) <= 1 && x < 11 ? 0x8b612f : null),
    [sprite('diamond')]: pattern(16, (x, y) => Math.abs(x - 8) + Math.abs(y - 8) <= 7 ? (x > y ? 0x33d3db : 0x6efff6) : null),
    [sprite('shield')]: pattern(16, (x, y) => y > 1 && y < 15 && x > 2 && x < 13 && Math.abs(x - 8) + y <= 17 ? (x % 4 ? 0x896337 : 0xc38549) : null),
    [tex('diamond_ore')]: pattern(16, (x, y) => x % 5 === y % 4 ? 0x63faef : 0x7f908c),
    [tex('polished_deepslate')]: pattern(16, (x, y) => x && y ? 0x494856 : 0x383740),
    'assets/minecraft/textures/particle/critical_hit.png': star,
    'assets/minecraft/textures/particle/glint.png': star,
  };
  // 纯色小道具也需要第三人称变换，否则看见的是贴图的侧面。
  for (const id of ['diamond_sword', 'iron_sword', 'iron_pickaxe', 'shield']) {
    files['assets/minecraft/items/' + id + '.json'] = JSON.stringify({ model: { type: 'minecraft:model', model: 'minecraft:item/' + id } });
    files['assets/minecraft/models/item/' + id + '.json'] = JSON.stringify({
      parent: 'builtin/generated', textures: { layer0: 'item/' + id },
      display: {
        thirdperson_righthand: { rotation: [0, -90, 55], translation: [0, 4, 0.5], scale: [0.85, 0.85, 0.85] },
        thirdperson_lefthand: { rotation: [70, 85, 12], translation: [1, 3, 0], scale: [0.95, 0.95, 0.95] },
      },
    });
  }
  for (let i = 0; i < 10; i++) files[tex('destroy_stage_' + i)] = pattern(16, (x, y) => x + y < i * 3 && x % 6 === y % 5 ? 0x131313 : 0x808080);
  writeFiles(pack, files);
  writeFileSync(join(dir, 'settings.json'), JSON.stringify({
    formatVersion: 1, ui: { onboardingCompleted: true, language: 'zh-CN' },
    resources: {
      vanilla: { consent: false, enabled: true, dir: null },
      packs: [{ id: 'folder:6b6b6b6b-0000-4000-8000-000000000008', name: 'events', source: { kind: 'folder', path: pack }, enabled: true }],
    },
  }));
}

async function frames(page: Page, label: string, times: number[]) {
  await ready(page);
  const result = await page.evaluate((samples) => window.__allayTest!.reviewFrames(samples, 480), times);
  expect(result.error).toBeNull();
  expect(result.resources.filter((r) => r.id.startsWith('minecraft:particle/') && !r.found)).toEqual([]);
  expect(result.frames).toHaveLength(times.length);
  const shots = result.frames.map((f) => f.pngBase64);
  expect(shots[0] === shots.at(-1)).toBe(true);
  expect(new Set(shots).size).toBe(times.length - 1);
  for (const [i, shot] of shots.slice(0, -1).entries()) writeFileSync(test.info().outputPath(label + '-' + i + '.png'), Buffer.from(shot, 'base64'));
}

test('T-ANIM-EVENTS 事件编排、更新保护、单次撤销和两条事件的渲染', async () => {
  test.setTimeout(120_000);
  const dir = makeUserDataDir();
  seed(dir);
  const { app, page } = await launchApp(dir);
  try {
    await ready(page);
    await dispatch(page, 'animNew', { blank: true, duration: 2, output: { width: 480, height: 270, fps: 30 } });
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await expect(page.getByTestId('timeline-slot')).toHaveAttribute('data-phase', 'idle');
    await ready(page);
    const open = async () => {
      await page.getByTestId('anim-add-layer').click();
      await page.getByTestId('anim-add-event').click();
      await expect(page.getByTestId('event-composer')).toBeVisible();
    };
    await open();
    await expect(page.getByTestId('event-cues')).toContainText('格挡');
    await page.getByTestId('event-description-open').click();
    await page.getByTestId('event-description').fill('冲刺 → 格挡 → 横斩');
    await page.getByTestId('event-recognize').click();
    await expect(page.getByTestId('event-recognition')).toContainText('顺序不匹配');
    await page.getByTestId('event-example-duel').click();
    await page.getByTestId('event-recognize').click();
    await expect(page.getByTestId('event-recognition')).toContainText('已填写');
    await page.getByTestId('event-description-open').click();
    await page.getByTestId('event-step-times').click();
    await expect(page.getByTestId('event-speed-guard')).toBeVisible();
    await page.getByTestId('event-step-times').click();
    await page.getByTestId('event-sounds').click();
    await page.getByTestId('event-names.guard-trigger').click();
    await page.getByTestId('sound-none').click();
    await expect(page.getByTestId('event-names.guard-preview')).toBeDisabled();
    await page.getByTestId('event-sounds').click();
    await page.getByTestId('event-cue-guard').click();
    await expect(page.getByTestId('event-preview').locator('canvas')).toBeVisible({ timeout: 30_000 });
    expect((await read(page)).layers).toHaveLength(0);
    await page.screenshot({ path: test.info().outputPath('event-dialog.png') });
    await page.getByTestId('event-add').click();
    await expect(page.getByTestId('event-composer')).toBeHidden();
    const original = await read(page);
    expect(original.layers.filter((l) => l.type === 'player')).toHaveLength(2);
    expect(original.markers?.find((m) => m.id === 'event-1-guard')).toMatchObject({ t: 1.2, label: '武器碰盾' });
    expect(original.sounds.some((s) => s.id === 'event-1-guard')).toBe(false);
    expect(original.sounds.some((s) => s.id === 'event-1-slash')).toBe(true);
    await frames(page, 'duel', [0.3, 1.2, 1.55, 2.05, 3.08, 0.3]);
    await open();
    await page.getByTestId('event-read-pair').click();
    await page.getByTestId('event-swap').click();
    await page.getByTestId('event-reach-options').click();
    await expect(page.getByTestId('event-reach')).toBeVisible();
    await expect(page.getByTestId('event-contact-gap')).toContainText('接触时');
    await page.getByTestId('event-sound').click();
    await page.getByTestId('event-update').click();
    await expect(page.getByTestId('event-composer')).toBeHidden();
    expect((await read(page)).sounds).toHaveLength(0);
    expect((await read(page)).layers.find((l) => l.id === 'event-1-lead')).toMatchObject({ props: { rotY: -90 }, items: { mainHand: 'minecraft:iron_sword' } });
    await dispatch(page, 'undo');
    expect(await read(page)).toEqual(original);
    await dispatch(page, 'animSetLayerFlags', { layer: 'event-1-lead', locked: true });
    await open();
    await expect(page.getByTestId('event-copy-only')).toBeVisible();
    await expect(page.getByTestId('event-update')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('event-composer')).toBeHidden();
    await dispatch(page, 'undo');
    await dispatch(page, 'undo');
    expect((await read(page)).layers).toHaveLength(0);
    await open();
    await page.getByTestId('event-mine').click();
    await page.getByTestId('event-description-open').click();
    await page.getByTestId('event-description').fill('玩家挖到钻石，获得成就，镜头快速拉近，钻石飞到物品栏第八格。');
    await page.getByTestId('event-recognize').click();
    await expect(page.getByTestId('event-cues')).toContainText('飞入物品栏');
    await page.getByTestId('event-cue-fly').click();
    await expect(page.getByTestId('event-preview').locator('canvas')).toBeVisible({ timeout: 30_000 });
    await page.screenshot({ path: test.info().outputPath('event-inventory.png') });
    await page.getByTestId('event-achievement').fill('稀有矿石');
    await page.getByTestId('event-add').click();
    await expect(page.getByTestId('event-composer')).toBeHidden();
    const mined = await read(page);
    expect(mined.layers.some((l) => l.type === 'text' && l.text === '稀有矿石')).toBe(true);
    expect(mined.layers.find((l) => l.id === 'event-1-stored')).toMatchObject({ item: 'minecraft:diamond', props: { x: 264 } });
    await frames(page, 'mine', [0.2, 1.23, 1.45, 2.25, 2.92, 3.29, 3.82, 0.2]);
    await page.getByTestId('event-reopen').click();
    await page.getByTestId('event-remove').click();
    await page.getByTestId('event-remove-confirm').click();
    await expect(page.getByTestId('event-composer')).toBeHidden();
    const removed = await read(page);
    expect([...removed.layers, ...removed.sounds, ...(removed.markers ?? [])]).toHaveLength(0);
    await dispatch(page, 'undo');
    expect(await read(page)).toEqual(mined);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
