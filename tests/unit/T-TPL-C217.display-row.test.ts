// C217 一字陈列 allay.builtin.display-row 的验收测试（docs/templates/display-row.md）。
// 画面本身由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest、默认时长、按参考片帧号的出场顺序、波和收的顺序。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { itemAppearAt, multiPoseAt } from '../../packages/templates/_lib/src/multi-item';
import { refDurations, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { BOUNCE_TRACKS, COLORS, SEG, TAIL, TRACKS, UNIT_RATIO } from '../../packages/templates/display-row/src/layout';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/display-row/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const win = overlayWindows(60, 1.433, 0.85, 1.317);
const pose = (i: number, f: number) => multiPoseAt(TRACKS, i, timeAtRef(f, win, SEG), win, SEG, 1080);
const appear = (i: number) => Math.round((itemAppearAt(TRACKS, i, win, SEG) - itemAppearAt(TRACKS, 0, win, SEG)) * 60);

describe('T-TPL-C217 一字陈列', () => {
  it('manifest 合法：默认参数能装载，叠加层；十个潜影盒；默认时长按参考片三段、首末各留一帧', () => {
    expect(manifest.id).toBe('allay.builtin.display-row');
    expect(TRACKS.length).toBe(10);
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

  it('T-TPL-C217-1 按参考片逐帧：从左往右每隔 8 帧冒出一个、鼓到 1.06 倍；停着时一道波从左往右走；从左往右先后收没', () => {
    for (let i = 1; i < 10; i++) expect(appear(i)).toBe(8 * i);
    expect(pose(0, 12.5).scale).toBeCloseTo(1.06, 2);
    for (let i = 0; i < 9; i++) expect(pose(i + 1, 100).x).toBeGreaterThan(pose(i, 100).x + 150);
    // 第 96 帧最左边的在波谷（画面上最低），右边第五个还在往下走
    expect(pose(0, 96).y).toBeLessThan(pose(4, 96).y - 5);
    expect(pose(4, 126).y).toBeLessThan(pose(0, 126).y - 5);
    expect(pose(0, 146.1).scale).toBe(0);
    expect(pose(9, 146.1).scale).toBe(1);
    for (let i = 0; i < 10; i++) expect(pose(i, 218.6).scale).toBe(0);
  });

  it('T-TPL-C217-2 首末全空（时长改变也成立）；预设没有未知键', () => {
    for (const [i, h, o] of [[1.433, 0.85, 1.317], [0.2, 0.2, 0.2], [3, 12, 3]] as const) {
      const w = overlayWindows(60, i, h, o);
      for (let k = 0; k < TRACKS.length; k++) {
        expect(multiPoseAt(TRACKS, k, 0, w, SEG, 1080).scale).toBe(0);
        expect(multiPoseAt(TRACKS, k, w.duration, w, SEG, 1080).scale).toBe(0);
      }
    }
    const keys = new Set(defs.map((x) => x.key));
    for (const x of manifest.presets ?? []) for (const k of Object.keys(x.params)) expect(keys.has(k)).toBe(true);
  });

  it('T-TPL-C217-3 默认回弹逐帧定位，收缩尾迹到第 222 帧，第 223 帧起全空', () => {
    const p = defaultParams(defs, { locale: 'en' });
    expect(p.rebound).toBe(true);
    expect(p.tail).toBe(TAIL);
    expect(COLORS.map((_, i) => p['color' + (i + 1)])).toEqual(COLORS);
    const w = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect((w.duration + TAIL) * 60).toBeCloseTo(235, 8);
    const at = (i: number, f: number) => multiPoseAt(BOUNCE_TRACKS, i, f / 60, w, SEG, 360);
    for (let i = 0; i < 10; i++) {
      const dt = i * 8;
      expect(at(i, 1 + dt).scale).toBeCloseTo(0, 10);
      expect(at(i, 2 + dt).scale).toBeCloseTo(0.025, 8);
      expect(at(i, 6 + dt).scale).toBeCloseTo(0.535, 8);
      expect(at(i, 12 + dt).scale).toBeCloseTo(1.095, 8);
      expect(at(i, 90 + dt).scale).toBe(1);
      expect(at(i, 138 + dt).scale).toBeCloseTo(1.095, 8);
      expect(at(i, 142 + dt).scale).toBeCloseTo(0.805, 8);
      expect(at(i, 146 + dt).scale).toBeCloseTo(0.14, 8);
      expect(at(i, 150 + dt).scale).toBeCloseTo(0.013, 8);
      expect(at(i, 151 + dt).scale).toBeCloseTo(0, 10);
      expect(timeAtRef(2 + dt, w, SEG) * 60).toBeCloseTo(2 + dt, 8);
    }
    for (let f = 223; f <= 235; f++) expect(at(9, f).scale).toBe(0);
    expect(at(9, 0).scale).toBe(0);
    expect(at(9, 214).scale).toBeCloseTo(0.805, 8);
  });

  it('T-TPL-C217-4 第 90 帧十个底面前角的横坐标与静止高度，按 640 × 360 量', () => {
    const w = overlayWindows(60, 86 / 60, 44 / 60, 94 / 60);
    [65.5, 120, 176.5, 232, 288.5, 345, 402, 461.5, 519, 576.5].forEach((x, i) => {
      const q = multiPoseAt(BOUNCE_TRACKS, i, 90 / 60, w, SEG, 360);
      expect(Math.abs(320 + q.x - x)).toBeLessThanOrEqual(1);
    });
    const pitch = 27 * Math.PI / 180;
    expect(Math.abs(360 * UNIT_RATIO * (Math.cos(pitch) + Math.SQRT2 * Math.sin(pitch)) - 99)).toBeLessThan(1);
  });
});
