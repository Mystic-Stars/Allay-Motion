import { expect, it } from 'vitest';
import { lerpKeys } from '../../packages/templates/_lib/src/ref-track';
import { CUBE, EXIT_S, PIVOT, RIGHT, barrelLight } from '../../packages/templates/equivalence-pair/src/layout';

it('T-REV-C205-1 数量与图标共同绕新支点收起，保留微小轮廓和七帧空场', () => {
  for (const [n, scale] of [[248, .9798], [253, .9513], [265, .7661], [270, .5368], [276, .1507]] as const) {
    expect(lerpKeys(EXIT_S, n)).toBeCloseTo(scale, 4);
  }
  expect(PIVOT.y / 3).toBeCloseTo(179.47, 2);
  for (let n = 241; n <= 277; n++) expect(lerpKeys(EXIT_S, n + 1)).toBeLessThan(lerpKeys(EXIT_S, n));
  for (let n = 278; n <= 284; n++) expect(lerpKeys(EXIT_S, n)).toBe(0);
});

it('T-REV-C205-2 木桶近角按透视投影落在前下沿，顶面和侧面的光向分离', () => {
  const { width, height, depth, pitch, yaw, roll, setback, fov } = CUBE;
  const x = (-width * Math.cos(yaw) + depth * Math.sin(yaw)) / 2;
  const z = (width * Math.sin(yaw) + depth * Math.cos(yaw)) / 2;
  const y = -height / 2 * Math.cos(pitch) - z * Math.sin(pitch);
  const focal = 540 / Math.tan(fov * Math.PI / 360);
  const k = focal / (focal + setback + height / 2 * Math.sin(pitch) - z * Math.cos(pitch));
  const u = RIGHT.x + CUBE.dx - 960 + x * Math.cos(roll) - y * Math.sin(roll);
  const v = RIGHT.y + CUBE.dy - 540 - x * Math.sin(roll) - y * Math.cos(roll);
  expect(Math.abs(320 + u * k / 3 - 392.5)).toBeLessThan(1);
  expect(Math.abs(180 + v * k / 3 - 234)).toBeLessThan(1);
  expect(barrelLight(.319)[0]).toBeGreaterThan(1);
  expect(barrelLight(1)[1]).toBeLessThan(barrelLight(.604)[1]);
});
