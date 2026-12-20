import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { subframeTimes } from '../../packages/engine/src/frames';
import { computeStage } from '../../packages/engine/src/stage';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValues, type SetupContext, type TextBitmap } from '../../packages/template-sdk/src/index';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/detent-slider/src/index';
import { detent, SEG, SETTLED, sliderAt } from '../../packages/templates/detent-slider/src/layout';

const { resolve } = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/detent-slider/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const { params = [], presets = [] } = parsed.manifest;
const d = defaultParams(params, { locale: 'en' });
const win = overlayWindows(60, Number(d.inDuration), Number(d.hold), Number(d.outDuration));

// 空心框四边只有一格墨，丢掉任意一行或一列都能查出。中间可留出词间空白。
function outline(width: number, height: number, gap = 0): TextBitmap {
  const data = new Uint8Array(width * height);
  const split = Math.floor((width - gap) / 2);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (x >= split && x < split + gap) continue;
    if (!x || !y || x === width - 1 || y === height - 1) data[y * width + x] = 1;
  }
  return { width, height, data };
}

// 模拟系统字的非对称行框。只替换宿主文字与声音回调，读取模板实际上传的纹理和着色器参数。
async function mount(changes: ParamValues = {}, first = outline(87, 14), last = outline(96, 14)) {
  const values = sanitizeParams(params, { ...d, ...changes });
  const stage = computeStage({ width: 640, height: 360, fps: 60 });
  const scene = new THREE.Scene();
  const rasterize = vi.fn<SetupContext['text']['rasterize']>(({ text }) => {
    const src = text === values.label ? first : last;
    const width = src.width + 6, height = src.height + 12;
    const data = new Uint8Array(width * height);
    for (let y = 0; y < src.height; y++) {
      data.set(src.data.subarray(y * src.width, (y + 1) * src.width), (y + 8) * width + 1);
    }
    return { width, height, data };
  });
  const create = vi.fn<SetupContext['text']['create']>(() => ({ object: new THREE.Group(), width: 420, height: 32, setOpacity: vi.fn() }));
  const instance = await template.setup({ THREE, scene, stage, params: values, text: { rasterize, create }, audio: { cue: vi.fn() } } as unknown as SetupContext);
  const root = scene.children[0]!;
  const board = root.children[0];
  if (!(board instanceof THREE.Mesh) || !(board.material instanceof THREE.ShaderMaterial)) throw new Error('缺少滑钮底板');
  const uniforms: Record<string, { value: unknown }> = board.material.uniforms;
  function caption(key: 'first' | 'last') {
    const ink = uniforms[key]?.value, box = uniforms[`${key}Box`]?.value;
    if (!(ink instanceof THREE.DataTexture) || !(box instanceof THREE.Vector4)) throw new Error('缺少墨迹纹理或定位框');
    root.updateMatrixWorld();
    const rect = new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(box.x, box.y, 0), new THREE.Vector3(box.z, box.w, 0));
    const { min, max } = rect.applyMatrix4(root.matrixWorld);
    const k = stage.pixelScale;
    const bounds = [320 + min.x * k, 180 - max.y * k, 320 + max.x * k, 180 - min.y * k] as const;
    return { ink, box, bounds };
  }
  return { instance, root, uniforms, caption, rasterize, create, stage };
}

describe('T-TPL-C238 档位滑钮', () => {
  it('T-TPL-C238-1 五档 68% 落在 75% 对应的第四格', () => {
    expect(detent(68, 5)).toEqual({ index: 3, percent: 75, x: 75 });
    expect(sliderAt(103, -141, 75).x).toBeCloseTo(74.8875, 6);
    expect(sliderAt(104, -141, 75).x).toBe(75);
  });
  it('T-TPL-C238-2 两端刻度对齐，反向与同档不越界', () => {
    for (let steps = 2; steps <= 11; steps++) {
      expect(detent(0, steps)).toEqual({ index: 0, percent: 0, x: -141 });
      expect(detent(100, steps)).toEqual({ index: steps - 1, percent: 100, x: 147 });
    }
    expect(sliderAt(104, 147, -141).x).toBe(-141);
    expect(sliderAt(120, 147, -141).x).toBe(-141);
    expect(sliderAt(60, 3, 3).x).toBe(3);
  });
  it('T-TPL-C238-3 三档预设显示实际 50%，反向预设从右端出发', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      const takes = presets.map((p) => applyPreset(params, p, { locale }));
      for (const take of takes) expect(sanitizeParams(params, take)).toEqual(take);
      expect(takes[1]).toMatchObject({ steps: 3, target: 64, readout: true });
      expect(detent(64, 3).percent).toBe(50);
      expect(takes[2]).toMatchObject({ from: 100, target: 0 });
    }
  });
  it('T-TPL-C238-4 擦字、上抬、回摆和两处闪光可在变速后重取', () => {
    expect(win.duration * 60).toBeCloseTo(184);
    expect(win.out.end * 60).toBeCloseTo(183);
    const alt = overlayWindows(30, 0.5, 3, 0.7);
    for (const f of [59, 60, 61, 62, 63, 70, 71, 72, 77, 78, 79, 103, 104, 105, 62]) {
      expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
      expect(refFrameAt(timeAtRef(f, alt, SEG), alt, SEG)).toBeCloseTo(f);
    }
    const at = (f: number) => sliderAt(f, -141, 147);
    expect([60, 61, 62, 63, 64].map((f) => Math.round(at(f).x + at(f).shift + 320))).toEqual([305, 325, 344, 360, 372]);
    expect([62, 63, 64].map((f) => at(f).lift)).toEqual([7.65, 7.93, 7.05]);
    expect(at(59).angle * at(66).angle).toBeLessThan(0);
    expect(at(73).flare.opacity).toBe(0);
    expect(at(74).flare.opacity).toBeCloseTo(0.62);
    expect(at(77).glint.opacity).toBe(0);
    expect(at(78).glint.opacity).toBeCloseTo(0.5);
    expect(at(78).flare.opacity).toBe(1);
    expect(at(83).glint.opacity).toBe(1);
    expect(at(86).flare.radius).toBe(23);
    expect(at(89).glint.radius).toBe(18);
    expect(at(104).flare.opacity).toBe(0);
    expect(at(104).glint.opacity).toBeGreaterThan(0);
    expect(at(104.5).glint.opacity).toBe(0);
    expect(at(108).glint.opacity).toBe(0);
  });
  it('T-TPL-C238-5 停留时光泽和位姿恒定，退出时重新变亮', () => {
    const at = (f: number) => sliderAt(f, -141, 147);
    const settled = at(SETTLED);
    for (let f = SETTLED; f <= SEG.outStart; f += 0.25) expect(at(f)).toEqual(settled);
    expect(settled).toMatchObject({ x: 147, red: 125, angle: 0, scale: 1 });
    expect(settled.lift).toBeCloseTo(-0.2, 8);
    expect(at(36).gradientX).toBeGreaterThan(0);
    expect(at(60).gradientX).toBeLessThan(0);
    expect(at(176).red).toBeGreaterThan(settled.red);
    expect(at(182).scale * 407).toBeCloseTo(110.8);
    expect(at(183).scale * 407).toBeCloseTo(59.6);
  });
  it('T-TPL-C238-12 完整保留第 183 帧的小按钮，下一帧的所有快门样本透明', async () => {
    const { instance, root } = await mount();
    for (let i = 1; i <= 183; i++) {
      expect(refFrameAt(i / 60, win, SEG)).toBeCloseTo(i, 8);
    }
    for (const t of subframeTimes(184 / 60, 8, 360, 60, win.duration)) {
      instance.update(t);
      expect(root.visible).toBe(false);
    }
    instance.update(183 / 60);
    expect(root.visible).toBe(true);
    expect(root.scale.x * 407 / 3).toBeCloseTo(59.6, 6);
    instance.dispose?.();
  });
  it('T-TPL-C238-6 两种语言的标准演示使用片中两段英文和游戏字体', () => {
    for (const locale of ['zh-CN', 'en'] as const) {
      expect(defaultParams(params, { locale })).toMatchObject({
        label: 'Your Text', result: 'Goes Here', font: { family: 'minecraft:default', bold: true }, resultFont: { family: 'minecraft:default', bold: true },
      });
    }
  });
  it('T-TPL-C238-7 第 105–153 帧的中心及标准快门全部子帧的位姿和光效完全相同', () => {
    const settled = sliderAt(120, -141, 147);
    for (let frame = 105; frame <= 153; frame++) {
      const center = frame / 60;
      for (const t of [center, ...subframeTimes(center, 8, 180, 60, win.duration)]) {
        const f = refFrameAt(t, win, SEG);
        expect(sliderAt(f, -141, 147), `第 ${frame} 帧，参考帧 ${f}`).toStrictEqual(settled);
      }
    }
  });
  it('T-TPL-C238-8 缺游戏字体时按实际墨迹定位，640×360 下与参考帧对齐', async () => {
    const { instance, caption } = await mount();
    for (const [f, key, w, bounds] of [
      [46, 'first', 87, [255, 165, 479, 193]],
      [92, 'last', 96, [157, 165, 390, 193]],
      [137, 'last', 96, [157, 165, 390, 193]],
    ] as const) {
      instance.update(f / 60);
      const { ink, bounds: actual } = caption(key);
      expect(ink.image).toEqual({ width: w, height: 14, data: outline(w, 14).data.map(v => v * 255) });
      expect([ink.minFilter, ink.magFilter]).toEqual([THREE.NearestFilter, THREE.NearestFilter]);
      expect(actual.map(Math.round)).toEqual(bounds);
    }
    instance.dispose?.();
  });
  it('T-TPL-C238-9 正反向及缩放两端完整保留长句和导入字体的边缘、间距，字影避开把手和板边', async () => {
    const font = { family: `user:${'a'.repeat(32)}`, bold: false, italic: true };
    const long = outline(640, 20, 12), short = outline(22, 18);
    for (const scale of [0.3, 1, 1.5]) for (const from of [0, 100]) {
      const label = 'W'.repeat(19) + ' ' + 'W'.repeat(20);
      const { instance, caption, uniforms, root, rasterize, stage } = await mount({ scale, from, target: 100 - from, label, result: '好', font, resultFont: font }, long, short);
      expect(rasterize.mock.calls.map(([o]) => o.text)).toEqual([label, '好']);
      for (const [o] of rasterize.mock.calls) expect(o.font).toMatchObject(font);
      for (const [f, key, src] of [[46, 'first', long], [137, 'last', short]] as const) {
        instance.update(f / 60);
        const { ink, box, bounds: [x0, y0, x1, y1] } = caption(key);
        expect(ink.image).toEqual({ ...src, data: src.data.map(v => v * 255) });
        expect(box.z / box.w).toBeCloseTo(src.width / src.height, 8);
        // 长句用足可用宽度，短字按墨高对齐。最大缩放受板宽占画面 88% 限制。
        expect(key === 'first' ? box.z : box.w).toBeCloseTo(key === 'first' ? 224 : 27.5, 8);
        expect(root.scale.x * stage.pixelScale).toBeCloseTo(Math.min(scale, 640 * 0.88 / 407), 8);
        expect(Math.min(x0, y0, 640 - x1, 360 - y1)).toBeGreaterThan(5);
        const left = box.x - box.z / 2 - 3.55, right = box.x + box.z / 2 + 0.8;
        expect(left).toBeGreaterThan(-196.9);
        expect(right).toBeLessThan(203.5);
        expect(Math.abs(box.y) + box.w / 2 + 3.3).toBeLessThan(40);
        const handle = Number(uniforms.center?.value);
        expect(right < handle - 48.8 || left > handle + 43.3).toBe(true);
      }
      instance.dispose?.();
    }
  });
  it('T-TPL-C238-10 游戏粗体只收紧空列，空墨迹不产生可见像素，单字保持比例', async () => {
    const game = await mount({}, outline(116, 14, 12), outline(0, 0));
    expect(game.caption('first').ink.image.data).toEqual(outline(114, 14, 10).data.map(v => v * 255));
    expect(game.caption('last').ink.image).toEqual({ width: 1, height: 1, data: new Uint8Array(1) });
    game.instance.dispose?.();
    const single = await mount({ label: '开', result: ' ' }, outline(16, 16));
    const { box } = single.caption('first');
    expect([box.z, box.w]).toEqual([27.5, 27.5]);
    expect(single.caption('last').ink.image.data).toEqual(new Uint8Array(1));
    single.instance.dispose?.();
  });
  it('T-TPL-C238-11 编号模式沿用上方文字，第 71 帧切换到实际档值', async () => {
    const numbered = await mount({ steps: 3, target: 64, readout: true });
    expect(numbered.rasterize).not.toHaveBeenCalled();
    expect(numbered.create.mock.calls.map(([o]) => o.text)).toEqual(['Your Text 0%', 'Goes Here 50%']);
    expect(numbered.uniforms.numbered?.value).toBe(1);
    const labels = numbered.root.children.slice(-2);
    for (const f of [70, 71, 137, 70]) {
      numbered.instance.update(f / 60);
      expect(labels.map(o => o.visible)).toEqual([f < 71, f >= 71]);
      expect(labels.every(o => o.position.y > 45.5)).toBe(true);
    }
    numbered.instance.dispose?.();
  });
});
