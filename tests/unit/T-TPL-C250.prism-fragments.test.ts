// C250 棱片碎物 allay.builtin.prism-fragments 的验收测试（docs/templates/prism-fragments.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、升起、裂缝和碎开的时刻。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { lerpKeys, refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CRACKS, FRACTURE, ITEM, ITEM_SIZE, SEG, SHARDS } from '../../packages/templates/prism-fragments/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/prism-fragments/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

describe('T-TPL-C250 棱片碎物', () => {
  it('manifest 合法：默认参数能装载，叠加层；默认时长按参考片三段、首末各留一帧；预设没有未知键', () => {
    expect(manifest.id).toBe('allay.builtin.prism-fragments');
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

  it('T-TPL-C250-1 从画面下边升上来（开始时整件在画面外），越升越慢，第 60 帧停在正中', () => {
    expect(lerpKeys(ITEM.y, SEG.inStart) - ITEM_SIZE / 2).toBeGreaterThan(1080);
    expect(lerpKeys(ITEM.y, 60)).toBe(540);
    const v = (f: number) => lerpKeys(ITEM.y, f) - lerpKeys(ITEM.y, f + 4);
    expect(v(8)).toBeGreaterThan(v(20));
    expect(v(20)).toBeGreaterThan(v(40));
  });

  it('T-TPL-C250-2 第 74 帧裂开、第 78 帧碎开，裂纹网盖住整个图标，碎片在退出段结束前缩没', () => {
    expect(CRACKS.start).toBe(SEG.outStart);
    expect(SHARDS.frame).toBeGreaterThan(CRACKS.start);
    expect(SHARDS.frame - CRACKS.start).toBeGreaterThanOrEqual(CRACKS.grow);
    expect(CRACKS.end).toBeGreaterThan(SHARDS.frame);
    // 最外一圈（往里抖了也）要够到图标的角（离裂缝中心最远约 0.72）
    const last = FRACTURE.rings[FRACTURE.rings.length - 1]!;
    expect(last * (1 - FRACTURE.radiusJitter / 2)).toBeGreaterThan(0.7);
    for (let i = 1; i < FRACTURE.rings.length; i++) expect(FRACTURE.rings[i]!).toBeGreaterThan(FRACTURE.rings[i - 1]!);
    expect(SHARDS.fadeFrom).toBeGreaterThan(SHARDS.frame);
    expect(SHARDS.fadeTo).toBeLessThanOrEqual(SEG.outEnd);
    // 参考片碎片散成中间空、匀速变大的环：速度以 base 为主、不衰减，整团往左漂
    expect(SHARDS.base).toBeGreaterThan(SHARDS.perDist * 2);
    expect(SHARDS.drag).toBe(0);
    expect(SHARDS.drift).toBeLessThan(0);
  });

  it('T-TPL-C250-3 参考片帧号和时刻互逆（时长改变也成立）', () => {
    for (const [i, h, o] of [[0.942, 0.233, 1.258], [0.1, 0.1, 0.1], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (const f of [10, 70, 100]) expect(refFrameAt(timeAtRef(f, w, SEG), w, SEG)).toBeCloseTo(f, 6);
    }
  });
});
