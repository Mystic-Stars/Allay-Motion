// 结构里告示牌的文字（游戏的 AbstractSignRenderer、StandingSignRenderer、HangingSignRenderer）：
// 颜色和描边、每行的位置（字体坐标 → 方块坐标）、正反两面的朝向、只取第一行、拼图。
// 字体用测试里拼的位图字（A B C D 宽 1–4 列，前进宽度 2–5），期望值按游戏的变换另算。
import { describe, expect, it } from 'vitest';
import type { BakedBlock, BakedQuad, BlockEntityData } from '../../packages/assets/src/index';
import { withBlockEntities } from '../../packages/engine/src/block-entities';
import { signTextLayer, signTextStyle } from '../../packages/engine/src/sign-text';
import { stackGlyphSource, SUB } from '../../packages/engine/src/text';
import type { FontPayload } from '../../packages/template-sdk/src/index';

function font(): FontPayload {
  const data = new Uint8Array(16 * 16 * 4);
  for (let c = 0; c < 4; c++) {
    const cx = (c % 2) * 8;
    const cy = Math.floor(c / 2) * 8;
    for (let y = c; y < 7; y++) for (let x = 0; x <= c; x++) data.set([255, 255, 255, 255], ((cy + y) * 16 + cx + x) * 4);
  }
  return { kind: 'font', providers: [{ type: 'space', advances: [[0x20, 4]] }, { type: 'bitmap', ascent: 7, height: 8, rows: [[0x41, 0x42], [0x43, 0x44]], image: { width: 16, height: 16, data } }], skipped: [] };
}
const source = stackGlyphSource(font());

type Side = Extract<BlockEntityData, { kind: 'sign' }>['front'];
const side = (messages: [string, string, string, string], color: Side['color'] = 'black', glowing = false): Side => ({ messages, color, glowing });
const EMPTY = side(['', '', '', '']);
const signAt = (state: string): (BakedBlock | null)[] =>
  withBlockEntities([null, { state, name: state.replace(/\[.*$/, ''), parts: [], fullFaces: 0, fluid: null, fallback: 'entity', render: null }]);
const box = (q: BakedQuad) => {
  const xs = [0, 3, 6, 9].map((i) => q.pos[i]!);
  const ys = [1, 4, 7, 10].map((i) => q.pos[i]!);
  const zs = [2, 5, 8, 11].map((i) => q.pos[i]!);
  return { x: [Math.min(...xs), Math.max(...xs)], y: [Math.min(...ys), Math.max(...ys)], z: [Math.min(...zs), Math.max(...zs)] };
};
const near = (a: number[], b: number[], digits = 5) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i]!, digits));

describe('T-STR-SIGN 告示牌文字', () => {
  it('颜色：普通字是染料文字色 × 0.4、不描边；发光字用文字色、全亮、描边是 × 0.4；黑色发光字描边 #F0EBCC', () => {
    expect(signTextStyle({ color: 'black', glowing: false })).toEqual({ color: '#000000', outline: null, fullBright: false });
    expect(signTextStyle({ color: 'red', glowing: false })).toEqual({ color: '#660000', outline: null, fullBright: false });
    expect(signTextStyle({ color: 'red', glowing: true })).toEqual({ color: '#ff0000', outline: '#660000', fullBright: true });
    expect(signTextStyle({ color: 'black', glowing: true })).toEqual({ color: '#000000', outline: '#f0ebcc', fullBright: true });
    // light_blue 的文字色 0x9AC0CD × 0.4
    expect(signTextStyle({ color: 'light_blue', glowing: false }).color).toBe('#3d4c52');
  });

  it('立着的告示牌：第 0 行居中、格子顶在 y = −20 字体像素处，朝南、在板前 0.005 格；背面那行转半圈朝北', () => {
    const baked = signAt('minecraft:oak_sign[rotation=0,waterlogged=false]');
    const data: BlockEntityData = { kind: 'sign', front: side(['AB', '', '', '']), back: side(['', '', '', 'C']), waxed: false };
    const layer = signTextLayer({ blocks: [1] }, baked, [{ index: 0, data }], source, 'test:sign-text');
    const cell = layer.cells.get(0)!;
    // 板的部件在前，文字是后加的一个部件
    expect(cell.parts).toHaveLength(2);
    const quads = cell.parts[1]!.choices[0]!.quads;
    expect(quads.map((q) => q.dir)).toEqual(['south', 'north']);
    expect(quads.every((q) => q.texture === 'test:sign-text' && q.shade && q.tint === null)).toBe(true);
    // 正面 "AB"：宽 5 字体像素，x1 = trunc(−5 / 2) = −2；贴图四周留 2 字体像素（描边、阴影的边）
    const pad = 2;
    const s = 1 / 96;
    const f = box(quads[0]!);
    near(f.x, [0.5 + (-2 - pad) * s, 0.5 + (-2 - pad + 5 + 2 * pad) * s]);
    // y：方块 y = 0.5 + 1/3 − 字体 y / 96；格子顶 −20、高 8（基线以上 7、以下 1）
    near(f.y, [0.5 + 1 / 3 - (-20 + 8 + pad) * s, 0.5 + 1 / 3 - (-20 - pad) * s]);
    near(f.z, [0.5 + 0.046666667, 0.5 + 0.046666667]);
    // 背面第 3 行：y = 3 × 10 − 20 = 10，转了半圈 z 在板后面
    const b = box(quads[1]!);
    near(b.z, [0.5 - 0.046666667, 0.5 - 0.046666667]);
    near([b.y[1]!], [0.5 + 1 / 3 - (10 - pad) * s]);
    // 贴图：两行都拼进去了，有墨
    expect(layer.texture!.id).toBe('test:sign-text');
    expect(layer.texture!.pixels.some((v, i) => i % 4 === 3 && v === 255)).toBe(true);
    expect(layer.dropped).toBe(0);
  });

  it('发光字不吃明暗；挂墙的告示牌按 facing 转；悬挂的告示牌用 0.0140625 的比例、文字离板 0.073 格', () => {
    const glow: BlockEntityData = { kind: 'sign', front: side(['A', '', '', ''], 'lime', true), back: EMPTY, waxed: true };
    const wall = signTextLayer({ blocks: [1] }, signAt('minecraft:birch_wall_sign[facing=east,waterlogged=false]'), [{ index: 0, data: glow }], source, 't');
    const q = wall.cells.get(0)!.parts.at(-1)!.choices[0]!.quads[0]!;
    expect(q.shade).toBe(false);
    expect(q.dir).toBe('east');
    // 挂墙朝东：板贴在西墙上，文字面 x = 0.5 − 0.4375 + 0.046666667
    near(box(q).x, [0.5 - 0.4375 + 0.046666667, 0.5 - 0.4375 + 0.046666667]);
    const hanging = signTextLayer({ blocks: [1] }, signAt('minecraft:oak_hanging_sign[attached=false,rotation=8,waterlogged=false]'), [{ index: 0, data: glow }], source, 't');
    const h = hanging.cells.get(0)!.parts.at(-1)!.choices[0]!.quads[0]!;
    // rotation 8 转半圈：正面朝北，z = 0.5 − 0.073
    expect(h.dir).toBe('north');
    near(box(h).z, [0.5 - 0.073, 0.5 - 0.073]);
    // 行高 9：第 0 行格子顶在 y = −18；方块 y = 0.9375 − 0.3125 − 0.32 − 字体 y × 0.0140625
    near([box(h).y[1]!], [0.9375 - 0.3125 - 0.32 + (18 + 2) * 0.0140625]);
  });

  it('太长的行只画第一段（不超过行宽 90）；空的行、全空的告示牌不画；不是告示牌的格子跳过', () => {
    const long: BlockEntityData = { kind: 'sign', front: side(['D'.repeat(40), '   ', '', '']), back: EMPTY, waxed: false };
    const layer = signTextLayer({ blocks: [1] }, signAt('minecraft:oak_sign[rotation=0]'), [{ index: 0, data: long }], source, 't');
    const quads = layer.cells.get(0)!.parts.at(-1)!.choices[0]!.quads;
    expect(quads).toHaveLength(1);
    const w = (box(quads[0]!).x[1]! - box(quads[0]!).x[0]!) * 96 - 4;
    // D 前进 5：90 以内最多 18 个
    expect(w).toBeCloseTo(90, 5);
    expect(SUB).toBe(2);
    const blank: BlockEntityData = { kind: 'sign', front: EMPTY, back: EMPTY, waxed: false };
    expect(signTextLayer({ blocks: [1] }, signAt('minecraft:oak_sign[rotation=0]'), [{ index: 0, data: blank }], source, 't')).toEqual({ cells: new Map(), texture: null, dropped: 0 });
    const chest = signAt('minecraft:chest[facing=north,type=single]');
    expect(signTextLayer({ blocks: [1] }, chest, [{ index: 0, data: long }], source, 't').cells.size).toBe(0);
  });
});
