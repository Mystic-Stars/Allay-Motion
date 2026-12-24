// T-STR-E2E-1（docs/structures.md 11）：属性面板里的结构选择器。数据目录里预先放一个现拼的 .litematic（导入用的是主进程的文件对话框，
// 测试控制不了，所以直接按 UserStructureStore 的格式放好：文件按内容哈希命名、index.json 登记），然后在界面里选中、删除。
// 没有原版素材（探测指向空目录），所以原版分组显示说明。
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { gz, litematic } from '../unit/helpers/nbt-writer';
import { chunkNbt, COMPRESS, levelDat, regionsOf } from '../unit/helpers/world-fixtures';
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

test('T-STR-E2E-2 从存档导入：俯视图上框、坐标跟着变、看方块清单、存成结构并用上', async () => {
  const userData = makeUserDataDir();
  // 出生点附近 24 × 10 的一片石头，上面立一排没有模型的模组方块；另一个区块是坏的
  const blocks: Record<string, string> = {};
  for (let x = 0; x < 24; x++) for (let z = 0; z < 10; z++) blocks[`${x},64,${z}`] = 'minecraft:stone';
  for (let x = 2; x < 9; x++) blocks[`${x},65,4`] = 'testmod:hull[facing=east]';
  const world = join(userData, 'worlds', 'server', 'world');
  mkdirSync(join(world, 'dimensions', 'testmod', 'yard', 'region'), { recursive: true });
  mkdirSync(join(world, 'region'));
  writeFileSync(join(world, 'level.dat'), levelDat('Station', [12, 5]));
  const chunk = (x: number) => ({ x, z: 0, type: 2, data: COMPRESS[2]!(chunkNbt(x, 0, blocks)) });
  for (const [name, data] of Object.entries(regionsOf([chunk(0), chunk(1), { x: 2, z: 0, type: 2, data: new Uint8Array(9) }]))) writeFileSync(join(world, 'region', name), data);
  for (const [name, data] of Object.entries(regionsOf([chunk(0)]))) writeFileSync(join(world, 'dimensions', 'testmod', 'yard', 'region', name), data);
  const { app, page } = await launchApp(userData);
  try {
    await app.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as unknown as typeof dialog.showOpenDialog;
    }, join(userData, 'worlds'));
    expect(await page.evaluate((r) => window.__allayTest!.selectTemplate(r.id, r.version), TEMPLATE)).toBe(true);
    await expect.poll(() => page.evaluate(() => window.__allayTest!.status().kind), { timeout: 30_000 }).toBe('ready');
    await page.getByTestId('param-structure').click();
    await page.getByTestId('structure-import-world').click();
    await expect(page.getByTestId('structure-picker')).toBeHidden();
    await page.getByTestId('world-open-folder').click();
    await expect(page.getByTestId('world-save')).toContainText('Station');

    // 出生点在正中：从左上往右下拖，框住整片石头
    const map = page.getByTestId('world-map');
    await expect.poll(async () => Number(await map.getAttribute('data-tiles'))).toBeGreaterThan(0);
    await expect(map).toHaveAttribute('data-loading', 'false');
    const rect = (await map.boundingBox())!;
    const at = (x: number, z: number) => [rect.x + rect.width / 2 + (x + 0.5 - 12), rect.y + rect.height / 2 + (z + 0.5 - 5)] as const;
    await page.mouse.move(...at(0, 0));
    await page.mouse.down();
    await page.mouse.move(...at(10, 5));
    await page.mouse.move(...at(39, 9));
    await page.mouse.up();
    const value = (f: string) => page.getByTestId(`world-${f}`).inputValue().then(Number);
    for (const [f, want] of [['x1', 0], ['x2', 39], ['z1', 0], ['z2', 9]] as const) expect(Math.abs((await value(f)) - want), f).toBeLessThanOrEqual(1);

    // 填得太大：写出超了多少，不能继续
    await page.getByTestId('world-x2').fill('2000');
    await expect(page.getByTestId('world-over')).toContainText('1024');
    await expect(page.getByTestId('world-inspect')).toBeDisabled();
    for (const [f, v] of [['x1', '0'], ['x2', '39'], ['y1', '64'], ['y2', '65'], ['z1', '0'], ['z2', '9']] as const) await page.getByTestId(`world-${f}`).fill(v);
    await page.getByTestId('world-inspect').click();
    await expect(page.getByTestId('world-total')).toContainText('247');
    await expect(page.getByTestId('world-unsupported')).toContainText('hull');
    await expect(page.getByTestId('world-unsupported')).toContainText('7');
    await expect(page.getByTestId('world-bad')).toContainText('2, 0');
    await page.getByTestId('world-name').fill('Platform');
    await page.getByTestId('world-run').click();
    await expect(page.getByTestId('world-import')).toBeHidden();
    const [made] = await page.evaluate(() => window.allay.structures.list().then((l) => l.user));
    expect(made).toMatchObject({ name: 'Platform', size: [40, 2, 10], solid: 247 });
    await expect.poll(() => page.evaluate(() => window.__allayTest!.project().params.structure)).toBe(made!.id);
    await expect(page.getByTestId('param-structure')).toContainText('Platform');
    expect(await page.evaluate(() => window.__allayTest!.missingKeys())).toEqual([]);
  } finally {
    await app.close();
    removeUserDataDir(userData);
  }
});
