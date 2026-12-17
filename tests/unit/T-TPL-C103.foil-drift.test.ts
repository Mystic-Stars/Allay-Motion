// C103 纸片浮光 allay.builtin.foil-drift 的验收测试（docs/templates/foil-drift.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、出场顺序、浮动的相位、盔甲模型的展开图和辉光的层次。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { armorBoxes, armorFaces, armorOf, armorTextureId, boxFaces } from '../../packages/templates/foil-drift/src/armor';
import { blurGrid, haloAlpha, rasterFaces } from '../../packages/templates/foil-drift/src/halo';
import { HALO, ITEMS, SEG, VIEW, itemScale } from '../../packages/templates/foil-drift/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/foil-drift/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C103 纸片浮光', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.foil-drift');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C103-1 出场：中间一件先弹（第 2.5 帧），两边晚 4 帧；冲到 1.1 倍再回原大；中间先缩没，两边晚 4 帧', () => {
    const s = (i: number, f: number) => itemScale(i, f, lerpKeys);
    expect(s(1, 2.5)).toBe(0);
    expect(s(1, 4)).toBeGreaterThan(0);
    expect(s(0, 6.5)).toBe(0);
    expect(s(2, 8)).toBeGreaterThan(0);
    expect(s(1, 17)).toBeCloseTo(1.1, 3);
    expect(s(1, 100)).toBe(1);
    expect(s(1, 183)).toBe(0);
    expect(s(0, 183)).toBeGreaterThan(0);
    expect(s(0, 187)).toBe(0);
  });

  it('T-TPL-C103-2 浮动：三件同一个波，左边领先、右边落后', () => {
    const peak = (i: number) => {
      const bob = ITEMS[i]!.bob;
      let best = bob[0]!;
      for (const k of bob) if (k[0] < 100 && k[1] > best[1]) best = k;
      return best[0];
    };
    expect(peak(0)).toBeLessThan(peak(1));
    expect(peak(1)).toBeLessThan(peak(2));
  });

  it('T-TPL-C103-3 盔甲是穿上身的立体模型：槽位、贴图和长方体展开图同游戏', () => {
    expect(armorOf('minecraft:golden_chestplate')).toEqual({ slot: 'chest', material: 'gold' });
    expect(armorOf('minecraft:diamond_leggings')).toEqual({ slot: 'legs', material: 'diamond' });
    expect(armorOf('minecraft:turtle_helmet')).toEqual({ slot: 'head', material: 'turtle_scute' });
    expect(armorOf('minecraft:diamond')).toBeNull();
    expect(armorTextureId('legs', 'gold')).toBe('minecraft:entity/equipment/humanoid_leggings/gold');
    expect(armorTextureId('chest', 'gold')).toBe('minecraft:entity/equipment/humanoid/gold');
    expect(armorBoxes('chest')).toHaveLength(3);
    expect(armorBoxes('head').map((b) => b.grow)).toEqual([1, 1.5]);
    // 身体：8 × 12 × 4，贴图左上 (16, 16)；正面是 (20, 20)–(28, 32)
    const faces = boxFaces(armorBoxes('chest')[0]!);
    expect(faces).toHaveLength(6);
    const front = faces.find((f) => f.normal[2] === 1)!;
    const us = front.uv.map((p) => p[0]);
    const vs = front.uv.map((p) => p[1]);
    expect([Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)]).toEqual([20, 28, 20, 32]);
    // 每个面的法线和面同向（四个角共面、法线垂直于边）
    for (const f of faces) {
      const [a, b] = f.corners;
      const e = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      expect(Math.abs(e[0]! * f.normal[0] + e[1]! * f.normal[1] + e[2]! * f.normal[2])).toBeLessThan(1e-9);
    }
  });

  it('T-TPL-C103-4 光晕：剪影做高斯模糊乘增益，轮廓外的不透明度剖面和参考片量的一致（0.85 → 0.1，约 100 像素）', () => {
    // 一个 200 × 200 的不透明方块，光晕从它右边往外量
    const px = { data: new Uint8Array([200, 100, 50, 255]), w: 1, h: 1, rowZeroAtBottom: true };
    const face = { corners: [[-100, 100, 0], [100, 100, 0], [100, -100, 0], [-100, -100, 0]] as const, uv: [[0, 0], [1, 0], [1, 1], [0, 1]] as const, normal: [0, 0, 1] as const };
    const g = blurGrid(rasterFaces([face], 0, 1, px, HALO.cell, HALO.margin), HALO.sigma / HALO.cell);
    const at = (d: number) => {
      const gx = Math.floor((100 + d + (g.W * g.cell) / 2) / g.cell);
      const gy = Math.floor(g.H / 2);
      return haloAlpha(g.rgba[(gy * g.W + gx) * 4 + 3]!, HALO.gain);
    };
    // 参考片（第 60、90、120 帧，7 条剖面）：0–20 像素约 0.85，30 约 0.5，50 约 0.35，75 约 0.2，100 约 0.1
    expect(at(2)).toBeGreaterThan(0.7);
    expect(at(30)).toBeGreaterThan(0.4);
    expect(at(30)).toBeLessThan(0.65);
    expect(at(50)).toBeGreaterThan(0.25);
    expect(at(50)).toBeLessThan(0.45);
    expect(at(75)).toBeLessThan(0.25);
    expect(at(100)).toBeLessThan(0.12);
    // 颜色是物品自己的颜色（预乘颜色 / 覆盖率）
    const o = (Math.floor(g.H / 2) * g.W + Math.floor((140 + (g.W * g.cell) / 2) / g.cell)) * 4;
    expect(g.rgba[o]! / g.rgba[o + 3]!).toBeCloseTo(200 / 255, 2);
    // 盔甲的剪影能画出来：胸甲正面占得住
    const chest = rasterFaces(armorFaces('chest'), VIEW.pitch, 19, { data: new Uint8Array(64 * 32 * 4).fill(255), w: 64, h: 32, rowZeroAtBottom: true }, HALO.cell, HALO.margin);
    let n = 0;
    for (let i = 3; i < chest.rgba.length; i += 4) if (chest.rgba[i]! > 0) n++;
    expect(n * HALO.cell * HALO.cell).toBeGreaterThan(18 * 12 * 19 * 19 * 0.8);
  });

  it('T-TPL-C103-5 参考片帧号和时刻互逆（时长改变也成立）；物品不左右转', () => {
    expect(ITEMS.every((it) => !('yawPeak' in it))).toBe(true);
    for (const [i, h, o] of [[0.608, 2.175, 0.325], [0.2, 0.1, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 100, 180]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});
