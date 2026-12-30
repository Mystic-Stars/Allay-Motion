import { expect, it, vi } from 'vitest';
import { proxyDoc, sceneLoad, type LayerProxy } from '../../apps/desktop/src/renderer/features/animation/layerProxy';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { startStageView, useStage, viewed } from '../../apps/desktop/src/renderer/features/animation/stageTools';
import { previewEngine } from '../../apps/desktop/src/renderer/features/preview/previewEngine';
import { clearHistory, isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { resolveShared } from '../../apps/desktop/src/shared/animation/resolve';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { pos, runAnimation } from './helpers/anim-runtime';

const output = { width: 1920, height: 1080 };
const structure = 'user:' + '1'.repeat(32);
const build = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('Proxy', 'B'), layers });
const hidden = (d: AnimationDoc) => d.layers.filter((l) => l.hidden).map((l) => l.id);

const workload = () => AnimationDocSchema.parse({
  ...newAnimationDoc('Workload', 'B'),
  layers: [
    { id: 'subject', type: 'rect', name: 'Subject', props: { x: { keys: [{ t: 0, v: 20 }, { t: 1, v: 80 }] } } },
    { id: 'wall', type: 'block', name: 'Wall', block: 'minecraft:stone', size: 16, repeat: { mode: 'grid', cols: 64, rows: 64, spacing: { x: 16, y: 16 }, stagger: 0.0001 }, props: { rotZ: { keys: [{ t: 0, v: 0 }, { t: 1, v: 90 }] } } },
  ],
});

it('T-ANIM-PERF 量 4096 份错开播放的方块在逐帧求值里的开销', async () => {
  const doc = workload();
  for (const hidden of [false, true]) {
    const run = await runAnimation(proxyDoc(doc, hidden ? { hide: ['repeat'] } : null));
    for (let i = 0; i < 12; i++) run.instance.update(i / 12);
    const samples: number[] = [];
    for (let i = 0; i < 60; i++) {
      const start = performance.now();
      run.instance.update(i / 60);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    console.log(`T-ANIM-PERF wall hidden=${hidden}, update p50=${samples[30]!.toFixed(3)} ms, p95=${samples[57]!.toFixed(3)} ms`);
    expect(run.drawn.filter((x) => x.kind === 'block' && x.visible() && x.opacity() > 0)).toHaveLength(hidden ? 0 : 4096);
    run.instance.dispose?.();
  }
});

it('T-ANIM-PERF 选择快照保留层序、父链、子层、遮罩链和原本隐藏的图层，选框同步', () => {
  const doc = build([
    { id: 'parent', name: 'Parent', type: 'group', props: { x: 40 } },
    { id: 'mask', name: 'Mask', type: 'ellipse', props: {} },
    { id: 'child', name: 'Child', type: 'rect', parent: 'parent', matte: { source: 'mask' }, props: {} },
    { id: 'detail', name: 'Detail', type: 'text', text: 'Detail', parent: 'child', props: {} },
    { id: 'muted', name: 'Muted', type: 'text', text: 'Muted', hidden: true, parent: 'child', props: {} },
    { id: 'other', name: 'Other', type: 'rect', props: {} },
  ]);
  const original = JSON.stringify(doc);
  for (const id of ['child', 'parent', 'mask']) {
    const mode: LayerProxy = { focus: [id] };
    const shown = proxyDoc(doc, mode);
    expect(shown.layers.map((l) => l.id)).toEqual(doc.layers.map((l) => l.id));
    expect(hidden(shown)).toEqual(['muted', 'other']);
    expect(proxyDoc(doc, mode)).toBe(shown);
    expect(shown.layers[2]).toBe(doc.layers[2]);
    const frames = layerFrames(resolveShared(shown), 0.5, easeEval);
    expect(frames[2]).toMatchObject({ id: 'child', visible: true, index: 2 });
    expect(frames[5]).toMatchObject({ id: 'other', visible: false, index: 5 });
  }
  expect(proxyDoc(doc, null)).toBe(doc);
  expect(proxyDoc(doc, { focus: ['muted', 'removed'] })).toBe(doc);
  expect(proxyDoc(doc, { hide: [] })).toBe(doc);
  expect(JSON.stringify(doc)).toBe(original);
});

it('T-ANIM-PERF 结构过滤不加载网格，选中单格保留结构、灯光，倒序跳帧不改变主体', async () => {
  const doc = build([
    { id: 'scene', name: 'Scene', type: 'group', composite: true, scene3d: true, props: {} },
    { id: 'lamp', name: 'Lamp', type: 'light', kind: 'point', parent: 'scene', props: {} },
    { id: 'home', name: 'Home', type: 'structure', structure, parent: 'scene', props: {} },
    { id: 'door', name: 'Door', type: 'cell', parent: 'home', at: [0, 0, 0], props: {} },
    { id: 'caption', name: 'Caption', type: 'rect', props: { x: { keys: [{ t: 0, v: 30 }, { t: 1, v: 90 }] } } },
  ]);
  const onlyDoor = proxyDoc(doc, { focus: ['door'] });
  expect(hidden(onlyDoor)).toEqual(['caption']);
  const noHome = proxyDoc(doc, { hide: ['structure'] });
  const run = await runAnimation(noHome);
  expect(run.requests).toEqual([]);
  const subject = run.drawn.find((d) => d.kind === 'mesh')!;
  for (const t of [0.75, 0, 1, 0.5, 0.75]) {
    run.instance.update(t);
    expect(pos(subject.matrix()).x).toBeCloseTo(30 + 60 * t);
  }
  expect(sceneLoad(noHome, output).structures.size).toBe(0);
  expect(sceneLoad(doc, output).structures.get(structure)).toBe(1);
});

it('T-ANIM-PERF 按原有独显与隐藏统计复制器、逐字、特效、天气、结构实例和离屏合成', () => {
  const doc = build([
    { id: 'subject', name: 'Subject', type: 'group', solo: true, props: {} },
    { id: 'town', name: 'Town', type: 'structure', structure, parent: 'subject', repeat: { mode: 'grid', rows: 2, cols: 3, layers: 2 }, props: {} },
    { id: 'house', name: 'House', type: 'structure', structure, parent: 'subject', props: {} },
    { id: 'storm', name: 'Storm', type: 'fx', kind: 'rain', count: 4000, splash: 400, parent: 'subject', props: {} },
    { id: 'smoke', name: 'Smoke', type: 'fx', kind: 'smoke', parent: 'subject', props: {} },
    { id: 'title', name: 'Title', type: 'text', text: 'A B\n画', chars: {}, parent: 'subject', props: {} },
    { id: 'extra', name: 'Extra', type: 'structure', structure, props: {} },
    { id: 'hidden', name: 'Hidden', type: 'group', hidden: true, parent: 'subject', props: {} },
    { id: 'excluded', name: 'Excluded', type: 'fx', kind: 'snow', parent: 'hidden', props: {} },
  ]);
  const original = sceneLoad(doc, output);
  expect(original).toMatchObject({ drawings: 5, copies: 15, particles: 4440, compositions: 2, capacity: 14 });
  expect(original.structures.get(structure)).toBe(13);
  const filtered = proxyDoc(doc, { hide: ['fx', 'structure'] });
  expect(sceneLoad(filtered, output)).toMatchObject({ drawings: 1, copies: 3, particles: 0, compositions: 0 });
  expect(proxyDoc(doc, { focus: ['extra'] })).toBe(doc);
});

it('T-ANIM-PERF 模板、视频与参考底片只改临时 hidden，不丢引用也不重开已隐藏的模板', () => {
  const video = { id: 'f'.repeat(64), loop: true, offset: 1, speed: 0.5 };
  const template = { id: 'allay.builtin.block-wipe', version: '1.0.0' };
  const doc = build([
    { id: 'shot', name: 'Shot', type: 'image', image: '', video, referenceOnly: true, props: {} },
    { id: 'intro', name: 'Intro', type: 'template', template, props: {} },
    { id: 'outro', name: 'Outro', type: 'template', template, hidden: true, props: {} },
    { id: 'caption', name: 'Caption', type: 'rect', props: {} },
  ]);
  const shown = proxyDoc(doc, { hide: ['template', 'video'] });
  expect(hidden(shown)).toEqual(['shot', 'intro', 'outro']);
  expect(shown.layers[0]).toMatchObject({ video, referenceOnly: true });
  expect(shown.layers[1]).toMatchObject({ template });
  expect(hidden(doc)).toEqual(['outro']);
  expect(sceneLoad(doc, output).groups.get('video')).toBe(1);
  expect(sceneLoad(shown, output).drawings).toBe(1);
});

it('T-ANIM-PERF 绑定为空的视频按静图统计，隶属被隐藏父层的素材一起停用', () => {
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Fallback', 'B'),
    params: [{ type: 'video', key: 'clip', label: 'Clip', default: null }],
    layers: [
      { id: 'poster', name: 'Poster', type: 'image', image: 'minecraft:block/stone', video: { $param: 'clip' }, props: {} },
      { id: 'home', name: 'Home', type: 'structure', structure, props: {} },
      { id: 'label', name: 'Label', type: 'text', text: 'Hello', parent: 'home', props: {} },
    ],
  });
  expect(sceneLoad(doc, output).groups.get('graphics')).toBe(2);
  expect(proxyDoc(doc, { hide: ['video'] })).toBe(doc);
  expect(hidden(proxyDoc(doc, { hide: ['graphics'] }))).toEqual(['poster', 'label']);
  expect(hidden(proxyDoc(doc, { hide: ['structure'] }))).toEqual(['home', 'label']);
  expect(hidden(proxyDoc(doc, { focus: ['label'] }))).toEqual(['poster']);
});

it('T-ANIM-PERF 4K 画布上少于八个合成也按显示区间合并，首尾相接不重复计算', () => {
  const layers = Array.from({ length: 4 }, (_, i) => ({
    id: 'layer-' + i, name: 'Structure', type: 'structure', structure, from: i / 4, to: (i + 1) / 4, props: {},
  }));
  const size = { width: 3840, height: 2160 };
  expect(sceneLoad(build(layers), size)).toMatchObject({ drawings: 4, compositions: 1, capacity: 3 });
  expect(sceneLoad(build(layers.map((l) => ({ ...l, from: 0 }))), size)).toMatchObject({ compositions: 4, capacity: 3 });
  expect(sceneLoad(build(layers), { width: 320, height: 180 }).capacity).toBe(32);
});

it('T-ANIM-PERF 隐藏的镜头目标仍按每个子帧求位置，保留层和原来的相机投影一致', async () => {
  const doc = AnimationDocSchema.parse({
    ...newAnimationDoc('Focus', 'B'),
    camera: { type: 'perspective', fov: 30, motion: { target: 'tracking', keys: [{ t: 0, fov: 30 }, { t: 1, fov: 45 }] } },
    layers: [
      { id: 'tracking', name: 'Tracking', type: 'rect', props: { x: { keys: [{ t: 0, v: -200 }, { t: 1, v: 200 }] } } },
      { id: 'hero', name: 'Hero', type: 'rect', props: { x: 110, y: 80 } },
    ],
  });
  const base = await runAnimation(doc);
  const filtered = await runAnimation(proxyDoc(doc, { focus: ['hero'] }));
  const project = (r: typeof base, t: number) => {
    r.instance.update(t);
    const lens = r.cameras[0]!;
    lens.updateMatrixWorld();
    return pos(r.drawn[1]!.matrix()).project(lens).toArray();
  };
  const samples = Array.from({ length: 8 }, (_, i) => 0.5 + ((i + 0.5) / 8 - 0.5) * 0.5 / 60);
  const projected = samples.map((t) => project(base, t));
  expect(projected[0]).not.toEqual(projected.at(-1));
  for (const i of [7, 3, 0, 4, 1, 6, 2, 5, 7]) expect(project(filtered, samples[i]!)).toEqual(projected[i]);
});

it('T-ANIM-PERF 视图切换不弄脏工程、改导出参数或占用撤销，重开同一工程也复位', () => {
  const changed = vi.spyOn(previewEngine, 'viewChanged').mockImplementation(() => undefined);
  const setView = vi.spyOn(previewEngine, 'setView');
  try {
    const doc = workload();
    const project = { template: sourceFromDoc(draftRef(), doc), name: null, handle: null };
    useProjectStore.getState().reset(project);
    clearHistory();
    startStageView();
    const transform = setView.mock.calls[0]![0];
    const saved = useProjectStore.getState();
    const history = useProjectStore.temporal.getState();
    const original = saved.params[DOC_PARAM];
    expect(transform(saved.params)).toBe(saved.params);
    useStage.setState({ proxy: { focus: ['subject'] } });
    expect(changed).toHaveBeenCalledTimes(1);
    expect(hidden(viewed(doc))).toEqual(['wall']);
    expect(hidden(JSON.parse(transform(saved.params)[DOC_PARAM] as string) as AnimationDoc)).toEqual(['wall']);
    expect(useProjectStore.getState()).toBe(saved);
    expect(useProjectStore.temporal.getState()).toBe(history);
    expect(isDirty(useProjectStore.getState())).toBe(false);
    expect(saved.params[DOC_PARAM]).toBe(original);
    useProjectStore.getState().reset(project);
    expect(useStage.getState().proxy).toBeNull();
    expect(transform(saved.params)).toBe(saved.params);
  } finally {
    useStage.setState({ proxy: null });
    changed.mockRestore();
    setView.mockRestore();
  }
});
