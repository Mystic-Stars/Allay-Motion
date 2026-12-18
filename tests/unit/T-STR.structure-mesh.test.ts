// T-STR-MDL-6（剔除，网格一侧）、网格规划、图集、预算（docs/structures.md 5.4、5.5、5.8）。
// 在 Node 里测纯计算和 Three 对象的构造（不渲染）；画面的基准图是引擎测试 T-STR-ENG-1/2/5（真实 Chromium，S3 接上模板接口后跑）。
// 方块状态和模型是测试里手写的、内容虚构的。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, type BakedBlock, type ReadJson } from '../../packages/assets/src/index';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { buildStructureObject, inferRenderClass, packAtlas, planStructureMesh, StructureBudgetError, TRANSLUCENT_DISCARD, type RenderClass, type StructureGrid } from '../../packages/engine/src/structure-mesh';

// three 只装在 engine 包里：和引擎用同一份（同 T-ITEM-GUI）
const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Texture = InstanceType<typeof THREE.Texture>;
type Mesh = InstanceType<typeof THREE.Mesh>;

const cube = (tex: string) => ({ textures: { t: tex }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', cullface: f }])) }] });
const FILES: Record<string, unknown> = {
  'assets/test/blockstates/stone.json': { variants: { '': { model: 'test:block/stone' } } },
  'assets/test/models/block/stone.json': cube('test:block/stone'),
  'assets/test/blockstates/glass.json': { variants: { '': { model: 'test:block/glass' } } },
  'assets/test/models/block/glass.json': cube('test:block/glass'),
  'assets/test/blockstates/slab.json': { variants: { 'type=bottom': { model: 'test:block/slab' } } },
  'assets/test/models/block/slab.json': { textures: { t: 'test:block/stone' }, elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: Object.fromEntries(['up', 'down', 'north', 'south', 'east', 'west'].map((f) => [f, { texture: '#t', ...(f === 'up' ? {} : { cullface: f }) }])) }] },
  'assets/test/blockstates/flower.json': { variants: { '': [{ model: 'test:block/flower_a' }, { model: 'test:block/flower_b', weight: 3 }] } },
  'assets/test/models/block/flower_a.json': { textures: { t: 'test:block/a' }, elements: [{ from: [0, 0, 8], to: [16, 16, 8], faces: { north: { texture: '#t' } } }] },
  'assets/test/models/block/flower_b.json': { textures: { t: 'test:block/b' }, elements: [{ from: [0, 0, 8], to: [16, 16, 8], faces: { north: { texture: '#t' } } }] },
};
const read: ReadJson = async (p) => FILES[p] ?? null;
const RENDER: Record<string, RenderClass> = { 'test:block/glass': 'cutout', 'minecraft:block/water_still': 'translucent', 'minecraft:block/water_flow': 'translucent' };
const renderOf = (t: string) => RENDER[t] ?? 'opaque';

async function setup(palette: string[]): Promise<(BakedBlock | null)[]> {
  return (await bakeBlockStates(palette, read)).blocks;
}

function grid(size: [number, number, number], fill: (x: number, y: number, z: number) => number, palette: string[]): StructureGrid {
  const [X, Y, Z] = size;
  const blocks = new Uint16Array(X * Y * Z);
  for (let y = 0; y < Y; y++) for (let z = 0; z < Z; z++) for (let x = 0; x < X; x++) blocks[(y * Z + z) * X + x] = fill(x, y, z);
  return { size, palette, blocks };
}

const PALETTE = ['minecraft:air', 'test:stone', 'test:glass', 'test:slab[type=bottom]', 'test:flower', 'minecraft:water[level=0]', 'test:stone[waterlogged=true]'];

describe('T-STR-MDL-6 网格里的面剔除', () => {
  it('两块石头之间的面剔掉；3×3×3 实心只剩外壳', async () => {
    const baked = await setup(PALETTE);
    const two = planStructureMesh(grid([2, 1, 1], () => 1, PALETTE), baked, { renderOf });
    expect(two.triangles).toBe(10 * 2);
    const solid = planStructureMesh(grid([3, 3, 3], () => 1, PALETTE), baked, { renderOf });
    expect(solid.triangles).toBe(6 * 9 * 2);
    expect(solid.blockCount).toBe(26); // 中心那块一个面都不剩
  });

  it('相邻的同种镂空方块之间剔掉，镂空方块挡不住石头', async () => {
    const baked = await setup(PALETTE);
    const glass = planStructureMesh(grid([2, 1, 1], () => 2, PALETTE), baked, { renderOf });
    expect(glass.triangles).toBe(10 * 2);
    const mixed = planStructureMesh(grid([2, 1, 1], (x) => (x === 0 ? 1 : 2), PALETTE), baked, { renderOf });
    // 石头朝玻璃的面要画（玻璃不完整不透明），玻璃朝石头的面不画（石头完整）
    expect(mixed.triangles).toBe(11 * 2);
  });

  it('台阶：半高的顶面不剔、侧面不挡邻居', async () => {
    const baked = await setup(PALETTE);
    const slabOnStone = planStructureMesh(grid([1, 2, 1], (_x, y) => (y === 0 ? 1 : 3), PALETTE), baked, { renderOf });
    // 石头 5 面（顶被台阶的完整底面挡住）+ 台阶 5 面（底被石头挡住）
    expect(slabOnStone.triangles).toBe(10 * 2);
    const sideBySide = planStructureMesh(grid([2, 1, 1], (x) => (x === 0 ? 1 : 3), PALETTE), baked, { renderOf });
    // 石头朝台阶的面要画；台阶朝石头的面不画
    expect(sideBySide.triangles).toBe(11 * 2);
  });

  it('水和含水方块之间不画水面；水按半透明分组', async () => {
    const baked = await setup(PALETTE);
    const plan = planStructureMesh(grid([2, 1, 1], (x) => (x === 0 ? 5 : 6), PALETTE), baked, { renderOf });
    const water = plan.groups.filter((g) => g.render === 'translucent');
    expect(water.length).toBeGreaterThan(0);
    // 水块 6 面去掉朝含水石头的一面（石头完整挡住）；含水石头里的水 6 面去掉朝水的一面
    const waterQuads = water.reduce((n, g) => n + g.quadCount, 0);
    expect(waterQuads).toBe(5 + 5);
  });

  it('剖开（keepInterior）：不剔除互相挡住的面，3×3×3 的每块都有 6 面', async () => {
    const baked = await setup(PALETTE);
    const solid = planStructureMesh(grid([3, 3, 3], () => 1, PALETTE), baked, { renderOf, keepInterior: true });
    expect(solid.triangles).toBe(27 * 6 * 2);
    expect(solid.blockCount).toBe(27);
  });

  it('隐藏的方块不画也不挡邻居', async () => {
    const baked = await setup(PALETTE);
    const plan = planStructureMesh(grid([2, 1, 1], () => 1, PALETTE), baked, { renderOf, hide: ['test:stone'] });
    expect(plan.triangles).toBe(0);
  });
});

describe('网格规划', () => {
  it('分组固定顺序，顶点在格子坐标里，方块序号连续', async () => {
    const baked = await setup(PALETTE);
    const plan = planStructureMesh(grid([3, 1, 1], (x) => [1, 0, 2][x]!, PALETTE), baked, { renderOf });
    expect(plan.groups.map((g) => `${g.render}|${g.texture}`)).toEqual(['opaque|test:block/stone', 'cutout|test:block/glass']);
    expect(plan.blockCount).toBe(2);
    expect([...plan.blockCells]).toEqual([0, 2]);
    const glass = plan.groups[1]!;
    expect(Math.min(...glass.positions.filter((_, i) => i % 3 === 0))).toBe(2);
    expect(new Set(glass.blockIds)).toEqual(new Set([1]));
    // 面明暗：顶面 1，北面 0.8（线性空间）
    expect(plan.groups[0]!.colors[0]).toBeGreaterThan(0);
  });

  it('带权重的变体：同样的输入两次规划逐值相同，两种变体都出现', async () => {
    const baked = await setup(PALETTE);
    const g = grid([20, 1, 20], () => 4, PALETTE);
    const a = planStructureMesh(g, baked, { renderOf });
    const b = planStructureMesh(g, baked, { renderOf });
    expect(a.groups.map((x) => x.texture).sort()).toEqual(['test:block/a', 'test:block/b']);
    expect(a.groups.map((x) => [...x.positions])).toEqual(b.groups.map((x) => [...x.positions]));
    const countB = a.groups.find((x) => x.texture === 'test:block/b')!.quadCount;
    expect(countB / 400).toBeGreaterThan(0.65);
  });

  it('超过三角形预算时报 StructureBudgetError', async () => {
    const baked = await setup(PALETTE);
    expect(() => planStructureMesh(grid([10, 1, 1], () => 1, PALETTE), baked, { renderOf, maxTriangles: 30 })).toThrow(StructureBudgetError);
  });
});

describe('渲染类型推断与图集', () => {
  it('按 alpha 认 opaque、cutout、translucent（只看第一帧）', () => {
    const img = (alphas: number[], frames = 1) => {
      const n = alphas.length;
      const pixels = new Uint8Array(n * frames * 4);
      alphas.forEach((a, i) => (pixels[i * 4 + 3] = a));
      for (let i = n; i < n * frames; i++) pixels[i * 4 + 3] = 128;
      return { pixels, width: n, frameWidth: n, frameHeight: 1 };
    };
    expect(inferRenderClass(img([255, 255]))).toBe('opaque');
    expect(inferRenderClass(img([0, 255]))).toBe('cutout');
    expect(inferRenderClass(img([0, 128]))).toBe('translucent');
    expect(inferRenderClass(img([255, 255], 2))).toBe('opaque');
  });

  it('货架排布：不重叠、留边、确定、放不下的不在结果里', () => {
    const items = Array.from({ length: 300 }, (_, i) => ({ id: `t${i}`, w: i % 3 === 0 ? 32 : 16, h: i % 3 === 0 ? 32 : 16 }));
    const a = packAtlas(items, 256);
    const b = packAtlas([...items].reverse(), 256);
    expect([...a]).toEqual([...b]);
    expect(a.size).toBeLessThan(300);
    const slots = [...a.values()];
    for (let i = 0; i < slots.length; i++)
      for (let j = i + 1; j < slots.length; j++) {
        const s = slots[i]!;
        const t = slots[j]!;
        const apart = s.x + s.w + 1 <= t.x - 1 || t.x + t.w + 1 <= s.x - 1 || s.y + s.h + 1 <= t.y - 1 || t.y + t.h + 1 <= s.y - 1;
        expect(apart).toBe(true);
      }
  });

  it('贴图超过 64 种时走图集：绘制调用少了，UV 落在各自的槽里', () => {
    const N = 70;
    const palette = ['minecraft:air'];
    const blocks: BakedBlock[] = [];
    const textures = new Map<string, Texture>();
    for (let i = 0; i < N; i++) {
      const t = `test:block/t${i}`;
      palette.push(`test:b${i}`);
      blocks.push({ state: `test:b${i}`, name: `test:b${i}`, parts: [{ choices: [{ weight: 1, quads: [{ pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], uv: [0, 1, 0, 0, 1, 0, 1, 1], texture: t, cull: 'up', dir: 'up', tint: null, shade: true }] }] }], fullFaces: 0, fluid: null, fallback: null, render: null });
      const tex = new THREE.Texture();
      tex.userData = { allay: { id: t, pixels: new Uint8Array(16 * 16 * 4).fill(255), width: 16, height: 16, frameWidth: 16, frameHeight: 16, animation: null, nineSlice: null, missing: false } };
      textures.set(t, tex);
    }
    const g = grid([N, 1, 1], (x) => x + 1, palette);
    const plan = planStructureMesh(g, [null, ...blocks], { renderOf: () => 'opaque' });
    expect(plan.groups).toHaveLength(N);
    const obj = buildStructureObject(plan, textures);
    expect(obj.atlas).toBe(true);
    expect(obj.drawCalls).toBe(1);
    const mesh = obj.object.children[0] as Mesh;
    const uv = mesh.geometry.getAttribute('uv').array as Float32Array;
    expect(Math.max(...uv)).toBeLessThanOrEqual(1);
    expect(Math.min(...uv)).toBeGreaterThanOrEqual(0);
    // 每个面的 UV 跨 16 像素
    expect((uv[4]! - uv[0]!) * 2048).toBeCloseTo(16);
    obj.dispose();
    // 64 种以内不拼
    const small = planStructureMesh(grid([10, 1, 1], (x) => x + 1, palette), [null, ...blocks], { renderOf: () => 'opaque' });
    const obj2 = buildStructureObject(small, textures);
    expect(obj2.atlas).toBe(false);
    expect(obj2.drawCalls).toBe(10);
    obj2.dispose();
  });
});

describe('结构材质的渲染类型（T-STR-MDL-5b 的材质一侧）', () => {
  it('cutout 用 alphaTest 0.5、不走混合；translucent 走混合、丢掉全透明的像素（不写深度挡住后画的层）；opaque 两样都没有', () => {
    const mk = (texture: string): BakedBlock => ({ state: texture, name: texture, parts: [{ choices: [{ weight: 1, quads: [{ pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], uv: [0, 1, 0, 0, 1, 0, 1, 1], texture, cull: null, dir: 'up', tint: null, shade: true }] }] }], fullFaces: 0, fluid: null, fallback: null, render: null });
    const blocks = [null, mk('test:block/web'), mk('test:block/glass_tint'), mk('test:block/stone')];
    const render: Record<string, RenderClass> = { 'test:block/web': 'cutout', 'test:block/glass_tint': 'translucent', 'test:block/stone': 'opaque' };
    const plan = planStructureMesh(grid([3, 1, 1], (x) => x + 1, ['minecraft:air', 'a', 'b', 'c']), blocks, { renderOf: (t) => render[t]! });
    const textures = new Map<string, Texture>();
    for (const t of Object.keys(render)) textures.set(t, new THREE.Texture());
    const obj = buildStructureObject(plan, textures);
    const mats = Object.fromEntries(
      (obj.object.children as Mesh[]).map((m) => {
        const mat = m.material as unknown as { alphaTest: number; transparent: boolean; map: Texture };
        const tex = [...textures].find(([, v]) => v === mat.map)![0];
        return [render[tex], { alphaTest: mat.alphaTest, transparent: mat.transparent }];
      }),
    );
    expect(mats.cutout).toEqual({ alphaTest: 0.5, transparent: false });
    expect(mats.translucent).toEqual({ alphaTest: TRANSLUCENT_DISCARD, transparent: true });
    expect(TRANSLUCENT_DISCARD).toBeGreaterThan(0);
    expect(TRANSLUCENT_DISCARD).toBeLessThanOrEqual(1 / 255);
    expect(mats.opaque).toEqual({ alphaTest: 0, transparent: false });
    obj.dispose();
  });
});
