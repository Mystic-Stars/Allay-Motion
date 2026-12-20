import { expect, it } from 'vitest';
import { poseAt } from '../../packages/templates/revision-ledger/src/layout';

it('T-REV-C204-1 框与翻入的装备分开计宽，全快门不向空场漏出半帧', () => {
  for (const t of [-.49, -.25, 0, .25, .49]) {
    for (const f of [0, 1, 328, 331]) expect(poseAt(f + t, f).visible).toBe(false);
    for (const f of [2, 327]) expect(poseAt(f + t, f).visible).toBe(true);
    expect(poseAt(124 + t, 124).item).toBeLessThan(poseAt(123 + t, 123).item);
  }
  expect([2, 3, 4, 7, 12, 20, 61].map(f => poseAt(f).width)).toEqual([7, 26, 52, 129, 213, 290, 400]);
  expect(poseAt(2).item).toBeGreaterThan(0);
  expect(poseAt(2).lean).toBeGreaterThan(poseAt(15).lean);
  expect(poseAt(2).unfold).toBeLessThan(poseAt(15).unfold);
  expect(poseAt(70).unfold).toBe(1);
});

it('T-REV-C204-2 收束时面板偏移与宽度共用画心，右缘不向右漂移', () => {
  for (const [frame, edge] of [[305, 523], [310, 513], [315, 493], [320, 459], [324, 404], [326, 354], [327, 326]] as const) {
    const p = poseAt(frame);
    expect(Math.abs(320 + p.offset + p.scale * p.width / 2 - edge)).toBeLessThan(.5);
    expect(p.scale).toBeGreaterThan(poseAt(frame + 1).scale);
  }
});
