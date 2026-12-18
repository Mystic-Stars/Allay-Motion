// C163 状态到期牌 allay.builtin.effect-expiry 的验收测试（docs/templates/effect-expiry.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的缩放和计时。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { formatDuration, poseAt, SEG } from '../../packages/templates/effect-expiry/src/layout';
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
    expect(pose(13).scale).toBeCloseTo(1.028, 3);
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
