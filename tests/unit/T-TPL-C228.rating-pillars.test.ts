import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/rating-pillars/src/index';
import { titleInk } from '../../packages/templates/rating-pillars/src/heading';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, displayAt, gemScale, iris, windowAt, noteAt, noteLetter, pillar, titleAt, titleLayout, trayAt } from '../../packages/templates/rating-pillars/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/rating-pillars/manifest.json', import.meta.url), 'utf8')));

it('T-TPL-C228-1 三柱共零点且严格递增', () => {
  expect([10, 50, 90].map(v => pillar(v, 280).height)).toEqual([6, 30, 54]);
  expect([10, 50, 90].map(v => pillar(v, 280).zero)).toEqual([303, 303, 303]);
});

it('T-TPL-C228-2 顶线在标签上方且不覆盖最高数字', () => {
  const p = pillar(100, 280);
  expect(p.cap).toBeLessThan(pillar(0, 280).label);
  expect(p.digit).toBeLessThan(p.cap);
  expect(iris(48)).toBe(119);
  expect([453, 454, 457, 458, 465].map(iris)).toEqual([181, 138, 60, 45, 0]);
});

it('T-TPL-C228-6 双行标题分别展开，退色时保留展品至收孔', () => {
  expect(titleAt(48, false, 0, 8)).toBeGreaterThan(0);
  expect(titleAt(56, true, 0, 4)).toBe(0);
  expect(titleAt(61, true, 0, 4)).toBe(1);
  expect(titleAt(61, true, 3, 4)).toBe(0);
  expect(displayAt(54)).toMatchObject({ right: 0.25, left: 0, top: 0 });
  expect(displayAt(457)).toMatchObject({ scale: 1, fade: 1 });
});

it('T-TPL-C228-7 两行标题按字面宽度排版，窄 I 和宽 W 不占等宽格', () => {
  const first = titleLayout([...'PARASITE'], false);
  const second = titleLayout([...'CLAW'], true);
  expect(first.map(p => p.width)).toEqual([14, 14, 14, 14, 14, 6, 14, 14]);
  expect(second.map(p => p.width)).toEqual([32, 30, 30, 38]);
  for (const [row, center, left, right] of [[first, 318, 261, 375], [second, 322, 252, 392]] as const) {
    expect(center + row[0]!.x - row[0]!.width / 2).toBeCloseTo(left);
    expect(center + row.at(-1)!.x + row.at(-1)!.width / 2).toBeCloseTo(right);
  }
  expect(titleLayout([], false)).toEqual([]);
  const long = titleLayout(Array.from('很长很长的可替换标题'), true);
  expect(long[0]!.x - long[0]!.width / 2).toBeCloseTo(-70);
});

it('T-TPL-C228-10 默认方头字保留窄孔与缺口，换字和换字体走资源栈', () => {
  const font = { family: 'embedded:default', bold: true };
  const a = titleInk('CLAW', 2, true, font)!;
  expect(a.data[2 * a.width + 3]).toBe(0);
  expect(a.data[4 * a.width + 3]).toBe(1);
  const w = titleInk('CLAW', 3, true, font)!;
  expect(w.data.at(-5)).toBe(0);
  for (const [label, second] of [['PARASITE', false], ['CLAW', true]] as const) {
    for (let i = 0; i < label.length; i++) {
      const glyph = titleInk(label, i, second, font)!;
      expect(glyph.data).toHaveLength(glyph.width * glyph.height);
    }
    expect(titleInk(label, 0, second, { ...font, italic: true })).toBeNull();
    expect(titleInk(label, 0, second, { ...font, family: 'minecraft:default' })).toBeNull();
    expect(titleInk('测试', 0, second, font)).toBeNull();
  }
});

it('T-TPL-C228-11 角点柔化晚于开始退色，倒拖恢复清晰', () => {
  expect(displayAt(410).softness).toBe(0);
  expect(displayAt(440).softness).toBeCloseTo(0.64);
  expect(displayAt(453).softness).toBe(1);
  for (let f = 453; f > 410; f--) expect(displayAt(f).softness).toBeGreaterThanOrEqual(displayAt(f - 1).softness);
  expect(displayAt(280).softness).toBe(0);
});

it('T-TPL-C228-3 中英文预设与原片分段时长', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(standard).toMatchObject({ ...refDurations(SEG), motionBlur: true });
    expect(alternate).toMatchObject({'stat1': 20, 'stat2': 50, 'stat3': 90});
    expect(sanitizeParams(manifest.params!, alternate!, { locale })).toEqual(alternate);
  }
});

it('T-TPL-C228-5 从读数阶段倒拖到开场，底槽与顶线的顶点和颜色不留残值', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const moduleUrl = new URL('./three.module.js', pathToFileURL(resolve('three')));
  const THREE = (await import(moduleUrl.href)) as SetupContext['THREE'];
  for (const preset of manifest.presets!) {
    const scene = new THREE.Scene();
    const ctx = {
      THREE, scene, stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 60 },
      params: applyPreset(manifest.params!, preset, { locale: 'en' }),
      post: () => ({ enabled: true }),
      audio: { cue: () => {} }, resources: { item: async () => null },
      text: {
        create: () => ({ object: new THREE.Group(), width: 24, height: 8 }),
        rasterize: () => ({ width: 1, height: 1, data: new Uint8Array([1]) }),
      },
    } as unknown as SetupContext;
    const instance = await template.setup(ctx);
    const sample = (frame: number) => {
      instance.update(frame / 60);
      const data: number[] = [];
      scene.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const color = node.geometry.getAttribute('color');
        if (color) data.push(...color.array, ...node.geometry.getAttribute('position').array);
      });
      return data;
    };
    const before = sample(48);
    expect(before.length).toBeGreaterThan(0);
    const frames = [60, 64, 74, 126, 136, 140, 226, 240, 250, 280];
    const expected = frames.map(sample);
    expect(expected.at(-1)).not.toEqual(before);
    for (const [i, frame] of [...frames.entries()].reverse()) {
      expect(sample(frame)).toEqual(expected[i]);
      expect(sample(frame)).toEqual(expected[i]);
    }
    expect(sample(48)).toEqual(before);
    instance.dispose?.();
  }
});

it('T-TPL-C228-8 退出段包括褪色和收孔，停留时长不影响两者间隔', () => {
  for (const hold of [0.1, 296 / 60, 20]) {
    const win = overlayWindows(60, 99 / 60, hold, 80 / 60);
    const at = (offset: number) => refFrameAt(win.out.start + offset / 60, win, SEG);
    expect(displayAt(at(0)).fade).toBeCloseTo(0);
    expect(displayAt(at(27)).fade).toBeCloseTo(0.33);
    expect(iris(at(62))).toBeCloseTo(60);
    expect(iris(at(70))).toBeCloseTo(0);
  }
});

it('T-TPL-C228-9 左框第二行撑高后回落，右框先沿右上角描边再补齐上沿', () => {
  for (const [f, top, bottom] of [[136, 175, 233], [140, 173, 232], [146, 171, 226], [156, 170, 218]] as const) {
    const p = noteAt(f, false);
    expect(Math.abs(p.top - top)).toBeLessThanOrEqual(1);
    expect(Math.abs(p.bottom - bottom)).toBeLessThanOrEqual(1);
  }
  const early = noteAt(226, true);
  expect(early.end - early.start).toBeCloseTo(6);
  const corner = noteAt(240, true);
  expect(corner).toMatchObject({ top: 186, fill: 126, upper: 0, lower: 0, up: 0 });
  expect(corner.top + corner.down * (corner.bottom - corner.top)).toBeCloseTo(221.5, 0);
  expect(noteAt(250, true).upper).toBeLessThan(40);
  expect(noteAt(280, true)).toMatchObject({ top: 170, bottom: 218, lower: 166, upper: 166, up: 1, down: 1 });
  for (const right of [false, true]) {
    const first = right ? 237 : 121;
    expect(noteLetter(first - 1, right, false, 0).scale).toBe(0);
    expect(noteLetter(first, right, false, 0).scale).toBeGreaterThan(0);
    expect(noteLetter(first, right, false, 1).scale).toBe(0);
    expect(noteLetter(first + 18, right, true, 0).scale).toBeGreaterThan(0);
    expect(noteLetter(first + 18, right, true, 1).scale).toBe(0);
  }
});

it('T-TPL-C228-10 底槽由下向左绕行，五枚菱形各自弹过终值后回落', () => {
  expect(trayAt(60)).toMatchObject({ start: 337, end: 362, left: 0, top: 0, right: 0 });
  expect(trayAt(64)).toMatchObject({ start: 271, left: 24, top: 4, right: 0 });
  expect(trayAt(80)).toMatchObject({ start: 271, end: 369, left: 24, top: 98, right: 24 });
  for (const [i, first] of [74, 80, 86, 94, 104].entries()) {
    expect(gemScale(first - 1, i)).toBe(0);
    expect(gemScale(first, i)).toBeGreaterThan(0);
    expect(gemScale(first + 2, i)).toBeGreaterThan(1);
    expect(gemScale(125, i)).toBe(1);
  }
  expect(81 * gemScale(77, 0) ** 2).toBeCloseTo(148, 0);
  expect(81 * gemScale(82, 1) ** 2).toBeCloseTo(154, 0);
});

it('T-TPL-C228-4 调时后分界和声音事件仍能逆向定位', () => {
  const win = overlayWindows(30, 0.37, 4.2, 0.9);
  for (const f of [SEG.inStart, SEG.inEnd, SEG.outStart, SEG.outEnd, 47, 60, 98, 99, 100, 129, 203, 439]) {
    expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C228-12 中央四格先透出再扩到角落，退场余光到 f466，f467 清空', () => {
  const p = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  const win = overlayWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(476);
  for (const f of [29, 30, 60, 70, 73, 441, 450, 465, 466, 467]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 10);
  }
  expect([28, 29, 30, 464, 465, 466, 467, 475].map(f => windowAt(f).open)).toEqual(
    [false, true, true, true, true, true, false, false]);
  for (const [frame, r] of [[49, 141.7], [60, 312.2], [66, 345.7], [70, 359.8], [447, 334.6], [450, 292.7]] as const) {
    expect(iris(frame)).toBeCloseTo(r, 1);
  }
  expect([464, 465, 466, 467].map(f => windowAt(f).tail)).toEqual([.71, .4, .2, 0]);
});

it('T-TPL-C228-13 展品的上下浮动独立于四角位置，倒拖回到同一高度', () => {
  for (const f of [98, 201, 305, 408]) expect(displayAt(f).lift).toBeCloseTo(7.5, 1);
  for (const f of [150, 254, 357, 150]) expect(displayAt(f).lift).toBeCloseTo(-7.5, 1);
  expect(displayAt(201).scale).toBe(displayAt(254).scale);
});
