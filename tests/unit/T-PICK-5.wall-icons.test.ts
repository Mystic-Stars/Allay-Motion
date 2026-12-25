// 方块选择器的缩略图：自己画不出面的方块借哪个物品的图标（docs/03-assets.md 3.7.2）。素材全部现拼
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, blockItemId, PLACEHOLDER_TEXTURE, resolveItemModel, type ReadJson } from '../../packages/assets/src/index';
import { EngineResources } from '../../packages/engine/src/resources';
import { buildThumbScene } from '../../packages/engine/src/thumbnail';

const special = (model: object) => ({ model: { type: 'minecraft:special', base: 'minecraft:item/template', model } });
const flat = (name: string) => ({ model: { type: 'minecraft:model', model: `minecraft:item/${name}` } });
const empty = { variants: { '': { model: 'minecraft:block/empty' } } };
const FILES: Record<string, unknown> = {
  'assets/minecraft/models/item/generated.json': { parent: 'builtin/generated' },
  'assets/minecraft/models/item/template.json': { display: { gui: { rotation: [30, 45, 0], translation: [0, 0, 0], scale: [1, 1, 1] } } },
  'assets/minecraft/models/block/empty.json': { textures: { particle: 'minecraft:block/plain' } },
  'assets/minecraft/items/player_head.json': special({ type: 'minecraft:player_head' }),
  'assets/minecraft/items/zombie_head.json': special({ type: 'minecraft:head', kind: 'zombie' }),
  'assets/minecraft/items/skeleton_skull.json': special({ type: 'minecraft:head', kind: 'skeleton' }),
  'assets/minecraft/items/wither_skeleton_skull.json': special({ type: 'minecraft:head', kind: 'wither_skeleton' }),
  'assets/minecraft/items/red_banner.json': special({ type: 'minecraft:banner', color: 'red' }),
  'assets/minecraft/blockstates/redstone_wire.json': { multipart: [{ when: { north: 'side' }, apply: { model: 'minecraft:block/empty' } }] },
  // 面上的贴图变量省了 #
  'assets/minecraft/blockstates/heavy_core.json': { variants: { '': { model: 'minecraft:block/heavy_core' } } },
  'assets/minecraft/models/block/heavy_core.json': { textures: { all: 'block/plain' }, elements: [{ from: [4, 0, 4], to: [12, 8, 12], faces: { up: { texture: 'all' }, north: { texture: '#all' } } }] },
};
for (const name of ['oak_sign', 'oak_hanging_sign', 'redstone']) {
  FILES[`assets/minecraft/items/${name}.json`] = flat(name);
  FILES[`assets/minecraft/models/item/${name}.json`] = { parent: 'minecraft:item/generated', textures: { layer0: `minecraft:item/${name}` } };
}
const WALL = ['player_wall_head', 'zombie_wall_head', 'skeleton_wall_skull', 'wither_skeleton_wall_skull', 'red_wall_banner', 'oak_wall_sign', 'oak_wall_hanging_sign'];
for (const name of WALL) FILES[`assets/minecraft/blockstates/${name}.json`] = empty;
const read: ReadJson = async (path) => FILES[path] ?? null;

const resources = () => new EngineResources(async (kind, id) => {
  if (kind === 'texture') return { kind: 'rgba', width: 64, height: 64, data: new Uint8Array(64 * 64 * 4).fill(255) };
  if (kind === 'item-model') {
    const data = await resolveItemModel(id, read);
    return data ? { kind: 'item-model', data } : null;
  }
  if (kind === 'block-model') {
    const [data] = (await bakeBlockStates([id], read)).blocks;
    return data ? { kind: 'block-model', data } : null;
  }
  return null;
}, () => undefined);

describe('T-PICK-5 画不出面的方块借物品图标', () => {
  it('挂在墙上的对应立着的，红石线对应红石粉，墙和别的不动', () => {
    const pairs = { wall_torch: 'torch', soul_wall_torch: 'soul_torch', oak_wall_sign: 'oak_sign', oak_wall_hanging_sign: 'oak_hanging_sign', red_wall_banner: 'red_banner', player_wall_head: 'player_head', wither_skeleton_wall_skull: 'wither_skeleton_skull', dead_tube_coral_wall_fan: 'dead_tube_coral_fan', redstone_wire: 'redstone', stone_brick_wall: 'stone_brick_wall', oak_sign: 'oak_sign' };
    for (const [block, item] of Object.entries(pairs)) expect(blockItemId(`minecraft:${block}`)).toBe(`minecraft:${item}`);
  });

  it.each([...WALL, 'redstone_wire'])('%s 不是缺失贴图', async (name) => {
    const warnings: string[] = [];
    const { scene } = await buildThumbScene(resources(), 'block', `minecraft:${name}`, (m) => warnings.push(m));
    expect(warnings).toEqual([]);
    let meshes = 0;
    scene.traverse((o) => void ('isMesh' in o && meshes++));
    expect(meshes).toBeGreaterThan(0);
  });

  it('没有对应物品的照旧是占位，并说明', async () => {
    const warnings: string[] = [];
    await buildThumbScene(resources(), 'block', 'minecraft:creeper_wall_head', (m) => warnings.push(m));
    expect(warnings.join()).toContain('placeholder');
  });

  it('面上的贴图变量省了 # 也认得', async () => {
    const [core] = (await bakeBlockStates(['minecraft:heavy_core'], read)).blocks;
    const textures = core!.parts[0]!.choices[0]!.quads.map((q) => q.texture);
    expect(textures).toEqual(['minecraft:block/plain', 'minecraft:block/plain']);
    expect(textures).not.toContain(PLACEHOLDER_TEXTURE);
  });
});
