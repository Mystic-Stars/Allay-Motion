import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValues, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/experience-threshold/src/index';
import { barAt, crossings, FILL_START, FILL_WIDTH, letterAt, xpAt, SEG } from '../../packages/templates/experience-threshold/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/experience-threshold/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
const frame = (f: number) => refFrameAt(f / 60, win, SEG);
function takes() {
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const preset of presets) {
      const result = applyPreset(params, preset, { locale });
      expect(sanitizeParams(params, result)).toEqual(result);
    }
  }
  return presets.map((p) => applyPreset(params, p, { locale: 'en' }));
}

async function mountedText(overrides: ParamValues, at = 175) {
  const scene = new THREE.Scene();
  const model = new THREE.Group();
  const labels: (TextOptions & { object: InstanceType<typeof THREE.Group>; opacity: number })[] = [];
  const instance = await template.setup({
    THREE, scene, stage: { width: 1920, height: 1080, fps: 60 },
    params: sanitizeParams(params, { sound: null, ...overrides }),
    resources: { item: async () => ({ single: (options: { view: string }) => {
      expect(options.view).toBe('model');
      return model;
    } }) },
    text: { create(opts: TextOptions) {
      const entry = { ...opts, object: new THREE.Group(), opacity: 1 };
      labels.push(entry);
      return { object: entry.object, width: 6 * opts.size * String(opts.text).length, height: 7 * opts.size,
        setOpacity(a: number) { entry.opacity = a; } };
    } },
  } as unknown as SetupContext);
  instance.update(at / 60);
  if (!overrides.item) {
    expect(model.scale.toArray()).toEqual([1.005, 1.855, 1.42]);
    expect(model.position.toArray()).toEqual([.036, .012, 0]);
  }
  const visible = new Set<InstanceType<typeof THREE.Object3D>>();
  scene.traverseVisible(node => visible.add(node));
  instance.dispose?.();
  return labels.filter(({ object }) => visible.has(object));
}

describe('T-TPL-C268 经验越级条', () => {
  it('T-TPL-C268-10 前三个字母起跳时不能提前露出末字，收尾不漏光', async () => {
    const front = async (n: number) => (await mountedText({}, n)).filter(l => l.color === '#FD00FD').map(l => l.text).join('');
    expect(await front(0)).toBe('');
    expect(await front(11)).toBe('Tex');
    expect(await front(12)).toBe('Text');
    expect(await front(238)).toBe('Text');
    expect(await front(239)).toBe('');
  });
  const xp = { level: 4, carry: 80, gain: 50, unit: 100 };
  it('T-TPL-C268-1 默认经验进一级，末余三十', () => {
    expect(defaults).toMatchObject(xp);
    expect(xpAt(49, xp)).toEqual({ level: 4, remainder: 80 });
    expect(xpAt(175, xp)).toEqual({ level: 5, remainder: 30 });
    expect(barAt(175).progress).toBe(1);
    expect(barAt(55).edge).toBe(313);
    expect(barAt(236).scale).toBeCloseTo(0.429, 3);
  });
  it('T-TPL-C268-2 余量归一，多次越级可倒拖', () => {
    const many = { ...xp, unit: 10, carry: 99, gain: 350 };
    expect(crossings(many)).toHaveLength(35);
    expect([175, 49, 175].map((f) => xpAt(f, many))).toEqual([{ level: 48, remainder: 9 }, { level: 13, remainder: 9 }, { level: 48, remainder: 9 }]);
    expect(crossings({ ...xp, gain: 0 })).toEqual([]);
  });
  it('T-TPL-C268-3 跨三级的预设与单次填满区分', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ levels: true, carry: 0, gain: 320, unit: 100 });
    const multi = { ...xp, carry: Number(p.carry), gain: Number(p.gain) };
    expect([105, 175].map((f) => xpAt(frame(f), multi))).toEqual([{ level: 5, remainder: 87 }, { level: 7, remainder: 20 }]);
    expect(crossings(multi)).toHaveLength(3);
  });
  it('T-TPL-C268-4 门槛前后、回跳和声音使用同一时刻', () => {
    const [at] = crossings(xp);
    expect(xpAt(at!, xp)).toEqual({ level: 5, remainder: 0 });
    expect([0, -1, 1, -1, 0].map((i) => xpAt(frame(Math.ceil(at!) + i), xp).level)).toEqual([5, 4, 5, 4, 5]);
  });
  it('T-TPL-C268-5 原片逐列填充、空条和最后一格的停顿', () => {
    const tip = (n: number) => Math.round(FILL_START + FILL_WIDTH * barAt(frame(n)).progress);
    expect([48, 49, 50, 53, 54, 55, 56, 105, 162, 163, 168, 169, 170, 49].map(tip)).toEqual(
      [190, 190, 194, 205, 210, 210, 214, 358, 470, 472, 472, 476, 476, 190],
    );
    expect([168, 169, 170].map((n) => xpAt(frame(n), xp).remainder)).toEqual([29, 30, 30]);
    expect(crossings({ ...xp, carry: 50 })).toEqual([169]);
  });
  it('T-TPL-C268-6 晶体转过水平，标题错峰弹入，最后一帧收空', () => {
    expect(defaults).toMatchObject({ label: 'Text', item: 'minecraft:diamond', fill: '#FD00FD' });
    expect([11, 12, 13, 40, 11].map((n) => Number((barAt(frame(n)).tilt * 180 / Math.PI).toFixed(1)))).toEqual([-6.9, 0, 6, 45.8, -6.9]);
    expect(letterAt(11, 3, 4).scale).toBe(0);
    expect(letterAt(15, 0, 4)).toEqual({ scale: 1.17, y: 150 });
    expect(letterAt(24, 3, 4)).toEqual(letterAt(15, 0, 4));
    expect([200, 230, 237, 238].map((n) => Math.round(barAt(frame(n)).centerX))).toEqual([159, 216, 269, 281]);
    expect([237, 238, 239].map((n) => Number(barAt(frame(n)).scale.toFixed(3)))).toEqual([0.366, 0.294, 0]);
  });
  it('T-TPL-C268-7 标题按弹入峰值创建，字面、侧边和独立投影按同一倍率还原', async () => {
    const labels = await mountedText({}, 15);
    const first = labels.filter(l => l.text === 'T');
    expect(first.map(l => l.color)).toEqual(['#FD00FD', '#750878', '#240F25']);
    for (const layer of first) {
      expect(layer.font).toMatchObject({ family: 'embedded:default', bold: true });
      expect(layer.font).not.toHaveProperty('shadow', true);
      expect(layer.size).toBeCloseTo(2.32 * 4);
      expect(layer.size * layer.object.getWorldScale(new THREE.Vector3()).x).toBeCloseTo(2.32 * 3 * 1.17);
    }
    expect(first[2]!.opacity).toBeCloseTo(.78);
    const offset = first[2]!.object.getWorldPosition(new THREE.Vector3()).sub(first[0]!.object.getWorldPosition(new THREE.Vector3()));
    expect(offset.x).toBeCloseTo(3.8 * 3 * 1.17);
    expect(offset.y).toBeCloseTo(-4.1 * 3 * 1.17);
  });
  it('T-TPL-C268-8 标题可关粗体、暗投影，等级和余量共用自己的样式与字号倍率', async () => {
    const labels = await mountedText({
      levels: true, label: '经验'.repeat(20),
      font: { family: 'system:sans', bold: false, shadow: false },
      levelFont: { family: 'embedded:uniform', bold: true, shadow: false },
    });
    expect(labels.some(l => l.color === '#240F25')).toBe(false);
    expect(labels.filter(l => l.color === '#750878')).toHaveLength(40);
    const title = labels.filter(l => l.color === '#FD00FD');
    expect(title[0]!.font).toMatchObject({ family: 'system:sans', bold: false });
    const scale = title[0]!.object.getWorldScale(new THREE.Vector3()).x;
    expect(scale * title[0]!.size * 6 * title.length).toBeCloseTo(143 * 3);
    const info = labels.filter(l => l.align === 'left');
    expect(info.map(l => l.text)).toEqual(['5', '3', '0', '/100']);
    for (const l of info) {
      expect(l.font).toMatchObject({ family: 'embedded:uniform', bold: true, shadow: false });
      expect(l.size).toBeCloseTo((l.color === '#FFE761' ? 2.2 : 2) * 3);
    }
    const xs = info.map(l => l.object.getWorldPosition(new THREE.Vector3()).x);
    expect(xs[1]! - xs[0]!).toBeCloseTo((6 * 2.2 + 8) * 3);
    expect(xs[3]! - xs[1]!).toBeCloseTo(6 * 2 * 2 * 3);
  });
  it('T-TPL-C268-9 读数保留默认常规体和阴影，缩小时不跟随标题弹入放大', async () => {
    const labels = await mountedText({ levels: true, scale: .3, label: 'X', font: { family: 'system:sans', bold: true, shadow: false } });
    expect(labels.some(l => l.color === '#240F25')).toBe(false);
    const info = labels.filter(l => l.align === 'left');
    expect(info[0]).toMatchObject({ size: 2.2, font: { family: 'embedded:default', bold: false, shadow: true } });
    expect(info.at(-1)).toMatchObject({ text: '/100', size: 2 });
  });
  it('T-TPL-C268 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(239);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});
