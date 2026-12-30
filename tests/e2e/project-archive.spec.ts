import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

test('T-ARC-PACK-11 两份独立用户目录交接模板图层、分镜和工作区，重新打开后乱序取帧一致', async () => {
  test.setTimeout(100_000);
  const a = makeUserDataDir();
  const b = makeUserDataDir();
  const original = join(a, 'mix.allay');
  const dest = join(b, 'copy.allay');
  const camera = { type: 'perspective', fov: 40 };
  const shots = {
    main: 'A', cameras: [{ id: 'b', name: 'B', camera: { ...camera, motion: { keys: [{ t: 0, x: 380, fov: 40 }] } } }],
    cuts: [{ t: 0, camera: 'main' }, { t: 1, camera: 'b' }],
  };
  const animation = {
    ...newAnimationDoc('Mix'), workArea: { from: 0.25, to: 1.75 },
    layers: [
      { id: 'scene', type: 'group', name: 'Scene', composite: true, scene3d: true, camera, shots, props: {} },
      { id: 'box', type: 'block', name: 'Block', parent: 'scene', block: 'minecraft:stone', size: 260, props: {} },
      { id: 'clip', type: 'template', name: 'Transition', template: { id: 'allay.builtin.pixel-dissolve', version: '1.0.0' },
        from: 0.5, to: 1.5, params: { color: '#EA7F4A' }, paramTypes: { color: 'color' }, props: { scale: 0.5 } },
    ],
  };
  const source = JSON.stringify({
    formatVersion: 1, name: 'Mix', template: { id: 'user.test.animation', version: '0.0.0' },
    output: { width: 320, height: 180, fps: 30 }, animation,
  });
  writeFileSync(original, source);
  const frames = async (page: Page) => {
    await expect(page.getByTestId('anim-timeline')).toBeVisible();
    await page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true);
    const result = await page.evaluate(() => window.__allayTest!.reviewFrames([1.6, 0.1, 1, 0.1], 320));
    expect(result.error).toBeNull();
    const pixels = result.frames.map((x) => x.pngBase64);
    expect(pixels).toHaveLength(4);
    expect(pixels[1] === pixels[3]).toBe(true);
    expect(new Set(pixels).size).toBe(3);
    return pixels;
  };
  const openArchive = async (page: Page) => {
    await page.getByTestId('project-menu').click();
    await page.getByTestId('menu-project-archive').click();
  };
  try {
    const first = await launchApp(a, { ALLAY_E2E_PROJECT_PATH: original });
    let expected: string[];
    try {
      const { page } = first;
      await page.evaluate(() => window.__allayTest!.dispatch('openProject'));
      expected = await frames(page);
      await openArchive(page);
      await page.getByTestId('archive-review').click();
      await page.getByTestId('archive-rights').click();
      await page.getByTestId('archive-confirm').click();
      await expect(page.getByTestId('project-archive')).toHaveCount(0);
    } finally {
      await first.app.close();
    }
    writeFileSync(dest + '.allaypack', readFileSync(original + '.allaypack'));
    const next = await launchApp(b, { ALLAY_E2E_PROJECT_PATH: dest });
    try {
      const { page } = next;
      await openArchive(page);
      await page.getByTestId('archive-choose').click();
      await page.getByTestId('archive-confirm').click();
      await expect(page.getByTestId('project-archive')).toHaveCount(0);
      expect((await frames(page)).every((png, i) => png === expected[i])).toBe(true);
      await page.evaluate(() => window.__allayTest!.dispatch('saveProject'));
      await expect(page.getByTestId('project-dirty')).toHaveCount(0);
      expect(JSON.parse(readFileSync(dest, 'utf8')).animation).toMatchObject({
        workArea: animation.workArea, layers: [{ shots: { cuts: shots.cuts } }, { id: 'box' }, { params: { color: '#EA7F4A' } }],
      });
      expect(readFileSync(original, 'utf8')).toBe(source);
    } finally {
      await next.app.close();
    }
  } finally {
    removeUserDataDir(a);
    removeUserDataDir(b);
  }
});

test('T-ARC-PACK-10 文件菜单打包、取消替换、打开未保存副本，陌生脚本仍需确认', async () => {
  test.setTimeout(90_000);
  const dir = makeUserDataDir();
  const original = join(dir, 'story.allay');
  const text = JSON.stringify({
    formatVersion: 1, name: 'Story', template: { id: 'user.test.animation', version: '0.0.0' },
    animation: { ...newAnimationDoc('Story'), script: { code: 'onFrame(t => { log(t) })' } },
  });
  writeFileSync(original, text);
  const { app, page } = await launchApp(dir, { ALLAY_E2E_PROJECT_PATH: original });
  const control = (id: string) => page.getByTestId(id);
  const show = async () => {
    await control('project-menu').click();
    await control('menu-project-archive').click();
    await expect(control('project-archive')).toBeVisible();
  };
  try {
    await page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true);
    await control('project-menu').click();
    await control('project-open').click();
    await expect(control('script-notice')).toHaveAttribute('data-kind', 'waiting');
    await show();
    await control('archive-review').click();
    await expect(control('archive-confirm')).toBeDisabled();
    await control('archive-rights').click();
    await control('archive-confirm').click();
    await expect(control('project-archive')).toHaveCount(0);
    expect(existsSync(original + '.allaypack')).toBe(true);
    await expect(control('project-dirty')).toHaveCount(0);

    // 实际改一次脚本以外的字段，确认取消后还在本来的工程。
    const edit = await page.evaluate(async (text) => {
      const created = await window.__allayTest!.dispatch('animNew', { name: 'Working' });
      if (!created.ok) return created;
      return window.__allayTest!.dispatch('animSetText', { text });
    }, JSON.stringify(newAnimationDoc('Unfinished', 'Layer', { duration: 4 })));
    expect(edit.ok).toBe(true);
    await expect(control('project-dirty')).toBeVisible();
    const before = await page.evaluate(() => window.__allayTest!.project().revision);
    await show();
    await control('archive-choose').click();
    await control('archive-confirm').click();
    await control('confirm-cancel').click();
    expect(await page.evaluate(() => window.__allayTest!.project().revision)).toBe(before);
    await control('archive-confirm').click();
    await control('confirm-discard').click();
    await expect(control('project-archive')).toHaveCount(0);
    await expect(control('script-notice')).toHaveAttribute('data-kind', 'waiting');
    await expect(control('project-dirty')).toBeVisible();
    expect(readFileSync(original, 'utf8')).toBe(text);
    expect(existsSync(join(dir, 'trusted-scripts.json'))).toBe(false);
  } finally {
    await app.close();
    removeUserDataDir(dir);
  }
});
