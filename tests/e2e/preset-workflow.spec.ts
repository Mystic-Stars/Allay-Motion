// T-TPL-8 真实命令面板、IPC、保存与重启。只替换系统文件对话框，全部读写限于测试目录。
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { solidPng } from '../unit/helpers/resource-fixtures';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const ready = (page: Page) => page.waitForFunction(() => window.__allayTest?.previewUpToDate() === true, undefined, { timeout: 30_000 });

for (const kind of ['animation', 'cover'] as const) {
  test(`T-TPL-8 从已存的 ${kind} 经 Ctrl+K 选择预设，取消或保存新工程都不会覆盖原文件`, async () => {
    const dir = makeUserDataDir();
    const original = join(dir, 'original.allay');
    const next = join(dir, 'next.allay');
    const { app, page } = await launchApp(dir);
    try {
      await app.evaluate(({ dialog }, files) => {
        dialog.showSaveDialog = (() => Promise.resolve({ canceled: false, filePath: files.shift()! })) as typeof dialog.showSaveDialog;
      }, [original, next]);
      await ready(page);
      const preset = await page.evaluate(() => window.allay.presets.save({ template: { id: 'allay.builtin.block-wipe', version: '1.0.0' }, name: 'Episode 87', params: { cols: 17 } }));
      if (kind === 'animation') {
        const result = await page.evaluate(() => window.__allayTest!.dispatch('animNew', { name: 'Episode' }));
        expect(result.ok).toBe(true);
      } else {
        await page.getByTestId('project-menu').click();
        await page.getByTestId('menu-cover-new').click();
        await page.getByTestId('cover-new-start').getByText(/空白|Blank/).click();
        await page.getByTestId('cover-new-create').click();
      }
      await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', kind);
      await page.keyboard.press('Control+KeyS');
      await expect(page.getByTestId('project-name')).toHaveText('original');
      const before = readFileSync(original, 'utf8');
      expect(JSON.parse(before).animation).toBeDefined();
      const choose = async () => {
        await page.keyboard.press('Control+KeyK');
        await page.getByTestId('command-palette').locator('input').fill('Episode 87');
        await page.getByTestId(`preset-command-${preset.id}`).click();
        await expect(page.getByTestId('pick-new-project')).toBeVisible();
      };
      await choose();
      await page.getByTestId('confirm-cancel').click();
      await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', kind);
      await expect(page.getByTestId('project-name')).toHaveText('original');
      await choose();
      await page.getByTestId('pick-new-project').click();
      await expect(page.getByTestId('project-kind')).toHaveAttribute('data-kind', 'template');
      await page.keyboard.press('Control+KeyS');
      await expect(page.getByTestId('project-name')).toHaveText('next');
      expect(readFileSync(original, 'utf8')).toEqual(before);
      expect(JSON.parse(readFileSync(next, 'utf8'))).toMatchObject({ template: preset.template, params: { cols: 17 } });
    } finally {
      await app.close();
      removeUserDataDir(dir);
    }
  });
}

test('T-TPL-8 角标预设重启后仍能从副本读到本地 Logo', async () => {
  const dir = makeUserDataDir();
  const file = join(dir, 'logo-source.png');
  const png = solidPng('#00ea9d');
  writeFileSync(file, png);
  let launched = await launchApp(dir);
  try {
    await ready(launched.page);
    await launched.app.evaluate(({ dialog }, src) => {
      dialog.showOpenDialog = (() => Promise.resolve({ canceled: false, filePaths: [src] })) as typeof dialog.showOpenDialog;
    }, file);
    const saved = await launched.page.evaluate(async () => {
      const picked = await window.allay.files.pickImage();
      if (!picked) throw new Error('missing fixture');
      const ok = await window.__allayTest!.selectTemplate('allay.builtin.corner-badge', '1.0.0', { image: `file:${picked.ref}` });
      if (!ok) throw new Error('missing template');
      return window.__allayTest!.savePreset('My logo');
    });
    expect(saved).not.toBeNull();
    await launched.app.close();
    rmSync(file);
    launched = await launchApp(dir);
    await ready(launched.page);
    expect(await launched.page.evaluate((id) => window.__allayTest!.applyPreset(id), saved!.id)).toBe(true);
    await ready(launched.page);
    const bytes = await launched.page.evaluate(async () => {
      const image = window.__allayTest!.project().params.image;
      if (typeof image !== 'string' || !image.startsWith('file:')) throw new Error('missing image');
      return Array.from((await window.allay.files.read(image.slice(5))) ?? []);
    });
    expect(bytes).toEqual(Array.from(png));
  } finally {
    await launched.app.close();
    removeUserDataDir(dir);
  }
});
