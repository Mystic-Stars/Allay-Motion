import { expect, test } from 'vitest';
import { axisMove, freeMove, transformValues, typeDigit, typedNumber, type TransformInput, type TransformStart } from '../../apps/desktop/src/shared/animation/stage-transform';

const FRONT = { x: { x: 1, y: 0 }, y: { x: 0, y: 1 }, z: { x: 0, y: 0 } };
/** 从右边看：z 往画面左边走，x 正对着人 */
const RIGHT = { x: { x: 0, y: 0 }, y: { x: 0, y: 1 }, z: { x: -1, y: 0 } };
const start = (axes = FRONT): TransformStart => ({ id: 'a', axes, values: { x: 10, y: 20, z: 30, rotX: 0, rotY: 0, rotZ: 5, scale: 2, scaleX: 1, scaleY: 1, scaleZ: 1 } });
const input = (over: Partial<TransformInput>): TransformInput => ({ kind: 'move', axis: null, delta: { x: 0, y: 0 }, turn: 0, ratio: 1, typed: null, snap: false, ...over });

test('T-ANIM-159 不锁方向时用画面上看得见的两个方向，斜着的投影也走到指针那里', () => {
  expect(freeMove(FRONT, { x: 5, y: -3 })).toEqual({ x: 5, y: -3, z: 0 });
  const side = freeMove(RIGHT, { x: 5, y: -3 });
  expect([side.x, side.y, side.z]).toEqual([0, -3, -5]);
  const skew = { x: { x: 1, y: 0.5 }, y: { x: -0.2, y: 2 }, z: { x: 0.1, y: 0 } };
  const d = freeMove(skew, { x: 7, y: 4 });
  expect(d.x * 1 + d.y * -0.2).toBeCloseTo(7);
  expect(d.x * 0.5 + d.y * 2).toBeCloseTo(4);
  // 三个方向都看不见（正对着人的一条线）：不动，不出 NaN
  expect(freeMove({ x: { x: 0, y: 0 }, y: { x: 0, y: 0 }, z: { x: 0, y: 0 } }, { x: 1, y: 1 })).toEqual({ x: 0, y: 0, z: 0 });
});

test('T-ANIM-159 锁方向只改那一条；正对着人的方向用指针的上下', () => {
  expect(transformValues(start(), input({ axis: 'x', delta: { x: 4, y: 100 } }))).toEqual({ x: 14 });
  expect(axisMove(FRONT.z, { x: 50, y: 12 })).toBe(-12);
  expect(transformValues(start(RIGHT), input({ axis: 'z', delta: { x: -8, y: 0 } }))).toEqual({ z: 38 });
});

test('T-ANIM-159 输入的数字是精确值，盖过鼠标：移动是距离，旋转是度数，缩放是倍数', () => {
  const delta = { x: 99, y: 99 };
  expect(transformValues(start(), input({ delta, typed: 3 }))).toEqual({ x: 13 });
  expect(transformValues(start(), input({ delta, axis: 'y', typed: -2.5 }))).toEqual({ y: 17.5 });
  expect(transformValues(start(), input({ kind: 'rotate', turn: 77, typed: 90 }))).toEqual({ rotZ: 95 });
  expect(transformValues(start(), input({ kind: 'rotate', axis: 'y', typed: 45 }))).toEqual({ rotY: 45 });
  expect(transformValues(start(), input({ kind: 'scale', ratio: 9, typed: 0.5 }))).toEqual({ scale: 1 });
  expect(transformValues(start(), input({ kind: 'scale', axis: 'x', typed: 3 }))).toEqual({ scaleX: 3 });
  expect(transformValues(start(), input({ kind: 'scale', typed: 0 }))).toEqual({ scale: 0.01 });
});

test('T-ANIM-159 按住 Ctrl 按格子走；从背面看时跟着指针反过来转', () => {
  expect(transformValues(start(), input({ delta: { x: 14, y: 6 }, snap: true }))).toEqual({ x: 20, y: 30 });
  expect(transformValues(start(), input({ kind: 'rotate', turn: 20, snap: true }))).toEqual({ rotZ: 20 });
  expect(transformValues(start({ ...FRONT, x: { x: -1, y: 0 } }), input({ kind: 'rotate', turn: 20 }))).toEqual({ rotZ: -15 });
});

test('T-ANIM-159 一串按键：小数点只有一个，减号切换正负，没打完不算数', () => {
  const type = (keys: string[]) => keys.reduce(typeDigit, '');
  expect(type(['1', '.', '5', '.', '2'])).toBe('1.52');
  expect(type(['3', '-'])).toBe('-3');
  expect(type(['3', '-', '-'])).toBe('3');
  expect(type(['1', '2', 'Backspace'])).toBe('1');
  expect(typedNumber('-')).toBeNull();
  expect(typedNumber('.')).toBeNull();
  expect(typedNumber('-.5')).toBe(-0.5);
});

test('T-ANIM-161 换角度看时的外框和取景的镜头对得上：八个角都在画面里、居中', async () => {
  const { framePoints, projectBox } = await import('../../apps/desktop/src/shared/animation/view-from');
  const points = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => ({ x: c & 1 ? 300 : 100, y: c & 2 ? 80 : -40, z: c & 4 ? 50 : -500 }));
  for (const [yaw, pitch] of [[0, 0], [90, 0], [-90, 0], [180, 0], [0, 90], [0, -90]] as const) {
    const box = projectBox(points, framePoints(points, yaw, pitch, { width: 1920, height: 1080 }), 1080)!;
    expect(box.x0).toBeGreaterThan(-960);
    expect(box.x1).toBeLessThan(960);
    expect(box.y0).toBeGreaterThan(-540);
    expect(box.y1).toBeLessThan(540);
    expect(box.x0 + box.x1).toBeCloseTo(0, 3);
    expect(box.y0 + box.y1).toBeCloseTo(0, 3);
  }
});
