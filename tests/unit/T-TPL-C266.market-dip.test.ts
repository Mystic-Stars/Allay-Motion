import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValues, type SetupContext, type TextOptions, type TextRasterOptions } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/market-dip/src/index';
import { crashAt, stockAt, SEG } from '../../packages/templates/market-dip/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/market-dip/manifest.json'), 'utf8')));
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

async function mountedText(overrides: ParamValues, width = 1920, at = 130) {
  const scene = new THREE.Scene();
  const labels: (TextOptions & { object: InstanceType<typeof THREE.Group> })[] = [];
  const atlas: TextRasterOptions[] = [];
  const instance = await template.setup({
    THREE, scene, stage: { width, height: 1080, fps: 60 },
    params: sanitizeParams(params, { sound: null, ...overrides }),
    text: {
      rasterize(opts: TextRasterOptions) {
        atlas.push(opts);
        return { width: 1, height: 1, data: Uint8Array.of(1) };
      },
      create(opts: TextOptions) {
        const object = new THREE.Group();
        labels.push({ ...opts, object });
        return { object, width: 6 * opts.size * String(opts.text).length, height: 7 * opts.size, setOpacity: () => undefined };
      },
    },
  } as unknown as SetupContext);
  instance.update(at / 60);
  const mesh = scene.children[0]!.children[0] as InstanceType<typeof THREE.Mesh>;
  const { uniforms } = mesh.material as InstanceType<typeof THREE.ShaderMaterial>;
  const visible = new Set<InstanceType<typeof THREE.Object3D>>();
  scene.traverseVisible(node => visible.add(node));
  instance.dispose?.();
  return { atlas, uniforms, labels: labels.filter(({ object }) => visible.has(object)) };
}

describe('T-TPL-C266 库存跌幅图', () => {
  it('T-TPL-C266-1 谷值和峰谷差按同一组库存计算', () => {
    expect(stockAt(130, [70, 92, 24, 38])).toMatchObject({ amount: 24, drop: 68, edge: 2 });
    expect(stockAt(130, [0, 1, 8, 0]).drop).toBe(0);
  });
  it('T-TPL-C266-2 水平库存和零库存都有有限高度', () => {
    expect(stockAt(55, [0, 0, 0, 0]).heights).toEqual([0, 0, 0, 0]);
    expect(stockAt(55, [40, 40, 40, 40]).heights).toEqual([1, 1, 1, 1]);
  });
  it('T-TPL-C266-3 水平预设从头到尾保持四十', () => {
    const p = takes()[1]!;
    expect(p).toMatchObject({ stock: true, open: 40, peak: 40, trough: 40, close: 40 });
    for (const f of [10, 70, 130, 190]) expect(stockAt(frame(f), [Number(p.open), Number(p.peak), Number(p.trough), Number(p.close)]).amount).toBe(40);
  });
  it('T-TPL-C266-4 读数和折线分别到达终点，可来回拖动', () => {
    expect([90, 100, 150, 160, 220, 150].map((f) => crashAt(frame(f), 15122).amount)).toEqual([4847, 7097, 13850, 14278, 15122, 13850]);
    expect(crashAt(160, 15122).edge).toBe(640);
    const read = (f: number) => crashAt(frame(f), 15122).amount;
    expect(Array.from({ length: 12 }, (_, i) => read(i + 84))).toEqual([3835, 3987, 4145, 4310, 4482, 4661, 4847, 5041, 5243, 5452, 5669, 5892]);
    expect([112, 113, 114, 214, 215, 216, 217, 113].map(read)).toEqual([9899, 10093, 10279, 15120, 15121, 15122, 15122, 10093]);
    expect([129, 130, 131, 190, 129].map((f) => stockAt(frame(f), [70, 92, 24, 38]).amount)).toEqual([25, 24, 24, 38, 25]);
  });
  it('T-TPL-C266-5 线头越过转角，最后三帧逐格触边并停住', () => {
    const pose = (n: number) => crashAt(frame(n), 15122);
    expect([85, 86, 87, 123, 124, 125, 157, 158, 159, 160, 158].map((n) =>
      Math.round(pose(n).edge))).toEqual([122, 125, 128, 357, 369, 380, 636, 638, 640, 640, 638]);
    expect(pose(159).amount).toBeLessThan(15122);
    expect(pose(216).amount).toBe(15122);
  });
  it('T-TPL-C266-6 字面、线芯、缩放和标题按各自的轨迹取值', () => {
    expect(defaults.label).toBe('(Before repair)');
    expect([94, 95, 96, 97].map((n) => Math.round(crashAt(frame(n), 0).face[1]))).toEqual([212, 192, 164, 136]);
    expect(crashAt(95, 15122).stroke).toEqual([76, 132, 52]);
    expect(crashAt(55, 15122)).toMatchObject({ pitch: 50.7, captionY: 150 });
    expect(crashAt(226, 0)).toMatchObject({ amount: 0, pitch: 65.9, face: [255, 41, 43] });
    expect([0, 35, 263, 280, 299].map((n) => Number(crashAt(frame(n), 15122).alpha.toFixed(3)))).toEqual([0, 1, 1, 0.55, 0]);
  });
  it('T-TPL-C266-7 金额图集保留双格墨迹，标题和金额独立开关粗体、投影', async () => {
    const original = await mountedText({});
    expect(original.atlas.map(g => g.text).join('')).toBe('0123456789-$');
    expect(original.atlas[0]).toMatchObject({ size: 10, cells: 2, font: { family: 'embedded:default', bold: true } });
    expect(original.uniforms.amountShadow!.value).toBe(true);
    expect(original.labels[0]).toMatchObject({ size: 6, font: { family: 'embedded:default', bold: false, shadow: false } });
    const edited = await mountedText({
      font: { family: 'system:sans', bold: false, shadow: false },
      labelFont: { family: 'system:sans', bold: true, shadow: true },
    }, 1080);
    for (const glyph of edited.atlas) expect(glyph.font).toMatchObject({ family: 'system:sans', bold: false });
    expect(edited.uniforms.amountShadow!.value).toBe(false);
    const title = edited.labels[0]!;
    expect(title).toMatchObject({ size: 4, font: { bold: true, shadow: true } });
    const scale = title.object.getWorldScale(new THREE.Vector3()).x;
    expect(title.size * scale).toBeCloseTo(2 * (1080 / 640) * crashAt(130, 15122).pitch / 65.9);
  });
  it('T-TPL-C266-8 库存标题、零轴、跌幅和游标余额按各自字号绘制和对齐', async () => {
    const { labels, atlas } = await mountedText({
      stock: true, font: { family: 'system:sans', bold: false, shadow: false },
      stockLabelFont: { family: 'embedded:uniform', bold: true, shadow: false },
    });
    expect(atlas).toHaveLength(0);
    const captions = labels.filter(l => l.align === 'center');
    expect(captions.map(l => l.text)).toEqual([defaults.label, '0', '-68']);
    for (const l of captions) {
      expect(l.font).toMatchObject({ family: 'embedded:uniform', bold: true, shadow: false });
      expect(l.size).toBeCloseTo(l.text === defaults.label ? 6 : 7.2);
    }
    const digits = labels.filter(l => l.align === 'left');
    expect(digits.map(l => l.text).join('')).toBe('24');
    expect(digits[0]!.font).toMatchObject({ family: 'system:sans', bold: false, shadow: false });
    expect(digits[0]!.size).toBeCloseTo(4.3 * 3);
    const xs = digits.map(l => l.object.getWorldPosition(new THREE.Vector3()).x);
    expect(xs[0]).toBeCloseTo(-6 * 4.3 * 3);
    expect(xs[1]).toBeCloseTo(0);
  });
  it('T-TPL-C266-9 库存模式默认标注带阴影、余额加粗，余额可单独关阴影', async () => {
    const original = await mountedText({ stock: true });
    expect(original.labels[0]!.font).toMatchObject({ family: 'embedded:default', bold: false, shadow: true });
    expect(original.labels.at(-1)!.font).toMatchObject({ family: 'embedded:default', bold: true, shadow: true });
    const edited = await mountedText({ stock: true, font: { family: 'embedded:default', bold: true, shadow: false } });
    expect(edited.labels[0]!.font).toMatchObject({ bold: false, shadow: true });
    expect(edited.labels.at(-1)!.font).toMatchObject({ bold: true, shadow: false });
  });
  it('T-TPL-C266 默认帧数与变速后的事件映射', () => {
    expect(win.duration * 60).toBeCloseTo(299);
    const changed = overlayWindows(30, 0.43, 2.1, 0.65);
    for (const f of [SEG.inEnd, SEG.outStart, 15, SEG.outEnd, 15]) {
      expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
    }
  });
});

it('T-TPL-C266-10 光晕和线芯独立切换，实际材质与金额进位同帧更新', async () => {
  for (const [n, loss, halo] of [[49, 961, .122], [50, 1004, .122], [95, 5892, .07], [226, 15122, .481]] as const) {
    const { uniforms } = await mountedText({}, 1920, n);
    expect(uniforms.halo!.value).toBeCloseTo(halo, 8);
    expect(uniforms.count!.value).toBe(String(loss).length + 2);
    const digits = uniforms.digits!.value as Float32Array;
    expect(Array.from(digits.slice(2, 2 + String(loss).length)).join('')).toBe(String(loss));
    expect(uniforms.edge!.value).toBeCloseTo(crashAt(n, 15122).edge);
  }
});
