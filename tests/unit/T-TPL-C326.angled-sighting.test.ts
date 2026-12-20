import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema, type SetupContext } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import template from '../../packages/templates/angled-sighting/src/index';
import { middleRow } from '../../packages/templates/angled-sighting/src/letters';
import { anchorY, CUES, MAIN_WIDTH, SEG, sample } from '../../packages/templates/angled-sighting/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/angled-sighting/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'en' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

// 用带空白边的非对称墨迹检查运行时排字，测试数据不包含游戏字形。
async function renderState(width: number, height: number, params = defaults) {
  const scene = new THREE.Scene();
  const cues: number[] = [];
  const glyphs: string[] = [];
  const instance = await template.setup({
    THREE, scene, params,
    stage: { width, height, aspect: width / height, fps: 60, pixelScale: 1 },
    audio: { cue: (_id: string, at: number) => cues.push(Math.round(at * 60)) },
    text: {
      rasterize: ({ text }: { text: string }) => {
        glyphs.push(text);
        const data = new Uint8Array(12 * 16);
        for (let y = 1; y < 15; y++) data.fill(1, y * 12, y * 12 + (y < 4 ? 12 : 4));
        return { data, width: 12, height: 16 };
      },
    },
  } as unknown as SetupContext);
  const mesh = scene.children[0];
  if (!(mesh instanceof THREE.Mesh && mesh.material instanceof THREE.ShaderMaterial)) throw new Error('未创建题签图层');
  const { uniforms } = mesh.material;
  const at = (n: number) => {
    instance.update(n / 60);
    return {
      visible: mesh.visible,
      main: uniforms.showTitle!.value as boolean,
      caption: uniforms.showCaption!.value as boolean,
      rule: uniforms.showRule!.value as boolean,
      width: uniforms.widthScale!.value as number,
      radius: uniforms.ruleRadius!.value as number,
    };
  };
  return { at, instance, uniforms, cues, glyphs, scene };
}

it('T-TPL-C326-1 正反倾角同轴，长地名在横、竖、方画幅都保留顶边', async () => {
  expect(anchorY(0, MAIN_WIDTH, 208.5)).toBe(44);
  expect(anchorY(12, MAIN_WIDTH, 208.5)).toBe(anchorY(-12, MAIN_WIDTH, 208.5));
  for (const [w, h] of [[1920, 1080], [1080, 1920], [1080, 1080]] as const) {
    const positive = await renderState(w, h, { ...defaults, tilt: 12 });
    const negative = await renderState(w, h, { ...defaults, tilt: -12 });
    expect(positive.uniforms.anchor!.value).toBe(negative.uniforms.anchor!.value);
    expect(positive.uniforms.tilt!.value).toBe(12);
    expect(negative.uniforms.tilt!.value).toBe(-12);
    expect(positive.at(160)).toEqual(negative.at(160));
    expect(positive.glyphs.join('')).toBe('THEENDFIELDSYOUHAVEENTERED');
    expect(positive.glyphs).toEqual(negative.glyphs);
    const texture = positive.uniforms.letters!.value as InstanceType<typeof THREE.DataTexture>;
    const image = texture.image as { data: Uint8Array; width: number };
    const ink = (x: number, y: number) => image.data[(y + 8) * 4 * image.width + (x + 8) * 4];
    // 同一个非对称测试字在左侧有竖画，右侧只有顶端一横。
    expect([ink(2, 12), ink(14, 2), ink(14, 12)]).toEqual([255, 255, 0]);
    for (const view of [positive, negative]) {
      expect(view.uniforms.titleWidth!.value).toBeCloseTo(282.15);
      expect(view.uniforms.captionWidth!.value).toBeCloseTo(208.5);
      view.instance.dispose?.();
      expect(view.scene.children).toHaveLength(0);
    }
  }
});

it('T-TPL-C326-2 文字保持正向，空行单独关闭，长句限宽', async () => {
  const cap = await renderState(1080, 1920, { ...defaults, place: '', caption: 'X'.repeat(40) });
  expect(cap.at(160)).toMatchObject({ visible: true, main: false, caption: true, rule: false });
  expect(cap.uniforms.captionWidth!.value).toBeCloseTo(510);
  const title = await renderState(1920, 1080, { ...defaults, place: 'A'.repeat(40), caption: '', tilt: -15 });
  expect(title.at(160)).toMatchObject({ visible: true, main: true, caption: false, rule: true });
  expect(title.uniforms.titleWidth!.value).toBeCloseTo(510);
  expect(title.uniforms.anchor!.value).toBeGreaterThan(90);
  const empty = await renderState(1080, 1080, { ...defaults, place: ' ', caption: '', sound: null });
  expect(empty.at(160).visible).toBe(false);
  expect(empty.cues).toEqual([]);
  for (const view of [cap, title, empty]) view.instance.dispose?.();
});

it('T-TPL-C326-3 双语默认值、两个出厂预设、248 帧与变速音效', async () => {
  expect(manifest.timeline?.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  expect(manifest.presets).toHaveLength(2);
  for (const locale of ['zh-CN', 'en'] as const) {
    const [standard, alternate] = manifest.presets!.map(p => applyPreset(defs, p, { locale }));
    expect(standard).toMatchObject({
      ...refDurations(SEG), tilt: 0, place: 'THE END FIELDS', caption: 'YOU HAVE ENTERED',
      font: { family: 'minecraft:default', bold: true }, captionFont: { family: 'minecraft:default' },
    });
    expect(alternate).toEqual({ ...standard, tilt: -12 });
    for (const p of [standard!, alternate!]) {
      expect(sanitizeParams(defs, p, { locale })).toEqual(p);
      const { at, instance, cues } = await renderState(1920, 1080, p);
      expect(frameCount(instance.duration, 60)).toBe(248);
      expect(cues).toEqual([16, 24, 32, 55, 243]);
      expect(at(138).visible).toBe(true);
      expect(at(247).visible).toBe(false);
      instance.dispose?.();
    }
  }
  const win = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  for (let n = 1; n <= 246; n++) expect(refFrameAt(n / 60, win, SEG)).toBeCloseTo(n, 8);
  for (const fps of [24, 30, 60]) {
    const changed = overlayWindows(fps, 0.22, 1.3, 0.41);
    expect(refFrameAt(0.5 / fps, changed, SEG)).toBeLessThan(SEG.inStart);
    expect(refFrameAt(changed.duration - 0.5 / fps, changed, SEG)).toBeGreaterThan(SEG.outEnd);
    for (const f of CUES) expect(refFrameAt(timeAtRef(f, changed, SEG), changed, SEG)).toBeCloseTo(f);
  }
});

it('T-TPL-C326-4 原片 241 的主标题、分隔线、题眉依次出现并分开消失，逆序取帧可复现', async () => {
  const { at, instance } = await renderState(1920, 1080);
  expect([0, 1, 2, 3, 4].map(n => at(n).visible)).toEqual([false, false, false, true, true]);
  expect([11, 12, 13].map(n => at(n).rule)).toEqual([false, true, true]);
  expect([12, 13, 14].map(n => at(n).caption)).toEqual([false, true, true]);
  expect(at(12).radius).toBeCloseTo(3);
  expect(at(32).radius).toBeCloseTo(61);
  expect(at(160).radius).toBeCloseTo(128);
  expect(sample(20).width).toBeCloseTo(0.854);
  expect(sample(20).captionWidth).toBeCloseTo(0.811);
  expect(at(90).width).toBeCloseTo(0.975);
  expect(at(180).width).toBeCloseTo(1);
  expect(at(230).width).toBeCloseTo(0.94);
  expect([236, 237, 238].map(n => at(n).caption)).toEqual([true, true, false]);
  expect([239, 240, 241].map(n => at(n).rule)).toEqual([true, true, false]);
  expect([241, 242, 243, 247].map(n => at(n).visible)).toEqual([true, true, false, false]);
  const frames = [...CUES, 3, 12, 13, 224, 237, 240, 242].flatMap(f => [f - 1, f, f + 1]);
  const before = frames.map(at);
  expect(frames.reverse().map(at).reverse()).toEqual(before);
  instance.dispose?.();
});

it('T-TPL-C326-5 资源字形中的提前或推迟中横都落到字面中段，等宽竖画不变', () => {
  expect(middleRow([12, 4, 10, 4, 4, 4, 12])).toBe(2);
  expect(middleRow([12, 4, 4, 10, 4, 4, 12])).toBe(3);
  expect(middleRow([12, 4, 4, 4, 10, 4, 12])).toBe(4);
  expect(middleRow([4, 4, 4, 4, 4, 4, 4])).toBe(3);
});
