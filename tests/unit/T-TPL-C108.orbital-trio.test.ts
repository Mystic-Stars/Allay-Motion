// C108 三件环行 allay.builtin.orbital-trio 的验收测试（docs/templates/orbital-trio.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、默认时长、按参考片帧号的出场顺序和缩放。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemAppearAt, multiPoseAt, refPoint } from '../../packages/templates/_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, TRACKS } from '../../packages/templates/orbital-trio/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/orbital-trio/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 1.725, 1.567, 0.358);
const pose = (i: number, f: number) => multiPoseAt(TRACKS, i, timeAtRef(f, win, SEG), win, SEG, 1080);
const appear = (i: number) => Math.round((itemAppearAt(TRACKS, i, win, SEG) - itemAppearAt(TRACKS, 0, win, SEG)) * 60);
void refPoint;

describe('T-TPL-C108 三件环行', () => {
  it('manifest 合法：默认参数能装载，叠加层；3 件物品；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.orbital-trio');
    expect(TRACKS.length).toBe(3);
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

  it('T-TPL-C108-1 按参考片逐帧：三个相隔约 42、46 帧出现；先到的往左让；停着时排成一行；第 228.5 帧全收没，收的顺序是从右往左', () => {
    expect([1, 2].map(appear)).toEqual([42, 88]);
    expect(pose(0, 40).x).toBeGreaterThan(pose(0, 150).x + 250);
    expect(pose(1, 150).x - pose(0, 150).x).toBeCloseTo(pose(2, 150).x - pose(1, 150).x, -1.5);
    for (let i = 0; i < 3; i++) expect(pose(i, 150).scale).toBeCloseTo(1, 1);
    expect(pose(2, 218.6).scale).toBe(0);
    expect(pose(0, 218.6).scale).toBeGreaterThan(0.9);
    for (let i = 0; i < 3; i++) expect(pose(i, 228.6).scale).toBe(0);
  });

  it('T-TPL-C108-2 首末全空（时长改变也成立）；预设没有未知键', () => {
    for (const [i, h, o] of [[1.725, 1.567, 0.358], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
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
