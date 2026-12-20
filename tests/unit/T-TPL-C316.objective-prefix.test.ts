import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import template from '../../packages/templates/objective-prefix/src/index';
import { glyphAt, heading, rowAt, SEG, starts } from '../../packages/templates/objective-prefix/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/objective-prefix/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

describe('T-TPL-C316 目标前缀', () => {
  it('T-TPL-C316-1 任一边为空不追加冒号，已有全角冒号不重复', () => {
    expect(heading('目标：', '  ', true)).toBe('目标');
    expect(heading('', 'Run', true)).toBe('');
    expect(heading('Goal', 'Run', true)).toBe('Goal:');
    expect(heading('目标：', '走', true)).toBe('目标：');
  });
  it('T-TPL-C316-2 空白也占字位，长句压缩间隔，两行在第 67 帧回落', () => {
    expect(d).toMatchObject({ ...refDurations(SEG), charStep: 0.03 });
    expect(starts('é \n👩‍🔧', 0.03, true).map(s => s.start)).toEqual([0, 1, 2, 3]);
    for (const [second, length, last] of [[false, 40, 18], [true, 120, 13.2]] as const) {
      const long = starts('山'.repeat(length), 0.08, second);
      expect(long).toHaveLength(length);
      expect(long[0]!.start).toBe(0);
      for (let i = 1; i < long.length; i++) {
        const gap = long[i]!.start - long[i - 1]!.start;
        expect(gap).toBeGreaterThan(0);
        expect(gap).toBeLessThan(0.08 / 0.03);
        expect(gap).toBeCloseTo(last / (length - 1), 8);
      }
      expect(long.at(-1)!.start).toBeCloseTo(last);
      const row = rowAt(67, second);
      expect(long.every(({ start }) => glyphAt(row, start).scaleY === 1)).toBe(true);
    }
    expect(win.out.start - win.in.end).toBeGreaterThanOrEqual(0.6);
  });
  it('T-TPL-C316-3 快写时第三字更早弹起，停留后两者一样', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]?.charStep).toBe(0.015);
      const third = takes.slice(0, 2).map(take => starts(String(take.action), Number(take.charStep), true)[2]!.start);
      const sample = (f: number) => third.map(start => glyphAt(rowAt(f, true), start).scaleY);
      expect(sample(10)).toEqual([0, 0]);
      expect(sample(11)).toEqual([0, 0.48]);
      expect(sample(15)).toEqual(sample(11));
      expect(sample(130)).toEqual([1, 1]);
      expect(sample(334)).toEqual([0, 0]);
    }
  });
  it('T-TPL-C316-4 正文比标题早收完，进退场可反向跳转', () => {
    expect(win.duration * 60).toBeCloseTo(334);
    const at = (f: number, second: boolean) => rowAt(refFrameAt(f / 60, win, SEG), second);
    expect(at(314, true).scaleX).toBeCloseTo(501 / 482);
    expect(at(316, false).scaleX).toBeCloseTo(622 / 582);
    const alt = overlayWindows(30, 0.4, 1, 0.8);
    for (const f of [10, 11, 67, 297, 318, 324, 329, 11]) expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    for (const [second, end] of [[true, 324], [false, 329]] as const) {
      expect(at(end - 1, second).scaleX).toBeGreaterThan(0);
      expect(at(end, second)).toMatchObject({ scaleX: 0, scaleY: 0 });
      expect(at(end + 1, second).scaleX).toBe(0);
    }
  });
  it('T-TPL-C316-5 模板逐行收束，字形矩阵始终有限，倒放可还原', async () => {
    const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
    const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
    const scene = new THREE.Scene();
    const labels: TextOptions[] = [];
    const cues: number[] = [];
    const instance = await template.setup({
      THREE, scene, stage: { width: 1920, height: 1080, fps: 60 },
      params: { ...d, prefix: 'AB', action: 'C\nD', ink: '#102030', actionInk: '#FEDCBA', font: { family: 'embedded:default', bold: false } },
      text: { rasterize: () => ({ width: 1, height: 16, data: new Uint8Array(16).fill(1, 3, 13) }), create(opts: TextOptions) {
        labels.push(opts);
        return { object: new THREE.Group(), width: 6 * opts.size, height: 8 * opts.size };
      } },
      audio: { cue(_id: string, t: number) { cues.push(Math.round(t * 60)); } },
    } as unknown as SetupContext);
    expect(instance.cutTime).toBeNull();
    expect(cues).toEqual([11, 19, 318, 328]);
    expect(labels.map(l => l.color)).toEqual(['#102030', '#102030', '#FEDCBA', '#FEDCBA']);
    expect(labels[0]?.font).toMatchObject({ bold: false });
    const root = scene.children[0]!;
    const at = (frame: number) => {
      instance.update(frame / 60);
      scene.updateMatrixWorld(true);
      return root.children.map(o => {
        const m = o.matrixWorld.elements;
        expect(m.every(Number.isFinite)).toBe(true);
        return { visible: root.visible && o.visible, x: m[12], y: m[13], sx: m[0], sy: m[5] };
      });
    };
    expect(at(0).some(l => l.visible)).toBe(false);
    expect(at(3).map(l => l.visible)).toEqual([true, true, false, false]);
    const entry = at(11);
    const rest = at(67);
    expect(rest.every(l => l.visible)).toBe(true);
    expect(rest[3]!.y).toBeLessThan(rest[2]!.y);
    expect(entry[2]!.sy).toBeCloseTo(rest[2]!.sy * 1.12);
    const exit = at(325);
    expect(exit.map(l => l.visible)).toEqual([true, true, false, false]);
    expect(exit[0]!.x - rest[0]!.x).toBeCloseTo(-2);
    expect(exit[0]!.y - rest[0]!.y).toBeCloseTo(-5);
    expect(exit[0]!.sx / rest[0]!.sx).toBeCloseTo(213 / 582);
    expect(exit[0]!.sy / rest[0]!.sy).toBeCloseTo(37 / 59);
    const early = at(324.8), late = at(325.2);
    expect(early[0]!.x).toBe(late[0]!.x);
    expect(early[1]!.x).toBeGreaterThan(late[1]!.x);
    expect(at(329).some(l => l.visible)).toBe(false);
    expect(at(334).some(l => l.visible)).toBe(false);
    expect(at(11)).toEqual(entry);
    expect(labels).toHaveLength(4);
  });
});
