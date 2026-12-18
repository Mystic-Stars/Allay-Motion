// T-SPR-TILE：九宫格平铺四边（ctx.sprite.create 的 nineSliceFill: 'tile'，docs/04-templates.md 4.5；batch-1-review R-09）。
// 照游戏的界面九宫格精灵：角原样，边按贴图像素原大小平铺（横向从左、纵向从上，最后一块截短），中间按 stretch_inner。
// 这里核对几何（块的位置和 UV）；像素级的引擎测试是 T-SPR-TILE-ENG（tests/engine/m2.spec.ts）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { parseGuiNineSlice } from '../../packages/assets/src/index';
import { createSprite, MAX_TILE_QUADS, tiledSliceQuads, type Slice, type SpriteQuad } from '../../packages/engine/src/sprite';

const THREE = (await import(pathToFileURL(createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];

/** 16 × 16、边框 4：中间一段 8 个贴图像素 */
const S16: Slice = { left: 4, top: 4, right: 4, bottom: 4, logicalWidth: 16, logicalHeight: 16 };
const texture = () => new THREE.DataTexture(new Uint8Array(16 * 16 * 4), 16, 16);
const round = (q: SpriteQuad) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, Math.round(v * 1e6) / 1e6]));
const area = (qs: SpriteQuad[]) => qs.reduce((a, q) => a + (q.x1 - q.x0) * (q.y1 - q.y0), 0);
/** 和 [x0, x1] × [y0, y1] 重合的块 */
const at = (qs: SpriteQuad[], x0: number, y0: number, x1: number, y1: number) => qs.filter((q) => Math.abs(q.x0 - x0) < 1e-9 && Math.abs(q.y0 - y0) < 1e-9 && Math.abs(q.x1 - x1) < 1e-9 && Math.abs(q.y1 - y1) < 1e-9);

function positions(s: { object: unknown }): number[] {
  const mesh = s.object as InstanceType<SetupContext['THREE']['Mesh']>;
  const count = Math.min(mesh.geometry.drawRange.count, mesh.geometry.index!.count);
  const idx = Array.from(mesh.geometry.index!.array).slice(0, count);
  const pos = mesh.geometry.getAttribute('position');
  return idx.flatMap((i) => [pos.getX(i), pos.getY(i)]);
}

describe('T-SPR-TILE 九宫格平铺', () => {
  it('T-SPR-TILE-1 不写或写 stretch 时和原来一样（16 个顶点的拉伸网格）', () => {
    const a = createSprite(texture(), { nineSlice: [4, 4, 4, 4], pixelSize: 2 });
    const b = createSprite(texture(), { nineSlice: [4, 4, 4, 4], pixelSize: 2, nineSliceFill: 'stretch' });
    a.setSize(100, 60);
    b.setSize(100, 60);
    const ga = (a.object as InstanceType<SetupContext['THREE']['Mesh']>).geometry;
    expect(ga.getAttribute('position').count).toBe(16);
    expect(positions(b)).toEqual(positions(a));
    expect(Array.from((b.object as InstanceType<SetupContext['THREE']['Mesh']>).geometry.getAttribute('uv').array)).toEqual(Array.from(ga.getAttribute('uv').array));
  });

  it('T-SPR-TILE-2 横边从左往右平铺，最后一块截短（UV 跟着截）', () => {
    // 宽 28 = 4 + 20 + 4：中间 20 = 8 + 8 + 4
    const qs = tiledSliceQuads(S16, 1, 28, 16, false)!;
    const top = qs.filter((q) => q.y1 === 8 && q.x0 >= -10 && q.x1 <= 10).sort((p, q) => p.x0 - q.x0);
    expect(top.map(round)).toEqual([
      { x0: -10, y0: 4, x1: -2, y1: 8, u0: 0.25, v0: 0.75, u1: 0.75, v1: 1 },
      { x0: -2, y0: 4, x1: 6, y1: 8, u0: 0.25, v0: 0.75, u1: 0.75, v1: 1 },
      { x0: 6, y0: 4, x1: 10, y1: 8, u0: 0.25, v0: 0.75, u1: 0.5, v1: 1 },
    ]);
  });

  it('T-SPR-TILE-3 竖边从上往下平铺，截短的是最下面一块（取源的上半截）', () => {
    const qs = tiledSliceQuads(S16, 1, 16, 28, false)!;
    const left = qs.filter((q) => q.x0 === -8 && q.x1 === -4 && q.y0 >= -10 && q.y1 <= 10).sort((p, q) => q.y1 - p.y1);
    expect(left.map(round)).toEqual([
      { x0: -8, y0: 2, x1: -4, y1: 10, u0: 0, v0: 0.25, u1: 0.25, v1: 0.75 },
      { x0: -8, y0: -6, x1: -4, y1: 2, u0: 0, v0: 0.25, u1: 0.25, v1: 0.75 },
      { x0: -8, y0: -10, x1: -4, y1: -6, u0: 0, v0: 0.5, u1: 0.25, v1: 0.75 },
    ]);
  });

  it('T-SPR-TILE-4 中间：默认平铺，stretchInner 时一整块拉伸；角原样；块铺满不重叠', () => {
    const tiled = tiledSliceQuads(S16, 1, 28, 28, false)!;
    const stretched = tiledSliceQuads(S16, 1, 28, 28, true)!;
    // 角 4 + 边 4 × 3 + 中间 3 × 3 或 1
    expect(tiled).toHaveLength(4 + 12 + 9);
    expect(stretched).toHaveLength(4 + 12 + 1);
    expect(at(stretched, -10, -10, 10, 10).map(round)).toEqual([{ x0: -10, y0: -10, x1: 10, y1: 10, u0: 0.25, v0: 0.25, u1: 0.75, v1: 0.75 }]);
    expect(at(tiled, -14, 10, -10, 14).map(round)).toEqual([{ x0: -14, y0: 10, x1: -10, y1: 14, u0: 0, v0: 0.75, u1: 0.25, v1: 1 }]);
    for (const [w, h, p] of [[28, 28, 1], [37.5, 23.25, 2], [123.4, 61.7, 3]] as const)
      for (const inner of [false, true]) {
        const qs = tiledSliceQuads(S16, p, w, h, inner)!;
        expect(area(qs)).toBeCloseTo(w * h, 6);
        for (const q of qs) expect(q.x0 >= -w / 2 - 1e-9 && q.x1 <= w / 2 + 1e-9 && q.y0 >= -h / 2 - 1e-9 && q.y1 <= h / 2 + 1e-9).toBe(true);
      }
  });

  it('T-SPR-TILE-5 中间拉伸且高（宽）正好等于逻辑尺寸时，照游戏把中间整列（行）拉伸', () => {
    const qs = tiledSliceQuads(S16, 1, 28, 16, true)!;
    expect(qs).toHaveLength(7);
    expect(at(qs, -10, -8, 10, 8).map(round)).toEqual([{ x0: -10, y0: -8, x1: 10, y1: 8, u0: 0.25, v0: 0, u1: 0.75, v1: 1 }]);
    const rows = tiledSliceQuads(S16, 1, 16, 28, true)!;
    expect(at(rows, -8, -10, 8, 10).map(round)).toEqual([{ x0: -8, y0: -10, x1: 8, y1: 10, u0: 0, v0: 0.25, u1: 1, v1: 0.75 }]);
    // 两个方向都正好：整张一块
    expect(tiledSliceQuads(S16, 1, 16, 16, true)!.map(round)).toEqual([{ x0: -8, y0: -8, x1: 8, y1: 8, u0: 0, v0: 0, u1: 1, v1: 1 }]);
    // 不拉伸中间时没有这个特例：16 × 16 正好是一块不截短的平铺
    expect(tiledSliceQuads(S16, 1, 16, 16, false)).toHaveLength(9);
  });

  it('T-SPR-TILE-6 块数超过上限时这一尺寸退回拉伸，只警告一次；改回小尺寸又平铺', () => {
    const warnings: string[] = [];
    const tiny: Slice = { left: 1, top: 1, right: 1, bottom: 1, logicalWidth: 3, logicalHeight: 3 };
    expect(tiledSliceQuads(tiny, 1, 2000, 2000, false)).toBeNull();
    const s = createSprite(texture(), { nineSlice: [1, 1, 1, 1], nineSliceFill: 'tile' }, (m) => warnings.push(m));
    s.setSize(2000, 2000);
    s.setSize(2000, 1999);
    expect(warnings).toHaveLength(1);
    expect(positions(s).length).toBe(9 * 6 * 2);
    s.setSize(20, 20);
    // 一块 1 × 1（贴图 16 × 16 当作逻辑尺寸，边框 1，中间 14）：20 宽的中间 18 = 14 + 4
    expect(positions(s).length).toBe((4 + 4 * 2 + 4) * 6 * 2);
    expect(MAX_TILE_QUADS).toBe(16384);
  });

  it('T-SPR-TILE-7 .mcmeta 的 stretch_inner：解析出来；平铺时默认照它，选项可以改；自己给 nineSlice 时不取', () => {
    expect(parseGuiNineSlice('{"gui":{"scaling":{"type":"nine_slice","width":100,"height":100,"border":10,"stretch_inner":true}}}')).toEqual({
      width: 100,
      height: 100,
      border: { left: 10, top: 10, right: 10, bottom: 10 },
      stretchInner: true,
    });
    for (const v of ['false', '1', '"yes"']) expect(parseGuiNineSlice(`{"gui":{"scaling":{"type":"nine_slice","width":8,"height":8,"border":2,"stretch_inner":${v}}}}`)).not.toHaveProperty('stretchInner');
    expect(() => createSprite(texture(), { nineSlice: [4, 4, 4, 4], nineSliceFill: 'repeat' as 'tile' })).toThrow(RangeError);
    // 没有九宫格时 tile 不起作用：一块
    const plain = createSprite(texture(), { nineSliceFill: 'tile' });
    expect(positions(plain).length).toBe(6 * 2);
    // 自己给 nineSlice、不写 stretchInner：中间平铺
    const own = createSprite(texture(), { nineSlice: [4, 4, 4, 4], nineSliceFill: 'tile' });
    own.setSize(28, 28);
    expect(positions(own).length).toBe(25 * 6 * 2);
    const ownStretch = createSprite(texture(), { nineSlice: [4, 4, 4, 4], nineSliceFill: 'tile', stretchInner: true });
    ownStretch.setSize(28, 28);
    expect(positions(ownStretch).length).toBe(17 * 6 * 2);
  });

  it('T-SPR-TILE-8 确定性：同一尺寸两次（中间换过别的尺寸）顶点逐字节相同', () => {
    const s = createSprite(texture(), { nineSlice: [4, 4, 4, 4], nineSliceFill: 'tile', pixelSize: 3 });
    s.setSize(301.5, 97);
    const first = positions(s);
    s.setSize(1000, 700);
    s.setSize(301.5, 97);
    expect(positions(s)).toEqual(first);
  });
});
