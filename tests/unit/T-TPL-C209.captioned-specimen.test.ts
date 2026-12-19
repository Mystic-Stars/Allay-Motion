import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { bowProjection, CUES, SEG, letterScale, pose } from '../../packages/templates/captioned-specimen/src/layout';
import { frameCount } from '../../packages/engine/src/frames';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/captioned-specimen/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C209-1 缩略片为 50 帧，入场从接缝弹出', () => {
  expect(manifest.defaultOutput?.fps).toBe(50);
  expect(pose(18).size).toBeGreaterThan(pose(39).size);
  expect(pose(148).size).toBe(0);
  // 桌面实拍为 60 fps，末帧采样要和 50 fps 的原片区分。
  const win = overlayWindows(60, .78, 1.68, .52);
  const frame = refFrameAt(176 / 60, win, SEG);
  expect(frame).toBeCloseTo(146.51, 2);
  expect(pose(frame).size).toBeGreaterThan(pose(147).size);
  expect(pose(147).size).toBeCloseTo(.27);
});
it('T-TPL-C209-2 逐行显字后退出前再次放大', () => {
  expect(letterScale(18, 0, 0, 9)).toBe(1);
  expect(letterScale(18, 0, 8, 9)).toBeLessThan(1);
  expect(letterScale(18, 2, 0, 11)).toBe(0);
  expect(pose(135).size).toBeGreaterThan(1.1);
});
it('T-TPL-C209-5 框与物品分别缩放，末帧只剩微缩说明', () => {
  for (const [f, left, right] of [[8, 286, 409], [18, 266, 480], [65, 266, 465], [145, 274, 451], [147, 312, 357], [148, 317, 345]] as const) {
    const p = pose(f);
    expect(p.x).toBe(left);
    expect(p.x + 200 * p.panel - 1).toBeCloseTo(right);
  }
  expect(pose(148).size).toBe(0);
  expect(pose(148).panel).toBeGreaterThan(0);
  for (const [row, at] of [10, 16, 22].entries()) {
    expect(letterScale(at - 1, row, 0, 10)).toBe(0);
    expect(letterScale(at, row, 0, 10)).toBeGreaterThan(0);
    expect(letterScale(at + 1, row, 1, 10)).toBeGreaterThan(0);
    expect(letterScale(at + 1, row, 0, 10)).toBeLessThan(1);
  }
});

it('T-TPL-C209-6 60 帧输出的全部 179 帧按原三段时间窗映射', () => {
  const win = overlayWindows(60, .78, 1.68, .52);
  const count = Math.ceil(win.duration * 60);
  expect(count).toBe(179);
  const seen = new Set<number>();
  for (let i = 0; i < count; i++) {
    const t = i / 60;
    const ref = refFrameAt(t, win, SEG);
    expect(timeAtRef(ref, win, SEG)).toBeCloseTo(t, 8);
    seen.add(Math.min(148, Math.round(ref)));
    expect(pose(ref).size).toBeGreaterThanOrEqual(0);
    expect(pose(ref).panel).toBeGreaterThanOrEqual(0);
  }
  expect(seen.size).toBe(149);
});

it('T-TPL-C209-7 停留段的弓梢独立回缩，保留目录缩略片的 149 帧和单独的透明终点', () => {
  const win = overlayWindows(50, .78, 1.68, .52);
  expect(frameCount(win.duration, 50)).toBe(150);
  for (let i = 1; i <= 148; i++) {
    const f = refFrameAt(i / 50, win, SEG);
    expect(f).toBeCloseTo(i, 8);
    expect(bowProjection(f).scaleY).toBeGreaterThanOrEqual(0);
  }
  for (const [f, top, bottom] of [[8, 128, 228], [17, 96, 268], [30, 103, 264], [65, 104, 263], [90, 103, 258], [117, 101, 254], [140, 95, 263], [145, 110, 247]] as const) {
    const p = bowProjection(f);
    expect(180 - p.y - p.scaleY * 7 / 16).toBeCloseTo(top, 6);
    expect(180 - p.y + p.scaleY * 8 / 16).toBeCloseTo(bottom, 6);
  }
  expect(bowProjection(148).scaleY).toBe(0);
});
it('T-TPL-C209-3 双语预设可往返，默认 149 个帧间隔', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 50)).toBe(149);
    }
  }
});
it('T-TPL-C209-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});
