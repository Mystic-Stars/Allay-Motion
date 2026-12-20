import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import {
  applyPreset, defaultParams, localizePresetParams, parseManifest, sanitizeParams,
  type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/baseline-ripple/src/index';
import { letterInk } from '../../packages/templates/baseline-ripple/src/ink';
import { gleamAt, letterAt, SEG, splitLine } from '../../packages/templates/baseline-ripple/src/layout';

const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/baseline-ripple/manifest.json'), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { manifest } = parsed;
const { params = [], presets = [] } = manifest;
const defaults = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));

it('T-TPL-C104-9 五格高的兜底大写字沿用字宽，宽字母仍有完整末行', () => {
  const ctx = {
    THREE, params: defaults,
    text: { rasterize: () => ({ width: 4, height: 5, data: new Uint8Array(20).fill(1) }) },
  } as unknown as SetupContext;
  for (const [text, width] of [['C', 28.8], ['T', 33.55], ['M', 47.9]] as const) {
    const glyph = letterInk(ctx, text)!;
    try {
      expect(glyph.width).toBe(width);
      const { data, width: w, height: h } = glyph.field.image;
      if (!data) throw new Error('字形距离场缺少像素数据');
      expect(data[Math.floor(h / 2 - 22) * w + Math.floor(w / 2)]).toBeLessThan(128);
    } finally { glyph.field.dispose(); }
  }
});

// 只替换宿主回调，用程序生成的空心框检验距离场，不读取任何字体或图片。
async function mount(changes: ParamValues = {}, width = 1920, height = 1080, fps = 60) {
  const scene = new THREE.Scene();
  const warn = vi.fn<SetupContext['warn']>();
  const cue = vi.fn<SetupContext['audio']['cue']>();
  const rasterize = vi.fn<SetupContext['text']['rasterize']>(({ text, cells = 1 }) => {
    const w = 5 * cells, h = 7 * cells;
    const data = new Uint8Array(w * h);
    if (text !== '∅') {
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        if (x === 0 || x === w - 1 || y === 0 || y === h - 1) data[y * w + x] = 1;
      }
    }
    return { width: w, height: h, data };
  });
  const instance = await template.setup({
    THREE, scene, params: sanitizeParams(params, { ...defaults, ...changes }),
    stage: { width, height, aspect: width / height, fps, pixelScale: 1 },
    text: { rasterize }, audio: { cue }, warn,
  } as unknown as SetupContext);
  const root = scene.children[0]!;
  const letters = root.children.map((mesh) => {
    if (!(mesh instanceof THREE.Mesh) || !(mesh.material instanceof THREE.ShaderMaterial)) throw new Error('缺少字面网格');
    const uniforms: Record<string, { value: unknown }> = mesh.material.uniforms;
    const field = uniforms.glyph?.value;
    if (!(field instanceof THREE.DataTexture)) throw new Error('缺少字形距离场');
    return { mesh, uniforms, field, material: mesh.material };
  });
  expect(warn).not.toHaveBeenCalled();
  return { instance, root, letters, scene, cue, rasterize, warn };
}

describe('T-TPL-C104 基线轻浪', () => {
  it('T-TPL-C104-1 零振幅下所有字共享同一基线且没有角位移', () => {
    for (const f of [10, 15, 55, 310, 820, 850]) for (let i = 0; i < 11; i++) {
      const p = letterAt(f, i, 11, 0, 5);
      expect(Math.abs(p.y) + Math.abs(p.angle)).toBe(0);
      expect(Math.abs(p.x)).toBe(0);
    }
  });
  it('T-TPL-C104-2 空格占相位，组合重音和连字符表情各占一位', () => {
    expect(splitLine('风 é👩‍🔧A')).toEqual(['风', ' ', 'é', '👩‍🔧', 'A']);
    expect(splitLine('')).toEqual([]);
  });
  it('T-TPL-C104-3 两种语言的长波预设改变相位和振幅', async () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.defaultOutput).toEqual({ width: 1920, height: 1080, fps: 60 });
    expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(presets.map(p => p.key)).toEqual(['standard', 'long-swell', 'tide']);
    const labels = [
      manifest.name, manifest.description, ...params.map(p => p.label), ...presets.map(p => p.name),
      ...manifest.groups!.map(g => g.label), ...manifest.timeline!.segments.map(s => s.label),
    ];
    for (const label of labels) expect(label).toMatchObject({ 'zh-CN': expect.stringMatching(/\S/), en: expect.stringMatching(/\S/) });
    for (const locale of ['zh-CN', 'en'] as const) {
      const base = defaultParams(params, { locale });
      expect(base).toMatchObject({
        ...refDurations(SEG), line: locale === 'en' ? 'CUSTOM TEXT' : '自定义文字',
        amplitude: 7, wavelength: 5, font: { family: 'embedded:default' }, color: '#ED0000', gleam: true, scale: 1,
      });
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      expect(takes[0]).toEqual(base);
      expect(takes[1]).toEqual({ ...base, amplitude: 12, wavelength: 9 });
      expect(takes[2]).toEqual({ ...base, line: locale === 'en' ? 'The tide passes' : '潮声经过' });
      for (const [i, take] of takes.entries()) {
        expect(take).toEqual({ ...base, ...localizePresetParams(params, presets[i]!.params, locale) });
        expect(sanitizeParams(params, take)).toEqual(take);
        const { instance, letters, root, warn } = await mount(take);
        const chars = splitLine(String(take.line));
        expect(letters).toHaveLength(chars.filter(ch => ch.trim()).length);
        instance.update(200 / 60);
        const pose = letterAt(200, 2, chars.length, Number(take.amplitude), Number(take.wavelength));
        expect(letters[2]!.mesh.rotation.z).toBeCloseTo(pose.angle, 8);
        expect(letters[2]!.mesh.position.y).toBeCloseTo(4 + pose.y, 8);
        instance.update(instance.duration);
        expect(root.visible).toBe(false);
        expect(letters.every(l => !l.mesh.visible)).toBe(true);
        instance.dispose?.();
        expect(warn).not.toHaveBeenCalled();
      }
      const sample = (f: number) => takes.slice(0, 2).map((p) => letterAt(f, 2, 5, Number(p.amplitude), Number(p.wavelength)));
      expect(sample(200)[0]?.angle).not.toBeCloseTo(sample(200)[1]!.angle, 4);
      expect(sample(866).map((v) => v.scale)).toEqual([0, 0]);
    }
  });
  it('T-TPL-C104-4 首尾字不同步，前后帧与倒拖保持相同姿态', () => {
    expect(win.duration * 60).toBeCloseTo(866);
    expect(frameCount(win.duration, 60)).toBe(867);
    const pose = (f: number, i: number) => letterAt(refFrameAt(f / 60, win, SEG), i, 11, 7, 5);
    // 统一量字面高度，描边和挤出不参与比例。退出按 866 - f 倒数。
    expect(pose(12, 0).scale).toBeCloseTo(31 / 50, 8);
    expect(pose(12, 10).scale).toBe(0);
    expect(pose(11, 5).scale).toBe(0);
    expect(pose(12, 5).scale).toBeCloseTo(1.4 / 50, 8);
    expect(pose(16, 5).scale).toBeCloseTo(17 / 50, 8);
    expect(pose(18, 7).scale).toBeCloseTo(11 / 50, 8);
    expect(pose(849, 7).scale).toBeCloseTo(13 / 50, 8);
    expect(pose(30, 10).scale).toBeCloseTo(28 / 50, 8);
    expect(pose(855, 0).scale).toBeCloseTo(37 / 50, 8);
    expect(pose(20, 0).scale).toBeCloseTo(50.4 / 50, 8);
    expect(pose(20, 1).scale).toBeCloseTo(50.6 / 50, 8);
    expect(letterAt(18, 3, 5, 7, 5).scale).toBeCloseTo(8.5 / 50, 8);
    expect(letterAt(12, 0, 1, 7, 5).scale).toBeCloseTo(31 / 50, 8);
    const alt = overlayWindows(30, 0.5, 4, 1);
    for (const f of [19, 20, 21, 65, 174, 550, 20]) {
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
      expect(pose(f, 3).y).toBeCloseTo(letterAt(f, 3, 11, 7, 5).y);
    }
  });

  it('T-TPL-C104-5 默认字行只扫一次，横摆、角度、字高和亮带可倒拖复现', async () => {
    const { instance, letters, cue, rasterize } = await mount();
    expect(instance.cutTime).toBeNull();
    expect(instance.duration).toBeCloseTo(866 / 60, 10);
    expect(cue).toHaveBeenCalledExactlyOnceWith('minecraft:block.note_block.hat', timeAtRef(10, win, SEG), { gain: .3 });
    const first = letters[0]!;
    const state = (f: number) => {
      instance.update(f / 60);
      return letters.map(({ mesh, uniforms }) => [
        mesh.visible, ...mesh.position.toArray(), mesh.scale.x, mesh.rotation.z, uniforms.shine!.value,
      ]);
    };
    for (const [f, x] of [[52, 605], [60, 549], [65, 513], [98, 322], [143, 164], [174, 115], [205, 55]] as const) {
      expect(gleamAt(f)).toBe(x);
      state(f);
      for (const { uniforms } of letters) expect(uniforms.shine!.value).toBeCloseTo(x, 8);
    }
    for (const f of [51, 206, 550]) {
      state(f);
      expect(first.uniforms.shine!.value).toBe(-1);
    }
    state(60);
    expect(first.mesh.rotation.z).toBeCloseTo(.030, 8);
    expect(first.mesh.position.x).toBeCloseTo((28.8 - 431.5) / 2 - 55 * Math.sin(.030), 8);
    expect(first.mesh.position.y).toBeCloseTo(4.8, 8);
    state(18);
    expect(letters[6]!.mesh.scale.x).toBeCloseTo(11 / 50, 8);
    for (const event of [5, 19, 52, 56, 98, 205, 811, 849, 862]) {
      const before = state(event - 1), at = state(event), after = state(event + 1);
      state(420);
      expect(state(event + 1)).toEqual(after);
      expect(state(event)).toEqual(at);
      expect(state(event - 1)).toEqual(before);
    }
    expect(cue).toHaveBeenCalledTimes(1);
    expect(rasterize).toHaveBeenCalledTimes(new Set('CUSTOMTEXT').size);
    instance.dispose?.();
  });

  it('T-TPL-C104-6 距离场保留字腔、字面上下沿与外部空白，重复字只释放一次纹理', async () => {
    const { instance, letters, scene, rasterize } = await mount({ line: 'OO' });
    const { field, mesh, uniforms, material } = letters[0]!;
    expect(letters[1]!.field).toBe(field);
    expect(rasterize.mock.calls).toEqual([[{ text: 'O', font: defaults.font, size: 8, cells: 1, align: 'left' }]]);
    expect(field.format).toBe(THREE.RedFormat);
    expect(field.minFilter).toBe(THREE.LinearFilter);
    expect(field.magFilter).toBe(THREE.LinearFilter);
    const { data, width, height } = field.image;
    if (!(data instanceof Uint8Array)) throw new Error('缺少字形字节');
    expect(data).toHaveLength(width * height);
    expect(uniforms.size!.value).toEqual(new THREE.Vector2(width, height));
    const at = (x: number, y: number) => data[Math.floor(y + height / 2) * width + Math.floor(x + width / 2)]!;
    expect(at(0, 0)).toBeGreaterThan(128);
    expect(at(-10, 0)).toBeLessThan(128);
    expect(at(0, 24.5)).toBe(128);
    expect(at(0, -24.5)).toBe(128);
    expect(at(0, 25.5)).toBe(138);
    expect(data[0]).toBe(248);
    const release = vi.spyOn(field, 'dispose');
    const geometry = vi.spyOn(mesh.geometry, 'dispose');
    const shader = vi.spyOn(material, 'dispose');
    instance.dispose?.();
    expect(release).toHaveBeenCalledTimes(1);
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(shader).toHaveBeenCalledTimes(1);
    expect(scene.children).toHaveLength(0);
  });

  it('T-TPL-C104-7 自定义混排、字体、色彩、大小、关扫光与改时长实际生效', async () => {
    const changes = {
      line: '风 é👩‍🔧A', color: '#28B6AD', gleam: false, amplitude: 0, scale: .6,
      font: { family: 'system:sans', bold: true, italic: true, underline: true, shadow: true, outline: '#372504' },
      inDuration: .5, hold: 4, outDuration: 1, sound: 'test:custom', volume: .62,
    };
    const { instance, root, letters, cue, rasterize } = await mount(changes, 1080, 1920, 30);
    const alt = overlayWindows(30, .5, 4, 1);
    expect(instance.duration).toBe(5.5);
    expect(cue).toHaveBeenCalledExactlyOnceWith(changes.sound, timeAtRef(10, alt, SEG), { gain: .62 });
    expect(rasterize.mock.calls.map(([o]) => o.text)).toEqual(['风', 'é', '👩‍🔧', 'A']);
    for (const [o] of rasterize.mock.calls) expect(o).toMatchObject({ font: changes.font, cells: 2 });
    expect(letters).toHaveLength(4);
    expect(root.scale.x).toBeCloseTo(1.8, 8);
    instance.update(timeAtRef(12, alt, SEG));
    expect(letters[1]!.mesh.scale.x).toBeCloseTo(1.4 / 50, 8);
    instance.update(timeAtRef(98, alt, SEG));
    const xs = letters.map(l => l.mesh.position.x);
    expect(xs[1]! - xs[0]!).toBeGreaterThan(xs[2]! - xs[1]!);
    for (const { mesh, uniforms } of letters) {
      expect(mesh.position.y).toBe(4);
      expect(Math.abs(mesh.rotation.z)).toBe(0);
      expect(uniforms.ink!.value).toEqual(new THREE.Color(changes.color));
      expect(uniforms.rim!.value).toEqual(new THREE.Color(changes.font.outline));
      expect(uniforms.tilt!.value).toBeGreaterThan(0);
      expect(uniforms.dropShadow!.value).toBe(true);
      expect(uniforms.shine!.value).toBe(-1);
    }
    instance.update(timeAtRef(855, alt, SEG));
    expect(letters[0]!.mesh.scale.x).toBeCloseTo(37 / 50, 8);
    instance.dispose?.();
  });

  it('T-TPL-C104-8 空文案和无墨迹不出字、不发声，长行适配三画幅且首末快门透明', async () => {
    for (const line of ['', '   ', '∅']) {
      const { instance, root, letters, cue } = await mount({ line });
      instance.update(2);
      expect(letters).toHaveLength(0);
      expect(root.visible).toBe(false);
      expect(cue).not.toHaveBeenCalled();
      instance.dispose?.();
    }
    for (const [width, height, fps] of [[1920, 1080, 60], [1080, 1920, 30], [1080, 1080, 24]] as const) {
      const { instance, root, letters, cue, warn } = await mount({
        line: 'W'.repeat(40), sound: null, scale: 1.5, amplitude: 18, wavelength: 2,
        inDuration: .1, hold: .1, outDuration: .1,
      }, width, height, fps);
      expect(letters).toHaveLength(40);
      const rowWidth = 40 * 47.9 + 39 * 7.2;
      expect((rowWidth + 24) * root.scale.x).toBeCloseTo(width * .82, 8);
      for (const t of [0, .49 / fps, instance.duration, instance.duration - .49 / fps]) {
        instance.update(t);
        expect(root.visible).toBe(false);
      }
      instance.update(instance.duration / 2);
      expect(root.visible).toBe(true);
      expect(letters.every(l => l.mesh.visible)).toBe(true);
      const bounds = new THREE.Box3().setFromObject(root);
      expect(bounds.min.x).toBeGreaterThan(-width / 2);
      expect(bounds.max.x).toBeLessThan(width / 2);
      expect(bounds.min.y).toBeGreaterThan(-height / 2);
      expect(bounds.max.y).toBeLessThan(height / 2);
      expect(cue).not.toHaveBeenCalled();
      instance.dispose?.();
      expect(warn).not.toHaveBeenCalled();
    }
  });
});

it('T-TPL-C104-10 实拍字面居中，词缝收紧时不改变逐字节拍或基线', async () => {
  const { instance, letters, root } = await mount();
  try {
    instance.update(60 / 60);
    root.updateMatrixWorld(true);
    const centers = letters.map(({ mesh }) => {
      const p = mesh.getWorldPosition(new THREE.Vector3());
      return [320 + p.x / 3, 180 - p.y / 3];
    });
    for (const [i, x, y] of [[0, 121, 176], [2, 201, 176.5], [5, 333, 175.5], [6, 392.5, 177], [8, 472, 176]] as const) {
      expect(Math.abs(centers[i]![0]! - x)).toBeLessThan(1);
      expect(Math.abs(centers[i]![1]! - y)).toBeLessThan(1);
    }
    const rim = letters[0]!.uniforms.rim!.value;
    if (!(rim instanceof THREE.Color)) throw new Error('未生成描边色');
    expect(rim.getHex() >> 16).toBeGreaterThanOrEqual(86);
    expect(rim.getHex() >> 16).toBeLessThanOrEqual(91);
    expect(rim.getHex() & 0xffff).toBe(0);
  } finally { instance.dispose?.(); }
});

it('T-TPL-C104-11 七行字形压成五行时保留两侧竖笔、腰线和下方字腔', () => {
  // 生成一条偏上横杠及两段错开的竖笔，暴露等距抽行漏掉第二行的问题。
  const data = new Uint8Array(5 * 7);
  data[0] = data[5] = data[24] = data[34] = 1;
  data.fill(1, 11, 14);
  const ctx = {
    THREE, params: defaults, text: { rasterize: () => ({ width: 5, height: 7, data }) },
  } as unknown as SetupContext;
  for (const letter of ['S', 'E']) {
    const glyph = letterInk(ctx, letter)!;
    try {
      const { data: field, width, height } = glyph.field.image;
      if (!(field instanceof Uint8Array)) throw new Error('缺少字形字节');
      const inside = (x: number, y: number) => field[Math.floor(y + height / 2) * width + Math.floor(x + width / 2)]! < 128;
      expect(inside(-11, 10)).toBe(true);
      expect(inside(8, 10)).toBe(false);
      expect(inside(-13, 0)).toBe(true);
      expect(inside(10, 0)).toBe(true);
      expect(inside(15, 0)).toBe(letter === 'S');
      expect(inside(-11, -10)).toBe(false);
      expect(inside(11, -10)).toBe(true);
    } finally { glyph.field.dispose(); }
  }
});
