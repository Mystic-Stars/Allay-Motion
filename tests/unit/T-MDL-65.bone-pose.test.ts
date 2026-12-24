// 在画面上摆骨骼的算法（docs/model-editor.md“骨骼动作”，T-MDL-65）
import { describe, expect, it } from 'vitest';
import { boneFrame, follow, RING, ringPoints, slide, turner, type Point } from '../../apps/desktop/src/shared/animation/bone-pose';

// 斜着看的一块骨骼：1000 × 500 的画面，轴心在正中
const bone = {
  name: 'arm', parent: -1, at: [0.5, 0.5] as [number, number],
  move: [[0.004, 0.002], [0, -0.01], [0.003, -0.002]] as [[number, number], [number, number], [number, number]],
  turn: [
    { u: [0, -0.01], v: [-0.003, 0.002] },
    { u: [0.004, 0.002], v: [0.003, -0.002] },
    // 侧对着镜头：画出来是一条线
    { u: [0.004, 0.002], v: [0.0004, 0.0002] },
  ] as { u: [number, number]; v: [number, number] }[],
};
const frame = boneFrame(bone as never, 1000, 500)!;
const plus = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];

describe('T-MDL-65 指针的移动换成骨骼的数值', () => {
  it('随便拖：三个轴的改动合起来正好跟着指针；沿轴拖只取那根轴上的一份', () => {
    for (const d of [[30, 0], [0, -12], [-7, 21]] as Point[]) {
      const v = follow(frame, d)!;
      const sum = v.reduce<Point>((n, k, i) => [n[0] + k * frame.move[i]![0], n[1] + k * frame.move[i]![1]], [0, 0]);
      expect(sum[0]).toBeCloseTo(d[0], 6);
      expect(sum[1]).toBeCloseTo(d[1], 6);
    }
    expect(slide(frame, 1)!([40, -10])).toBeCloseTo(2, 6);
    // 正对着镜头的轴没法拖
    expect(slide({ ...frame, move: [frame.move[0], frame.move[1], [0.01, 0]] }, 2)).toBeNull();
  });

  it('转环：最长的一个是固定大小；沿着环拖多少度就是多少度，转过一整圈接着算', () => {
    const reach = Math.max(...frame.turn.flatMap((r) => ringPoints([0, 0], r, 360).map((p) => Math.hypot(...p))));
    expect(reach).toBeCloseTo(RING, 1);
    for (const axis of [0, 1] as const) {
      const points = ringPoints(frame.at, frame.turn[axis], 36);
      const turned = turner(frame, axis, points[0]!);
      const seen = [...points.slice(1), ...points.slice(1, 10)].map(turned);
      seen.forEach((v, i) => expect(v).toBeCloseTo((i + 1) * 10, 4));
      expect(turner(frame, axis, points[0]!)(points[35]!)).toBeCloseTo(-10, 4);
    }
    // 侧对着的按走了多远算，方向一致，不会跳
    const [start, next] = ringPoints(frame.at, frame.turn[2], 36).slice(9, 11) as [Point, Point];
    const edge = turner(frame, 2, start);
    expect(edge(next)).toBeGreaterThan(0);
    expect(Math.abs(edge(plus(start, [2, 1])))).toBeLessThan(10);
  });

  it('轴心在镜头后面、方向量不出来时不给拖', () => {
    expect(boneFrame({ ...bone, at: null } as never, 1000, 500)).toBeNull();
    expect(boneFrame({ ...bone, turn: bone.turn.map(() => ({ u: [0, 0], v: [0, 0] })) } as never, 1000, 500)).toBeNull();
  });
});
