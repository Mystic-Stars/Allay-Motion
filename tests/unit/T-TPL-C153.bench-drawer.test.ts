import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { drawerAt, faceLight } from '../../packages/templates/bench-drawer/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/bench-drawer/manifest.json', import.meta.url), 'utf8')));
const defaults = sanitizeParams(manifest.params!, {});
const pose = (frame: number, drawer = false, right = false) => drawerAt(frame, frame, drawer, right, 84);

it('T-TPL-C153-1 两侧把手在外缘，标题和方块始终使用正缩放', () => {
  for (const f of [7, 10, 17, 80, 180, 191]) {
    const left = pose(f, true), right = pose(f, true, true);
    expect(left.scale).toBeGreaterThan(0);
    expect(right.scale).toBe(left.scale);
    expect(right.angle).toBe(left.angle);
    expect(left.handle).toBeLessThan(-86);
    expect(right.handle).toBeGreaterThan(86);
    expect((right.x + left.x) / 2).toBeCloseTo(pose(f).x);
  }
  expect(pose(10, true, true).x - pose(10).x).toBeCloseTo(84 * 0.33);
});

it('T-TPL-C153-2 侧抽打开前空槽，标准工单从第七帧开始', () => {
  expect(drawerAt(16.48, 16, true, false, 68).count).toBe(0);
  expect(pose(17, true).count).toBe(1);
  expect(pose(6).visible).toBe(false);
  expect(pose(7)).toMatchObject({ visible: true, count: 1 });
});

it('T-TPL-C153-4 九次上料，摇摆换向和清空后倒播', () => {
  const hold = pose(90);
  [7, 11, 16, 18, 20, 22, 25, 28, 31].forEach((f, i) => {
    expect([pose(f - 1).count, pose(f).count, pose(f + 1).count]).toEqual([i, i + 1, i + 1]);
  });
  expect(hold.angle * pose(145).angle).toBeLessThan(0);
  expect(pose(17).scale).toBeGreaterThan(hold.scale);
  expect(pose(191).visible).toBe(true);
  expect(pose(192).visible).toBe(false);
  expect(pose(90)).toEqual(hold);
});

it('T-TPL-C153-3 双语预设、动态模糊持久化和 237 帧时长', () => {
  expect(manifest.params!.filter((p) => p.controlsMotionBlur)).toMatchObject([{ key: 'motionBlur', default: true }]);
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map((p) => applyPreset(manifest.params!, p, { locale }));
    expect(presets).toMatchObject([{ drawer: false }, { drawer: true, handleSide: 'right', travel: 84 }]);
    for (const p of presets) {
      const saved = { ...p, motionBlur: false };
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(saved)), { locale })).toEqual(saved);
    }
  }
  expect(Math.round((Number(defaults.inDuration) + Number(defaults.hold) + Number(defaults.outDuration)) * 60) + 1).toBe(237);
});

it('T-TPL-C153-5 摆动的中线和尾段快门按实测四边定位', () => {
  for (const [f, x, y, w] of [[20, 322.3, 171, 187], [70, 318.3, 173.2, 172.55], [145, 319.8, 171.84, 167.35], [188, 322.4, 174, 114.25]] as const) {
    const p = pose(f);
    expect(320 + p.x).toBeCloseTo(x);
    expect(180 + p.y).toBeCloseTo(y);
    expect(172 * p.scale).toBeCloseTo(w);
  }
  expect(drawerAt(191.2, 191, false, false, 68).scale).toBeLessThan(pose(191).scale);
  expect(drawerAt(191.8, 192, false, false, 68).visible).toBe(false);
});

it('T-TPL-C153-6 铁块顶面不变，左右面按参考照度逐级减暗', () => {
  const srgb = (c: number) => 1.055 * c ** (1 / 2.4) - .055;
  expect(srgb(faceLight(.132868))).toBeCloseTo(.615);
  expect(srgb(faceLight(((.6505 + .055) / 1.055) ** 2.4))).toBeCloseTo(.815);
  expect([1, .7, 0].map(faceLight)).toEqual([1, .7, 0]);
});
