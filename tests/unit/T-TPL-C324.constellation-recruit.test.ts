import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount, frameTime, subframeTimes } from '../../packages/engine/src/frames';
import {
  applyPreset, sanitizeParams, TemplateManifestSchema,
  type EntityOptions, type ParamValues, type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/constellation-recruit/src/index';
import { CUES, FACE, placement, portraitLight, pose, SEG, slotX } from '../../packages/templates/constellation-recruit/src/layout';
import { counter } from '../../packages/templates/constellation-recruit/src/lettering';
import { compactStrokes } from '../../packages/templates/constellation-recruit/src/heading';
import { randomParamSets } from '../engine/random-params';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/constellation-recruit/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = applyPreset(defs, manifest.presets![0]!);
const linear = (value: number) => value;
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const threeUrl = new URL('./three.module.js', pathToFileURL(resolve('three')));
const formats = [[1920, 1080, 60], [1080, 1920, 30], [1080, 1080, 24]] as const;

// 真实场景图配空白头颅节点，检查对象、资源调用和裁切窗口。这里不产生 WebGL 像素。
async function setup(params: ParamValues, format: typeof formats[number] = formats[0], missing = false, blockLetters = false) {
  const THREE = await import(threeUrl.href) as SetupContext['THREE'];
  const [width, height, fps] = format;
  const stage = { width, height, fps, aspect: width / height, pixelScale: 1 };
  const scene = new THREE.Scene();
  const strip = new THREE.Scene();
  const plane = new THREE.Group();
  const heads: InstanceType<typeof THREE.Group>[] = [];
  const requests: Array<{ id: string; options: EntityOptions }> = [];
  const cues: Array<{ id: string; time: number; gain: number }> = [];
  const labels = new Map<InstanceType<typeof THREE.Object3D>, TextOptions>();
  let windowHeight = 0;
  const instance = await template.setup({
    THREE, params, stage, scene,
    ease: { from: () => linear },
    compositions: {
      create(size: { height: number }) {
        windowHeight = size.height;
        return { scene: strip, object: plane };
      },
    },
    resources: {
      async entity(id: string, options: EntityOptions) {
        requests.push({ id, options });
        if (missing) return null;
        const object = new THREE.Group();
        heads.push(object);
        return { object };
      },
    },
    text: {
      rasterize: (options: TextOptions) => {
        if (blockLetters && typeof options.text === 'string' && /^[A-Z]$/.test(options.text)) {
          const data = new Uint8Array(35);
          data.fill(1, 0, 5);
          for (let i = 1; i < 7; i++) data[i * 5 + 1] = 1;
          return { width: 5, height: 7, data };
        }
        return { width: 4, height: 5, data: new Uint8Array(20).fill(1) };
      },
      create(options: TextOptions) {
        const object = new THREE.Group();
        labels.set(object, options);
        return { object, width: 12, height: 15 };
      },
    },
    audio: { cue(id: string, time: number, options: { gain: number }) { cues.push({ id, time, gain: options.gain }); } },
  } as unknown as SetupContext);
  function sample(t: number) {
    instance.update(t);
    scene.updateMatrixWorld();
    strip.updateMatrixWorld();
    const visible: string[] = [];
    scene.traverseVisible(node => {
      const label = labels.get(node);
      if (label) visible.push(`${String(label.text)}:${label.color}`);
    });
    const positions = heads.map(head => {
      const holder = head.parent!;
      return [holder.visible, holder.parent!.visible, ...holder.matrixWorld.toArray()];
    });
    return { visible, positions, tray: plane.matrixWorld.toArray(), root: scene.children[0]!.visible };
  }
  return { THREE, instance, heads, requests, cues, stage, sample, plane, windowHeight, scene, strip };
}

it('T-TPL-C324-1 双人队左席保留，旧头像在新人铺满末格后退出，回弹不复现', async () => {
  const memberSkin = { source: 'user', id: 'b'.repeat(64), model: 'slim' };
  const row1Skin1 = { source: 'default', model: 'slim' };
  const rig = await setup({ ...defaults, members: 2, memberSkin, row1Skin1, member: '领航员' });
  expect(rig.requests).toHaveLength(11);
  expect(rig.requests.every(r => r.id === 'minecraft:player_head' && r.options.optional)).toBe(true);
  expect(rig.requests[0]!.options.skin).toEqual(row1Skin1);
  expect(rig.requests[9]!.options.skin).toBeNull();
  expect(rig.requests[10]!.options.skin).toEqual(memberSkin);
  const [left, prior, recruit] = rig.heads.slice(-3).map(head => head.parent!);
  rig.sample(121 / 60);
  expect([left!.visible, prior!.visible, recruit!.visible]).toEqual([true, true, false]);
  expect(recruit!.position.x - left!.position.x).toBeCloseTo(129.6);
  expect(prior!.position.x).toBe(recruit!.position.x);
  for (const f of [122, 123, 132, 133, 137, 147, 157, 168]) {
    const frame = rig.sample(f / 60);
    expect(prior!.visible).toBe(f < 133);
    expect(recruit!.visible && left!.visible).toBe(true);
    expect(frame.visible.some(v => v.startsWith('领航员'))).toBe(f >= 133);
  }
  rig.instance.dispose?.();
});

it('T-TPL-C324-2 计数、滚动、头像框和末格分别对齐实测轨迹', () => {
  const read = (f: number) => counter(pose(f, linear).countFrame, 14, '#4CFD4C');
  expect([52, 53, 55, 57, 59, 61, 64, 66, 68, 70, 72, 74, 77, 79].map(f => read(f).text))
    .toEqual(Array.from({ length: 14 }, (_, i) => String(i + 1)));
  expect(read(78)).toEqual({ text: '13', color: '#4DFE74' });
  expect(read(79)).toEqual({ text: '14', color: '#4CFD4C' });
  expect(counter(79, 99, '#A63981')).toEqual({ text: '99', color: '#A63981' });
  expect(pose(52, linear).slider).toBe(741);
  expect(pose(70, linear)).toMatchObject({ slider: 921, selectedY: 443 });
  expect(pose(79, linear).selectedY).toBeLessThan(pose(97, linear).selectedY);
  expect(pose(121, linear).recruit).toBe(0);
  expect(pose(122, linear).recruit).toBeGreaterThan(0);
  const peak = pose(137, linear);
  expect(peak.recruit * peak.zoom * FACE / 3).toBeCloseTo(58.4, 0);
  expect(pose(147, linear).recruit).toBeLessThan(1);
  expect(pose(157, linear).recruit).toBeGreaterThan(1);
  expect(pose(180, linear).recruit).toBe(1);
  for (const ease of [linear, (t: number) => t ** 5, (t: number) => 2 * t - .25]) {
    expect(pose(132, ease).joined).toBe(false);
    expect(pose(133, ease).joined).toBe(true);
    expect(pose(133, ease).recruit).toBeGreaterThan(.93);
    expect(pose(137, ease).recruit).toBe(peak.recruit);
  }
  for (const [f, l, r] of [[108, 83, 554], [120, 49, 588], [132, 47, 590]] as const) {
    const { zoom } = pose(f, linear);
    const left = Math.min(248, 960 - 601 * zoom) / 3;
    const right = Math.max(1665, 960 + 595 * zoom) / 3;
    expect(Math.abs(Math.ceil(left) - l)).toBeLessThanOrEqual(1);
    expect(Math.abs(Math.floor(right - 1) - r)).toBeLessThanOrEqual(1);
  }
});

it('T-TPL-C324-3 中英文清单、两份预设、实际装载的席位数和提示音', async () => {
  expect(manifest.id).toBe('allay.builtin.constellation-recruit');
  expect(manifest.category).toBe('overlay');
  expect(manifest.timeline!.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  for (const locale of ['zh-CN', 'en'] as const) {
    for (const label of [manifest.name, manifest.description, ...defs.map(p => p.label), ...manifest.presets!.map(p => p.name)]) {
      expect(label).toHaveProperty(locale);
    }
    for (const [i, preset] of manifest.presets!.entries()) {
      const params = applyPreset(defs, preset, { locale });
      const members = i === 0 ? 5 : 2;
      expect(params).toMatchObject({ ...refDurations(SEG), members, team: 'TEAMS', teamNumber: 14, member: '' });
      expect(sanitizeParams(defs, JSON.parse(JSON.stringify(params)), { locale })).toEqual(params);
      const rig = await setup(params);
      expect(rig.instance.duration).toBeCloseTo(221 / 60, 12);
      expect(frameCount(rig.instance.duration, 60)).toBe(222);
      expect(frameTime(221, 60, rig.instance.duration)).toBe(rig.instance.duration);
      expect(rig.instance.cutTime).toBeNull();
      expect(rig.heads).toHaveLength(5 * members + 1);
      expect(rig.requests.every(request => request.options.skin === null)).toBe(true);
      expect(rig.cues.map(c => Math.round(c.time * 60))).toEqual([19, 125, 211]);
      expect(rig.sample(111 / 60).visible).toContain('TEAMS:#FDFDFD');
      expect(rig.sample(168 / 60).visible).toContain('14:#4CFD4C');
      expect(rig.sample(rig.instance.duration).root).toBe(false);
      rig.instance.dispose?.();
    }
  }
});

it('T-TPL-C324-4 关键事件前一帧、当帧、后一帧及任意顺序回取可复现', async () => {
  const rig = await setup(defaults);
  const duration = rig.instance.duration;
  const frames = [2, 19, 51, 53, 61, 79, 109, 122, 125, 133, 137, 147, 157, 186, 199, 211, 218];
  const times = frames.flatMap(f => [f - 1, f, f + 1].map(n => n / 60));
  const before = times.map(rig.sample);
  const check = rig.sample(.74 * duration);
  rig.sample(.18 * duration);
  expect(rig.sample(.74 * duration)).toEqual(check);
  expect(times.reverse().map(rig.sample).reverse()).toEqual(before);
  expect(rig.sample(1 / 60).root).toBe(false);
  expect(rig.sample(2 / 60).root).toBe(true);
  expect(rig.sample(217 / 60).root).toBe(true);
  expect(rig.sample(218 / 60).root).toBe(false);
  expect(rig.sample(221 / 60).root).toBe(false);
  expect(rig.sample(199 / 60).tray[5]).toBeCloseTo(1.158 / 1.37);
  expect(rig.scene.children[0]!.position.y).toBeCloseTo(-34.6 * 3);
  expect(rig.sample(211 / 60).root).toBe(true);
  expect(rig.scene.children[0]!.position.y).toBeCloseTo(-160.5 * 3);
  const win = overlayWindows(60, .8, 2.3, 35 / 60);
  for (let n = 0; n <= 221; n++) {
    expect(refFrameAt(frameTime(n, 60, duration), win, SEG)).toBeCloseTo(n, 10);
  }
  expect(rig.cues).toHaveLength(3);
  rig.instance.dispose?.();
});

it('T-TPL-C324-5 三画幅、缺皮肤、长文本、空标题、静音和两端整帧余量', async () => {
  for (const format of formats) {
    const rig = await setup({
      ...defaults, members: 7, team: '', member: '字é'.repeat(12), inSound: null, sound: null, outVolume: 0,
      anchor: 'topRight', scale: 1.5, margin: 96, hold: .2, inDuration: .2, outDuration: .2,
    }, format, true);
    expect(rig.requests).toHaveLength(36);
    expect(rig.heads).toHaveLength(0);
    expect(rig.cues).toEqual([]);
    const pad = 1 / format[2];
    const { duration } = rig.instance;
    for (const t of [0, pad / 2, pad, duration - pad, duration - pad / 2, duration]) {
      expect(rig.sample(t).root).toBe(false);
    }
    expect(rig.sample(.35).root).toBe(true);
    expect(rig.windowHeight).toBeGreaterThanOrEqual(129.6);
    for (const scene of [rig.scene, rig.strip]) {
      scene.traverseVisible(node => expect(node.matrixWorld.elements.every(Number.isFinite)).toBe(true));
    }
    rig.instance.dispose?.();
  }
});

it('T-TPL-C324-6 五十组随机参数的时间映射、舞台边界和七格间距', async () => {
  const sets = randomParamSets(defs, 50, 324);
  for (const [i, values] of sets.entries()) {
    const [width, height, fps] = formats[i % formats.length]!;
    const stage = { width, height, fps, aspect: width / height, pixelScale: 1 };
    const params = sanitizeParams(defs, values);
    const win = overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
    expect(win.duration).toBeGreaterThanOrEqual(.6);
    expect(win.duration).toBeLessThanOrEqual(18);
    const rig = await setup(params, formats[i % formats.length]!, i % 2 === 0);
    expect(rig.instance.duration).toBeCloseTo(win.duration);
    expect(rig.sample(0).root).toBe(false);
    expect(rig.sample(timeAtRef(137, win, SEG)).root).toBe(true);
    expect(rig.sample(win.duration).root).toBe(false);
    rig.instance.dispose?.();
    const { x, y, scale } = placement({ stage, params });
    expect(Math.abs(x) + 824 * scale).toBeLessThanOrEqual(width / 2);
    expect(Math.abs(y) + 454 * scale).toBeLessThanOrEqual(height / 2);
    for (const { frame } of CUES) {
      const t = timeAtRef(frame, win, SEG);
      expect(t).toBeGreaterThan(1 / fps);
      expect(t).toBeLessThan(win.duration - 1 / fps);
      expect(refFrameAt(t, win, SEG)).toBeCloseTo(frame);
    }
  }
  expect(slotX(0, 7) - FACE / 2).toBeGreaterThan(402);
  expect(slotX(6, 7) + FACE * .66).toBeLessThan(1511);
});

it('T-TPL-C324-7 标准快门不混合两个队号，首尾子帧保持透明', async () => {
  const rig = await setup(defaults);
  const { duration } = rig.instance;
  expect(defs.find(p => p.key === 'motionBlur')).toMatchObject({ default: true, controlsMotionBlur: true });
  for (const n of [0, 1, 2, 52, 53, 78, 79, 80, 121, 122, 132, 133, 217, 218, 221]) {
    const center = frameTime(n, 60, duration);
    const expected = rig.sample(center);
    for (const t of subframeTimes(center, 8, 180, 60, duration)) {
      const current = rig.sample(t);
      expect(current.visible).toEqual(expected.visible);
      expect(current.root).toBe(n >= 2 && n <= 217);
      expect(rig.heads.at(-1)!.parent!.visible).toBe(n >= 122);
      expect(rig.heads.at(-2)!.parent!.visible).toBe(n < 133);
      if (n === 79) expect(current.visible).toContain('14:#4CFD4C');
    }
  }
  rig.instance.dispose?.();
});

it('T-TPL-C324-8 运行时笔画去掉留白并归一化，非五列七行的墨迹回退', () => {
  // 自制不对称几何测试格，空白列和空白行不参加字重计算。
  const data = new Uint8Array(9 * 10);
  data.fill(1, 11, 16);
  for (let y = 2; y <= 7; y++) data[y * 9 + 2] = 1;
  const sample = { width: 9, height: 10, data };
  const strokes = compactStrokes(sample)!;
  expect(strokes[0]).toEqual([0, 0, 44, 11]);
  expect(strokes.at(-1)![2]).toBe(11);
  expect(strokes.at(-1)![3]).toBe(44);
  const terminal = new Uint8Array(35);
  // 带单侧短衬线的测试笔画。额外的一行应和底横合并。
  for (const i of [0, 1, 2, 5, 11, 12, 13, 19, 24, 25, 29, 31, 32, 33]) terminal[i] = 1;
  expect(compactStrokes({ width: 5, height: 7, data: terminal })?.at(-1)).toEqual([0, 33, 33, 44]);
  data[16] = 1;
  expect(compactStrokes(sample)).toBeNull();
  data.fill(0);
  expect(compactStrokes(sample)).toBeNull();
});

it('T-TPL-C324-9 运行时标题墨迹和投影随面板装载，头像窗扩张不拉宽羽化', async () => {
  const rig = await setup(defaults, formats[0], false, true);
  const { THREE, scene } = rig;
  const shaders: InstanceType<typeof THREE.ShaderMaterial>[] = [];
  scene.traverse(node => {
    if (node instanceof THREE.Mesh && node.material instanceof THREE.ShaderMaterial) shaders.push(node.material);
  });
  const heading = shaders.find(material => material.uniforms.strokes);
  const shadow = shaders.find(material => material.uniforms.magnification);
  const plates = shaders.filter(material => material.uniforms.tones);
  expect(heading!.uniforms.span!.value).toBe(239);
  expect(heading!.uniforms.strokes!.value).toHaveLength(10);
  expect(plates.map(material => material.uniforms.extent!.value.toArray())).toEqual([[1424, 865], [1196, 216]]);
  rig.sample(70 / 60);
  expect(shadow!.uniforms.magnification!.value).toBe(1);
  rig.sample(137 / 60);
  expect(shadow!.uniforms.magnification!.value).toBeCloseTo(1.37);
  rig.sample(97 / 60);
  expect(shadow!.uniforms.magnification!.value).toBeCloseTo(1.005);
  rig.instance.dispose?.();
});

it('T-TPL-C324-10 非整帧退场时同一快门内先连续下沉，进入尾部余量后透明', async () => {
  const rig = await setup({ ...defaults, inDuration: .2, hold: .2, outDuration: .2 }, formats[2]);
  const { fps } = rig.stage;
  const { duration } = rig.instance;
  const end = duration - 1 / fps;
  // 24 fps 下尾部余量从第 13.4 帧开始，360° 快门的最后一个子帧仍会取整到第 13 帧。
  expect(end * fps).toBeCloseTo(13.4, 12);
  const times = subframeTimes(13 / fps, 8, 360, fps, duration);
  expect(rig.sample(times[3]!).root).toBe(true);
  const y = rig.scene.children[0]!.position.y;
  expect(rig.sample(times[4]!).root).toBe(true);
  expect(rig.scene.children[0]!.position.y).toBeLessThan(y);
  expect(times[7]!).toBeGreaterThan(end);
  for (const t of [end, times[7]!]) {
    const sample = rig.sample(t);
    expect(sample.root).toBe(false);
    expect(sample.visible).toEqual([]);
  }
  expect(rig.sample(13 / fps).root).toBe(true);
  rig.instance.dispose?.();
});

it('T-TPL-C324-11 目标席位分色光跟随头颅，旧头像与用户皮肤保持原色', async () => {
  expect(defaults.portraitLight).toBe(true);
  expect(portraitLight('priorSkin', false)).toBeUndefined();
  expect(portraitLight('memberSkin', true)).toBeUndefined();
  expect(portraitLight('memberSkin', false)?.[1]).toBeGreaterThan(.3);
  const lights = [1, 2, 3, 4].map(i => portraitLight(`skin${i}`, false)?.[0]);
  expect(new Set(lights).size).toBe(4);
  for (const enabled of [true, false]) {
    const rig = await setup({ ...defaults, portraitLight: enabled });
    rig.sample(137 / 60);
    const recruit = rig.heads.at(-1)!.parent!;
    expect(recruit.children.some(node => node.renderOrder === 60)).toBe(enabled);
    expect(recruit.scale.x).toBeCloseTo(1.316);
    rig.instance.dispose?.();
  }
});
