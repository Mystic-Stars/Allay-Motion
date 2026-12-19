import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { extrudedTitle } from '../../packages/templates/_lib/src/extruded-title';
import { describe, expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import { press } from '../../packages/templates/faultline-letters/src/finish';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { CUES, SEG, pose, kickerPose, exitScale, glintX, faultWidth } from '../../packages/templates/faultline-letters/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/faultline-letters/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C110 裂隙铸字', () => {
  it('T-TPL-C110-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'splitGap': 0, 'depth': 18});
  });
  it('T-TPL-C110-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [16, 40, 58, 327, 342].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('T-TPL-C110-5 首末帧计入 351 帧，两行各自的起跳点无偏移', () => {
    const p = defaultParams(defs, { locale: 'en' });
    expect(p).toMatchObject({ headline: 'GOLEMS', kicker: 'CUSTOM' });
    const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
    expect(frameCount(win.duration, 60)).toBe(351);
    expect(win.duration * 60).toBeCloseTo(350, 10);
    for (let i = 350; i >= 0; i--) {
      expect(refFrameAt(frameTime(i, 60, win.duration), win, SEG)).toBeCloseTo(i, 9);
      expect(timeAtRef(i, win, SEG) * 60).toBeCloseTo(i, 9);
    }
    expect(CUES).toEqual([16, 40, 342]);
    for (const [i, first] of [1, 3, 5, 8, 10, 12].entries()) {
      for (const [fn, start] of [[kickerPose, first], [pose, 1 + i * 3]] as const) {
        expect(fn(start - 1, i, 6).scale).toBe(0);
        expect(fn(start, i, 6).scale).toBeGreaterThan(0);
        expect(fn(start + 1, i, 6).scale).toBeGreaterThan(fn(start, i, 6).scale);
      }
    }
    expect(189.5 - pose(1, 0, 6).y).toBeCloseTo(276.9);
    expect(189.5 - pose(9, 0, 6).y).toBeCloseTo(207.9);
    for (const i of [349, 350]) {
      const samples = subframeTimes(i / 60, 8, 360, 60, win.duration);
      expect(samples.every(t => exitScale(refFrameAt(t, win, SEG)) === 0)).toBe(true);
    }
    for (let i = 314; i <= 348; i++) {
      expect(exitScale(i)).toBeGreaterThan(0);
      expect(exitScale(i)).toBeLessThan(exitScale(i - 1));
    }
    expect(exitScale(346)).toBeCloseTo(.039, 5);
    expect(exitScale(348)).toBeCloseTo(.006, 5);
  });
  it('T-TPL-C110-6 折线宽度可归零，笔画不反转，斜光只扫过一次', () => {
    expect(faultWidth(0)).toBe(0);
    expect(faultWidth(6)).toBeCloseTo(.45);
    expect(faultWidth(16)).toBeGreaterThan(5);
    for (let i = -100; i < 100; i++) expect(press(i / 100)).toBeLessThan(press((i + 1) / 100));
    expect(press(1)).toBe(1);
    expect(press(-1)).toBe(-1);
    expect(press(5 / 7)).toBeCloseTo(.55);
    expect([78, 83, 92].map(glintX)).toEqual([225, 316, 445]);
    expect(glintX(150)).toBeLessThan(0);
    for (let f = 74; f < 95; f++) expect(glintX(f + 1)).toBeGreaterThan(glintX(f));
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('T-TPL-C110-1/2 零裂缝逐格还原字面，单像素细笔画和独立点都保留', async () => {
    const path = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three');
    const moduleUrl = new URL('./three.module.js', pathToFileURL(path));
    const THREE = await import(moduleUrl.href) as SetupContext['THREE'];
    const mask = ['010', '000', '010', '010', '111'];
    const ctx = {
      THREE,
      text: { rasterize: () => ({ width: 3, height: 5, data: Uint8Array.from(mask.join(''), Number) }) },
      random: () => ({ range: () => .25 }),
    } as unknown as SetupContext;
    const title = extrudedTitle(ctx, {
      text: 'i', font: { family: 'test' }, width: 3, height: 5, depth: 18, gap: 0, rim: .8,
      top: '#FFFFFF', bottom: '#FFFFFF', side: '#666666', outline: '#111111',
    });
    try {
      const mesh = title.letters[0]!.object.children[0];
      if (!(mesh instanceof THREE.Mesh)) throw new Error('细字未生成几何体');
      const pos = mesh.geometry.getAttribute('position');
      const cells: string[] = [];
      // 字面的四个角都在 z=0，剔除背面、侧壁和描边。
      for (let i = 0; i < pos.count; i += 4) {
        if ([0, 1, 2, 3].every(k => pos.getZ(i + k) === 0)) {
          cells.push(`${pos.getX(i) + 1.5},${2.5 - pos.getY(i)}`);
        }
      }
      expect(cells.sort()).toEqual(['0,4', '1,0', '1,2', '1,3', '1,4', '2,4']);
    } finally {
      title.dispose();
    }
  });
  it('逐帧轨迹、阅读段和收尾余量', () => {
    expect(pose(1,5,6).scale).toBe(0);
    expect(pose(1,0,6).rise).toBe(-82);
    expect(pose(9,0,6).rise).toBe(-9);
    expect(pose(27,5,6).scale).toBe(1);
    expect(pose(40,0,6).jolt).toBe(1);
    expect(exitScale(342)).toBeCloseTo(.31);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
});
