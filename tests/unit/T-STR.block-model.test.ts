// T-STR-MDL、T-STR-TINT（docs/structures.md 5、11）：方块状态的匹配、模型的解析与烘焙、完整面、着色、退路。
// 方块状态和模型 JSON 都是测试里手写的、内容虚构的（命名空间 test:），不抄原版的任何文件。
import { describe, expect, it } from 'vitest';
import {
  bakeBlockStates,
  bakeModel,
  blockTint,
  computeFullFaces,
  createBatchedJsonReader,
  defaultUv,
  pickVariantKey,
  pickWeighted,
  positionHash,
  variantMatches,
  whenMatches,
  ModelLibrary,
  resolvedModel,
  type BakedQuad,
  type ReadJson,
} from '../../packages/assets/src/index';

function reader(files: Record<string, unknown>): ReadJson & { reads: string[] } {
  const reads: string[] = [];
  const fn = (async (path: string) => {
    reads.push(path);
    return files[path] ?? null;
  }) as ReadJson & { reads: string[] };
  fn.reads = reads;
  return fn;
}

const none = { add: () => undefined };
const FACE_TEX = { down: 'test:block/d', up: 'test:block/u', north: 'test:block/n', south: 'test:block/s', west: 'test:block/w', east: 'test:block/e' };
/** 六面贴不同图的整方块（每面写 cullface） */
const MARKED = {
  textures: Object.fromEntries(Object.entries(FACE_TEX).map(([f, t]) => [f, t])),
  elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: Object.fromEntries(Object.keys(FACE_TEX).map((f) => [f, { texture: `#${f}`, cullface: f }])) }],
};
const lib = (files: Record<string, unknown>) => new ModelLibrary(reader(files), none);

describe('T-STR-MDL-1 方块状态：variants', () => {
  it('部分属性匹配、空键、取第一个、缺属性时补默认值再放宽', () => {
    expect(variantMatches('facing=east,half=bottom', { facing: 'east', half: 'bottom', waterlogged: 'false' })).toBe(true);
    expect(variantMatches('facing=east', { facing: 'west' })).toBe(false);
    expect(variantMatches('', { a: 'b' })).toBe(true);
    expect(pickVariantKey(['a=1', 'a=1,b=2', ''], { a: '1', b: '2' })).toBe('a=1');
    expect(pickVariantKey(['axis=x', 'axis=y', 'axis=z'], {})).toBe('axis=y');
    expect(pickVariantKey(['color=red,size=big', 'color=blue,size=big'], { size: 'big' })).toBe('color=red,size=big');
    expect(pickVariantKey(['a=1'], { a: '2' })).toBeNull();
  });

  it('带权重的变体按坐标哈希挑：同一位置结果相同，分布大致按权重', () => {
    expect(positionHash(1, 2, 3, 4)).toBe(positionHash(1, 2, 3, 4));
    expect(positionHash(1, 2, 3, 4)).not.toBe(positionHash(1, 2, 4, 4));
    const counts = [0, 0];
    for (let i = 0; i < 4000; i++) counts[pickWeighted([1, 3], positionHash(i, 0, -i, 7))]!++;
    expect(counts[1]! / 4000).toBeGreaterThan(0.7);
    expect(counts[1]! / 4000).toBeLessThan(0.8);
  });
});

describe('T-STR-MDL-2 multipart', () => {
  it('无 when、a|b、取反、OR、AND、嵌套', () => {
    const p = { north: 'true', east: 'side', up: 'false' };
    expect(whenMatches(undefined, p)).toBe(true);
    expect(whenMatches({ east: 'side|up' }, p)).toBe(true);
    expect(whenMatches({ east: 'none' }, p)).toBe(false);
    expect(whenMatches({ east: '!none' }, p)).toBe(true);
    expect(whenMatches({ OR: [{ north: 'false' }, { east: 'side' }] }, p)).toBe(true);
    expect(whenMatches({ AND: [{ north: 'true' }, { OR: [{ up: 'true' }, { east: 'up' }] }] }, p)).toBe(false);
    expect(whenMatches({ north: 'true', up: 'false' }, p)).toBe(true);
  });

  it('生效的部件合在一起', async () => {
    const files = {
      'assets/test/blockstates/fence.json': { multipart: [{ apply: { model: 'test:block/post' } }, { when: { north: 'true' }, apply: { model: 'test:block/side' } }, { when: { east: 'true' }, apply: { model: 'test:block/side', y: 90 } }] },
      'assets/test/models/block/post.json': { textures: { t: 'test:block/p' }, elements: [{ from: [6, 0, 6], to: [10, 16, 10], faces: { up: { texture: '#t' } } }] },
      'assets/test/models/block/side.json': { textures: { t: 'test:block/p' }, elements: [{ from: [7, 0, 0], to: [9, 16, 6], faces: { north: { texture: '#t', cullface: 'north' } } }] },
    };
    const r = await bakeBlockStates(['minecraft:air', 'test:fence[east=true,north=true]', 'test:fence[east=false,north=false]'], reader(files));
    expect(r.blocks[0]).toBeNull();
    expect(r.blocks[1]!.parts).toHaveLength(3);
    const dirs = r.blocks[1]!.parts.flatMap((p) => p.choices[0]!.quads.map((q) => q.dir)).sort();
    expect(dirs).toEqual(['east', 'north', 'up']);
    expect(r.blocks[2]!.parts).toHaveLength(1);
  });
});

describe('T-STR-MDL-3 模型：parent、贴图变量、替换元素、成环、超深', () => {
  it('parent 链和 #变量多跳；子模型的 elements 替换父模型的', async () => {
    const files = {
      'assets/test/models/block/base.json': { textures: { side: '#all' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { north: { texture: '#side' } } }] },
      'assets/test/models/block/child.json': { parent: 'test:block/base', textures: { all: 'test:block/stone' } },
      'assets/test/models/block/replace.json': { parent: 'test:block/child', elements: [{ from: [0, 0, 0], to: [16, 8, 16], faces: { up: { texture: '#all' } } }] },
      'assets/test/models/block/forced.json': { parent: 'test:block/base', textures: { all: { sprite: 'test:block/glass', force_translucent: true } } },
    };
    const l = lib(files);
    const child = await l.resolve('test:block/child');
    const q = bakeModel(child!, {}, () => null, none);
    expect(q.map((x) => [x.dir, x.texture])).toEqual([['north', 'test:block/stone']]);
    const rep = bakeModel((await l.resolve('test:block/replace'))!, {}, () => null, none);
    expect(rep.map((x) => x.dir)).toEqual(['up']);
    const forced = bakeModel((await l.resolve('test:block/forced'))!, {}, () => null, none);
    expect(forced[0]).toMatchObject({ texture: 'test:block/glass', translucent: true });
  });

  it('成环、33 层、读不到：退到占位方块，不抛', async () => {
    const files: Record<string, unknown> = {
      'assets/test/blockstates/loop.json': { variants: { '': { model: 'test:block/a' } } },
      'assets/test/models/block/a.json': { parent: 'test:block/b' },
      'assets/test/models/block/b.json': { parent: 'test:block/a' },
      'assets/test/blockstates/deep.json': { variants: { '': { model: 'test:block/d0' } } },
      'assets/test/blockstates/missing.json': { variants: { '': { model: 'test:block/nope' } } },
    };
    for (let i = 0; i < 40; i++) files[`assets/test/models/block/d${i}.json`] = { parent: `test:block/d${i + 1}` };
    const r = await bakeBlockStates(['minecraft:air', 'test:loop', 'test:deep', 'test:missing', 'test:no_blockstate'], reader(files));
    for (const b of r.blocks.slice(1)) expect(b!.fallback).toBe('placeholder');
    const w = r.warnings.join('\n');
    expect(w).toMatch(/成环/);
    expect(w).toMatch(/超过 32 层/);
    expect(w).toMatch(/4 种方块找不到模型/);
  });

  it('变量解析不到的面用占位贴图并警告', () => {
    const warns: string[] = [];
    const q = bakeModel(resolvedModel({}, [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#nothing' } } }]), {}, () => null, { add: (m) => warns.push(m) });
    expect(q[0]!.texture).toBe('allay:missing');
    expect(warns[0]).toMatch(/解析不到/);
  });
});

/** 一个面的四个角（0–1，保留 4 位） */
const corners = (q: BakedQuad) => [0, 1, 2, 3].map((i) => q.pos.slice(i * 3, i * 3 + 3).map((v) => Math.round(v * 1e4) / 1e4));

describe('T-STR-MDL-4 整体旋转与 uvlock', () => {
  it('y = 90 把北面转到东、x = 90 把北面转到下、x = 270 把北面转到上（照游戏的侦测器方块状态）', async () => {
    const m = (await lib({ 'assets/test/models/block/m.json': MARKED }).resolve('test:block/m'))!;
    const dirOfTex = (ref: { x?: number; y?: number }) => Object.fromEntries(bakeModel(m, ref, () => null, none).map((q) => [q.texture.slice('test:block/'.length), q.dir]));
    expect(dirOfTex({ y: 90 })).toMatchObject({ n: 'east', e: 'south', s: 'west', w: 'north', u: 'up', d: 'down' });
    expect(dirOfTex({ x: 90 })).toMatchObject({ n: 'down', u: 'north', s: 'up', d: 'south', e: 'east' });
    expect(dirOfTex({ x: 270 })).toMatchObject({ n: 'up' });
    expect(dirOfTex({ y: 180 })).toMatchObject({ n: 'south' });
    // 16 种组合都是六个面一一对应，cullface 跟着转
    for (const x of [0, 90, 180, 270])
      for (const y of [0, 90, 180, 270]) {
        const q = bakeModel(m, { x, y }, () => null, none);
        expect(new Set(q.map((f) => f.dir)).size).toBe(6);
        for (const f of q) expect(f.cull).toBe(f.dir);
        expect(computeFullFaces(q)).toBe(0b111111);
      }
  });

  it('面的四个角：南面左上角在 (0,1,1)，UV 左上是 (0,1)；旋转后仍贴在方块里', async () => {
    const m = (await lib({ 'assets/test/models/block/m.json': MARKED }).resolve('test:block/m'))!;
    const south = bakeModel(m, {}, () => null, none).find((q) => q.dir === 'south')!;
    expect(corners(south)).toEqual([
      [0, 1, 1],
      [0, 0, 1],
      [1, 0, 1],
      [1, 1, 1],
    ]);
    expect(south.uv).toEqual([0, 1, 0, 0, 1, 0, 1, 1]);
    // y = 90：原来的北面在东，左上角在 (1,1,1)
    const east = bakeModel(m, { y: 90 }, () => null, none).find((q) => q.texture === 'test:block/n')!;
    expect(corners(east)[0]).toEqual([1, 1, 1]);
  });

  it('uvlock：自动 UV 的半高台阶侧面转了以后 UV 仍按世界方向（下半截）', async () => {
    const half = { textures: { t: 'test:block/t' }, elements: [{ from: [0, 0, 0], to: [16, 8, 8], faces: { north: { texture: '#t', cullface: 'north' }, up: { texture: '#t' } } }] };
    const m = (await lib({ 'assets/test/models/block/h.json': half }).resolve('test:block/h'))!;
    const locked = bakeModel(m, { y: 90, uvlock: true }, () => null, none).find((q) => q.dir === 'east')!;
    // 东面：z 0–16 投影成 u = 16 - z，y 0–8 → v 8–16（下半截），UV 的 v 向上换算成 0–0.5
    const vs = [1, 3, 5, 7].map((i) => locked.uv[i]!);
    expect(Math.max(...vs)).toBeCloseTo(0.5);
    expect(Math.min(...vs)).toBeCloseTo(0);
    const us = [0, 2, 4, 6].map((i) => locked.uv[i]!);
    expect(Math.min(...us)).toBeCloseTo(0);
    expect(Math.max(...us)).toBeCloseTo(1);
    // 顶面：转了以后 x 8–16、z 0–16，uvlock 下 u 取 x（0.5–1）
    const top = bakeModel(m, { y: 90, uvlock: true }, () => null, none).find((q) => q.dir === 'up')!;
    const tu = [0, 2, 4, 6].map((i) => top.uv[i]!);
    expect(Math.min(...tu)).toBeCloseTo(0.5);
    expect(Math.max(...tu)).toBeCloseTo(1);
    // 不开 uvlock：UV 跟着面走（还是原来的 u 0–1，v 0–0.5）
    const free = bakeModel(m, { y: 90 }, () => null, none).find((q) => q.dir === 'east')!;
    expect(Math.max(...[1, 3, 5, 7].map((i) => free.uv[i]!))).toBeCloseTo(0.5);
  });
});

describe('T-STR-MDL-5 元素旋转、面 rotation、自动 UV', () => {
  it('交叉植物：y 轴 45° 带 rescale 铺满对角线', () => {
    const cross = resolvedModel({ c: 'test:block/c' }, [{ from: [0.8, 0, 8], to: [15.2, 16, 8], rotation: { origin: [8, 8, 8] as [number, number, number], axis: 'y', angle: 45, rescale: true }, shade: false, faces: { north: { texture: '#c' } } }]);
    const [q] = bakeModel(cross, {}, () => null, none);
    const xs = corners(q!).map((c) => c[0]!);
    const zs = corners(q!).map((c) => c[2]!);
    // 7.2 / 16 × √2 / √2 ×（1 / cos45°）= 对角线方向半长 7.2·√2/16；投到 x、z 各 7.2/16
    expect(Math.min(...xs)).toBeCloseTo(0.05, 4);
    expect(Math.max(...xs)).toBeCloseTo(0.95, 4);
    expect(Math.min(...zs)).toBeCloseTo(0.05, 4);
    expect(q!.shade).toBe(false);
  });

  it('默认 UV 按游戏的规则；面 rotation 90 把 UV 角挪一位', () => {
    expect(defaultUv('north', [2, 3, 4], [10, 11, 12])).toEqual([6, 5, 14, 13]);
    expect(defaultUv('up', [2, 3, 4], [10, 11, 12])).toEqual([2, 4, 10, 12]);
    expect(defaultUv('down', [2, 3, 4], [10, 11, 12])).toEqual([2, 4, 10, 12]);
    const base = resolvedModel({ t: 'test:block/t' }, [{ from: [0, 0, 0], to: [16, 16, 16], faces: { south: { texture: '#t' } } }]);
    const rotated = resolvedModel({ t: 'test:block/t' }, [{ from: [0, 0, 0], to: [16, 16, 16], faces: { south: { texture: '#t', rotation: 90 } } }]);
    const a = bakeModel(base, {}, () => null, none)[0]!.uv;
    const b = bakeModel(rotated, {}, () => null, none)[0]!.uv;
    expect(b).toEqual([...a.slice(2), ...a.slice(0, 2)]);
  });
});

describe('T-STR-MDL-5b 交叉模型（蜘蛛网、花草）', () => {
  // 和游戏的 block/cross 同样的写法（这里是虚构的 test: 命名空间）：两个零厚度的元素、绕 y 转 45° 带 rescale、两面都有、不加面明暗
  const crossFiles = {
    'assets/test/blockstates/web.json': { variants: { '': { model: 'test:block/web' } } },
    'assets/test/models/block/web.json': { parent: 'test:block/cross', textures: { cross: 'test:block/web' } },
    'assets/test/models/block/cross.json': {
      textures: { particle: '#cross' },
      elements: [
        { from: [0.8, 0, 8], to: [15.2, 16, 8], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, shade: false, faces: { north: { uv: [0, 0, 16, 16], texture: '#cross' }, south: { uv: [0, 0, 16, 16], texture: '#cross' } } },
        { from: [8, 0, 0.8], to: [8, 16, 15.2], rotation: { origin: [8, 8, 8], axis: 'y', angle: 45, rescale: true }, shade: false, faces: { west: { uv: [0, 0, 16, 16], texture: '#cross' }, east: { uv: [0, 0, 16, 16], texture: '#cross' } } },
      ],
    },
  };

  it('4 个面：两张对角线上的面、每张正反两面；整张贴图、贴满一格高、不剔除、不加面明暗、不强制半透明', async () => {
    const r = await bakeBlockStates(['minecraft:air', 'test:web'], reader(crossFiles));
    const q = r.blocks[1]!.parts[0]!.choices[0]!.quads;
    expect(q).toHaveLength(4);
    for (const f of q) {
      expect(f.texture).toBe('test:block/web');
      expect(f.cull).toBeNull();
      expect(f.shade).toBe(false);
      expect(f.translucent).toBeUndefined();
      // UV：四个角正好是贴图的四个角（不错位、不重复）
      const corners = [0, 1, 2, 3].map((i) => `${f.uv[i * 2]},${f.uv[i * 2 + 1]}`).sort();
      expect(corners).toEqual(['0,0', '0,1', '1,0', '1,1']);
      // 位置：高 0–1；水平方向落在一条对角线上（x = z 或 x = 1 − z）
      const ys = [1, 4, 7, 10].map((i) => f.pos[i]!);
      expect(Math.min(...ys)).toBeCloseTo(0);
      expect(Math.max(...ys)).toBeCloseTo(1);
      const pts = [0, 1, 2, 3].map((i) => [f.pos[i * 3]!, f.pos[i * 3 + 2]!]);
      const diag = pts.every(([x, z]) => Math.abs(x! - z!) < 1e-6) || pts.every(([x, z]) => Math.abs(x! + z! - 1) < 1e-6);
      expect(diag).toBe(true);
      // UV 的上边对着上边：v = 1 的角在 y = 1
      for (let i = 0; i < 4; i++) expect(f.uv[i * 2 + 1]).toBeCloseTo(f.pos[i * 3 + 1]!);
    }
    // 两张面各自正反两面：法线方向相反
    expect(r.blocks[1]!.fullFaces).toBe(0);
  });
});

describe('T-STR-MDL-6 完整面', () => {
  it('上下两个半砖拼成整面；没有 cullface、不在边界上的不算', () => {
    const slab = (y0: number, y1: number) => resolvedModel({ t: 'test:block/t' }, [{ from: [0, y0, 0], to: [16, y1, 16], faces: Object.fromEntries(['north', 'up', 'down'].map((f) => [f, { texture: '#t', cullface: f }])) }]);
    const lower = bakeModel(slab(0, 8), {}, () => null, none);
    const upper = bakeModel(slab(8, 16), {}, () => null, none);
    const bit = (f: string) => 1 << ['up', 'down', 'north', 'south', 'east', 'west'].indexOf(f);
    expect(computeFullFaces(lower) & bit('north')).toBe(0);
    expect(computeFullFaces(lower) & bit('down')).toBe(bit('down'));
    // 下半砖的 up 有 cullface 但不在边界上
    expect(computeFullFaces(lower) & bit('up')).toBe(0);
    expect(computeFullFaces([...lower, ...upper]) & bit('north')).toBe(bit('north'));
  });
});

describe('T-STR-MDL-7 退路', () => {
  it('方块目录、方块实体、流体、粒子贴图、告示牌、占位，每种只汇总一次', async () => {
    const files = {
      'assets/minecraft/blockstates/chest.json': { variants: { '': { model: 'minecraft:block/chest' } } },
      'assets/minecraft/models/block/chest.json': { textures: { particle: 'minecraft:block/oak_planks' } },
      // 模组的告示牌：引擎没有它的模型，用粒子贴图画成整方块
      'assets/test/blockstates/willow_sign.json': { variants: { '': { model: 'test:block/willow_sign' } } },
      'assets/test/models/block/willow_sign.json': { textures: { particle: 'minecraft:block/oak_planks' } },
      'assets/test/blockstates/pot.json': { variants: { '': { model: 'test:block/pot' } } },
      'assets/test/models/block/pot.json': { textures: { particle: 'test:block/pot_side' } },
    };
    const r = await bakeBlockStates(
      ['minecraft:air', 'minecraft:stone', 'minecraft:chest[facing=east,type=single]', 'minecraft:water[level=0]', 'minecraft:lava[level=4]', 'test:pot', 'test:willow_sign[rotation=0]', 'test:mystery', 'test:mystery2'],
      reader(files),
    );
    const fb = r.blocks.map((b) => b?.fallback);
    expect(fb).toEqual([undefined, 'catalog', 'entity', 'fluid', 'fluid', 'particle', 'particle', 'placeholder', 'placeholder']);
    // 目录里的石头：六面石头，完整
    expect(r.blocks[1]!.fullFaces).toBe(0b111111);
    expect(r.blocks[1]!.parts[0]!.choices[0]!.quads.every((q) => q.texture === 'minecraft:block/stone')).toBe(true);
    // 箱子：宿主只给空的部件，交给引擎按实体模型画（T-STR-BE）
    expect(r.blocks[2]!.parts).toEqual([]);
    // 水：level 0 顶面不满高，顶面不能和上面的方块互相剔除；水着色；流体标记
    const water = r.blocks[3]!;
    expect(water.fluid).toBe('water');
    expect(water.fullFaces).toBe(0);
    const top = water.parts[0]!.choices[0]!.quads.find((q) => q.dir === 'up')!;
    expect(top.cull).toBeNull();
    expect(top.tint).not.toBeNull();
    expect(Math.max(...[1, 4, 7, 10].map((i) => top.pos[i]!))).toBeCloseTo(14 / 16);
    expect(r.blocks[4]!.fluid).toBe('lava');
    expect(r.blocks[6]!.parts[0]!.choices[0]!.quads).toHaveLength(6);
    expect(r.warnings.filter((w) => /找不到模型/.test(w))).toHaveLength(1);
    expect(r.warnings.join()).toMatch(/2 种方块找不到模型/);
  });

  it('含水方块多一份水；改名表：旧名字找不到时试新名字', async () => {
    const files = {
      'assets/minecraft/blockstates/short_grass.json': { variants: { '': { model: 'test:block/x' } } },
      'assets/test/models/block/x.json': { textures: { t: 'test:block/x' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#t', tintindex: 0 } } }] },
      'assets/test/blockstates/thing.json': { variants: { '': { model: 'test:block/x' } } },
    };
    const r = await bakeBlockStates(['minecraft:air', 'minecraft:grass', 'test:thing[waterlogged=true]'], reader(files));
    expect(r.blocks[1]!.fallback).toBeNull();
    // grass 的着色按原来的名字查（grass 不在表里），新名字的模型照样画
    expect(r.blocks[2]!.fluid).toBe('water');
    expect(r.blocks[2]!.parts).toHaveLength(2);
  });
});

describe('T-STR-TINT-1 着色', () => {
  it('草、树叶、云杉、水、红石按 power、茎按 age；不在表里的为 null', () => {
    expect(blockTint({ name: 'minecraft:grass_block', props: {} })).toEqual([0x91 / 255, 0xbd / 255, 0x59 / 255]);
    expect(blockTint({ name: 'minecraft:spruce_leaves', props: {} })).toEqual([0x61 / 255, 0x99 / 255, 0x61 / 255]);
    expect(blockTint({ name: 'minecraft:water', props: {} })![2]).toBeCloseTo(0xe4 / 255);
    const r0 = blockTint({ name: 'minecraft:redstone_wire', props: { power: '0' } })!;
    const r15 = blockTint({ name: 'minecraft:redstone_wire', props: { power: '15' } })!;
    expect(r15[0]).toBeGreaterThan(r0[0]);
    expect(r15[0]).toBeCloseTo(1);
    expect(blockTint({ name: 'minecraft:pumpkin_stem', props: { age: '7' } })![0]).toBeCloseTo(224 / 255);
    expect(blockTint({ name: 'minecraft:stone', props: {} })).toBeNull();
  });

  it('模型里 tintindex ≥ 0 的面乘方块的着色，其余不乘', async () => {
    const files = {
      'assets/minecraft/blockstates/oak_leaves.json': { variants: { '': { model: 'test:block/leaf' } } },
      'assets/test/models/block/leaf.json': { textures: { t: 'test:block/leaf' }, elements: [{ from: [0, 0, 0], to: [16, 16, 16], faces: { up: { texture: '#t', tintindex: 0 }, down: { texture: '#t' } } }] },
    };
    const r = await bakeBlockStates(['minecraft:air', 'minecraft:oak_leaves'], reader(files));
    const q = r.blocks[1]!.parts[0]!.choices[0]!.quads;
    expect(q.find((x) => x.dir === 'up')!.tint).toEqual([0x77 / 255, 0xab / 255, 0x2f / 255]);
    expect(q.find((x) => x.dir === 'down')!.tint).toBeNull();
  });
});

describe('批量读', () => {
  it('同一轮的请求攒成一批、同一路径只读一次、坏 JSON 当没有', async () => {
    const batches: string[][] = [];
    const read = createBatchedJsonReader(
      async (paths) => {
        batches.push(paths);
        return paths.map((p) => (p === 'bad' ? new TextEncoder().encode('{') : p === 'none' ? null : new TextEncoder().encode(JSON.stringify({ p }))));
      },
      { decode: (b) => new TextDecoder().decode(b), schedule: (f) => setTimeout(f, 0) },
      2,
    );
    const out = await Promise.all(['a', 'b', 'a', 'bad', 'none'].map(read));
    expect(out).toEqual([{ p: 'a' }, { p: 'b' }, { p: 'a' }, null, null]);
    expect(batches).toEqual([['a', 'b'], ['bad', 'none']]);
  });
});

describe('multipart 缺属性时补默认值', () => {
  it('只给方块名：栅栏、玻璃板只有柱子；墙默认有柱子', async () => {
    const files = {
      'assets/test/blockstates/thing_wall.json': { multipart: [{ when: { up: 'true' }, apply: { model: 'test:block/post' } }, { when: { north: 'low|tall' }, apply: { model: 'test:block/side' } }] },
      'assets/test/blockstates/fence.json': { multipart: [{ apply: { model: 'test:block/post' } }, { when: { north: 'true' }, apply: { model: 'test:block/side' } }] },
      'assets/test/models/block/post.json': { textures: { t: 'test:block/p' }, elements: [{ from: [6, 0, 6], to: [10, 16, 10], faces: { up: { texture: '#t' } } }] },
      'assets/test/models/block/side.json': { textures: { t: 'test:block/p' }, elements: [{ from: [7, 0, 0], to: [9, 16, 6], faces: { north: { texture: '#t' } } }] },
    };
    const r = await bakeBlockStates(['minecraft:air', 'test:thing_wall', 'test:fence', 'test:thing_wall[up=false]'], reader(files));
    expect(r.blocks[1]!.parts).toHaveLength(1);
    expect(r.blocks[2]!.parts).toHaveLength(1);
    expect(r.blocks[3]!.parts).toHaveLength(0);
  });
});
