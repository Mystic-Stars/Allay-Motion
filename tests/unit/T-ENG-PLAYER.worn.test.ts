// 背包里的人穿着盔甲栏里的东西（player-worn.ts）：盔甲物品 → 盔甲层，雕刻过的南瓜按游戏“头上的物品”画法戴在头上。
// 期望值按游戏 26.1.2 本机核对的规则另写（物品名、头上方块的位移和缩放）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ARMOR_START, emptyInventory, wornOf } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';
import { createPlayerModel } from '../../packages/engine/src/player-model';
import { attachHeadBlock, wornToArmor } from '../../packages/engine/src/player-worn';
import { EngineResources } from '../../packages/engine/src/resources';
import type { SetupContext } from '../../packages/template-sdk/src/index';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

describe('盔甲栏里的物品', () => {
  it('盔甲物品换成材质：金的叫 golden_，海龟壳头盔叫 turtle_helmet；放错槽的不穿', () => {
    expect(wornToArmor({ head: 'minecraft:golden_helmet', chest: 'minecraft:netherite_chestplate', legs: 'minecraft:chainmail_leggings', feet: 'minecraft:leather_boots' })).toEqual({
      armor: { head: 'gold', chest: 'netherite', legs: 'chainmail', feet: 'leather' },
      headBlock: null,
      headSkull: null,
    });
    expect(wornToArmor({ head: 'minecraft:turtle_helmet', chest: 'minecraft:iron_boots' })).toEqual({ armor: { head: 'turtle_scute' }, headBlock: null, headSkull: null });
    expect(wornToArmor({ head: 'minecraft:copper_helmet', feet: 'minecraft:stone' })).toEqual({ armor: { head: 'copper' }, headBlock: null, headSkull: null });
    // 鞘翅在胸部槽（放别的槽不穿）
    expect(wornToArmor({ chest: 'minecraft:elytra', legs: 'minecraft:elytra' })).toEqual({ armor: { chest: 'elytra' }, headBlock: null, headSkull: null });
  });
  it('雕刻过的南瓜戴在头上（按方块画），别的槽放南瓜不算', () => {
    expect(wornToArmor({ head: 'minecraft:carved_pumpkin' })).toEqual({ armor: {}, headBlock: 'minecraft:carved_pumpkin', headSkull: null });
    expect(wornToArmor({ chest: 'minecraft:carved_pumpkin' })).toEqual({ armor: {}, headBlock: null, headSkull: null });
  });
  it('编辑器的盔甲栏按游戏的顺序（脚、腿、胸、头）取出来', () => {
    const slots = [...emptyInventory().slots];
    slots[ARMOR_START] = { id: 'minecraft:diamond_boots', count: 1 };
    slots[ARMOR_START + 3] = { id: 'minecraft:carved_pumpkin', count: 1 };
    expect(wornOf(slots)).toEqual({ head: 'minecraft:carved_pumpkin', chest: null, legs: null, feet: 'minecraft:diamond_boots' });
  });
});

describe('头上戴的方块', () => {
  it('边长 10 像素（0.625 格）的方块，中心在头的中心（头枢轴往上 4 像素），正面朝着人脸', async () => {
    const res = new EngineResources(async (kind) => (kind === 'texture' ? { kind: 'rgba', width: 16, height: 16, data: new Uint8Array(16 * 16 * 4).fill(255) } : null), () => undefined);
    const model = createPlayerModel(new THREE.DataTexture(new Uint8Array(64 * 64 * 4), 64, 64));
    const remove = await attachHeadBlock(res, model.parts.head, 'minecraft:carved_pumpkin', () => undefined);
    const mesh = model.parts.head.children.find((c) => c.name === 'worn:head')!;
    mesh.updateMatrix();
    const box = new THREE.Box3().setFromBufferAttribute((mesh as InstanceType<typeof THREE.Mesh>).geometry.getAttribute('position') as InstanceType<typeof THREE.BufferAttribute>).applyMatrix4(mesh.matrix);
    expect(box.min.toArray().map((v) => +v.toFixed(4))).toEqual([-5, -9, -5]);
    expect(box.max.toArray().map((v) => +v.toFixed(4))).toEqual([5, 1, 5]);
    // 方块的北面（−z）在头部件的坐标里还是 −z：玩家模型空间里脸朝 −z（y 朝下）
    const north = new THREE.Vector3(0, 0, -1).applyMatrix3(new THREE.Matrix3().setFromMatrix4(mesh.matrix)).normalize();
    expect(north.toArray().map((v) => +v.toFixed(4))).toEqual([0, 0, -1]);
    remove();
    expect(model.parts.head.children.find((c) => c.name === 'worn:head')).toBeUndefined();
  });
});
