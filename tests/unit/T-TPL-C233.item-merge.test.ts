// C233 物品汇流 allay.builtin.item-merge 的验收测试（docs/templates/item-merge.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、默认时长、按参考片帧号的出场顺序和缩放。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemAppearAt, multiPoseAt, refPoint } from '../../packages/templates/_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, TRACKS } from '../../packages/templates/item-merge/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/item-merge/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 2.8, 1.825, 0.208);
const pose = (i: number, f: number) => multiPoseAt(TRACKS, i, timeAtRef(f, win, SEG), win, SEG, 1080);
const appear = (i: number) => Math.round((itemAppearAt(TRACKS, i, win, SEG) - itemAppearAt(TRACKS, 0, win, SEG)) * 60);
void refPoint;
void appear;

describe('T-TPL-C233 物品汇流', () => {
  it('manifest 合法：默认参数能装载，叠加层；2 件物品；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.item-merge');
    expect(TRACKS.length).toBe(2);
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

  it('T-TPL-C233-1 按参考片逐帧：第一件第 3 帧冒出来、冲到 1.26 倍；第 63、108 帧往左让；第二件第 108 帧冒出来；第 170 帧两件一起没了', () => {
    expect(appear(1)).toBe(105);
    expect(pose(0, 8).scale).toBeCloseTo(1.26, 2);
    expect(pose(0, 60).x).toBeGreaterThan(pose(0, 90).x + 80);
    expect(pose(0, 90).x).toBeGreaterThan(pose(0, 150).x + 110);
    expect(pose(1, 150).x).toBeGreaterThan(pose(0, 150).x + 400);
    for (let i = 0; i < 2; i++) expect(pose(i, 169.4).scale).toBe(1);
    for (let i = 0; i < 2; i++) expect(pose(i, 170).scale).toBe(0);
  });

  it('T-TPL-C233-2 首末全空（时长改变也成立）；预设没有未知键', () => {
    for (const [i, h, o] of [[2.8, 1.825, 0.208], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (let k = 0; k < TRACKS.length; k++) {
        expect(multiPoseAt(TRACKS, k, 0, w, SEG, 1080).scale).toBe(0);
        expect(multiPoseAt(TRACKS, k, w.duration, w, SEG, 1080).scale).toBe(0);
      }
    }
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });
});
