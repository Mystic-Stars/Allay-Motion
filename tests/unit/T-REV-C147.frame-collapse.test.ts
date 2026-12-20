import { expect, it } from 'vitest';
import { SHARDS, shardAt } from '../../packages/templates/frame-collapse/src/shards';

it('T-REV-C147 前后景分离，近片放大、远片收小，沿抛物线落下', () => {
  const near = SHARDS.find((p) => p[2] === 314 && p[3] === 169)!;
  const far = SHARDS[0]!;
  expect(shardAt(near, 100, true)).toMatchObject({ x: 339, y: 214, width: 33, gray: 197, visible: true });
  expect(shardAt(near, 90, true)).toMatchObject({ x: 314, y: 169, width: 19, gray: 62 });
  expect(shardAt(far, 95, true).width).toBeLessThan(shardAt(far, 90, true).width);
  expect(shardAt(far, 96, true).visible).toBe(false);
  for (const f of [80, 90, 97, 103, 116]) {
    for (const p of SHARDS) {
      const state = shardAt(p, f, true);
      if (state.visible) expect(state.width).toBeGreaterThan(0);
      expect(shardAt(p, f, false)).toEqual({ ...state, gray: 197 });
    }
  }
});
