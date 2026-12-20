import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValues, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';
import { frameCount } from '../../packages/engine/src/frames';
import { BANNER_SEG, scoreAt } from '../../packages/templates/_lib/src/banner-track';
import { frameTime } from '../../packages/templates/_lib/src/digit-slots';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/pennant-odometer/src/index';
import { digitCenters, foldEdge, pennantAt, printAt } from '../../packages/templates/pennant-odometer/src/motion';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/pennant-odometer/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (n: number) => refFrameAt(frameTime(n / 60, 60), win, BANNER_SEG);
const score = (n: number) => scoreAt(frame(n), Number(defaults.start), Number(defaults.end));
const pose = (n: number) => pennantAt(frame(n));

async function mountedText(overrides: ParamValues) {
  const scene = new THREE.Scene();
  const labels: (TextOptions & { object: InstanceType<typeof THREE.Group>; opacity: number })[] = [];
  const instance = await template.setup({
    THREE, scene, stage: { width: 1920, height: 1080, fps: 60 },
    params: sanitizeParams(params, { title: 'Harvest', sound: null, ...overrides }),
    math: { clamp: THREE.MathUtils.clamp },
    text: { create(opts: TextOptions) {
      const entry = { ...opts, object: new THREE.Group(), opacity: 1 };
      labels.push(entry);
      return { object: entry.object, width: 6 * opts.size * String(opts.text).length, height: 7 * opts.size,
        setOpacity(a: number) { entry.opacity = a; } };
    } },
  } as unknown as SetupContext);
  instance.update(175 / 60);
  const visible = new Set<InstanceType<typeof THREE.Object3D>>();
  scene.traverseVisible(node => visible.add(node));
  instance.dispose?.();
  return labels.filter(({ object }) => visible.has(object));
}

describe('T-TPL-C237 旗边记数', () => {
  it('T-TPL-C237-1 反向读数单调，旗面文字固定', () => {
    const take = applyPreset(params, presets[2]!, { locale: 'en' });
    const values = Array.from({ length: 89 }, (_, i) => scoreAt(frame(i + 71), 24, 9));
    expect([...new Set(values)]).toEqual(Array.from({ length: 16 }, (_, i) => 24 - i));
    expect(take.title).toBe('Harvest');
    expect(values.map((_, i) => scoreAt(frame(i + 71), 7, 7))).toEqual(Array(89).fill(7));
  });
  it('T-TPL-C237-2 字面随位数居中，横杆独立下落并在读数期间缓移', () => {
    expect(scoreAt(frame(160), 0, 999)).toBe(999);
    expect(digitCenters(999).map((x) => Math.round(x + pose(175).center))).toEqual([267, 320, 373]);
    expect(digitCenters(50).map((x) => Math.round(x + pose(115).center))).toEqual([294, 347]);
    const print = (n: number) => printAt(pose(n).rod, pose(n).fold);
    expect(print(24).back).toBe(true);
    expect(print(24).y - 26.88).toBeCloseTo(107.29);
    expect(print(35).back).toBe(false);
    expect(print(175).y).toBeCloseTo(214.45);
    expect(print(231).back).toBe(true);
    expect(pose(24).rod).toBeCloseTo(73.33);
    expect(pose(24).fold).toBeCloseTo(141.55);
    expect(pose(35).fold).toBeCloseTo(245.6);
    expect(pose(175).rod).toBeCloseTo(138.85);
    expect(pose(175).digitY).toBeCloseTo(87.93);
    expect(pose(200).center).toBeCloseTo(317.12);
    expect(pose(95).center).toBeCloseTo(318.96, 4);
    expect(pose(175).center).toBeCloseTo(318.32, 4);
    for (const n of [90, 95, 120, 160, 175, 200]) {
      expect(pose(n).fold).toBe(323);
      expect(pose(n).rod - pose(n).digitY).toBeCloseTo(50.92, 5);
    }
    expect(pose(228).fold).toBeCloseTo(197.3);
  });
  it('T-TPL-C237-3 双语预设可加载，第二组参数反向计分', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const p of takes) expect(sanitizeParams(params, p)).toEqual(p);
      expect(takes[0]).toMatchObject({ skin: { source: 'default', model: 'wide' }, cloth: '#67CC41', digitFont: { family: 'minecraft:default', bold: true } });
      expect(takes[1]).toMatchObject({ start: 24, end: 9 });
      expect(takes[2]?.title).toBe(locale === 'en' ? 'Harvest' : '收获');
      expect(takes.slice(0, 2).map((p) => [71, 115, 159].map((f) => scoreAt(frame(f), Number(p.start), Number(p.end))))).toEqual([[0, 50, 100], [24, 17, 9]]);
    }
  });
  it('T-TPL-C237-4 按原片核对跨位、反向拖动、首末帧和改时长', () => {
    expect(frameCount(win.duration, 60)).toBe(253);
    expect(win.duration * 60).toBeCloseTo(252, 8);
    expect([70, 71, 72, 74, 75, 79, 80, 81, 82, 104, 115, 126, 148, 157, 158, 159, 160].map(score))
      .toEqual([0, 0, 1, 3, 5, 9, 10, 11, 13, 38, 50, 63, 88, 98, 99, 100, 100]);
    const changed = overlayWindows(30, 0.6, 3, 0.8);
    for (const f of [159, 80, 71, 115, 80]) {
      expect(score(f - 0.49)).toBe(score(f + 0.49));
      expect(refFrameAt(timeAtRef(f, changed, BANNER_SEG), changed, BANNER_SEG)).toBeCloseTo(f);
    }
    expect([0, 11, 12, 13, 239, 240, 241, 252].map((n) => pose(n).visible)).toEqual([false, false, true, true, true, true, false, false]);
    expect([23, 24, 25, 231, 232, 233, 24].map((n) => Math.round(pose(n).fold))).toEqual([129, 142, 154, 153, 137, 121, 142]);
  });
  it('T-TPL-C237-5 旗面限宽和三位读数保持设计尺寸，数字只投影一次', async () => {
    const labels = await mountedText({});
    const face = labels.filter(l => l.color === '#FDFDFD');
    const shade = labels.filter(l => l.color === '#000000');
    const title = labels.find(l => l.text === 'Harvest')!;
    expect(face.map(l => l.text).join('')).toBe('100');
    expect(shade).toHaveLength(3);
    expect(face[0]!.font).toMatchObject({ family: 'minecraft:default', bold: true });
    expect(face[0]!.font).not.toHaveProperty('shadow', true);
    expect(face[0]!.size).toBeCloseTo(8.05 * 3);
    expect(shade[0]!.opacity).toBeCloseTo(.34);
    const x = (l: typeof title) => l.object.getWorldPosition(new THREE.Vector3()).x;
    expect(x(shade[0]!) - x(face[0]!)).toBeCloseTo(2.35 * 3);
    expect(x(face[1]!) - x(face[0]!)).toBeCloseTo(53.08 * 3);
    expect(title).toMatchObject({ size: 6, font: { shadow: true, bold: false } });
    expect(title.object.getWorldScale(new THREE.Vector3()).x * title.size * 6 * 7).toBeCloseTo(76 * 3);
  });
  it('T-TPL-C237-6 旗面和数字可以独立改粗细、关闭投影，缩小时不额外放大', async () => {
    const labels = await mountedText({
      scale: .3, font: { family: 'system:sans', bold: true, shadow: false },
      digitFont: { family: 'system:sans', bold: false, shadow: false },
    });
    expect(labels.some(l => l.color === '#000000')).toBe(false);
    expect(labels.find(l => l.text === 'Harvest')).toMatchObject({ size: 2, font: { bold: true, shadow: false } });
    expect(labels.find(l => l.text === '1')).toMatchObject({ size: 8.05, font: { family: 'system:sans', bold: false } });
  });
  it('T-TPL-C237-7 数字投影独立于旗面和粗体，放大倍率受舞台高度限制', async () => {
    const labels = await mountedText({
      scale: 1.5, font: { family: 'system:sans', shadow: false },
      digitFont: { family: 'system:sans', bold: false, shadow: true },
    });
    const shade = labels.find(l => l.color === '#000000')!;
    expect(shade.font).toMatchObject({ family: 'system:sans', bold: false });
    expect(shade.size).toBeCloseTo(8.05 * 4);
    expect(shade.size * shade.object.getWorldScale(new THREE.Vector3()).x).toBeCloseTo(8.05 * 1080 / 335);
  });

  it('T-TPL-C237-8 反折尖端与印花使用相同裁切位置，布面不提前展开', () => {
    const tip = (n: number) => foldEdge(pose(n).rod, pose(n).fold).tip;
    for (const [n, edge] of [[24, 34], [28, 114], [35, 213], [223, 218], [24, 34]] as const) {
      expect(Math.abs(tip(n) - edge)).toBeLessThan(1);
    }
    expect(tip(35)).toBeGreaterThan(printAt(pose(35).rod, pose(35).fold).y + 26.88);
    expect(tip(223)).toBeLessThan(printAt(pose(223).rod, pose(223).fold).y + 26.88);
    expect(tip(175)).toBeGreaterThan(pose(175).fold);
    expect(defaults.motionBlur).toBe(true);
    expect(sanitizeParams(params, { ...defaults, motionBlur: false }).motionBlur).toBe(false);
  });
});
