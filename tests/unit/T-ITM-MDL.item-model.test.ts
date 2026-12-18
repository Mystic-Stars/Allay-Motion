// F4 物品模型（docs/03-assets.md 3.7.1）：物品定义的选择器取固定分支、着色取默认值、parent 链、退路。
// 夹具是现拼的 JSON（形状照 26.1.2 的物品定义），不是原版文件。
import { describe, expect, it } from 'vitest';
import { itemDefinitionPath, itemTint, pickItemModels, resolveItemModel, ResolvedItemModelSchema, type ReadJson } from '../../packages/assets/src/index';

const m = (model: string, tints?: unknown[]) => ({ type: 'minecraft:model', model, ...(tints ? { tints } : {}) });
const special = { type: 'minecraft:special', base: 'minecraft:item/x', model: { type: 'minecraft:trident' } };

const FILES: Record<string, unknown> = {
  'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated', display: { gui: { rotation: [0, 0, 0] } } },
  'assets/minecraft/models/item/potion.json': { parent: 'minecraft:item/generated', textures: { layer0: 'minecraft:item/potion_overlay', layer1: 'minecraft:item/potion' } },
  'assets/minecraft/items/potion.json': { model: m('minecraft:item/potion', [{ type: 'minecraft:potion', default: -13083194 }]) },
  'assets/minecraft/models/item/bow.json': { parent: 'item/generated', textures: { layer0: 'item/bow' } },
  'assets/minecraft/models/item/bow_pulling_0.json': { parent: 'item/bow', textures: { layer0: 'item/bow_pulling_0' } },
  'assets/minecraft/items/bow.json': { model: { type: 'minecraft:condition', property: 'minecraft:using_item', on_false: m('minecraft:item/bow'), on_true: m('minecraft:item/bow_pulling_0') } },
  // 三叉戟：物品栏里是平面，拿在手里是 special → model 视角借 gui 的
  'assets/minecraft/models/item/trident.json': { parent: 'item/generated', textures: { layer0: 'item/trident' } },
  'assets/minecraft/items/trident.json': { model: { type: 'minecraft:select', property: 'minecraft:display_context', cases: [{ when: ['gui', 'ground'], model: m('minecraft:item/trident') }], fallback: special } },
  'assets/minecraft/models/item/clock_00.json': { parent: 'item/generated', textures: { layer0: 'item/clock_00' } },
  'assets/minecraft/models/item/clock_33.json': { parent: 'item/generated', textures: { layer0: 'item/clock_33' } },
  'assets/minecraft/items/clock.json': {
    model: { type: 'minecraft:select', property: 'minecraft:context_dimension', cases: [{ when: 'minecraft:overworld', model: { type: 'minecraft:range_dispatch', property: 'minecraft:time', entries: [{ threshold: 0.5, model: m('minecraft:item/clock_33') }, { threshold: 0, model: m('minecraft:item/clock_00') }] } }], fallback: m('minecraft:item/clock_33') },
  },
  'assets/minecraft/items/chest.json': { model: special },
  // 带元素的物品（方块物品）：display.gui 沿 parent 链继承
  'assets/minecraft/models/block/block.json': { display: { gui: { rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] } } },
  'assets/minecraft/models/block/thing.json': { parent: 'block/block', textures: { all: 'block/thing' }, elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: { up: { texture: '#all', tintindex: 0 }, north: { texture: '#all' } } }] },
  'assets/minecraft/items/thing.json': { model: m('minecraft:block/thing', [{ type: 'minecraft:grass', temperature: 0.5, downfall: 1 }]) },
  // 没有物品定义（旧资源包）：退到 models/item/<id>.json
  'assets/oldpack/models/item/gem.json': { parent: 'minecraft:item/generated', textures: { layer0: 'oldpack:item/gem' } },
  // composite：两部分叠起来
  'assets/minecraft/items/combo.json': { model: { type: 'minecraft:composite', models: [m('minecraft:item/bow'), special, m('minecraft:item/trident')] } },
};
const read: ReadJson = async (path) => FILES[path] ?? null;

describe('T-ITM-MDL 物品模型', () => {
  it('T-ITM-MDL-1 物品定义只认直接子文件；着色取定义里的默认值（ARGB 整数、浮点数组、草色）', () => {
    expect(itemDefinitionPath('minecraft:diamond_sword')).toBe('assets/minecraft/items/diamond_sword.json');
    expect(itemDefinitionPath('bow')).toBe('assets/minecraft/items/bow.json');
    expect(itemDefinitionPath('minecraft:a/b')).toBeNull();
    expect(itemDefinitionPath('minecraft:../x')).toBeNull();
    expect(itemTint({ type: 'minecraft:dye', default: -6265536 })).toEqual([0xa0 / 255, 0x65 / 255, 0x40 / 255]);
    expect(itemTint({ type: 'minecraft:constant', value: [0.5, 0.25, 1] })).toEqual([0.5, 0.25, 1]);
    expect(itemTint({ type: 'minecraft:grass', temperature: 0.5, downfall: 1 })).not.toBeNull();
    expect(itemTint({ type: 'minecraft:firework' })).toBeNull();
  });

  it('T-ITM-MDL-2 选择器取不带物品数据的默认分支：condition 取 on_false、display_context 按视角、context_dimension 取主世界、range_dispatch 取阈值最小的；画不出来的分支跳过', () => {
    expect(pickItemModels((FILES['assets/minecraft/items/bow.json'] as { model: unknown }).model, 'model').map((x) => x.model)).toEqual(['minecraft:item/bow']);
    const trident = (FILES['assets/minecraft/items/trident.json'] as { model: unknown }).model;
    expect(pickItemModels(trident, 'gui').map((x) => x.model)).toEqual(['minecraft:item/trident']);
    // 拿在手里的 fallback 是 special：再试各个 case
    expect(pickItemModels(trident, 'model').map((x) => x.model)).toEqual(['minecraft:item/trident']);
    expect(pickItemModels((FILES['assets/minecraft/items/clock.json'] as { model: unknown }).model, 'model').map((x) => x.model)).toEqual(['minecraft:item/clock_00']);
    expect(pickItemModels(special, 'gui')).toEqual([]);
  });

  it('T-ITM-MDL-3 平面物品：parent 链到 builtin/generated，按 layer0、layer1 出层，层的着色按下标对应', async () => {
    const potion = await resolveItemModel('minecraft:potion', read);
    expect(potion?.model).toEqual([{ type: 'generated', layers: [{ texture: 'minecraft:item/potion_overlay', tint: [0x38 / 255, 0x5d / 255, 0xc6 / 255], tintKind: 'potion' }, { texture: 'minecraft:item/potion', tint: null }] }]);
    const bow = await resolveItemModel('minecraft:bow', read);
    expect(bow?.gui).toEqual([{ type: 'generated', layers: [{ texture: 'minecraft:item/bow', tint: null }] }]);
    expect(ResolvedItemModelSchema.safeParse(potion).success).toBe(true);
  });

  it('T-ITM-MDL-4 一种视角只有 special 时借另一种；整棵树只有 special 或读不到时为 null；旧资源包退到 models/item', async () => {
    const trident = await resolveItemModel('minecraft:trident', read);
    expect(trident?.model).toEqual(trident?.gui);
    expect(trident?.gui[0]).toEqual({ type: 'generated', layers: [{ texture: 'minecraft:item/trident', tint: null }] });
    expect(await resolveItemModel('minecraft:chest', read)).toBeNull();
    expect(await resolveItemModel('minecraft:nothing_here', read)).toBeNull();
    const gem = await resolveItemModel('oldpack:gem', read);
    expect(gem?.model).toEqual([{ type: 'generated', layers: [{ texture: 'oldpack:item/gem', tint: null }] }]);
  });

  it('T-ITM-MDL-5 带元素的模型按方块模型烘焙，着色按 tintindex，display.gui 沿 parent 链继承；composite 叠起来、跳过 special', async () => {
    const thing = await resolveItemModel('minecraft:thing', read);
    const part = thing?.gui[0];
    expect(part?.type).toBe('elements');
    if (part?.type !== 'elements') throw new Error('expected elements');
    expect(part.quads.map((q) => q.dir).sort()).toEqual(['north', 'up']);
    expect(part.quads.find((q) => q.dir === 'up')?.tint).not.toBeNull();
    expect(part.quads.find((q) => q.dir === 'north')?.tint).toBeNull();
    expect(part.gui).toEqual({ rotation: [30, 225, 0], translation: [0, 0, 0], scale: [0.625, 0.625, 0.625] });
    expect(ResolvedItemModelSchema.safeParse(thing).success).toBe(true);
    const combo = await resolveItemModel('minecraft:combo', read);
    expect(combo?.model.map((p) => (p.type === 'generated' ? p.layers[0]!.texture : 'elements'))).toEqual(['minecraft:item/bow', 'minecraft:item/trident']);
  });

  it('T-ITM-MDL-6 display.fixed、display.ground 沿 parent 链取（子模型盖过父模型），没写的不带；载荷照样过校验', async () => {
    const files: Record<string, unknown> = {
      'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated', display: { ground: { translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] }, fixed: { rotation: [0, 180, 0] } } },
      'assets/minecraft/models/item/fish.json': { parent: 'item/generated', textures: { layer0: 'item/fish' }, display: { fixed: { rotation: [0, 90, 0], scale: [2, 2, 2] } } },
      'assets/minecraft/items/fish.json': { model: m('minecraft:item/fish') },
      'assets/minecraft/models/block/plain.json': { textures: { all: 'block/plain' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#all' } } }] },
      'assets/minecraft/items/plain.json': { model: m('minecraft:block/plain') },
    };
    const r = (p: string) => Promise.resolve(files[p] ?? null);
    const fish = await resolveItemModel('minecraft:fish', r);
    expect(fish?.model[0]).toMatchObject({ fixed: { rotation: [0, 90, 0], translation: [0, 0, 0], scale: [2, 2, 2] }, ground: { rotation: [0, 0, 0], translation: [0, 2, 0], scale: [0.5, 0.5, 0.5] } });
    const plain = await resolveItemModel('minecraft:plain', r);
    expect(plain?.model[0]).not.toHaveProperty('fixed');
    expect(plain?.model[0]).not.toHaveProperty('ground');
    expect(ResolvedItemModelSchema.parse(fish)).toEqual(fish);
  });
});
