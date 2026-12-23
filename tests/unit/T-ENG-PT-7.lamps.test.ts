import { describe, expect, it } from 'vitest';
import type { LightState } from '../../packages/engine/src/lighting';
import { aroundLamps } from '../../packages/engine/src/path-trace/scene';

/** 一个边长 2 的正方体（面朝外），中心在 (x, 0, 0) */
function cube(x: number): number[] {
  const out: number[] = [];
  for (let axis = 0; axis < 3; axis++)
    for (const side of [1, -1]) {
      const at = (u: number, v: number): number[] => {
        const p = [0, 0, 0];
        p[axis] = side;
        p[(axis + 1) % 3] = u * side;
        p[(axis + 2) % 3] = v;
        return [p[0]! + x, p[1]!, p[2]!];
      };
      out.push(...at(-1, -1), ...at(1, -1), ...at(1, 1), ...at(-1, -1), ...at(1, 1), ...at(-1, 1));
    }
  return out;
}
const lamp = (x: number, range: number) => ({ pointCount: 1, point: [{ x, y: 0, z: 0, w: range }] }) as unknown as LightState;

describe('T-ENG-PT-7 高质量渲染：点光源放在方块里面照得出来', () => {
  it('包着灯的方块整个不挡影子光线，旁边的方块照样挡', () => {
    const r = aroundLamps(Float32Array.from([...cube(0), ...cube(5)]), lamp(0, 100));
    // 前 36 个顶点是包着灯的方块
    expect(Array.from(r.solid).filter((v) => v < 36)).toEqual([]);
    // 旁边那个朝着灯的一面还在
    expect(Array.from(r.solid).filter((v) => v >= 36)).toHaveLength(6);
    expect(r.solid.length + r.around!.length).toBe(72);
  });

  it('灯在方块外面时，朝着灯的面都挡；没有点光源时什么都不分出来', () => {
    const r = aroundLamps(Float32Array.from(cube(0)), lamp(3, 100));
    expect(r.solid.length).toBe(6);
    const none = aroundLamps(Float32Array.from(cube(0)), { pointCount: 0, point: [] } as unknown as LightState);
    expect(none.around).toBeNull();
    expect(none.solid.length).toBe(36);
  });
});
