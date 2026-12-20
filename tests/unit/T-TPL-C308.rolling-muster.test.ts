import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { expect, it } from 'vitest';
import { frameCount, frameTime } from '../../packages/engine/src/frames';
import {
  applyPreset, sanitizeParams, TemplateManifestSchema,
  type CompositionEffects, type CompositionOptions, type EntityOptions,
  type ParamValues, type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import template from '../../packages/templates/rolling-muster/src/index';
import { COUNTER_FRAMES, CUES, FACE_SIZE, SEG, selection, pose, WINDOW_HEIGHT } from '../../packages/templates/rolling-muster/src/motion';
import { layout } from '../../packages/templates/rolling-muster/src/stage';
import { playerSkin } from '../../packages/templates/rolling-muster/src/portraits';
import { compactExit } from '../../packages/templates/rolling-muster/src/surface';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/rolling-muster/manifest.json', import.meta.url), 'utf8',
)));
const defs = manifest.params!;
const defaults = applyPreset(defs, manifest.presets![0]!);
const target = selection(defaults);
const formats = [[1920, 1080], [1080, 1920], [1080, 1080]] as const;
type Node = InstanceType<SetupContext['THREE']['Object3D']>;

function shown(node: Node): boolean {
  return node.visible && (!node.parent || shown(node.parent));
}

// 使用真实场景图，记录公开接口上的资源请求、合成窗口和文字状态。像素交由引擎测试核对。
async function mount(values: ParamValues, width = 1920, height = 1080, fps = 60, available = true) {
  const req = createRequire(new URL('../../packages/engine/package.json', import.meta.url));
  const moduleURL = new URL('./three.module.js', pathToFileURL(req.resolve('three')));
  const THREE = (await import(moduleURL.href)) as SetupContext['THREE'];
  const scene = new THREE.Scene();
  const cues: { id: string; at: number; gain: number }[] = [];
  const requests: EntityOptions[] = [];
  const labels: Node[] = [];
  const post = { enabled: true };
  const effects: CompositionEffects[] = [];
  const comps: { scene: Node; object: Node; height: number; tint?: number; opacity: number; released: boolean }[] = [];
  const warnings: string[] = [];
  const params = sanitizeParams(defs, values);
  const instance = await template.setup({
    THREE, params, scene, stage: { width, height, fps, aspect: width / height, pixelScale: 1 },
    ease: { from: () => (v: number) => v },
    post: () => post,
    warn: (message: string) => warnings.push(message),
    audio: { cue(id: string, at: number, options: { gain: number }) { cues.push({ id, at, gain: options.gain }); } },
    resources: {
      async entity(id: string, options: EntityOptions) {
        expect(id).toBe('minecraft:player_head');
        expect(options.optional).toBe(true);
        requests.push(options);
        return available ? { object: new THREE.Group() } : null;
      },
    },
    text: {
      rasterize: () => ({ width: 0, height: 0, data: new Uint8Array(0) }),
      create(options: TextOptions) {
        const object = new THREE.Group();
        object.name = String(options.text);
        labels.push(object);
        return { object, width: object.name.length * 6 * options.size, height: 8 * options.size };
      },
    },
    compositions: {
      create(options: CompositionOptions) {
        const part = {
          object: new THREE.Group(), scene: new THREE.Scene(), height: options.height!,
          released: false, tint: 0, opacity: 1,
          setOpacity(value: number) { part.opacity = value; },
          setEffects(value: CompositionEffects) {
            part.tint = value.tintColor ?? 0;
            effects.push(value);
          },
          dispose() { part.released = true; },
        };
        comps.push(part);
        return part;
      },
    },
  } as unknown as SetupContext);
  const root = scene.children[0]!;
  const visibleText = () => labels.filter(shown).map(label => label.name);
  const state = (t: number) => {
    instance.update(t);
    const transforms: number[][] = [];
    for (const tree of [scene, ...comps.map(c => c.scene)]) {
      tree.updateMatrixWorld(true);
      tree.traverse(node => {
        if (shown(node)) transforms.push([...node.matrixWorld.elements]);
      });
    }
    return { transforms, text: visibleText(), tints: comps.map(c => c.tint), post: post.enabled };
  };
  return { instance, root, state, requests, visibleText, labels, comps, warnings, cues, effects };
}

it('T-TPL-C308-1 第一、末队与越界队号在停靠后都不回卷', () => {
  for (const count of [2, 5, 7, 14]) {
    for (const selected of [1, 2, count, 20]) {
      const goal = selection({ count, selected });
      const endpoint = Math.min(selected, count);
      let previous = 0;
      for (let f = 81; f <= 284; f += .5) {
        const p = pose(f, goal);
        expect(p.scroll).toBeGreaterThanOrEqual(previous);
        expect(p.counter).toBeLessThanOrEqual(endpoint);
        previous = p.scroll;
      }
      const settled = pose(147, goal);
      expect(settled.counter).toBe(endpoint);
      expect(settled.scroll).toBe(goal.rows - 1);
      expect(pose(278, goal).scroll).toBe(settled.scroll);
      expect(pose(278, goal).grip).toBeCloseTo(216.9 + 185.55 * (endpoint - 1) / (count - 1));
    }
  }
});

it('T-TPL-C308-2 只显示当前吊牌，弹入和回缩都绕同一席位中心', async () => {
  const run = await mount({ ...defaults, name1: '一队', name14: '终队' });
  const strip = run.comps[0]!;
  const bands = strip.scene.children[0]!.children;
  const newcomer = bands.at(-1)!;
  const vacancies = run.comps[1]!.scene.children[0]!.children;
  const seat = vacancies[6]!.children[0]!;
  expect(seat.scale.x).toBeCloseTo(43.15);
  expect(run.comps[1]!.opacity).toBeCloseTo(.947);
  expect(bands.slice(0, 7).map(band => band.children.length)).toEqual([5, 3, 4, 3, 2, 4, 4]);
  expect(bands.slice(0, 7).map((band, i) => band.children.length + vacancies[i]!.children.length)).toEqual(Array(7).fill(5));
  expect(strip.height).toBeCloseTo(WINDOW_HEIGHT * 3);
  run.instance.update(60 / 60);
  expect(run.visibleText()).toContain('一队');
  for (const [f, width] of [[166, 0], [167, 2.8], [172, 35.7], [177, 62], [187, 39.2], [220, FACE_SIZE]] as const) {
    run.instance.update(f / 60);
    expect(run.visibleText().sort()).toEqual(['14', 'EXIT', '终队'].sort());
    expect(newcomer.visible).toBe(width > 0);
    expect(seat.visible).toBe(f < 193);
    expect(newcomer.scale.x).toBeCloseTo(width);
    expect(newcomer.position.x).toBeCloseTo(seat.position.x);
    expect(newcomer.position.y).toBeCloseTo(seat.position.y);
    expect(bands.filter(b => b.visible).length).toBe(width ? 2 : 1);
    expect(vacancies[6]!.position.y).toBe(bands[6]!.position.y);
  }
  run.instance.dispose?.();
  expect(run.comps.every(c => c.released)).toBe(true);
});

it('T-TPL-C308-3 两种语言、两个预设均经 SDK 清洗并实际 setup，中段和最终队号有别', async () => {
  expect(manifest.category).toBe('overlay');
  expect(manifest.timeline!.segments.map(s => s.param)).toEqual(['inDuration', 'hold', 'outDuration']);
  expect(defs.filter(d => d.type === 'skin')).toHaveLength(36);
  for (const value of [manifest.name, manifest.description, ...defs.map(d => d.label), ...manifest.presets!.map(p => p.name)]) {
    expect(value).toMatchObject({ en: expect.any(String), 'zh-CN': expect.any(String) });
  }
  for (const locale of ['zh-CN', 'en']) {
    const presets = manifest.presets!.map(p => applyPreset(defs, p, { locale }));
    expect(presets[0]).toMatchObject({ ...refDurations(SEG), count: 14, selected: 14, team: 'Teams', exitText: 'EXIT' });
    expect(presets[1]).toEqual({ ...presets[0], count: 7, selected: 7 });
    for (const params of presets) {
      expect(sanitizeParams(defs, params, { locale })).toEqual(params);
      const run = await mount(params);
      expect(run.instance.duration).toBeCloseTo(299 / 60, 12);
      expect(frameCount(run.instance.duration, 60)).toBe(300);
      run.instance.update(frameTime(299, 60, run.instance.duration));
      expect(run.root.visible).toBe(false);
      expect(run.instance.cutTime).toBeNull();
      run.instance.update(115 / 60);
      expect(run.visibleText()).toContain(params.count === 14 ? '8' : '4');
      run.instance.update(220 / 60);
      expect(run.visibleText()).toContain(String(params.selected));
      expect(run.warnings).toEqual([]);
      run.instance.dispose?.();
    }
  }
});

it('T-TPL-C308-4 所有跳号、入场、弹跳、退场事件前后帧乱序回取，无重复声音', async () => {
  const run = await mount(defaults);
  const changes = [84, 89, 95, 100, 105, 110, 115, 121, 126, 131, 136, 142, 147];
  expect(COUNTER_FRAMES).toEqual(changes);
  for (const [i, change] of changes.entries()) {
    expect([change - 1, change, change + 1].map(f => pose(f, target).counter)).toEqual([i + 1, i + 2, i + 2]);
    for (const subframe of [-.49, 0, .49]) {
      run.instance.update((change + subframe) / 60);
      expect(run.visibleText()).toContain(String(i + 2));
      expect(run.visibleText()).not.toContain(String(i + 1));
    }
  }
  const events = [4, 23, 29, 81, ...changes, 124, 132, 167, 177, 187, 212, 248, 282, 285, 293];
  for (const f of events.flatMap(at => [at - 1, at, at + 1])) {
    const first = run.state(f / 60);
    run.state((299 - f) / 60);
    expect(run.state(f / 60)).toEqual(first);
  }
  expect(run.cues.map(c => Math.round(c.at * 60))).toEqual([12, 81, 90, 178, 285]);
  expect(run.cues.map(c => c.gain)).toEqual([.35, .4, .16, .4, .24]);
  run.instance.dispose?.();
});

it('T-TPL-C308-5 对齐原片弧顶、滑块暗边、底色、面板左右边与退出位置', () => {
  for (const [f, y] of [[4, 357.5], [9, 263.35], [11, 185.25], [16, 41.15], [18, 6.85]] as const) {
    expect(pose(f, target).arcTop).toBeCloseTo(y);
  }
  for (const [f, x] of [[82, 230.09], [86, 279.12], [95, 344.37], [112, 388.58], [132, 400], [171, 402.5]] as const) {
    expect(Math.abs(pose(f, target).grip - x)).toBeLessThan(.55);
  }
  for (const [f, left] of [[54, 75], [121, 82], [134, 77], [136, 67], [147, 42], [156, 40], [275, 54], [281, 73]] as const) {
    const halfWidth = 280.5 * pose(f, target).panelScale;
    expect(Math.abs(320 - halfWidth - left)).toBeLessThan(1);
  }
  expect([79, 101, 108, 116, 123, 124].map(f => pose(f, target).field.toUpperCase()))
    .toEqual(['#7D7D7D', '#A54652', '#ACAE54', '#59BA59', '#5AB2A6', '#5AA2A6']);
  expect(pose(285, target).shift).toBeCloseTo(247.5);
  expect(pose(292, target).visible).toBe(true);
  expect(pose(293, target).visible).toBe(false);
});

it('T-TPL-C308-6 缺少原版时保留滚动窗口，三画幅各帧率及两端余量成立', async () => {
  for (const [width, height] of formats) {
    for (const fps of [24, 30, 60]) {
      const values: ParamValues = { ...defaults, inDuration: .2, hold: .2, outDuration: .2, team: '', exitText: '' };
      for (const { sound } of CUES) values[sound] = null;
      const run = await mount(values, width, height, fps, false);
      const d = run.instance.duration;
      for (const t of [0, .5 / fps, 1 / fps, d - 1 / fps, d - .5 / fps, d]) {
        run.instance.update(t);
        expect(run.root.visible).toBe(false);
      }
      const a = run.state(.74 * d);
      expect(run.root.visible).toBe(true);
      run.state(.18 * d);
      expect(run.state(.74 * d)).toEqual(a);
      expect(run.visibleText()).toEqual(['14']);
      expect(run.comps[0]!.scene.children[0]!.children).toHaveLength(8);
      expect(run.requests).toEqual([{ optional: true, skin: null }]);
      expect(run.cues).toEqual([]);
      expect(run.warnings).toEqual([]);
      run.instance.dispose?.();
    }
  }
});

it('T-TPL-C308-7 默认头颅和导入皮肤走实体接口，重复皮肤复用，长标题缩放', async () => {
  const skin = { source: 'user', model: 'slim', id: 'b'.repeat(64) };
  const slim = { source: 'default', model: 'slim' };
  const title = '试验队 e\u0301 '.repeat(5);
  const run = await mount({ ...defaults, row1skin2: skin, row7skin1: slim, newSkin: skin, name14: title });
  expect(run.requests.map(r => r.skin)).toEqual([null, skin, slim]);
  expect(playerSkin({ source: 'user', id: 'x' })).toBeNull();
  run.instance.update(3);
  const label = run.labels.find(node => node.name === title)!;
  expect(label.scale.x).toBeLessThan(1);
  expect(label.scale.x).toBe(label.scale.y);
  expect(shown(label)).toBe(true);
  run.instance.dispose?.();
});

it('T-TPL-C308-8 变速不漂移，随机参数与最长合法时长、停靠边界均受约束', async () => {
  const anchor = defs.find(d => d.type === 'enum' && d.key === 'anchor');
  if (anchor?.type !== 'enum') throw new Error('缺少停靠参数');
  let seed = 308;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 51; i++) {
    const input: ParamValues = { anchor: anchor.options[i % anchor.options.length]!.value };
    for (const def of defs) {
      if (def.type === 'duration' || def.type === 'number' || def.type === 'integer') {
        input[def.key] = i ? def.min + random() * (def.max - def.min) : def.max;
      }
    }
    const params = sanitizeParams(defs, input);
    const fps = [24, 30, 60][i % 3]!;
    const win = overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
    expect(win.duration).toBeLessThanOrEqual(18);
    if (!i) expect(win.duration).toBe(18);
    for (const { at: f } of CUES) {
      expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
    }
    const [width, height] = formats[i % formats.length]!;
    const fit = Math.min(width / 640, height / 360);
    const place = layout(width / fit, height / fit, fit, params);
    const { x, y, scale, extra } = place;
    expect(x - 281 * scale).toBeGreaterThanOrEqual(-1e-7);
    expect(x + 281 * scale).toBeLessThanOrEqual(width / fit + 1e-7);
    expect(y - (180 + extra) * scale).toBeGreaterThanOrEqual(-1e-7);
    expect(y + (180 + extra) * scale).toBeLessThanOrEqual(height / fit + 1e-7);
    const run = await mount(params, width, height, fps, i % 2 === 0);
    expect(run.instance.duration).toBeCloseTo(win.duration);
    run.instance.update(win.in.start);
    expect(run.root.visible).toBe(false);
    run.instance.update(timeAtRef(194, win, SEG));
    expect(run.root.visible).toBe(true);
    expect(run.visibleText()).toContain(String(selection(params).selected));
    run.instance.update(win.out.end);
    expect(run.root.visible).toBe(false);
    for (const [index, { at: f }] of CUES.entries()) {
      expect(run.cues[index]!.at).toBeCloseTo(timeAtRef(f, win, SEG));
    }
    run.instance.dispose?.();
  }
});

it('T-TPL-C308-9 三画幅按舞台全宽退场，局部窗口等比缩放，吊牌不提前露出', async () => {
  for (const [width, height] of formats) {
    const run = await mount(defaults, width, height);
    const strip = run.comps[0]!;
    const digits = run.comps[2]!;
    run.state(28 / 60);
    const badge = digits.object.parent!;
    const bottom = badge.matrixWorld.elements[13]! - 60.3 * badge.matrixWorld.elements[5]!;
    expect(bottom).toBeGreaterThan(height / 2);
    run.state(220 / 60);
    const projectedHeight = strip.height * strip.object.matrixWorld.elements[5]!;
    // f220 两边半高线分别为 y=127.35 和 188.51，此刻仍有 0.1 像素的外框缩放。
    const refHeight = projectedHeight / Math.min(width / 640, height / 360);
    expect(Math.abs(refHeight - (188.51 - 127.35))).toBeLessThan(.1);
    expect(strip.object.matrixWorld.elements[0]).toBeCloseTo(strip.object.matrixWorld.elements[5]!);
    for (const [n, left] of [[281, 0], [282, 13.45], [285, 247.53], [288, 512.65], [292, 635.49]] as const) {
      run.state(n / 60);
      expect(run.root.visible).toBe(true);
      const normalized = run.root.matrixWorld.elements[12]! * 640 / width;
      expect(Math.abs(normalized - left)).toBeLessThan(.2);
    }
    run.instance.update(293 / 60);
    expect(run.root.visible).toBe(false);
    run.instance.dispose?.();
  }
});

it('T-TPL-C308-10 默认输出与 300 个原片时间戳一一对应，最后七帧全空', async () => {
  const run = await mount(defaults);
  const windows = overlayWindows(60, Number(defaults.inDuration), Number(defaults.hold), Number(defaults.outDuration));
  expect(frameCount(run.instance.duration, 60)).toBe(300);
  expect(SEG.outEnd).toBe(298);
  for (let n = 0; n < 300; n++) {
    const t = frameTime(n, 60, run.instance.duration);
    expect(refFrameAt(t, windows, SEG)).toBeCloseTo(n, 9);
    run.instance.update(t);
    expect(run.root.visible).toBe(n >= 4 && n <= 292);
  }
  for (let n = 281; n <= 292; n++) {
    const start = pose(n, target).shift;
    const end = pose(n + 1, target).shift;
    const samples = [.125, .375, .625, .875].map(dt => pose(n + dt, target).shift);
    expect([start, ...samples, end]).toEqual([start, ...samples, end].sort((a, b) => a - b));
  }
  expect(run.state(12 / 60).post).toBe(true);
  expect(run.state(155 / 60).post).toBe(false);
  expect(run.state(285 / 60).post).toBe(true);
  expect(run.state(293 / 60).post).toBe(false);
  run.instance.dispose?.();
});

it('T-TPL-C308-11 投影偏移可单独关闭；给原来的第五格换皮肤后恢复标准头像尺寸', async () => {
  const normal = await mount(defaults);
  normal.instance.update(215 / 60);
  expect(normal.effects.at(-1)).toMatchObject({ shadow: .93, shadowRadius: 0 });
  expect(normal.effects.at(-1)!.shadowX).toBeCloseTo(3.3);
  expect(normal.effects.at(-1)!.shadowY).toBeCloseTo(-4.65);
  normal.instance.dispose?.();
  const run = await mount({ ...defaults, counterFont: { family: 'minecraft:default', shadow: false },
    row7skin5: { source: 'user', id: 'c'.repeat(64), model: 'wide' }, motionBlur: false });
  expect(run.state(285 / 60).post).toBe(false);
  expect(run.effects.at(-1)!.shadow).toBe(0);
  const previous = run.comps[0]!.scene.children[0]!.children[6]!.children[4]!;
  run.instance.update(155 / 60);
  expect(previous.scale.x).toBeCloseTo(FACE_SIZE);
  expect(shown(previous)).toBe(true);
  run.instance.update(193 / 60);
  expect(previous.visible).toBe(false);
  run.instance.dispose?.();
});

it('T-TPL-C308-12 紧排取用户字体的笔画，保留字符间隙，不兼容字宽走常规排版', () => {
  // 纯色长方形和打孔图形只用于检验转排后的列与行。
  const glyphs = [6, 6, 4, 6].map(width => ({ width, height: 8, data: new Uint8Array(width * 8).fill(1) }));
  const original = compactExit(glyphs)!;
  expect([original.width, original.height]).toEqual([18, 6]);
  for (const x of [4, 10, 12]) expect(original.data[x]).toBe(0);
  glyphs[2]!.data[1] = 0;
  expect(compactExit(glyphs)!.data[11]).toBe(0);
  expect(original.data[11]).toBe(1);
  glyphs[0]!.width = 5;
  expect(compactExit(glyphs)).toBeNull();
});

it('T-TPL-C308-13 停靠队号限定沿途队名和头像组，末组第五格与新人都能替换', () => {
  const rule = (key: string) => defs.find(d => d.key === key)!.visibleWhen;
  const targets = Array.from({ length: 14 }, (_, i) => i + 1);
  for (const team of targets) {
    const when = team === 1 ? undefined : { key: 'selected', in: targets.slice(team - 1) };
    expect(rule(`name${team}`)).toEqual(when);
    expect(rule(`name${team}Font`)).toEqual({ key: `name${team}`, not: '' });
    if (team > 7) continue;
    for (let seat = 1; seat <= 5; seat++) expect(rule(`row${team}skin${seat}`)).toEqual(when);
  }
  expect(rule('newSkin')).toBeUndefined();
  expect(rule('counterFont')).toBeUndefined();
  expect(rule('teamFont')).toEqual({ key: 'team', not: '' });
  expect(rule('exitTextFont')).toEqual({ key: 'exitText', not: '' });
});

it('T-TPL-C308-14 停靠队号超出总数时，实际末队的名称和第五格仍可编辑', async () => {
  const params = sanitizeParams(defs, { count: 2, selected: 14, name2: '末队', name3: '未到' });
  expect(selection(params)).toMatchObject({ selected: 2, rows: 2 });
  // 显隐只能读原始队号，实际停靠位置由模板按总数限制。
  for (const key of ['name2', 'row2skin5']) {
    expect(defs.find(d => d.key === key)!.visibleWhen?.in).toContain(params.selected);
  }
  const run = await mount(params);
  run.instance.update(220 / 60);
  expect(run.visibleText()).toContain('末队');
  expect(run.visibleText()).not.toContain('未到');
  run.instance.dispose?.();
});

it('T-TPL-C308-15 拖动帧内六条纹和箭头保持清晰，头像卷动仍连续，首帧与末帧不串号', () => {
  const target = selection({ count: 14, selected: 14 });
  for (const f of [81, 82, 86, 91, 100, 115, 123]) {
    const before = pose(f - .24, target, f - .24, f);
    const after = pose(f + .24, target, f + .24, f);
    expect(before.grip).toBeCloseTo(after.grip, 8);
    expect(before.pointerX).toBeCloseTo(after.pointerX, 8);
    expect(before.pointerY).toBeCloseTo(after.pointerY, 8);
    expect(after.scroll).toBeGreaterThan(before.scroll);
  }
  expect(pose(82, target).grip).toBeCloseTo(230.1, 6);
  expect(pose(82, target).pointerX).toBeCloseTo(252.9667, 3);
  expect(pose(269, target).panelScale).toBeCloseTo((320 - 45.9) / 280.5);
  expect(pose(220, target).signX).toBeCloseTo(225.367, 2);
});
