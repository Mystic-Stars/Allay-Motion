// 结构里的方块实体（F5 的模型按游戏的放法摊成方块面）：箱子（单、大、铜）、末影箱、潜影盒、床、旗帜、头颅。
// 期望值按游戏 26.1.2 的 ChestRenderer / ShulkerBoxRenderer / BedRenderer / BannerRenderer / SkullBlockRenderer 另算，
// 不从实现里抄：方块内的范围、朝向、相接面、贴图。
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, type BakedBlock, type BakedQuad, type ReadJson } from '../../packages/assets/src/index';
import { blockEntityCells, blockEntityQuads, drawnBlockEntity, withBlockEntities } from '../../packages/engine/src/block-entities';
import { planStructureMesh } from '../../packages/engine/src/structure-mesh';
import { parseStructurePayload } from '../../packages/engine/src/structure-payload';

type Box = { min: number[]; max: number[] };
function bounds(quads: readonly BakedQuad[]): Box {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const q of quads)
    for (let i = 0; i < 4; i++)
      for (let k = 0; k < 3; k++) {
        min[k] = Math.min(min[k]!, q.pos[i * 3 + k]!);
        max[k] = Math.max(max[k]!, q.pos[i * 3 + k]!);
      }
  return { min, max };
}
const near = (a: number[], b: number[], digits = 4) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));
const quadsOf = (state: string) => {
  const q = blockEntityQuads(state);
  expect(q).not.toBeNull();
  return q!;
};
const center = (q: BakedQuad) => [0, 1, 2].map((k) => (q.pos[k]! + q.pos[3 + k]! + q.pos[6 + k]! + q.pos[9 + k]!) / 4);
/** 面的几何法线（按 (0, 1, 2) 的绕向） */
function faceNormal(q: BakedQuad): number[] {
  const p = (i: number) => [q.pos[i * 3]!, q.pos[i * 3 + 1]!, q.pos[i * 3 + 2]!];
  const a = p(1).map((v, k) => v - p(0)[k]!);
  const b = p(2).map((v, k) => v - p(0)[k]!);
  const c = [a[1]! * b[2]! - a[2]! * b[1]!, a[2]! * b[0]! - a[0]! * b[2]!, a[0]! * b[1]! - a[1]! * b[0]!];
  const l = Math.hypot(...c) || 1;
  return c.map((v) => v / l);
}
const AXIS: Record<string, number[]> = { up: [0, 1, 0], down: [0, -1, 0], north: [0, 0, -1], south: [0, 0, 1], east: [1, 0, 0], west: [-1, 0, 0] };

describe('T-STR-BE 结构里的方块实体', () => {
  it('箱子朝北：箱体 14 × 14 像素、高 14（合上的盖），锁在北面 z ∈ [0, 1/16]；面都逆时针朝外', () => {
    const q = quadsOf('minecraft:chest[facing=north,type=single,waterlogged=false]');
    expect(new Set(q.map((x) => x.texture))).toEqual(new Set(['minecraft:entity/chest/normal']));
    const b = bounds(q);
    near(b.min, [1 / 16, 0, 0]);
    near(b.max, [15 / 16, 14 / 16, 15 / 16]);
    // 锁：x 7–9 像素，在北边
    const lock = q.filter((x) => center(x)[0]! > 7 / 16 && center(x)[0]! < 9 / 16 && center(x)[2]! < 1 / 16);
    expect(lock.length).toBeGreaterThan(0);
    for (const x of q) faceNormal(x).forEach((v, k) => expect(v).toBeCloseTo(AXIS[x.dir]![k]!, 4));
  });

  it('朝东的箱子转 −90°：锁在东面', () => {
    const q = quadsOf('minecraft:trapped_chest[facing=east,type=single]');
    expect(q[0]!.texture).toBe('minecraft:entity/chest/trapped');
    near(bounds(q).max, [1, 14 / 16, 15 / 16]);
  });

  it('大箱子：两半各宽 15 像素、用 _left / _right 的贴图，相接的那面不画；两半拼起来正好两格', () => {
    const left = quadsOf('minecraft:chest[facing=north,type=left]');
    const right = quadsOf('minecraft:chest[facing=north,type=right]');
    expect(left[0]!.texture).toBe('minecraft:entity/chest/normal_left');
    expect(right[0]!.texture).toBe('minecraft:entity/chest/normal_right');
    // 朝北转了半圈：左半（模型 x 0–15，不画西面）落在 x ∈ [1/16, 1]，相接的面在 x = 1，那里没有面
    near([bounds(left).min[0]!, bounds(left).max[0]!], [1 / 16, 1]);
    near([bounds(right).min[0]!, bounds(right).max[0]!], [0, 15 / 16]);
    expect(left.some((x) => x.dir === 'east' && Math.abs(center(x)[0]! - 1) < 1e-6)).toBe(false);
    expect(right.some((x) => x.dir === 'west' && Math.abs(center(x)[0]!) < 1e-6)).toBe(false);
  });

  it('铜箱子、末影箱的贴图；末影箱不分左右', () => {
    expect(quadsOf('minecraft:waxed_weathered_copper_chest[facing=south,type=right]')[0]!.texture).toBe('minecraft:entity/chest/copper_weathered_right');
    expect(quadsOf('minecraft:copper_chest[facing=south,type=single]')[0]!.texture).toBe('minecraft:entity/chest/copper');
    expect(quadsOf('minecraft:ender_chest[facing=south]')[0]!.texture).toBe('minecraft:entity/chest/ender');
  });

  it('潜影盒：整格（游戏缩了 0.9995）；朝下的翻过来，盖在下面', () => {
    const up = quadsOf('minecraft:red_shulker_box[facing=up]');
    expect(up[0]!.texture).toBe('minecraft:entity/shulker/shulker_red');
    const e = 0.0005 / 2;
    near(bounds(up).min, [e, e, e], 3);
    near(bounds(up).max, [1 - e, 1 - e, 1 - e], 3);
    expect(quadsOf('minecraft:shulker_box[facing=up]')[0]!.texture).toBe('minecraft:entity/shulker/shulker');
    // 盖（模型 lid，高 12 像素）：朝上时在上面，朝下时在下面。盖的顶面贴图在 uv (16, 0)–(32, 16)
    const lidTop = (q: BakedQuad[]) => q.find((x) => x.uv.every((v, i) => (i % 2 === 0 ? v >= 16 / 64 - 1e-6 && v <= 32 / 64 + 1e-6 : v >= 1 - 16 / 64 - 1e-6)))!;
    expect(center(lidTop(up))[1]).toBeGreaterThan(0.99);
    expect(center(lidTop(quadsOf('minecraft:red_shulker_box[facing=down]')))[1]).toBeLessThan(0.01);
  });

  it('床头朝北：床面在 y = 9/16、占满一格，床腿着地；床尾不画和床头相接的面', () => {
    const head = quadsOf('minecraft:red_bed[facing=north,occupied=false,part=head]');
    expect(head[0]!.texture).toBe('minecraft:entity/bed/red');
    const b = bounds(head);
    near(b.min, [0, 0, 0]);
    near(b.max, [1, 9 / 16, 1]);
    const top = head.filter((x) => x.dir === 'up' && Math.abs(center(x)[1]! - 9 / 16) < 1e-6);
    expect(top).toHaveLength(1);
    // 床头朝北：头在北边，和床尾相接的是南面（z = 1），那里没有面
    expect(head.some((x) => x.dir === 'south' && Math.abs(center(x)[2]! - 1) < 1e-6 && center(x)[1]! > 3 / 16)).toBe(false);
    const foot = quadsOf('minecraft:red_bed[facing=north,part=foot]');
    expect(foot.some((x) => x.dir === 'north' && Math.abs(center(x)[2]!) < 1e-6 && center(x)[1]! > 3 / 16)).toBe(false);
  });

  it('插地的旗帜：高 44 × 2/3 像素，旗面用 base 按底色染；挂墙的贴在南墙（朝北）', () => {
    const q = quadsOf('minecraft:lime_banner[rotation=0]');
    // 旗面往前斜了 0.0125π，顶上多出一点
    near([bounds(q).min[1]!, bounds(q).max[1]!], [0, (44 * 2) / 3 / 16], 2);
    const flag = q.filter((x) => x.texture === 'minecraft:entity/banner/base');
    expect(flag.length).toBe(6);
    expect(flag[0]!.tint).toEqual([0x80 / 255, 0xc7 / 255, 0x1f / 255]);
    expect(q.filter((x) => x.texture === 'minecraft:entity/banner/banner_base').length).toBe(12);
    const wall = quadsOf('minecraft:light_gray_wall_banner[facing=north]');
    // 没有旗杆：横杆和旗面，都在南边
    expect(wall.length).toBe(12);
    expect(bounds(wall).min[2]).toBeGreaterThan(0.8);
    expect(wall.find((x) => x.tint)!.tint).toEqual([0x9d / 255, 0x9d / 255, 0x97 / 255]);
  });

  it('头颅：插地的 rotation 0 脸朝北（朝南看的玩家放的，脸冲着玩家）、8 × 8 × 8 像素在格子中间；挂墙的朝北，往南墙靠 1/4 格、离地 1/4', () => {
    const ground = quadsOf('minecraft:zombie_head[rotation=0]');
    expect(ground[0]!.texture).toBe('minecraft:entity/zombie/zombie');
    // 帽子层四周（连下面）大 0.25 像素
    near(bounds(ground).min, [0.25 - 0.25 / 16, -0.25 / 16, 0.25 - 0.25 / 16]);
    // 脸（贴图 (8, 8)–(16, 16)）
    const isFace = (x: BakedQuad) => x.uv.every((v, i) => (i % 2 === 0 ? v >= 8 / 64 - 1e-6 && v <= 16 / 64 + 1e-6 : v >= 1 - 16 / 64 - 1e-6 && v <= 1 - 8 / 64 + 1e-6));
    expect(ground.filter(isFace).map((x) => x.dir)).toEqual(['north']);
    const wall = quadsOf('minecraft:skeleton_wall_skull[facing=north]');
    expect(wall[0]!.texture).toBe('minecraft:entity/skeleton/skeleton');
    const b = bounds(wall);
    near(b.min, [0.25, 0.25, 0.5]);
    near(b.max, [0.75, 0.75, 1]);
    // 骷髅头的贴图 64 × 32：脸在 v ∈ [8/32, 16/32]
    expect(wall.filter((x) => x.uv.every((v, i) => (i % 2 === 0 ? v >= 8 / 64 - 1e-6 && v <= 16 / 64 + 1e-6 : v >= 1 - 16 / 32 - 1e-6 && v <= 1 - 8 / 32 + 1e-6))).map((x) => x.dir)).toEqual(['north']);
    // 转 −22.5° 的倍数：rotation 4（朝西看的玩家放的）脸朝东
    expect(quadsOf('minecraft:creeper_head[rotation=4]').filter((x) => x.uv.every((v, i) => (i % 2 === 0 ? v >= 8 / 64 - 1e-6 && v <= 16 / 64 + 1e-6 : v >= 1 - 16 / 32 - 1e-6 && v <= 1 - 8 / 32 + 1e-6))).map((x) => x.dir)).toEqual(['east']);
    expect(quadsOf('minecraft:dragon_wall_head[facing=east]').length).toBeGreaterThan(30);
  });

  it('不认识的名字不换；withBlockEntities 只换宿主交过来的（fallback entity / hidden）', () => {
    expect(blockEntityQuads('minecraft:stone')).toBeNull();
    expect(blockEntityQuads('minecraft:tinted_bed[part=head]')).toBeNull();
    const chest: BakedBlock = { state: 'minecraft:chest[facing=north]', name: 'minecraft:chest', parts: [], fullFaces: 0, fluid: null, fallback: 'entity', render: null };
    const other: BakedBlock = { ...chest, state: 'test:willow_sign[rotation=0]', name: 'test:willow_sign', fallback: 'hidden' };
    const out = withBlockEntities([null, chest, other]);
    expect(out[0]).toBeNull();
    expect(out[1]!.parts[0]!.choices[0]!.quads.length).toBeGreaterThan(0);
    expect(out[2]).toBe(other);
  });

  it('宿主：原版的方块实体（含告示牌）给空的部件、fallback entity；模组的告示牌用粒子贴图画成整方块', async () => {
    const files: Record<string, unknown> = {
      'assets/minecraft/blockstates/red_banner.json': { variants: { '': { model: 'minecraft:block/banner' } } },
      'assets/minecraft/blockstates/player_wall_head.json': { variants: { '': { model: 'minecraft:block/skull' } } },
      'assets/minecraft/blockstates/blue_shulker_box.json': { variants: { '': { model: 'minecraft:block/blue_shulker_box' } } },
      'assets/minecraft/blockstates/oak_sign.json': { variants: { '': { model: 'minecraft:block/oak_sign' } } },
      'assets/minecraft/models/block/banner.json': { textures: { particle: 'minecraft:block/oak_planks' } },
      'assets/minecraft/models/block/skull.json': { textures: { particle: 'minecraft:block/soul_sand' } },
      'assets/minecraft/models/block/blue_shulker_box.json': { textures: { particle: 'minecraft:block/blue_shulker_box' } },
      'assets/minecraft/models/block/oak_sign.json': { textures: { particle: 'minecraft:block/oak_planks' } },
      'assets/test/blockstates/willow_sign.json': { variants: { '': { model: 'test:block/willow_sign' } } },
      'assets/test/models/block/willow_sign.json': { textures: { particle: 'minecraft:block/oak_planks' } },
    };
    const read: ReadJson = async (p) => files[p] ?? null;
    const r = await bakeBlockStates(['minecraft:air', 'minecraft:red_banner[rotation=3]', 'minecraft:player_wall_head[facing=west]', 'minecraft:blue_shulker_box[facing=up]', 'minecraft:oak_sign[rotation=0]', 'test:willow_sign[rotation=0]'], read);
    expect(r.blocks.map((b) => b?.fallback)).toEqual([undefined, 'entity', 'entity', 'entity', 'entity', 'particle']);
    expect(r.blocks.slice(1, 5).every((b) => b!.parts.length === 0)).toBe(true);
    const drawn = withBlockEntities(r.blocks);
    expect(drawn.slice(1, 5).every((b) => b!.parts[0]!.choices[0]!.quads.length > 0)).toBe(true);
    expect(drawn[5]!.parts).toEqual(r.blocks[5]!.parts);
    expect(drawn[5]!.parts[0]!.choices[0]!.quads).toHaveLength(6);
  });

  it('潮涌核心：6 × 6 × 6 的壳在格子正中；钟身挂在 (8, 12, 8)，口在 y = 4', () => {
    const c = quadsOf('minecraft:conduit[waterlogged=true]');
    expect(c[0]!.texture).toBe('minecraft:entity/conduit/base');
    near(bounds(c).min, [5 / 16, 5 / 16, 5 / 16]);
    near(bounds(c).max, [11 / 16, 11 / 16, 11 / 16]);
    const b = quadsOf('minecraft:bell[attachment=floor,facing=north,powered=false]');
    expect(b[0]!.texture).toBe('minecraft:entity/bell/bell_body');
    near(bounds(b).min, [4 / 16, 4 / 16, 4 / 16]);
    near(bounds(b).max, [12 / 16, 13 / 16, 12 / 16]);
  });

  it('饰纹陶罐：四面是素面贴图、底和瓶颈是 base；朝北放的正面（front）朝南', () => {
    const q = quadsOf('minecraft:decorated_pot[cracked=false,facing=north,waterlogged=false]');
    const side = q.filter((x) => x.texture === 'minecraft:entity/decorated_pot/decorated_pot_side');
    expect(side).toHaveLength(4);
    expect(q.filter((x) => x.texture === 'minecraft:entity/decorated_pot/decorated_pot_base').length).toBeGreaterThan(10);
    const b = bounds(q);
    near(b.min, [1 / 16, 0, 1 / 16], 3);
    near(b.max, [15 / 16, 19.9 / 16, 15 / 16], 3);
    // 四面各朝一个方向
    expect(new Set(side.map((x) => x.dir))).toEqual(new Set(['north', 'south', 'east', 'west']));
    for (const x of side) faceNormal(x).forEach((v, k) => expect(v).toBeCloseTo(AXIS[x.dir]![k]!, 4));
  });

  it('铜傀儡雕像：脚着地、鼻子朝着 facing；氧化程度换贴图，四种姿势', () => {
    const q = quadsOf('minecraft:copper_golem_statue[copper_golem_pose=standing,facing=north,waterlogged=false]');
    expect(q[0]!.texture).toBe('minecraft:entity/copper_golem/copper_golem');
    const b = bounds(q);
    expect(b.min[1]).toBeCloseTo(0, 4);
    // 站着：身子 5 + 6、头 5 + 天线 8 像素
    expect(b.max[1]).toBeCloseTo(24 / 16 + 0.015 / 16, 2);
    // 鼻子（贴图 (56, 0) 起）在北边
    const nose = q.filter((x) => x.uv.every((v, i) => (i % 2 === 0 ? v >= 56 / 64 - 1e-6 : v >= 1 - 5 / 64 - 1e-6)));
    expect(nose.length).toBeGreaterThan(0);
    expect(Math.min(...nose.map((x) => center(x)[2]!))).toBeLessThan(0.5 - 5 / 16);
    expect(quadsOf('minecraft:waxed_oxidized_copper_golem_statue[copper_golem_pose=star,facing=east]')[0]!.texture).toBe('minecraft:entity/copper_golem/copper_golem_oxidized');
    for (const pose of ['running', 'sitting', 'star']) expect(bounds(quadsOf(`minecraft:copper_golem_statue[copper_golem_pose=${pose},facing=south]`)).min[1]).toBeGreaterThan(-0.05);
  });

  it('宿主：钟的架子照常烘焙、fallback 也是 entity，引擎把钟身加在后面', () => {
    const bell: BakedBlock = { state: 'minecraft:bell[attachment=floor,facing=north]', name: 'minecraft:bell', parts: [{ choices: [{ weight: 1, quads: [] }] }], fullFaces: 0, fluid: null, fallback: 'entity', render: null };
    const out = withBlockEntities([bell])[0]!;
    expect(out.parts).toHaveLength(2);
    expect(out.parts[1]!.choices[0]!.quads[0]!.texture).toBe('minecraft:entity/bell/bell_body');
  });
});

describe('T-STR-BE 方块实体的数据（旗帜图案、陶片）', () => {
  it('旗帜：图案按顺序叠在旗面上、按染料颜色染，第 k 层沿法线往外挪 k/256 格；挂墙的一样', () => {
    const plain = quadsOf('minecraft:red_banner[rotation=0]');
    const q = blockEntityQuads('minecraft:red_banner[rotation=0]', { kind: 'banner', patterns: [{ pattern: 'creeper', color: 'black' }, { pattern: 'border', color: 'yellow' }] })!;
    // 旗面一个盒子 6 个面，每层也是 6 个
    expect(q.length).toBe(plain.length + 12);
    const creeper = q.filter((x) => x.texture === 'minecraft:entity/banner/creeper');
    const border = q.filter((x) => x.texture === 'minecraft:entity/banner/border');
    expect(creeper).toHaveLength(6);
    expect(border[0]!.tint).toEqual([0xfe / 255, 0xd8 / 255, 0x3d / 255]);
    // 旗面正面（朝北，rotation 0 的旗帜正面朝南看的玩家）：本体、第 1 层、第 2 层依次往外
    const front = (list: BakedQuad[]) => list.filter((x) => x.dir === 'north').sort((a, b) => center(a)[1]! - center(b)[1]!).at(-1)!;
    const z0 = center(front(q.filter((x) => x.texture === 'minecraft:entity/banner/base')))[2]!;
    expect(z0 - center(front(creeper))[2]!).toBeCloseTo(1 / 256, 5);
    expect(z0 - center(front(border))[2]!).toBeCloseTo(2 / 256, 5);
    const wall = blockEntityQuads('minecraft:red_wall_banner[facing=south]', { kind: 'banner', patterns: [{ pattern: 'creeper', color: 'black' }] })!;
    expect(wall.filter((x) => x.texture === 'minecraft:entity/banner/creeper')).toHaveLength(6);
  });

  it('饰纹陶罐：陶片按 back、left、right、front 换那一面的图案，砖和空的是素面', () => {
    const q = blockEntityQuads('minecraft:decorated_pot[facing=north]', { kind: 'decorated_pot', sherds: ['minecraft:brick', 'minecraft:angler_pottery_sherd', 'minecraft:brick', 'minecraft:skull_pottery_sherd'] })!;
    const tex = (t: string) => q.filter((x) => x.texture === `minecraft:entity/decorated_pot/${t}`);
    expect(tex('angler_pottery_pattern')).toHaveLength(1);
    expect(tex('decorated_pot_side')).toHaveLength(2);
    // 朝北放：front 朝南
    expect(tex('skull_pottery_pattern').map((x) => x.dir)).toEqual(['south']);
    expect(tex('angler_pottery_pattern').map((x) => x.dir)).toEqual(['west']);
  });

  it('画面用的数据：旗帜只留原版命名空间的图案（去掉 minecraft:），陶罐的陶片照抄，告示牌、头颅、容器的名字不画', () => {
    expect(drawnBlockEntity({ kind: 'banner', patterns: [{ pattern: 'minecraft:creeper', color: 'black' }, { pattern: 'mod:wave', color: 'red' }] })).toEqual({ kind: 'banner', patterns: [{ pattern: 'creeper', color: 'black' }] });
    expect(drawnBlockEntity({ kind: 'banner', patterns: [] })).toBeNull();
    const sherds = ['minecraft:brick', 'minecraft:brick', 'minecraft:brick', 'minecraft:arms_up_pottery_sherd'] as [string, string, string, string];
    expect(drawnBlockEntity({ kind: 'decorated_pot', sherds })).toEqual({ kind: 'decorated_pot', sherds });
    const side = { messages: ['', '', '', ''] as [string, string, string, string], color: 'black' as const, glowing: false };
    expect(drawnBlockEntity({ kind: 'sign', front: side, back: side, waxed: false })).toBeNull();
    expect(drawnBlockEntity({ kind: 'skull', profileName: 'x' })).toBeNull();
    expect(drawnBlockEntity({ kind: 'chest', customName: 'x' })).toBeNull();
  });

  it('格子自己的烘焙结果：同样的数据共用，只换方块实体；结构载荷带 blockEntities 时网格按格子画图案', () => {
    const data = {
      formatVersion: 1,
      id: 'minecraft:test/banners',
      format: 'nbt',
      name: 'banners',
      size: [3, 1, 1],
      palette: ['minecraft:air', 'minecraft:red_banner[rotation=0]', 'minecraft:stone'],
      blocks: Uint16Array.from([1, 1, 2]),
      dataVersion: null,
      stats: { solid: 3, distinctStates: 2 },
      warnings: [],
      blockEntities: [
        { index: 0, data: { kind: 'banner', patterns: [{ pattern: 'minecraft:creeper', color: 'black' }] } },
        // 石头不是方块实体：跳过
        { index: 2, data: { kind: 'banner', patterns: [{ pattern: 'minecraft:creeper', color: 'black' }] } },
      ],
    };
    const banner: BakedBlock = { state: 'minecraft:red_banner[rotation=0]', name: 'minecraft:red_banner', parts: [], fullFaces: 0, fluid: null, fallback: 'entity', render: null };
    const stone: BakedBlock = { state: 'minecraft:stone', name: 'minecraft:stone', parts: [], fullFaces: 0, fluid: null, fallback: null, render: null };
    const loaded = parseStructurePayload({ data, baked: [null, banner, stone], warnings: [] });
    expect([...loaded.cells.keys()]).toEqual([0]);
    const plan = planStructureMesh(loaded.data, loaded.baked, { renderOf: () => 'cutout', cells: loaded.cells });
    const creeper = plan.groups.find((g) => g.texture === 'minecraft:entity/banner/creeper')!;
    // 只有第 0 格的旗帜有图案（6 个面），第 1 格是素的
    expect(creeper.quadCount).toBe(6);
    for (let i = 0; i < creeper.positions.length; i += 3) expect(creeper.positions[i]!).toBeLessThan(1);
    const twice = blockEntityCells({ blocks: [1, 1] }, loaded.baked, [
      { index: 0, data: { kind: 'banner', patterns: [{ pattern: 'minecraft:creeper', color: 'black' }] } },
      { index: 1, data: { kind: 'banner', patterns: [{ pattern: 'minecraft:creeper', color: 'black' }] } },
    ]);
    expect(twice.get(0)).toBe(twice.get(1));
  });

  it('带数据时只换最后一个部件（实体模型的面），前面的方块模型的面（钟的架子）留着', () => {
    const frame = { choices: [{ weight: 1, quads: [] }] };
    const pot: BakedBlock = { state: 'minecraft:decorated_pot[facing=north]', name: 'minecraft:decorated_pot', parts: [frame, { choices: [{ weight: 1, quads: [] }] }], fullFaces: 0, fluid: null, fallback: 'entity', render: null };
    const cells = blockEntityCells({ blocks: [1] }, [null, pot], [{ index: 0, data: { kind: 'decorated_pot', sherds: ['minecraft:brick', 'minecraft:brick', 'minecraft:brick', 'minecraft:skull_pottery_sherd'] } }]);
    const parts = cells.get(0)!.parts;
    expect(parts).toHaveLength(2);
    expect(parts[0]).toBe(frame);
    expect(parts[1]!.choices[0]!.quads.some((q) => q.texture === 'minecraft:entity/decorated_pot/skull_pottery_pattern')).toBe(true);
  });
});

describe('T-STR-BE 附魔台和讲台上的书', () => {
  it('附魔台：书合着、绕 z 转 80°，书脊在格子正中、高 0.85；整本书在台面（12/16）以上', () => {
    const q = quadsOf('minecraft:enchanting_table');
    expect(q[0]!.texture).toBe('minecraft:entity/enchantment/enchanting_table_book');
    const b = bounds(q);
    const c = Math.cos((80 * Math.PI) / 180);
    const sn = Math.sin((80 * Math.PI) / 180);
    // 合着的书：模型 x 0–6、y −5–5、z −1–1 像素
    near(b.min, [0.5 + (-5 * sn) / 16, 0.85 + (-5 * c) / 16, 0.5 - 1 / 16], 3);
    near(b.max, [0.5 + (6 * c + 5 * sn) / 16, 0.85 + (6 * sn + 5 * c) / 16, 0.5 + 1 / 16], 3);
    expect(b.min[1]).toBeGreaterThan(12 / 16);
  });

  it('讲台：没有书不画；有书时按 facing 的顺时针方向转，朝东的是朝北的转 −90°', () => {
    expect(blockEntityQuads('minecraft:lectern[facing=north,has_book=false,powered=false]')).toBeNull();
    const n = bounds(quadsOf('minecraft:lectern[facing=north,has_book=true,powered=false]'));
    const e = bounds(quadsOf('minecraft:lectern[facing=east,has_book=true,powered=false]'));
    // 书在讲台斜面上方
    expect(n.min[1]).toBeGreaterThan(0.75);
    // 绕 (0.5, ·, 0.5) 转 −90°（从上往下看顺时针）：(x, z) → (1 − z, x)
    near([e.min[0]!, e.max[0]!, e.min[2]!, e.max[2]!], [1 - n.max[2]!, 1 - n.min[2]!, n.min[0]!, n.max[0]!], 3);
    near([e.min[1]!, e.max[1]!], [n.min[1]!, n.max[1]!], 4);
  });

  it('宿主：讲台、附魔台的方块模型照常烘焙、fallback 是 entity，引擎把书加在后面', async () => {
    const el = { from: [0, 0, 0], to: [16, 12, 16], faces: { up: { texture: '#top' } } };
    const files: Record<string, unknown> = {
      'assets/minecraft/blockstates/enchanting_table.json': { variants: { '': { model: 'minecraft:block/enchanting_table' } } },
      'assets/minecraft/models/block/enchanting_table.json': { textures: { top: 'minecraft:block/obsidian', particle: 'minecraft:block/obsidian' }, elements: [el] },
    };
    const read: ReadJson = async (p) => files[p] ?? null;
    const r = await bakeBlockStates(['minecraft:air', 'minecraft:enchanting_table'], read);
    const table = r.blocks[1]!;
    expect(table.fallback).toBe('entity');
    expect(table.parts).toHaveLength(1);
    const drawn = withBlockEntities(r.blocks)[1]!;
    expect(drawn.parts).toHaveLength(2);
    expect(drawn.parts[1]!.choices[0]!.quads[0]!.texture).toBe('minecraft:entity/enchantment/enchanting_table_book');
  });
});

describe('T-STR-BE 告示牌', () => {
  it('立着的：2/3 大，板 24 × 12 像素在 y 7–13 × 2/3 处，杆着地；贴图按木头', () => {
    const q = quadsOf('minecraft:cherry_sign[rotation=0,waterlogged=false]');
    expect(q[0]!.texture).toBe('minecraft:entity/signs/cherry');
    const b = bounds(q);
    near(b.min, [0, 0, 0.5 - 1 / 24]);
    near(b.max, [1, 0.5 + (14 * 2) / 3 / 16, 0.5 + 1 / 24]);
  });

  it('挂墙的朝北：贴在南边的墙上（z 0.896–0.979），离地 0.271–0.771，没有杆', () => {
    const b = bounds(quadsOf('minecraft:oak_wall_sign[facing=north,waterlogged=false]'));
    const s = 2 / 3 / 16;
    near(b.min, [0, 0.5 - 0.3125 + 2 * s, 0.5 + 0.4375 - s]);
    near(b.max, [1, 0.5 - 0.3125 + 14 * s, 0.5 + 0.4375 + s]);
  });

  it('悬挂的：吊顶的板在 0–10/16、链子到顶；attached 的是 V 形链子；挂墙的有 16 像素宽的横木；贴图在 hanging/ 下', () => {
    const ceiling = quadsOf('minecraft:spruce_hanging_sign[attached=false,rotation=0,waterlogged=false]');
    expect(ceiling[0]!.texture).toBe('minecraft:entity/signs/hanging/spruce');
    const b = bounds(ceiling);
    expect(b.min[1]).toBeCloseTo(0, 4);
    expect(b.max[1]).toBeCloseTo(1, 4);
    // 链子转了 ±45°：3 像素宽的面片在 z 方向伸出 1.5 × √½ 像素，比板（1 像素）多
    near([b.min[2]!, b.max[2]!], [0.5 - (1.5 * Math.SQRT1_2) / 16, 0.5 + (1.5 * Math.SQRT1_2) / 16], 3);
    // V 形链子是一张 12 × 6 的面片（贴图 (14, 6) 起），只有 attached 的有
    const vChain = (q: BakedQuad[]) => q.filter((x) => x.uv.every((v, i) => (i % 2 === 0 ? v >= 14 / 64 - 1e-6 && v <= 26 / 64 + 1e-6 : v >= 1 - 12 / 32 - 1e-6 && v <= 1 - 6 / 32 + 1e-6)));
    expect(vChain(quadsOf('minecraft:spruce_hanging_sign[attached=true,rotation=0,waterlogged=false]')).length).toBeGreaterThan(0);
    expect(vChain(ceiling)).toHaveLength(0);
    const wall = bounds(quadsOf('minecraft:bamboo_wall_hanging_sign[facing=east,waterlogged=false]'));
    // 横木 16 × 4：转到朝东以后沿 z 方向满一格、x 方向 4 像素
    near([wall.min[2]!, wall.max[2]!, wall.min[0]!, wall.max[0]!], [0, 1, 0.5 - 2 / 16, 0.5 + 2 / 16], 3);
  });

  it('不认识的木头（模组的）不画', () => {
    expect(blockEntityQuads('minecraft:willow_sign[rotation=0]')).toBeNull();
  });
});

describe('T-STR-BE 刷怪笼里的生物', () => {
  const mob = (state: string, entity: string) => blockEntityQuads(state, { kind: 'spawner', entity });
  it('僵尸：缩到 0.53125 / 1.95，脚在 (0.5, 0.2, 0.5)、往北仰 30°（头顶在 y ≈ 0.2 + 2s·cos 30°），左右居中；整个在笼子里', () => {
    const q = mob('minecraft:spawner', 'minecraft:zombie')!;
    expect(q.every((x) => x.texture === 'minecraft:entity/zombie/zombie')).toBe(true);
    const s = 0.53125 / 1.95;
    const b = bounds(q);
    expect((b.min[0]! + b.max[0]!) / 2).toBeCloseTo(0.5, 2);
    // 头顶（模型 y 32 像素 = 2 格，头 8 像素深）：转 −30° 后 y = 0.2 + s(2 cos 30° + 4/16 · sin 30°) 左右
    expect(b.max[1]!).toBeGreaterThan(0.2 + 2 * s * 0.85);
    expect(b.max[1]!).toBeLessThan(0.2 + 2 * s * 1.0);
    // 仰的方向：头往北（−z）
    expect(b.min[2]!).toBeLessThan(0.5 - 2 * s * 0.45);
    for (let k = 0; k < 3; k++) {
      expect(b.min[k]!).toBeGreaterThan(0);
      expect(b.max[k]!).toBeLessThan(1);
    }
  });

  it('试炼刷怪笼一样；蜘蛛按 1.4 缩、眼睛那层不画；史莱姆画外面半透明的一层；没有 minecraft: 也认', () => {
    const z1 = bounds(mob('minecraft:spawner', 'minecraft:zombie')!);
    const z2 = bounds(mob('minecraft:trial_spawner[ominous=false,trial_spawner_state=waiting_for_players]', 'zombie')!);
    near(z2.min, z1.min, 5);
    near(z2.max, z1.max, 5);
    const spider = mob('minecraft:spawner', 'minecraft:spider')!;
    expect(new Set(spider.map((x) => x.texture))).toEqual(new Set(['minecraft:entity/spider/spider']));
    const sb = bounds(spider);
    // 蜘蛛宽 1.4 格（模型 x 范围约 ±15 像素的腿）：缩完不出笼子
    expect(sb.max[0]! - sb.min[0]!).toBeLessThan(1);
    const slime = mob('minecraft:spawner', 'minecraft:slime')!;
    expect(new Set(slime.map((x) => x.texture)).size).toBeGreaterThanOrEqual(1);
    const sl = bounds(slime);
    expect((sl.min[0]! + sl.max[0]!) / 2).toBeCloseTo(0.5, 2);
    expect(sl.max[1]!).toBeLessThan(1);
  });

  it('没有数据、不认识的生物（没有模型的）不画；格子带数据时生物加在笼子后面，笼子留着', () => {
    expect(blockEntityQuads('minecraft:spawner')).toBeNull();
    expect(mob('minecraft:spawner', 'minecraft:no_such_mob')).toBeNull();
    expect(mob('minecraft:spawner', 'minecraft:chest')).toBeNull();
    const cage = { choices: [{ weight: 1, quads: [] }] };
    const spawner: BakedBlock = { state: 'minecraft:spawner', name: 'minecraft:spawner', parts: [cage], fullFaces: 0, fluid: null, fallback: 'entity', render: null };
    expect(withBlockEntities([spawner])[0]).toBe(spawner);
    const cells = blockEntityCells({ blocks: [1] }, [null, spawner], [{ index: 0, data: { kind: 'spawner', entity: 'minecraft:skeleton' } }]);
    const parts = cells.get(0)?.parts ?? [];
    expect(drawnBlockEntity({ kind: 'trial_spawner' })).toBeNull();
    expect(drawnBlockEntity({ kind: 'trial_spawner', entity: 'minecraft:breeze' })).toEqual({ kind: 'spawner', entity: 'minecraft:breeze' });
    expect(parts).toHaveLength(2);
    expect(parts[0]).toBe(cage);
    expect(parts[1]!.choices[0]!.quads[0]!.texture).toBe('minecraft:entity/skeleton/skeleton');
  });
});
