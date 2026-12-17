// C325 环围珍物 allay.builtin.treasure-ring 的验收测试（docs/templates/treasure-ring.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、默认时长、按参考片帧号的出场顺序和缩放。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemAppearAt, multiPoseAt, refPoint } from '../../packages/templates/_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, TRACKS } from '../../packages/templates/treasure-ring/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/treasure-ring/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 1.425, 2.517, 0.875);
const pose = (i: number, f: number) => multiPoseAt(TRACKS, i, timeAtRef(f, win, SEG), win, SEG, 1080);
const appear = (i: number) => Math.round((itemAppearAt(TRACKS, i, win, SEG) - itemAppearAt(TRACKS, 0, win, SEG)) * 60);
void refPoint;
void appear;

describe('T-TPL-C325 环围珍物', () => {
  it('manifest 合法：默认参数能装载，叠加层；8 件物品；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.treasure-ring');
    expect(TRACKS.length).toBe(8);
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

  it('T-TPL-C325-1 按参考片逐帧：中间那件先冒出来往上飞；七件从正上方起顺时针相隔 3–7 帧冒出来；按同样的顺序收；中间那件最后收没', () => {
    expect([1, 2, 3, 4, 5, 6, 7].map(appear)).toEqual([40, 43, 50, 55, 60, 65, 70]);
    expect(pose(0, 20).y).toBeLessThan(pose(0, 60).y - 100);
    expect(pose(1, 150).y).toBeGreaterThan(pose(0, 150).y + 300);
    expect(pose(5, 150).y).toBeLessThan(pose(0, 150).y - 250);
    expect(pose(3, 150).x).toBeGreaterThan(pose(0, 150).x + 300);
    expect(pose(1, 265).scale).toBe(0);
    expect(pose(7, 265).scale).toBeGreaterThan(0.9);
    expect(pose(0, 280).scale).toBeGreaterThan(1);
    for (let i = 0; i < 8; i++) expect(pose(i, 294.6).scale).toBe(0);
  });

  it('T-TPL-C325-2 首末全空（时长改变也成立）；预设没有未知键', () => {
    for (const [i, h, o] of [[1.425, 2.517, 0.875], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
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
