// T-STR-PICK-1（docs/structures.md 13.5）：结构选择器的分组、搜索；界面文案两种语言都有。
// 组件本身的交互（导入、删除、拖放）留给 S3 接进属性面板后的端到端测试 T-STR-E2E-1。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { groupStructures, KNOWN_STRUCTURE_GROUPS, vanillaEntry } from '../../packages/ui/src/editor/structureList';

const IDS = [
  'minecraft:village/plains/houses/plains_small_house_1',
  'minecraft:village/plains/houses/plains_small_house_10',
  'minecraft:village/plains/houses/plains_small_house_2',
  'minecraft:trial_chambers/chamber/chamber_1',
  'minecraft:empty',
  'minecraft:igloo/top',
];
const LABELS: Record<string, string> = { user: '我导入的', '': '其他', village: '村庄', trial_chambers: '试炼密室', igloo: '冰屋' };
const label = (k: string) => LABELS[k] ?? k;
const user = [{ id: 'user:' + 'a'.repeat(32), name: '我的城堡', size: [10, 5, 10] as const, solid: 321 }];

describe('T-STR-PICK-1 分组和搜索', () => {
  it('导入的在最前，原版按组、根目录下的归“其他”放最后，组内按子路径和自然序', () => {
    const groups = groupStructures(IDS, user, '', label);
    expect(groups.map((g) => g.key)).toEqual(['user', 'igloo', 'trial_chambers', 'village', '']);
    expect(groups[0]!.entries[0]).toMatchObject({ name: '我的城堡', size: [10, 5, 10], solid: 321 });
    expect(groups.find((g) => g.key === 'village')!.entries.map((e) => e.name)).toEqual(['plains_small_house_1', 'plains_small_house_2', 'plains_small_house_10']);
    expect(vanillaEntry('minecraft:village/plains/houses/plains_small_house_1')).toMatchObject({ group: 'village', sub: 'plains/houses', name: 'plains_small_house_1' });
    expect(vanillaEntry('minecraft:empty')).toMatchObject({ group: '', sub: '', name: 'empty' });
  });

  it('按 ID、文件名、子路径、组名搜索；空格分词、每个词都要命中', () => {
    const ids = (q: string) => groupStructures(IDS, user, q, label).flatMap((g) => g.entries.map((e) => e.id));
    expect(ids('试炼')).toEqual(['minecraft:trial_chambers/chamber/chamber_1']);
    expect(ids('house 10')).toEqual(['minecraft:village/plains/houses/plains_small_house_10']);
    expect(ids('PLAINS houses')).toHaveLength(3);
    expect(ids('城堡')).toEqual([user[0]!.id]);
    expect(ids('nothing-here')).toEqual([]);
  });

  it('界面文案两种语言都有，原版各组都有组名', () => {
    const load = (f: string) => JSON.parse(readFileSync(join(__dirname, '../../apps/desktop/src/renderer/i18n/locales', f), 'utf8')) as { editor: { structure: Record<string, unknown> & { groups: Record<string, string>; importError: Record<string, string> } } };
    const zh = load('zh-CN.json').editor.structure;
    const en = load('en.json').editor.structure;
    // i18next 的复数键（key_one / key_other 等）各语言按自己的复数规则写，比较时并回不带后缀的键
    const keys = (o: Record<string, unknown>, p = ''): string[] => [...new Set(Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' && v ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`.replace(/_(?:zero|one|two|few|many|other)$/, '')])))].sort();
    expect(keys(zh)).toEqual(keys(en));
    for (const g of KNOWN_STRUCTURE_GROUPS) {
      expect(zh.groups[g]).toBeTruthy();
      expect(en.groups[g]).toBeTruthy();
    }
    for (const e of ['unsupported', 'tooLarge', 'corrupt']) expect(zh.importError[e] && en.importError[e]).toBeTruthy();
    // 品牌规则（硬性规则 9）：文案里不写产品名和吉祥物名
    expect(JSON.stringify({ zh, en })).not.toMatch(/Allay|悦灵/);
  });
});
