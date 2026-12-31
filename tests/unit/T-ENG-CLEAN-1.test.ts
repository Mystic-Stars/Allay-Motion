import { describe, expect, it } from 'vitest';
import { cleanTexture } from '../../packages/engine/src/clean-texture';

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
});
