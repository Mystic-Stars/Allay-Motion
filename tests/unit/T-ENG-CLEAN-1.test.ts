import { describe, expect, it } from 'vitest';
import { cleanSkin, cleanTexture } from '../../packages/engine/src/clean-texture';

const SIZE = 16;
type Rgb = readonly [number, number, number];
const paint = (at: (x: number, y: number) => Rgb | null) =>
  Uint8Array.from(Array.from({ length: SIZE * SIZE }, (_, i) => {
    const c = at(i % SIZE, Math.floor(i / SIZE));
    return c ? [...c, 255] : [0, 0, 0, 0];
  }).flat());
const noise = (x: number, y: number) => ((x * 73 + y * 151 + x * y * 37) % 41) - 20;
const at = (p: Uint8Array, x: number, y: number) => [...p.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)];
const shades = (p: Uint8Array) => {
  const n = new Map<string, number>();
  for (let i = 0; i < p.length; i += 4) n.set(p.subarray(i, i + 3).join(), (n.get(p.subarray(i, i + 3).join()) ?? 0) + 1);
  return [...n.values()].sort((a, b) => b - a);
};
const stone = paint((x, y) => [125 + noise(x, y), 125 + noise(x, y), 125 + noise(x, y)]);

describe('T-ENG-CLEAN-1 净面贴图', () => {
  it('碎噪点压成一种底色加零星几个点，不改传进来的，重复算结果一样', () => {
    const before = stone.slice();
    const out = cleanTexture(stone, SIZE, SIZE, 1);
    expect(shades(out).length).toBeLessThanOrEqual(3);
    expect(shades(out)[0]).toBeGreaterThan(SIZE * SIZE * 0.9);
    expect(shades(out).length).toBeGreaterThan(1);
    expect(stone).toEqual(before);
    expect(cleanTexture(stone, SIZE, SIZE, 1)).toEqual(out);
  });

  it('木板缝和成块的矿点留着', () => {
    const planks = cleanTexture(paint((x, y) => (y % 4 === 3 ? [95, 70, 40] : [165 + noise(x, y) / 2, 130 + noise(x, y) / 2, 80 + noise(x, y) / 2])), SIZE, SIZE, 1);
    for (let x = 0; x < SIZE; x++) expect(at(planks, x, 3)[0]!).toBeLessThan(at(planks, x, 1)[0]! - 40);
    const ore = cleanTexture(paint((x, y) => (x >= 5 && x < 8 && y >= 5 && y < 7 ? [90, 235, 225] : [125 + noise(x, y), 125 + noise(x, y), 125 + noise(x, y)])), SIZE, SIZE, 1);
    expect(at(ore, 6, 5)).toEqual([90, 235, 225, 255]);
  });

  it('草方块侧面的草和土各是各的颜色', () => {
    const side = cleanTexture(paint((x, y) => (y < 4 ? [100 + noise(x, y) / 2, 160 + noise(x, y) / 2, 70] : [134 + noise(x, y) / 2, 96 + noise(x, y) / 2, 67])), SIZE, SIZE, 1);
    expect(at(side, 8, 1)[1]!).toBeGreaterThan(at(side, 8, 1)[0]! + 30);
    expect(at(side, 8, 10)[0]!).toBeGreaterThan(at(side, 8, 10)[1]! + 20);
  });

  it('透明的地方照旧，树叶填实；amount 是和原图混合的比例', () => {
    const leaves = paint((x, y) => ((x + y) % 5 === 0 ? null : [70, 130 + noise(x, y), 50]));
    expect(at(cleanTexture(leaves, SIZE, SIZE, 1), 0, 0)[3]).toBe(0);
    const solid = cleanTexture(leaves, SIZE, SIZE, 1, true);
    for (let i = 3; i < solid.length; i += 4) expect(solid[i]).toBe(255);
    expect(cleanTexture(stone, SIZE, SIZE, 0)).toEqual(stone);
    const full = cleanTexture(stone, SIZE, SIZE, 1);
    const half = cleanTexture(stone, SIZE, SIZE, 0.5);
    for (let i = 0; i < 64; i++) expect(Math.abs(half[i]! - (full[i]! + stone[i]!) / 2)).toBeLessThanOrEqual(1);
  });

  it('木板的缝断断续续时补成贯穿整张的一条', () => {
    const planks = cleanTexture(paint((x, y) => (y % 4 === 3 ? (x % 5 === 0 ? [140, 108, 66] : [105, 80, 48]) : [165 + noise(x, y) / 3, 130 + noise(x, y) / 3, 80 + noise(x, y) / 3])), SIZE, SIZE, 1);
    for (const y of [3, 7, 11, 15]) for (let x = 1; x < SIZE; x++) expect(at(planks, x, y)).toEqual(at(planks, 0, y));
  });

  it('树叶只剩一种底色加零星暗一档的点', () => {
    const out = shades(cleanTexture(paint((x, y) => ((x + y) % 5 === 0 ? null : [70, 130 + noise(x, y) * 2, 50])), SIZE, SIZE, 1, true));
    expect(out.length).toBe(2);
    expect(out[0]).toBeGreaterThan(SIZE * SIZE * 0.9);
  });
});

describe('T-ENG-CLEAN-2 皮肤净面', () => {
  const skin = () => {
    const p = new Uint8Array(64 * 64 * 4);
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) {
      const n = noise(x, y) / 5;
      // 上半截衣服、下半截皮肤，交界在 y = 26
      p.set(y < 26 ? [20 + n, 160 + n, 165 + n, 255] : [170 + n, 114 + n, 89 + n, 255], (y * 64 + x) * 4);
    }
    // 脸：眼白、眼珠、比肤色只深一点的鼻子
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) p.set([180, 125, 100, 255], (y * 64 + x) * 4);
    p.set([255, 255, 255, 255], (12 * 64 + 9) * 4);
    p.set([82, 61, 137, 255], (12 * 64 + 10) * 4);
    p.set([158, 106, 82, 255], (13 * 64 + 11) * 4);
    return p;
  };
  const px = (p: Uint8Array, x: number, y: number) => [...p.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 3)];

  it('衣服和皮肤各压成一种颜色，交界一个像素都不动', () => {
    const out = cleanSkin(skin(), 1);
    for (let x = 16; x < 40; x++) {
      expect(px(out, x, 25)).toEqual(px(out, 16, 20));
      expect(px(out, x, 26)).toEqual(px(out, 16, 30));
    }
    expect(px(out, 16, 25)).not.toEqual(px(out, 16, 26));
  });

  it('身上孤立的小斑点并进周围；交界上的格子、对比强的首饰和整个头都不动', () => {
    const before = skin();
    const put = (x: number, y: number, c: number[]) => before.set([...c, 255], (y * 64 + x) * 4);
    put(20, 29, [135, 88, 66]);
    put(21, 29, [135, 88, 66]);
    put(30, 30, [250, 210, 60]);
    // 交界：两边各占一半
    put(34, 25, [135, 88, 66]);
    put(3, 10, [10, 110, 115]);
    const out = cleanSkin(before, 1);
    expect(px(out, 20, 29)).toEqual(px(out, 16, 30));
    expect(px(out, 21, 29)).toEqual(px(out, 16, 30));
    expect(px(out, 30, 30)[2]).toBeLessThan(80);
    expect(px(out, 30, 30)[0]).toBeGreaterThan(230);
    expect(px(out, 34, 25)[0]).toBeLessThan(150);
    expect(px(out, 34, 25)[0]).toBeGreaterThan(120);
    expect(px(out, 3, 10)).not.toEqual(px(out, 3, 9));
  });

  it('五官照原样，amount 为 0 时整张不变', () => {
    const before = skin();
    const out = cleanSkin(before, 1);
    for (let y = 8; y < 16; y++) for (let x = 8; x < 16; x++) for (const [k, v] of px(before, x, y).entries()) expect(Math.abs(px(out, x, y)[k]! - v)).toBeLessThanOrEqual(1);
    expect(cleanSkin(before, 0)).toEqual(before);
  });
});
