// T-ENG-TEXT-SOLID：立体字的几何（docs/02-engine.md 2.8）——正反面和侧壁都朝外、侧壁正好围住每一处墨迹、同色合并、斜体错切后仍对齐。
import { describe, expect, it } from 'vitest';
import { readTextDepth, solidGeometry, type SolidRegion } from '../../packages/engine/src/solid-text';
import { THREE } from './helpers/anim-runtime';

/** '#' 红，'o' 蓝，其余没有墨 */
function ink(rows: string[]) {
  const [W, H] = [rows[0]!.length, rows.length];
  const pixels = new Uint8Array(W * H * 4);
  rows.forEach((row, y) => [...row].forEach((c, x) => { if (c === '#' || c === 'o') pixels.set(c === '#' ? [255, 0, 0, 255] : [0, 0, 255, 255], (y * W + x) * 4); }));
  return { pixels, W, H };
}
const plain = (W: number, H: number): SolidRegion => ({ x0: 0, y0: 0, x1: W, y1: H, at: (x, y) => [x, -y] });

/** 每个四边形的法线（长度是面积） */
function quads(g: ReturnType<typeof solidGeometry>) {
  const p = g.getAttribute('position');
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, i);
  return Array.from({ length: p.count / 4 }, (_, q) => {
    const [a, b, d] = [at(q * 4), at(q * 4 + 1), at(q * 4 + 3)];
    return { n: b.clone().sub(a).cross(d.clone().sub(a)), centre: a.clone().add(at(q * 4 + 2)).multiplyScalar(0.5) };
  });
}

describe('T-ENG-TEXT-SOLID 立体字', () => {
  it('侧壁的总面积是墨迹的周长乘厚度，四个朝向各是朝外的；同色相邻的合并，换颜色就断开', () => {
    const { pixels, W, H } = ink(['.....', '.##o.', '.#...', '.....']);
    const all = quads(solidGeometry(pixels, W, H, [plain(W, H)], 2));
    const [front, back, ...walls] = all;
    expect(front!.n.z).toBeCloseTo(W * H);
    expect(front!.centre.z).toBe(1);
    expect(back!.n.z).toBeCloseTo(-W * H);
    expect(back!.centre.z).toBe(-1);
    const total = (axis: 'x' | 'y', sign: number) => walls.reduce((a, w) => a + Math.max(0, w.n[axis] * sign), 0);
    // 上下各露出 3 格，左右各露出 2 格
    expect([total('y', 1), total('y', -1), total('x', 1), total('x', -1)]).toEqual([6, 6, 4, 4]);
    // 上：红两格合并、蓝一格；下：三处；左：两格合并；右：两处
    expect(walls.length).toBe(2 + 3 + 1 + 2);
    // 朝外：从墙中心往外挪一点是空的，往里挪是墨
    const filled = (v: { x: number; y: number }) => pixels[(Math.floor(-v.y) * W + Math.floor(v.x)) * 4 + 3]! > 0;
    for (const w of walls) {
      const out = w.n.clone().normalize().multiplyScalar(0.1);
      const inside = w.centre.clone().add(new THREE.Vector3(0.01, -0.01, 0));
      expect([filled(inside.clone().add(out)), filled(inside.clone().sub(out))]).toEqual([false, true]);
    }
  });

  it('厚度 0 只有正反两面；厚度要是不小于 0 的数，太厚的按 64 算', () => {
    const { pixels, W, H } = ink(['#']);
    expect(quads(solidGeometry(pixels, W, H, [plain(W, H)], 0)).length).toBe(2);
    expect([readTextDepth(undefined), readTextDepth(0), readTextDepth(3), readTextDepth(1000)]).toEqual([null, 0, 3, 64]);
    for (const bad of [-1, Number.NaN, '2']) expect(() => readTextDepth(bad)).toThrow(RangeError);
  });

  it('错切不同的两块各自封口', () => {
    const { pixels, W, H } = ink(['##']);
    const left: SolidRegion = { x0: 0, y0: 0, x1: 1, y1: 1, at: (x, y) => [x, -y] };
    const right: SolidRegion = { x0: 1, y0: 0, x1: 2, y1: 1, at: (x, y) => [x + (1 - y) * 0.25, -y] };
    const walls = quads(solidGeometry(pixels, W, H, [left, right], 1)).filter((q) => Math.abs(q.n.x) > 0.5);
    expect(walls.length).toBe(4);
  });
});
