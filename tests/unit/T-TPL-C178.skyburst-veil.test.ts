import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, firework, nearStar, SPARK } from '../../packages/templates/skyburst-veil/src/layout';
import { embers } from '../../packages/templates/skyburst-veil/src/embers';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/skyburst-veil/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C178 烟花绽幕', () => {
  it('T-TPL-C178-2 单束模式可独立关闭光点', () => {
    const p = { ...defaultParams(defs, { locale: 'en' }), ...manifest.presets![1]!.params };
    expect(p).toMatchObject({ sparks: true, bursts: 1 });
    expect(sanitizeParams(defs, { ...p, sparks: false })).toEqual({ ...p, sparks: false });
  });
  it('T-TPL-C178-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'bursts': 1, 'radius': 220});
  });
  it('T-TPL-C178-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('第 2–4 帧菱形爆心先独占画面，格子细化后让出中心',()=>{
    for(const f of [2,3,4,5])expect(firework(f).heart).toBe([29,39,57,73][f-2]);
    expect(firework(7).grid).toBeLessThan(firework(4).grid);
    expect(firework(7).heart).toBeLessThan(firework(7).radius);
    expect(firework(13).heart).toBe(0);
    expect(firework(CUT).heart).toBe(0);
  });
  it('末段余星在第 65 帧只剩两颗，下一帧完全熄灭', () => {
    const remaining = (f: number) => embers.filter(star => f <= star[6]);
    expect(defaultParams(defs).hue).toBe('#92FF0B');
    expect(remaining(66)).toHaveLength(0);
    expect(remaining(65)).toHaveLength(2);
    expect(remaining(56)).toHaveLength(54);
    expect(remaining(62)).toHaveLength(14);
    for (const [i, [x, y, endX, endY, , cross]] of remaining(65).entries()) {
      const [cx, cy] = i ? [563.7, 210.2] : [404.7, 88.9];
      expect(Math.abs(endX + (endX - x) * .67 - cx)).toBeLessThan(1);
      expect(Math.abs(endY + (endY - y) - cy)).toBeLessThan(1);
      expect(cross).toBeLessThanOrEqual(65);
    }
  });
  it('第 4、14、23 帧的烟花直径和残星寿命', () => {
    expect(firework(4).radius * 2).toBe(114);
    expect(firework(14).radius * 2).toBe(399);
    expect(firework(23).radius * 2).toBe(632);
    expect(firework(36).size).toBeGreaterThan(firework(40).size);
    expect(firework(40).size).toBeGreaterThan(firework(47).size);
    expect(firework(55).size).toBeGreaterThan(firework(56).size);
    expect(firework(66).size).toBe(0);
    expect(firework(47).emberScale).toBeLessThan(.85);
    expect(firework(52).emberScale).toBeLessThan(firework(47).emberScale);
    expect(firework(55).emberScale).toBe(1);
    expect(SPARK.squareAt).toBe(44);
    expect(SPARK.crossAt.slice(0,2)).toEqual([53,52]);
    expect(nearStar(47,0)).toEqual({x:61,y:-85,cell:28});
    expect(nearStar(54,1).cell).toBe(37);
    expect(nearStar(55,1).cell).toBe(0);
    expect(nearStar(55, 0)).toEqual({ x: 86, y: -10, cell: 37 });
    expect(nearStar(56, 0).cell).toBe(0);
    expect(nearStar(40, 2)).toEqual({ x: 118, y: 109, cell: 24 });
  });
});

describe('T-TPL-C178 实拍返修', () => {
  it('F25 第三颗尚在中心，F30–42 逐步加速下落，三颗在 F36 已分开', () => {
    expect(nearStar(25, 2)).toEqual({ x: 51, y: 19, cell: 13 });
    expect(nearStar(30, 2).y + 180).toBe(213);
    expect(nearStar(36, 2).y + 180).toBe(247);
    expect(nearStar(42, 2).y + 180).toBe(312);
    expect(nearStar(38, 0)).toEqual({ x: 40, y: -105, cell: 20.5 });
    expect(nearStar(45, 1)).toEqual({ x: 157, y: -115, cell: 26.5 });
    expect(nearStar(51, 0).y + 180).toBe(120);
    expect(nearStar(51, 1).x + 320).toBe(522);
  });
  it('六颗中景分别出画，不能留到 F44；乱序取帧与顺序取帧一致', () => {
    expect(SPARK.near).toHaveLength(9);
    expect(SPARK.crossAt).toHaveLength(SPARK.near.length);
    const at = (f: number) => SPARK.near.map((_, i) => nearStar(f, i));
    const frames = Array.from({ length: 68 }, (_, f) => at(f));
    expect(at(32)[3]).toEqual({ x: -49, y: 125, cell: 17 });
    expect(at(36).every(x => x.cell > 0)).toBe(true);
    expect(at(44).filter(x => x.cell > 0)).toHaveLength(3);
    expect(at(55).filter(x => x.cell > 0)).toHaveLength(1);
    expect(at(56).every(x => x.cell === 0)).toBe(true);
    for (let f = 67; f >= 0; f--) expect(at(f)).toEqual(frames[f]);
  });
});
