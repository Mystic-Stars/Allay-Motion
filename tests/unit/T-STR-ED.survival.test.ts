// 第一人称的生存背包和生存模式（用户 2026-12-08“有物品欄，背包，創造背包欄”）：布局、点击和 Shift 点、盔甲格、副手、2 × 2 合成、
// 关上时放回背包、生存模式放方块会用掉、选取方块不凭空给、不能飞。
// 依据游戏 26.1.2 代码（本机核对），期望值在测试里按规则另写。方块 ID 和配方是测试里写的。
import { describe, expect, it } from 'vitest';
import { clickSlot, closeScreen, craftOutput, quickMove, swapWith, type ScreenState } from '../../apps/desktop/src/renderer/features/structure-editor/container';
import type { Recipe } from '../../apps/desktop/src/shared/recipes';
import { consumeHeld, CRAFT_START, emptyInventory, fromSavedInventory, OFFHAND, pickBlock, toSavedInventory, type Stack } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';
import { recipeButton, survivalSlotAt, survivalSlots } from '../../apps/desktop/src/renderer/features/structure-editor/SurvivalInventory';
import { newPlayer, tickPlayer, type TickInput } from '../../apps/desktop/src/renderer/features/structure-editor/firstperson';

const st = (id: string, count = 1): Stack => ({ id, count });
const state = (put: Record<number, Stack> = {}, carried: Stack | null = null): ScreenState => {
  const inv = emptyInventory();
  for (const [i, s] of Object.entries(put)) inv.slots[Number(i)] = s;
  return { inv, carried };
};
// 测试用的配方（主进程给的格式，匹配用共享的 matchCrafting）：2 个木板竖着 → 4 根木棍（有序）；任意一个原木 → 4 块木板（无序）；左上斜着两块 → 测翻转
const RECIPES: Recipe[] = [
  { id: 'test:stick', type: 'crafting_shaped', pattern: ['#', '#'], key: { '#': ['test:planks'] }, result: st('test:stick', 4) },
  { id: 'test:planks', type: 'crafting_shapeless', inputs: [['test:log', 'test:log2']], result: st('test:planks', 4) },
  { id: 'test:diag', type: 'crafting_shaped', pattern: ['a ', ' b'], key: { a: ['test:a'], b: ['test:b'] }, result: st('test:diag', 1) },
];
const grid = (...ids: (string | null)[]): Record<number, Stack> => Object.fromEntries(ids.flatMap((id, i) => (id ? [[CRAFT_START + i, st(id)]] : [])));

describe('布局', () => {
  it('结果 (154, 28)、合成格 (98 + 18c, 18 + 18r)、盔甲 (8, 8 + 18i) 头到脚、背包 y = 84 起、快捷栏 y = 142、副手 (77, 62)', () => {
    const all = survivalSlots();
    expect(all).toHaveLength(1 + 4 + 4 + 27 + 9 + 1);
    expect(all[0]).toEqual({ addr: 'result', x: 154, y: 28 });
    expect(all[4]).toEqual({ addr: CRAFT_START + 3, x: 116, y: 36 });
    expect(all[5]).toEqual({ addr: 39, x: 8, y: 8 });
    expect(all[8]).toEqual({ addr: 36, x: 8, y: 62 });
    expect(all[9]).toEqual({ addr: 9, x: 8, y: 84 });
    expect(all.find((s) => s.addr === 0)).toEqual({ addr: 0, x: 8, y: 142 });
    expect(all.at(-1)).toEqual({ addr: OFFHAND, x: 77, y: 62 });
    expect(survivalSlotAt(7, 141)).toMatchObject({ addr: 0 });
    expect(survivalSlotAt(25, 141)).toMatchObject({ addr: 1 });
    // 配方书按钮：界面左边 + 104，屏幕高的一半 − 22
    expect(recipeButton(100, 271)).toEqual({ x: 204, y: 113, w: 20, h: 18 });
  });
});

describe('点击', () => {
  it('盔甲格只收对应部位的、只放一个；南瓜能戴在头上', () => {
    const s = state({}, st('test:stone', 5));
    expect(clickSlot(s, 39, 0, [])).toBe(s);
    const hat = clickSlot(state({}, st('minecraft:carved_pumpkin', 3)), 39, 0, []);
    expect(hat.inv.slots[39]).toEqual(st('minecraft:carved_pumpkin', 1));
    expect(hat.carried).toEqual(st('minecraft:carved_pumpkin', 2));
    expect(clickSlot(state({}, st('minecraft:carved_pumpkin')), 38, 0, []).inv.slots[38]).toBeNull();
  });
  it('普通格：左键拿整叠、右键拿一半；同种放进去；不同就交换', () => {
    expect(clickSlot(state({ 12: st('test:a', 7) }), 12, 1, []).carried).toEqual(st('test:a', 4));
    const put = clickSlot(state({ 12: st('test:a', 60) }, st('test:a', 10)), 12, 0, []);
    expect(put.inv.slots[12]).toEqual(st('test:a', 64));
    expect(put.carried).toEqual(st('test:a', 6));
    const sw = clickSlot(state({ 12: st('test:a', 2) }, st('test:b', 3)), 12, 0, []);
    expect(sw.inv.slots[12]).toEqual(st('test:b', 3));
    expect(sw.carried).toEqual(st('test:a', 2));
  });
  it('Shift 点：背包 → 快捷栏，快捷栏 → 背包，南瓜穿到头上，盔甲格和合成格 → 背包', () => {
    expect(quickMove(state({ 20: st('test:a', 5) }), 20, []).inv.slots[0]).toEqual(st('test:a', 5));
    expect(quickMove(state({ 3: st('test:a', 5) }), 3, []).inv.slots[9]).toEqual(st('test:a', 5));
    expect(quickMove(state({ 20: st('minecraft:carved_pumpkin') }), 20, []).inv.slots[39]).toEqual(st('minecraft:carved_pumpkin'));
    expect(quickMove(state({ 39: st('minecraft:carved_pumpkin') }), 39, []).inv.slots[9]).toEqual(st('minecraft:carved_pumpkin'));
    expect(quickMove(state(grid('test:a')), CRAFT_START, []).inv.slots[9]).toEqual(st('test:a'));
  });
  it('数字键和快捷栏交换，F 和副手交换', () => {
    const w = swapWith(state({ 20: st('test:z') }), 20, 2, []);
    expect(w.inv.slots[2]).toEqual(st('test:z'));
    expect(swapWith(state({ 20: st('test:z') }), 20, OFFHAND, []).inv.slots[OFFHAND]).toEqual(st('test:z'));
    // 盔甲格收不了的不换
    const s = state({ 0: st('test:stone') });
    expect(swapWith(s, 39, 0, [])).toBe(s);
  });
});

describe('2 × 2 合成', () => {
  it('有序配方按非空范围比（放在哪一列都行），也认左右翻转；无序配方任意位置', () => {
    expect(craftOutput(state(grid('test:planks', null, 'test:planks')).inv, RECIPES)).toEqual(st('test:stick', 4));
    expect(craftOutput(state(grid(null, 'test:planks', null, 'test:planks')).inv, RECIPES)).toEqual(st('test:stick', 4));
    expect(craftOutput(state(grid('test:planks', 'test:planks')).inv, RECIPES)).toBeNull();
    expect(craftOutput(state(grid('test:a', null, null, 'test:b')).inv, RECIPES)).toEqual(st('test:diag'));
    expect(craftOutput(state(grid(null, 'test:a', 'test:b', null)).inv, RECIPES)).toEqual(st('test:diag'));
    expect(craftOutput(state(grid(null, null, 'test:log2')).inv, RECIPES)).toEqual(st('test:planks', 4));
    expect(craftOutput(state(grid('test:log', 'test:log')).inv, RECIPES)).toBeNull();
  });
  it('拿结果：每个合成格少一个；右键拿一半；手上同种放得下才拿；结果格不能放东西', () => {
    const s = state({ [CRAFT_START]: st('test:log', 3) });
    const a = clickSlot(s, 'result', 0, RECIPES);
    expect(a.carried).toEqual(st('test:planks', 4));
    expect(a.inv.slots[CRAFT_START]).toEqual(st('test:log', 2));
    expect(clickSlot(s, 'result', 1, RECIPES).carried).toEqual(st('test:planks', 2));
    expect(clickSlot({ ...s, carried: st('test:planks', 60) }, 'result', 0, RECIPES).carried).toEqual(st('test:planks', 64));
    const full = { ...s, carried: st('test:planks', 61) };
    expect(clickSlot(full, 'result', 0, RECIPES)).toBe(full);
    const other = { ...s, carried: st('test:x') };
    expect(clickSlot(other, 'result', 0, RECIPES)).toBe(other);
  });
  it('Shift 点结果：一直合成到原料用完，从快捷栏最右边往左放', () => {
    const r = quickMove(state({ [CRAFT_START]: st('test:log', 3) }), 'result', RECIPES);
    expect(r.inv.slots[CRAFT_START]).toBeNull();
    expect(r.inv.slots[8]).toEqual(st('test:planks', 12));
  });
});

describe('关上界面、生存模式', () => {
  it('关上时合成格里的和手上的放回背包（先补选中格的同种，再找空格）', () => {
    const s = state({ 0: st('test:a', 60), [CRAFT_START + 1]: st('test:b', 2) }, st('test:a', 10));
    const r = closeScreen(s);
    expect(r.carried).toBeNull();
    expect(r.inv.slots[CRAFT_START + 1]).toBeNull();
    expect(r.inv.slots[0]).toEqual(st('test:a', 64));
    expect(r.inv.slots[1]).toEqual(st('test:b', 2));
    expect(r.inv.slots[2]).toEqual(st('test:a', 6));
  });
  it('生存模式放一个方块手里少一个，用完就空；创造模式不少', () => {
    const inv = state({ 0: st('test:a', 2) }).inv;
    expect(consumeHeld(inv, 'survival').slots[0]).toEqual(st('test:a', 1));
    expect(consumeHeld(consumeHeld(inv, 'survival'), 'survival').slots[0]).toBeNull();
    expect(consumeHeld(inv, 'creative')).toBe(inv);
  });
  it('生存模式中键选取：背包里有才换过来，没有就不动', () => {
    const inv = state({ 20: st('test:a', 5) }).inv;
    expect(pickBlock(inv, 'test:a', 'survival').slots[0]).toEqual(st('test:a', 5));
    expect(pickBlock(inv, 'test:b', 'survival')).toBe(inv);
    expect(pickBlock(inv, 'test:b', 'creative').slots[0]).toEqual(st('test:b'));
  });
  it('生存模式不能飞：双击空格不起飞，正在飞的落下来', () => {
    const idle: TickInput = { forward: false, back: false, left: false, right: false, jump: false, sneak: false, sprint: false };
    const jump = { ...idle, jump: true };
    const solid = () => false;
    let p = newPlayer([0, 10, 0]);
    for (const inp of [jump, idle, jump]) p = tickPlayer(p, inp, solid, { edgeSneak: true, mayFly: false });
    expect(p.flying).toBe(false);
    const flying = tickPlayer(newPlayer([0, 10, 0], 0, 0, { flying: true }), idle, solid, { edgeSneak: true, mayFly: false });
    expect(flying.flying).toBe(false);
  });
});

describe('随结构保存（格式：hotbar 9、main 27、armor 4 脚到头、offhand、selected、mode）', () => {
  it('存了再读回来一样；合成格不存', () => {
    const inv = state({ 0: st('test:a', 3), 8: st('test:b'), 9: st('test:c', 64), 35: st('test:d'), 39: st('minecraft:carved_pumpkin'), [OFFHAND]: st('test:e', 2), [CRAFT_START]: st('test:f') }).inv;
    inv.selected = 4;
    const saved = toSavedInventory(inv, 'survival');
    expect(saved.hotbar).toHaveLength(9);
    expect(saved.main).toHaveLength(27);
    expect(saved.main[0]).toEqual(st('test:c', 64));
    expect(saved.armor).toEqual([null, null, null, st('minecraft:carved_pumpkin')]);
    expect(saved.offhand).toEqual(st('test:e', 2));
    expect(saved).toMatchObject({ selected: 4, mode: 'survival' });
    const back = fromSavedInventory(JSON.parse(JSON.stringify(saved)) as typeof saved);
    expect(back.mode).toBe('survival');
    expect(back.inv.selected).toBe(4);
    expect(back.inv.slots.slice(0, 41)).toEqual(inv.slots.slice(0, 41));
    expect(back.inv.slots[CRAFT_START]).toBeNull();
    expect(back.skin).toEqual({ source: 'default', model: 'wide' });
  });
  it('皮肤跟着存：用户皮肤存了读回来一样；旧存档没有皮肤时是粗手臂的默认皮肤', () => {
    const skin = { source: 'user', id: 'b'.repeat(64), model: 'slim' } as const;
    const saved = toSavedInventory(emptyInventory(), 'creative', skin);
    expect(saved.skin).toEqual(skin);
    expect(fromSavedInventory(saved).skin).toEqual(skin);
    const { skin: _gone, ...old } = saved;
    expect(fromSavedInventory(old).skin).toEqual({ source: 'default', model: 'wide' });
  });
  it('读回来的不合规的收拾掉：数量夹到 1–最大堆叠、盔甲格放不了的丢掉、坏 ID 丢掉、选中格夹到 0–8、缺的当空格', () => {
    const r = fromSavedInventory({ hotbar: [st('test:a', 500), st('test:b', 0), { id: 'bad id', count: 1 }], main: [], armor: [st('test:stone'), null, null, st('minecraft:creeper_head', 5)], offhand: null, selected: 12, mode: 'creative' });
    expect(r.inv.slots[0]).toEqual(st('test:a', 64));
    expect(r.inv.slots[1]).toEqual(st('test:b', 1));
    expect(r.inv.slots[2]).toBeNull();
    expect(r.inv.slots[36]).toBeNull();
    expect(r.inv.slots[39]).toEqual(st('minecraft:creeper_head', 1));
    expect(r.inv.selected).toBe(8);
  });
});
