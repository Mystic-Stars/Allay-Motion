// T-STR-PRM-1（docs/structures.md 6.1、11）：structure 参数类型和两边结构 ID 规则的一致性；载荷校验。
// 参数值的清洗另见 T-TPL-2（17 种参数类型的通用用例里有 structure）。
import { describe, expect, it } from 'vitest';
import { StructureIdSchema, BakedBlocksSchema } from '../../packages/assets/src/index';
import { isStructureId, ParamDefSchema, sanitizeParams, StructurePayloadSchema } from '../../packages/template-sdk/src/index';
import { parseStructurePayload } from '../../packages/engine/src/structure-payload';

const SAMPLES = [
  'minecraft:trial_chambers/chamber/chamber_1',
  'minecraft:empty',
  'minecraft:village/plains/houses/plains_small_house_10',
  'minecraft:a/b.c',
  'user:0123456789abcdef0123456789abcdef',
  'user:0123456789ABCDEF0123456789abcdef',
  'user:abc',
  'minecraft:../x',
  'minecraft:a/./b',
  'minecraft:a/.hidden',
  'minecraft:a//b',
  'minecraft:A',
  'minecraft:',
  'other:a',
  `minecraft:${'a'.repeat(300)}`,
  '',
];

describe('T-STR-PRM-1 structure 参数', () => {
  it('template-sdk 和 @allay/assets 的结构 ID 规则逐个样本一致', () => {
    for (const s of SAMPLES) expect([s, isStructureId(s)]).toEqual([s, StructureIdSchema.safeParse(s).success]);
  });

  it('manifest：默认值必须是结构 ID；allowImport 可选', () => {
    const base = { key: 'house', label: 'House', type: 'structure' };
    expect(ParamDefSchema.safeParse({ ...base, default: 'minecraft:village/plains/houses/plains_small_house_1' }).success).toBe(true);
    expect(ParamDefSchema.safeParse({ ...base, default: 'user:0123456789abcdef0123456789abcdef', allowImport: false }).success).toBe(true);
    expect(ParamDefSchema.safeParse({ ...base, default: 'minecraft:../x' }).success).toBe(false);
    expect(ParamDefSchema.safeParse({ ...base, default: 'C:/a.nbt' }).success).toBe(false);
  });

  it('清洗：合法的保留（不论这台电脑上有没有），不合法的回到默认', () => {
    const defs = [ParamDefSchema.parse({ key: 'house', label: 'House', type: 'structure', default: 'minecraft:empty' })];
    expect(sanitizeParams(defs, { house: 'user:ffffffffffffffffffffffffffffffff' })).toEqual({ house: 'user:ffffffffffffffffffffffffffffffff' });
    expect(sanitizeParams(defs, { house: '../../etc' })).toEqual({ house: 'minecraft:empty' });
    expect(sanitizeParams(defs, {})).toEqual({ house: 'minecraft:empty' });
  });
});

describe('结构载荷的校验（宿主 → 引擎 Worker）', () => {
  const data = {
    formatVersion: 1,
    id: 'minecraft:test/a',
    format: 'nbt',
    name: 'a',
    size: [1, 1, 1],
    palette: ['minecraft:air', 'minecraft:stone'],
    blocks: Uint16Array.from([1]),
    dataVersion: null,
    stats: { solid: 1, distinctStates: 1 },
    warnings: [],
  };
  const quad = { pos: [0, 1, 0, 0, 1, 1, 1, 1, 1, 1, 1, 0], uv: [0, 1, 0, 0, 1, 0, 1, 1], texture: 'minecraft:block/stone', cull: 'up', dir: 'up', tint: null, shade: true };
  const stone = { state: 'minecraft:stone', name: 'minecraft:stone', parts: [{ choices: [{ weight: 1, quads: [quad] }] }], fullFaces: 63, fluid: null, fallback: null, render: null };

  it('合法的通过；外形由 template-sdk 定', () => {
    const payload = { kind: 'structure', data, baked: [null, stone], warnings: ['w'] };
    expect(StructurePayloadSchema.safeParse(payload).success).toBe(true);
    expect(parseStructurePayload(payload).baked[1]!.name).toBe('minecraft:stone');
  });

  it('烘焙结果和调色板不等长、面坐标越界、未知字段：拒绝', () => {
    expect(() => parseStructurePayload({ data, baked: [null], warnings: [] })).toThrow();
    expect(BakedBlocksSchema.safeParse([null, { ...stone, parts: [{ choices: [{ weight: 1, quads: [{ ...quad, pos: [...quad.pos.slice(1), 99] }] }] }] }]).success).toBe(false);
    expect(BakedBlocksSchema.safeParse([null, { ...stone, extra: 1 }]).success).toBe(false);
    expect(() => parseStructurePayload({ data: { ...data, blocks: Uint16Array.from([5]) }, baked: [null, stone], warnings: [] })).toThrow();
  });
});
