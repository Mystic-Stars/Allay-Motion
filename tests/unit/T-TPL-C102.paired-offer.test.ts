// C102 并排出示 allay.builtin.paired-offer 的验收测试（docs/templates/paired-offer.md），也测共用的 _lib/src/multi-item.ts。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、按参考片帧号的出场顺序、缩放和浮动。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemAppearAt, multiPoseAt, refPoint } from '../../packages/templates/_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, TRACKS } from '../../packages/templates/paired-offer/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/paired-offer/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 0.408, 2.483, 0.425);
const pose = (i: number, f: number) => multiPoseAt(TRACKS, i, timeAtRef(f, win, SEG), win, SEG, 1080);

describe('T-TPL-C102 并排出示', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.paired-offer');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
  });

  it('T-TPL-C102-1 按参考片逐帧：左边第 2 帧冒出、第 10 帧冲到约 1.11 倍；右边晚 5 帧；第 194.5 / 198.5 帧先后收没', () => {
    expect(pose(0, 1.4).scale).toBe(0);
    expect(pose(0, 10).scale).toBeCloseTo(1.11, 2);
    expect(pose(1, 6.4).scale).toBe(0);
    expect(pose(1, 15).scale).toBeCloseTo(1.094, 2);
    expect(itemAppearAt(TRACKS, 1, win, SEG) - itemAppearAt(TRACKS, 0, win, SEG)).toBeCloseTo(5 / 60, 2);
    expect(pose(0, 194.6).scale).toBe(0);
    expect(pose(1, 198).scale).toBeGreaterThan(0);
  });

  it('T-TPL-C102-2 停着时两件一起往下沉约 50 像素再浮回来，左右间距不变', () => {
    const [, top] = refPoint(0, 502, 1080);
    const [, low] = refPoint(0, 566.6, 1080);
    expect(pose(0, 25).y).toBeCloseTo(top, 0);
    expect(pose(0, 92).y).toBeCloseTo(low, 0);
    for (const f of [40, 100, 160]) expect(pose(1, f).x - pose(0, f).x).toBeGreaterThan(340);
  });

  it('T-TPL-C102-3 首末全空（时长改变也成立）；预设没有未知键', () => {
    for (const [i, h, o] of [[0.408, 2.483, 0.425], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const k of [0, 1]) {
        expect(multiPoseAt(TRACKS, k, 0, w, SEG, 1080).scale).toBe(0);
        expect(multiPoseAt(TRACKS, k, w.duration, w, SEG, 1080).scale).toBe(0);
      }
    }
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });
});
