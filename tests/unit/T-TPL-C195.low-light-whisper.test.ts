import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import {
  applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValues, type SetupContext,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/low-light-whisper/src/index';
import { CUES, SEG, lineWidth, sample } from '../../packages/templates/low-light-whisper/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/low-light-whisper/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;
const defaults = defaultParams(defs);
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const events = [2, 3, 4, 6, 8, 9, 10, 12, 14, 15, 20, 22, 35, 38, 60, 105, 210, 314, 394, 401, 402, 407, 413, 415, 416];

// 只构造公开场景，取实际的可见性、着色器参数和提示时刻，不创建 WebGL 上下文。
async function mount(changes: ParamValues = {}, fps = 60, width = 1920, height = 1080) {
  const scene = new THREE.Scene();
  const params = { ...defaults, ...changes };
  const cue = vi.fn();
  const rasterize = vi.fn(() => ({
    width: 5, height: 3, data: Uint8Array.of(0, 1, 1, 1, 0, 0, 1, 0, 1, 0, 0, 1, 1, 1, 0),
  }));
  const instance = await template.setup({
    THREE, scene, params, stage: { width, height, fps, pixelScale: 1, aspect: width / height },
    audio: { cue }, text: { rasterize },
  } as unknown as SetupContext);
  const win = overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
  const mesh = scene.children[0] as InstanceType<typeof THREE.Mesh>;
  const uniforms = (mesh?.material as InstanceType<typeof THREE.ShaderMaterial>)?.uniforms;
  function at(t: number) {
    instance.update(t);
    return {
      visible: mesh?.visible ?? false, rise: uniforms?.rise?.value, tear: uniforms?.tear?.value,
      scale: uniforms?.scale?.value, fade: uniforms?.fade?.value, drift: uniforms?.drift?.value,
    };
  }
  return { instance, win, at, uniforms, cue, scene, rasterize };
}

describe('T-TPL-C195 暗处低语', () => {
  it('T-TPL-C195-1 双语默认值、两套预设与参考分段', () => {
    expect(manifest.category).toBe('overlay');
    expect(manifest.timeline?.segments.map(x => x.param)).toEqual(['inDuration', 'hold', 'outDuration']);
    expect(manifest.presets).toHaveLength(2);
    expect(SEG).toEqual({ inStart: 1, inEnd: 38, outStart: 401, outEnd: 418 });
    expect(CUES).toEqual([15]);
    expect(manifest.defaultOutput?.fps).toBe(60);
    for (const locale of ['zh-CN', 'en'] as const) {
      const values = defaultParams(defs, { locale });
      expect(values).toMatchObject(refDurations(SEG));
      expect(values).toMatchObject({
        inDuration: 38 / 60, hold: 363 / 60, outDuration: 18 / 60,
        line: 'WASTED', fray: 3, tone: '#FF4947', strip: true, motionBlur: true,
        font: { family: 'embedded:default', shadow: true }, sound: 'minecraft:entity.item.pickup', volume: .3,
      });
      for (const preset of manifest.presets!) {
        const input = { ...values, ...preset.params };
        expect(sanitizeParams(defs, input)).toEqual(input);
        expect(applyPreset(defs, preset, { locale })).toEqual(preset.key === 'standard' ? values : { ...values, fray: 0 });
      }
    }
  });
  it('T-TPL-C195-2 参考片 179 关键事件', () => {
    expect(sample(2).rise).toBe(0);
    expect(sample(9).tear).toBe(1);
    expect(sample(15).rise).toBe(1);
    expect(sample(20).scale).toBeCloseTo(1.17);
    expect(sample(22).tear).toBe(-1);
    const holds = [105, 210, 314].map(f => sample(f));
    for (const pose of holds) expect(pose).toMatchObject({ rise: 1, tear: 0, scale: 1, fade: 1 });
    expect(new Set(holds.map(pose => pose.drift)).size).toBe(3);
    expect(sample(401).fade).toBe(1);
    expect(sample(402).fade).toBe(14 / 15);
    expect(sample(407).tear).toBe(1);
    expect(sample(407).fade).toBeGreaterThan(0);
    expect(sample(407).fade).toBeLessThan(1);
    expect(sample(413).fade).toBe(3 / 15);
    expect(sample(415).fade).toBe(1 / 15);
    expect(sample(416).fade).toBe(0);
  });
  it('T-TPL-C195-3 两套预设从入口直取 0–419，每帧对应参考片同号帧', async () => {
    for (const preset of manifest.presets!) {
      const { instance, win, at, uniforms, cue, scene } = await mount(applyPreset(defs, preset));
      expect(instance.cutTime).toBeNull();
      expect(instance.duration).toBeCloseTo(419 / 60, 12);
      expect(frameCount(instance.duration, 60)).toBe(420);
      expect(uniforms.fray!.value).toBe(preset.key === 'standard' ? 3 : 0);
      for (let f = 0; f < 420; f++) {
        const t = frameTime(f, 60, instance.duration);
        expect(timeAtRef(f, win, SEG)).toBeCloseTo(t, 12);
        expect(refFrameAt(t, win, SEG)).toBeCloseTo(f, 10);
        const state = at(t);
        expect(state.visible, `默认第 ${f} 帧`).toBe(f > 2 && f < 416);
        expect(state.drift).toBeCloseTo(f / 48, 10);
        expect(state.fade).toBe(f <= 401 ? 1 : f >= 416 ? 0 : (416 - f) / 15);
        const poses = uniforms.poses!.value as Float32Array;
        for (const [lane, first] of [3, 4, 6, 8, 10, 12].entries()) {
          expect(poses[lane * 4 + 3]).toBe(f >= first ? 1 : 0);
        }
      }
      expect(cue).toHaveBeenCalledTimes(1);
      expect(cue).toHaveBeenCalledWith(defaults.sound, expect.closeTo(15 / 60, 12), { gain: .3 });
      instance.dispose?.();
      expect(scene.children).toHaveLength(0);
    }
  });
  it('T-TPL-C195-4 事件前后回拖、分段变速和首尾满快门曝光', async () => {
    for (const [fps, width, height, changes] of [
      [60, 1920, 1080, {}],
      [24, 1080, 1920, { inDuration: .22, hold: 1.3, outDuration: .41 }],
      [60, 1080, 1080, { inDuration: .1, hold: .1, outDuration: .1 }],
    ] as const) {
      const { instance, win, at, cue } = await mount(changes, fps, width, height);
      for (const t of [0, instance.duration]) {
        for (const sub of subframeTimes(t, 16, 360, fps, instance.duration)) expect(at(sub).visible).toBe(false);
      }
      for (const key of events) for (const f of [key - 1, key, key + 1]) {
        const t = timeAtRef(f, win, SEG);
        expect(refFrameAt(t, win, SEG)).toBeCloseTo(f, 10);
        const state = at(t);
        const expected = sample(f);
        expect(state.visible, `${fps} fps 第 ${f} 帧，反算 ${refFrameAt(t, win, SEG)}`).toBe(f > 2 && f < 416);
        for (const k of ['rise', 'tear', 'scale', 'fade', 'drift'] as const) {
          expect(state[k]).toBeCloseTo(expected[k], 10);
        }
        at(t > win.in.end ? 0 : instance.duration);
        expect(at(t)).toEqual(state);
      }
      expect(at(timeAtRef(9.25, win, SEG)).tear).toBeCloseTo(sample(9.25).tear, 10);
      expect(cue).toHaveBeenCalledTimes(1);
      expect(cue.mock.calls[0]![1]).toBeCloseTo(timeAtRef(15, win, SEG), 12);
      instance.dispose?.();
    }
  });
  it('T-TPL-C195-5 斜刷实际墨迹撑满读帧字面，改字、换字体和空行独立生效', async () => {
    expect(lineWidth(0)).toBe(0);
    expect(lineWidth(100, 80, 20)).toBe(400);
    expect(lineWidth(2000)).toBe(540);
    const main = await mount();
    expect(main.uniforms.lineWidth!.value).toBe(366);
    const texture = main.uniforms.letters!.value as InstanceType<typeof THREE.DataTexture>;
    const { width, height, data } = texture.image;
    if (!(data instanceof Uint8Array)) throw new Error('缺少斜刷墨迹');
    // 把六条纹理行映回同一坐标系，避免把行距算进字高。
    expect(height % 6).toBe(0);
    const row = height / 6;
    let left = width, right = 0, top = height, bottom = 0;
    for (let i = 0; i < width * height; i++) {
      if (data[i * 4 + 1]! < 128) continue;
      const x = i % width, y = Math.floor(i / width) % row;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    expect(Math.abs(right - left + 1 - 366)).toBeLessThan(6);
    expect(Math.abs((left + right + 1 - width) / 2)).toBeLessThan(4);
    expect(bottom - top).toBeGreaterThan(100);
    expect(Math.min(left, width - right - 1, top, row - bottom - 1)).toBeGreaterThan(20);
    main.instance.dispose?.();
    const long = await mount({ line: 'W'.repeat(39) + 'T', sound: null });
    expect(long.uniforms.lineWidth!.value).toBe(540);
    expect(long.uniforms.fit!.value).toBeLessThan(1);
    expect(long.at(20 / 60).scale * 540).toBeCloseTo(580);
    expect(long.at(38 / 60).scale).toBe(1);
    expect(long.cue).not.toHaveBeenCalled();
    long.instance.dispose?.();
    const font = { family: 'system:sans', shadow: false };
    const edited = await mount({ font, strip: false });
    expect(edited.rasterize).toHaveBeenCalledWith(expect.objectContaining({ text: 'WASTED', font }));
    expect(edited.uniforms.brush!.value).toBe(false);
    expect(edited.uniforms.strip!.value).toBe(false);
    expect(edited.uniforms.shadow!.value).toBe(false);
    expect(edited.uniforms.lineWidth!.value).toBe(80);
    edited.instance.dispose?.();
    const translated = await mount({ line: '晚安' });
    expect(translated.rasterize).toHaveBeenCalledWith(expect.objectContaining({ text: '晚安', font: defaults.font }));
    expect(translated.at(210 / 60).visible).toBe(true);
    translated.instance.dispose?.();
    const blank = await mount({ line: '  ' });
    expect(blank.at(210 / 60).visible).toBe(false);
    expect(blank.scene.children).toHaveLength(0);
  });
  it('T-TPL-C195-6 黑带右起横扫，逐字错峰弹起，回拖可重现毛边和字位', async () => {
    const { at, uniforms, instance } = await mount();
    function read(f: number) {
      at(f / 60);
      return {
        front: uniforms.front!.value as number,
        poses: Array.from(uniforms.poses!.value as Float32Array),
        edges: Array.from(uniforms.edges!.value as Float32Array),
      };
    }
    expect(Array.from({ length: 11 }, (_, i) => read(i + 3).front))
      .toEqual([634, 604, 553, 463, 354, 265, 189, 134, 93, 52, 18]);
    expect(read(14).front).toBeLessThan(0);
    const entry = read(8);
    // 以 W 的静止横坐标 187、字面基准高 168 为锚点，核对真正送给着色器的变换。
    expect(320 + entry.poses[0]! - 133 * entry.poses[2]!).toBeCloseTo(210, 3);
    expect(168 + entry.poses[1]!).toBeCloseTo(162, 0);
    expect(read(15).poses[2]).toBeCloseTo(1.248, 5);
    expect(read(15).poses[22]).toBeCloseTo(.64, 2);
    expect(read(24).poses[22]).toBeCloseTo(1.24749, 5);
    expect(read(30).poses[2]).toBeCloseTo(.93, 5);
    const hold = read(210);
    expect(read(105).edges).not.toEqual(hold.edges);
    expect(read(314).edges).not.toEqual(hold.edges);
    expect(hold.poses).toEqual(Array.from({ length: 6 }, () => [0, 0, 1, 1]).flat());
    for (const f of [105, 210, 314, 394, 401, 407, 415]) {
      const { edges, poses } = read(f);
      expect(poses).toEqual(hold.poses);
      expect(edges).toHaveLength(130);
      for (let i = 0; i < edges.length; i += 2) {
        expect(edges[i]).toBeGreaterThan(54);
        expect(edges[i]).toBeLessThan(100);
        expect(edges[i + 1]).toBeGreaterThan(250);
        expect(edges[i + 1]).toBeLessThan(305);
      }
    }
    expect(read(8)).toEqual(entry);
    expect(read(210)).toEqual(hold);
    instance.dispose?.();
  });

  it('T-TPL-C195-7 暗光由各字的墨迹生成，关阴影不改变笔画', async () => {
    const lit = await mount();
    const unlit = await mount({ font: { family: 'embedded:default', shadow: false } });
    const map = (target: typeof lit) =>
      (target.uniforms.letters!.value as InstanceType<typeof THREE.DataTexture>).image;
    const { width, height, data } = map(lit);
    const off = map(unlit).data;
    if (!(data instanceof Uint8Array && off instanceof Uint8Array)) throw new Error('缺少斜刷墨迹');
    const rowSize = width * height / 6;
    for (let lane = 0; lane < 6; lane++) {
      let ink = 0, halo = 0, changed = 0, disabled = 0;
      for (let j = lane * rowSize * 4; j < (lane + 1) * rowSize * 4; j += 4) {
        if (data[j + 1]! > 127) ink++;
        if (data[j + 1] === 0 && data[j + 2]! > 12) halo++;
        if (data[j] !== off[j] || data[j + 1] !== off[j + 1]) changed++;
        disabled += off[j + 2]!;
      }
      expect(ink).toBeGreaterThan(800);
      expect(halo).toBeGreaterThan(ink);
      expect(changed).toBe(0);
      expect(disabled).toBe(0);
    }
    lit.instance.dispose?.();
    unlit.instance.dispose?.();
  });
});
