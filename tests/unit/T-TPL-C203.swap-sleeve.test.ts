// C203 换物套筒 allay.builtin.swap-sleeve 的验收测试（docs/templates/swap-sleeve.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、换物那一刻、新物品的回弹和收起。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { AFTER_S, BEFORE_S, SEG, SWAP, swapState } from '../../packages/templates/swap-sleeve/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/swap-sleeve/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C203 换物套筒', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.swap-sleeve');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    const r = refDurations(SEG);
    const get = (k: string) => defs.find((d) => d.key === k)?.default;
    expect(get('inDuration')).toBeCloseTo(r.inDuration, 3);
    expect(get('hold')).toBeCloseTo(r.hold, 3);
    expect(get('outDuration')).toBeCloseTo(r.outDuration, 3);
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C203-1 旧的一件先快后慢长到约 0.8 倍，最后几帧加速冲到原大', () => {
    const s = (f: number) => swapState(f, lerpKeys);
    expect(s(0.5).scale).toBe(0);
    expect(s(30).which).toBe('before');
    expect(s(42).scale).toBeCloseTo(0.8, 3);
    // 第 10–14 帧长得比第 30–42 帧快；第 46–48 帧又加速
    expect(lerpKeys(BEFORE_S, 14) - lerpKeys(BEFORE_S, 10)).toBeGreaterThan(lerpKeys(BEFORE_S, 42) - lerpKeys(BEFORE_S, 30));
    expect(lerpKeys(BEFORE_S, 48) - lerpKeys(BEFORE_S, 46)).toBeGreaterThan(lerpKeys(BEFORE_S, 44) - lerpKeys(BEFORE_S, 42));
  });

  it('T-TPL-C203-2 第 49 帧一下子换成新的一件（不交叉溶解），大小接得上；换物落在 360° 快门曝光的分界上；回落到 0.96 倍再回原大', () => {
    expect(swapState(SWAP - 0.01, lerpKeys).which).toBe('before');
    expect(swapState(SWAP, lerpKeys).which).toBe('after');
    expect(Math.abs(lerpKeys(BEFORE_S, SWAP) - lerpKeys(AFTER_S, SWAP))).toBeLessThan(0.03);
    // 默认时长下输出帧 k 对应参考帧 k − 0.5：360° 快门的曝光（参考帧 [k − 1, k]）在整数参考帧处断开，SWAP 是整数；
    // 时长取到毫秒的舍入让分界差约 0.013 帧，换物最多混进一帧曝光的 2%
    expect(Number.isInteger(SWAP)).toBe(true);
    const w = overlayWindows(60, 1.292, 0.25, 0.333);
    for (const k of [48, 49, 50]) expect(Math.abs(refFrameAt(k / 60, w, SEG) - (k - 0.5))).toBeLessThan(0.02);
    expect(lerpKeys(AFTER_S, 57)).toBeCloseTo(0.962, 3);
    expect(lerpKeys(AFTER_S, 80)).toBe(1);
  });

  it('T-TPL-C203-3 第 92 帧起越缩越快，第 111 帧收没；参考片帧号和时刻互逆（时长改变也成立）', () => {
    expect(lerpKeys(AFTER_S, 92)).toBe(1);
    expect(lerpKeys(AFTER_S, 111)).toBe(0);
    expect(lerpKeys(AFTER_S, 98) - lerpKeys(AFTER_S, 102)).toBeGreaterThan(lerpKeys(AFTER_S, 93) - lerpKeys(AFTER_S, 97));
    for (const [i, h, o] of [[1.292, 0.25, 0.333], [0.2, 0.1, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 60, 100]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});
