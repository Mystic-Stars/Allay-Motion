// C163 状态到期牌 allay.builtin.effect-expiry 的验收测试（docs/templates/effect-expiry.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的缩放和计时。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { formatDuration, poseAt, rollingTime, SEG } from '../../packages/templates/effect-expiry/src/layout';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/effect-expiry/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 0.392, 2.183, 0.4);
const pose = (f: number) => poseAt(timeAtRef(f, win, SEG), win, 0, 3600);

describe('T-TPL-C163 状态到期牌', () => {
  it('manifest 合法：默认参数能装载，叠加层', () => {
    expect(manifest.id).toBe('allay.builtin.effect-expiry');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
  });

  it('T-TPL-C163-1 按参考片逐帧：第 13 帧过头约 1.03 倍，第 23–154 帧停在 1 倍，第 177 帧缩没', () => {
    expect(pose(13).scale).toBeCloseTo(1.035, 3);
    for (const f of [23, 60, 154]) expect(pose(f).scale).toBeCloseTo(1, 3);
    expect(pose(163).scale).toBeGreaterThan(1.02);
    expect(pose(176.9).scale).toBeLessThan(0.03);
  });

  it('T-TPL-C163-2 计时第 12 帧 0:00 起匀速走，第 60 帧约 18 分，到头是 60:00；写法同游戏', () => {
    expect(pose(12).seconds).toBe(0);
    expect(Math.floor(pose(60).seconds / 60)).toBe(18);
    expect(pose(172).seconds).toBe(3600);
    expect(poseAt(timeAtRef(172, win, SEG), win, 30, 0).seconds).toBe(0);
    expect(formatDuration(65)).toBe('1:05');
    expect(formatDuration(3600)).toBe('1:00:00');
  });

  it('T-TPL-C163-3 预设没有未知键；首末全空（时长改变也成立）', () => {
    const presets = manifest.presets ?? [];
    expect(presets.map((x) => x.key)).toEqual(['standard', 'last-seconds']);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of presets) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
    expect(applyPreset(defs, presets[1]!, { locale: 'zh-CN' }).name).toBe('迅捷');
    for (const [i, h, o] of [[0.392, 2.183, 0.4], [0.1, 0, 0.1], [3, 20, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      expect(poseAt(0, w, 0, 1).visible).toBe(false);
      expect(poseAt(w.duration, w, 0, 1).visible).toBe(false);
    }
  });
});

it('T-TPL-C163-4 默认 192 帧，f177 开始完整保留空尾，快缩不拖后一帧', () => {
  const d = refDurations(SEG);
  expect(defaultParams(defs, { locale: 'en' })).toMatchObject({ ...d, rollSeconds: true });
  const windows = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
  expect(Math.ceil(windows.duration * 60 - 1e-6) + 1).toBe(192);
  for (let f = 0; f <= 191; f++) {
    expect(refFrameAt(f / 60, windows, SEG)).toBeCloseTo(f, 8);
    expect(poseAt(f / 60, windows, 0, 3600).visible).toBe(f > 1 && f < 177);
  }
  for (const [f, scale] of [[7, .626], [8, .814], [13, 1.035], [174, .455], [175, .155], [176, .018]] as const) {
    expect(poseAt(f / 60, windows, 0, 3600).scale).toBeCloseTo(scale, 5);
  }
});

it('T-TPL-C163-5 分栏读数与时长计数分开，倒放及改参不依赖上一帧', () => {
  const keys = [[12, '0:00'], [13, '0:04'], [14, '0:07'], [15, '1:11'], [18, '2:22'],
    [30, '6:08'], [60, '18:00'], [90, '29:53'], [138, '47:52'], [146, '50:22'],
    [171, '59:56'], [172, '60:00']] as const;
  for (const [f, text] of [...keys, ...[...keys].reverse()]) expect(rollingTime(f, 0, 3600)).toBe(text);
  expect(rollingTime(12, 61, 11)).toBe('1:01');
  expect(rollingTime(172, 61, 11)).toBe('0:11');
  expect(rollingTime(88, 95, 95)).toBe('1:35');
  expect(applyPreset(defs, manifest.presets![1]!, { locale: 'en' })).toMatchObject({ from: 30, to: 0, rollSeconds: false });
});
