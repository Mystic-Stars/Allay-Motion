// T-STR-E2E-1（docs/structures.md 11）：属性面板里的结构选择器。数据目录里预先放一个现拼的 .litematic（导入用的是主进程的文件对话框，
// 测试控制不了，所以直接按 UserStructureStore 的格式放好：文件按内容哈希命名、index.json 登记），然后在界面里选中、删除。
// 没有原版素材（探测指向空目录），所以原版分组显示说明。
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { gz, litematic } from '../unit/helpers/nbt-writer';
import { launchApp, makeUserDataDir, removeUserDataDir } from './helpers';

const TEMPLATE = { id: 'allay.builtin.structure-reveal', version: '1.0.0' };

test('T-STR-E2E-1 结构选择器：列出导入的结构、选中后预览照常、删除', async () => {
  const userData = makeUserDataDir();
  const bytes = gz(litematic({ name: 'Tiny tower', regions: [{ name: 'main', pos: [0, 0, 0], size: [1, 3, 1], palette: [{ Name: 'minecraft:air' }, { Name: 'minecraft:stone' }], values: [1, 1, 1] }] }));
  const hash = createHash('sha256').update(bytes).digest('hex');
  const id = `user:${hash.slice(0, 32)}`;
  const dir = join(userData, 'structures');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${hash.slice(0, 32)}.litematic`), bytes);
  writeFileSync(join(dir, 'index.json'), JSON.stringify([{ id, name: 'Tiny tower', format: 'litematic', size: [1, 3, 1], solid: 3, unknown: 2, importedAt: '2026-11-30T00:00:00.000Z' }]));
  const { app, page } = await launchApp(userData);
  try {
    expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), TEMPLATE)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__allayTest!.status().kind), { timeout: 30_000 }).toBe('ready');

    await page.getByTestId('param-structure').click();
    const picker = page.getByTestId('structure-picker');
    await expect(picker).toBeVisible();
    // 没有原版素材：原版分组位置是说明
    await expect(page.getByTestId('structure-needs-vanilla')).toBeVisible();
    // 导入的结构列在“我导入的”里，带尺寸
    const row = page.getByTestId(`structure-${id}`);
    await expect(row).toContainText('Tiny tower');
    await expect(row).toContainText('1 × 3 × 1');
    // 导入时有认不出的方块：写出有几个，不悄悄当成空气
    await expect(row.getByTestId('structure-unknown')).toContainText('2');
    await row.click();
    await expect(picker).toBeHidden();
    expect(await page.evaluate(() => window.__allayTest!.project().params.structure)).toBe(id);
    await expect.poll(() => page.evaluate(() => window.__allayTest!.status().kind), { timeout: 30_000 }).toBe('ready');
    await expect(page.getByTestId('param-structure')).toContainText('Tiny tower');

    // 删除：列表里没有了，文件也删了；参数还指着它时预览走模板的退路，照常
    await page.getByTestId('param-structure').click();
    await row.hover();
    // 行上有改名和删除两个按钮，名字里都带结构名
    await page.getByRole('button', { name: /(删除|Remove).*Tiny tower/ }).click();
    await expect(row).toHaveCount(0);
    expect(await page.evaluate(() => window.allay.structures.list().then((l) => l.user.length))).toBe(0);
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.__allayTest!.setParams({ structure: 'minecraft:empty' }));
    await expect.poll(() => page.evaluate(() => window.__allayTest!.status().kind), { timeout: 30_000 }).toBe('ready');
  } finally {
    await app.close();
    removeUserDataDir(userData);
  }
});
