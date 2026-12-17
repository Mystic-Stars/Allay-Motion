// 结构里营火、宝库上摆的物品（游戏的 CampfireRenderer、VaultRenderer）：每格的位置和朝向、物品模型 display 的变换、
// 物品的 Three 对象摊成方块面（贴图、叠层颜色、四边形的朝向）
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { itemPlacements, objectQuads, spawnerBlockPlacements } from '../../packages/engine/src/block-entity-items';
import { spawnerMob } from '../../packages/engine/src/block-entities';
import { bakedBlockQuads, transformQuads } from '../../packages/engine/src/block-object';
import { buildItemGeometry } from '../../packages/engine/src/items';
import type { TextureInfo } from '../../packages/engine/src/resources';

// three 只装在 engine 包里：和引擎用同一份（同 T-STR 网格的测试）
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Matrix4 = InstanceType<typeof THREE.Matrix4>;
type Texture = InstanceType<typeof THREE.Texture>;

const at = (m: Matrix4, p: [number, number, number] = [0, 0, 0]) => new THREE.Vector3(...p).applyMatrix4(m).toArray();
const near = (a: number[], b: number[], digits = 5) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const item = (id: string) => ({ id, count: 1 });

/** 2 × 2 的贴图：左上、右下不透明 */
function texture(id: string): Texture {
  const pixels = new Uint8Array(16);
  pixels.set([255, 0, 0, 255], 0);
  pixels.set([0, 0, 255, 255], 12);
  const tex = new THREE.DataTexture(pixels, 2, 2);
  const info: TextureInfo = { id, pixels, width: 2, height: 2, frameWidth: 2, frameHeight: 2, animation: null, nineSlice: null, missing: false };
  tex.userData.allay = info;
  return tex;
}

describe('T-STR-BE 营火、宝库上的物品', () => {
  it('营火朝北：第 i 格朝 (i + 2) % 4 的方向（南 0 西 1 北 2 东 3），物品中心在 y = 0.44921875、离中心 0.3125 √2 的四个角', () => {
    const p = itemPlacements('minecraft:campfire[facing=north,lit=true,signal_fire=false,waterlogged=false]', { kind: 'campfire', items: [item('minecraft:beef'), item('minecraft:cod'), item('minecraft:porkchop'), item('minecraft:potato')] });
    expect(p.map((x) => [x.id, x.context])).toEqual([['minecraft:beef', 'fixed'], ['minecraft:cod', 'fixed'], ['minecraft:porkchop', 'fixed'], ['minecraft:potato', 'fixed']]);
    // 方向 d 的格子：(−0.3125, 0, −0.3125) 绕 y 转 −90°·d，再加 (0.5, 0.44921875, 0.5)
    const corner = (d: number) => {
      const a = (-d * Math.PI) / 2;
      const [x, z] = [-0.3125, -0.3125];
      return [0.5 + x * Math.cos(a) + z * Math.sin(a), 0.44921875, 0.5 - x * Math.sin(a) + z * Math.cos(a)];
    };
    p.forEach((x, i) => near(at(x.matrix), corner((i + 2) % 4)));
    // 第 0 格（朝北）在东南角
    near(at(p[0]!.matrix), [0.8125, 0.44921875, 0.8125]);
    // 物品平躺：平面物品的 display.fixed 先绕 y 转半圈（正面朝 −z），再经 rotate(X, 90°) 朝上
    const n = new THREE.Vector3(0, 0, -1).transformDirection(p[0]!.matrix);
    near(n.toArray(), [0, 1, 0]);
  });

  it('营火空的格子不画、灵魂营火一样、朝东的转一格；不是营火的方块、不对的数据不画', () => {
    const north = itemPlacements('minecraft:soul_campfire[facing=north]', { kind: 'campfire', items: [null, item('minecraft:salmon'), null, null] });
    expect(north).toHaveLength(1);
    const east = itemPlacements('minecraft:campfire[facing=east]', { kind: 'campfire', items: [item('minecraft:salmon'), null, null, null] });
    // 朝东（2D 值 3）的第 0 格 = 朝北的第 1 格（方向都是 3）
    near(at(east[0]!.matrix), at(north[0]!.matrix));
    expect(itemPlacements('minecraft:furnace[facing=north]', { kind: 'campfire', items: [item('minecraft:beef'), null, null, null] })).toEqual([]);
    expect(itemPlacements('minecraft:campfire[facing=north]', { kind: 'vault', displayItem: item('minecraft:diamond') })).toEqual([]);
  });

  it('宝库：有展示物品时在 (0.5, 0.4, 0.5)、按 ground；没有的不画', () => {
    const p = itemPlacements('minecraft:vault[facing=north,ominous=false,vault_state=active]', { kind: 'vault', displayItem: { id: 'minecraft:diamond', count: 3 } });
    expect(p).toHaveLength(1);
    expect(p[0]!.context).toBe('ground');
    near(at(p[0]!.matrix), [0.5, 0.4, 0.5]);
    expect(itemPlacements('minecraft:vault[facing=north]', { kind: 'vault' })).toEqual([]);
  });

  it('物品对象摊成面：平面物品的正反面和侧壁，贴图 ID 按材质；叠层的颜色当着色、沿法线外挪 1/256；没有贴图信息的不画', () => {
    const base = new THREE.Mesh(buildItemGeometry(texture('t:item/a').userData.allay as TextureInfo), new THREE.MeshBasicMaterial({ map: texture('t:item/a') }));
    const overlay = new THREE.MeshBasicMaterial({ map: texture('t:item/b'), polygonOffset: true });
    overlay.color.setRGB(1, 0.5, 0, THREE.SRGBColorSpace);
    const top = new THREE.Mesh(buildItemGeometry(texture('t:item/b').userData.allay as TextureInfo), overlay);
    const blank = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
    const group = new THREE.Group();
    group.add(base, top, blank);
    const quads = objectQuads(group, new THREE.Matrix4().makeTranslation(0.5, 0.5, 0.5));
    const a = quads.filter((q) => q.texture === 't:item/a');
    const b = quads.filter((q) => q.texture === 't:item/b');
    expect(a.length).toBe(b.length);
    expect(a.length + b.length).toBe(quads.length);
    // 正面（+z，第一个四边形）：z = 0.5 + 1/32；叠层的再往外 1/256
    const zf = (q: (typeof quads)[number]) => [2, 5, 8, 11].map((i) => q.pos[i]!);
    expect(a[0]!.dir).toBe('south');
    near(zf(a[0]!), [0.5 + 1 / 32, 0.5 + 1 / 32, 0.5 + 1 / 32, 0.5 + 1 / 32]);
    near(zf(b[0]!), Array(4).fill(0.5 + 1 / 32 + 1 / 256));
    expect(a[0]!.tint).toBeNull();
    near(b[0]!.tint!, [1, 0.5, 0], 4);
    // 背面朝北
    expect(a[1]!.dir).toBe('north');
    // 物品对象原样还回来（没挂在别的父节点上）
    expect(group.parent).toBeNull();
  });
});

describe('T-STR-BE 刷怪笼里的哞菇带着蘑菇（MushroomCowMushroomLayer）', () => {
  it('三朵按变种（第一个，红）取 red_mushroom；背上两朵在生物的放法里，头上一朵再乘头的初始放法', () => {
    const p = spawnerBlockPlacements('minecraft:mooshroom');
    expect(p.map((x) => x.id)).toEqual(['minecraft:red_mushroom', 'minecraft:red_mushroom', 'minecraft:red_mushroom']);
    const mob = spawnerMob('minecraft:mooshroom')!;
    // 背上第一朵：中心在模型像素 (3.2, −5.6, 8)
    near(at(p[0]!.matrix), at(mob.matrix, [3.2, -5.6, 8]));
    // 头上一朵：头的枢轴 (0, 4, −8)（牛），再加 (0, −0.7, −0.2) 格 = (0, −11.2, −3.2) 像素
    near(at(p[2]!.matrix), at(mob.matrix, [0, 4 - 11.2, -8 - 3.2]));
    // 都在刷怪笼这一格里
    for (const x of p) for (const v of at(x.matrix)) expect(v > -0.25 && v < 1.25).toBe(true);
  });

  it('没挂方块的生物、没有模型的生物没有', () => {
    expect(spawnerBlockPlacements('minecraft:zombie')).toEqual([]);
    expect(spawnerBlockPlacements('minecraft:nonexistent')).toEqual([]);
  });
});

describe('T-STR-BE 挂在生物上的方块摊成方块面（transformQuads）', () => {
  // 方块内 0–1 的一个朝上的面（y = 1，逆时针从上往下看）
  const up = { pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], uv: [0, 1, 0, 0, 1, 0, 1, 1], texture: 'minecraft:block/red_mushroom', cull: 'up' as const, dir: 'up' as const, tint: null, shade: true };

  it('先挪到中心再乘矩阵；面方向按变换后的法线重算，不再按相邻方块剔除', () => {
    const [q] = transformQuads([up], new THREE.Matrix4().makeTranslation(0.5, 0.5, 0.5).multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2)));
    // 绕 x 转 90°：朝上的面转到朝南（+z），面在 z = 1
    expect(q!.dir).toBe('south');
    expect(q!.cull).toBeNull();
    for (let i = 0; i < 4; i++) expect(q!.pos[i * 3 + 2]).toBeCloseTo(1, 6);
    expect(q!.texture).toBe(up.texture);
  });

  it('S(−1, −1, 1) 不改手性，朝上的面翻成朝下；翻转手性的矩阵把角的顺序倒过来，正面还朝外', () => {
    expect(transformQuads([up], new THREE.Matrix4().makeScale(-1, -1, 1))[0]!.dir).toBe('down');
    const [m] = transformQuads([up], new THREE.Matrix4().makeScale(-1, 1, 1));
    expect(m!.dir).toBe('up');
    expect(m!.uv).toEqual([1, 1, 1, 0, 0, 0, 0, 1]);
  });

  it('每个部件取第一个选择', () => {
    const block = { state: 'minecraft:red_mushroom', name: 'minecraft:red_mushroom', parts: [{ choices: [{ weight: 1, quads: [up] }, { weight: 1, quads: [up, up] }] }], fullFaces: 0, fluid: null, fallback: null, render: null } as unknown as Parameters<typeof bakedBlockQuads>[0];
    expect(bakedBlockQuads(block)).toHaveLength(1);
  });
});
