// T-ANIM-PERF-MODEL 用实际解释器与 Three 几何验证代理；只替换测试环境中没有的图形设备、素材和绘制接口。
import type { ContentBounds } from '../../packages/template-sdk/src';
import { expect, it, vi } from 'vitest';
import { proxyDoc } from '../../apps/desktop/src/renderer/features/animation/layerProxy';
import { startPaint, usePaintSession } from '../../apps/desktop/src/renderer/features/animation/paintSession';
import { previewRows, proxyPreviewDoc, setPreviewQuality, validateProxy } from '../../apps/desktop/src/renderer/features/animation/proxyModels';
import { draftRef, editDoc, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { startStageView, useStage, viewed } from '../../apps/desktop/src/renderer/features/animation/stageTools';
import { readSockets } from '../../apps/desktop/src/renderer/features/animation/sockets';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { EngineHost } from '../../apps/desktop/src/renderer/engine-host/EngineHost';
import { previewEngine } from '../../apps/desktop/src/renderer/features/preview/previewEngine';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { notify } from '../../apps/desktop/src/renderer/stores/noticeStore';
import { clearHistory, isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { AnimationDocSchema, DOC_PARAM, newAnimationDoc, parseAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { blankSkin } from '../../apps/desktop/src/shared/animation/skin-paint';
import { contentBounds } from '../../packages/engine/src/content-bounds';
import { pos, runAnimation, scaleOf, THREE } from './helpers/anim-runtime';

vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn() }));

const structure = 'user:' + '1'.repeat(32);
const asset = 'a'.repeat(64);
const build = (layers: object[]) => AnimationDocSchema.parse({ ...newAnimationDoc('Proxy', 'Test', { duration: 2 }), layers });
const house = { id: 'home', name: 'Home', type: 'structure', structure, size: 80, props: {} };
const model = { id: 'model', name: 'Model', type: 'model', model: asset, size: 40, props: {} };
const actor = { id: 'person', name: 'Person', type: 'player', size: 100, props: {} };
const measured: ContentBounds = { home: { min: [-3, 0, -2], max: [3, 4, 2] }, model: { min: [1, -1, 0], max: [4, 4, 2] } };
const draw = (doc: AnimationDoc) => runAnimation(doc, { [DOC_PARAM]: JSON.stringify(doc) }, draftTemplateCode());

it('T-ANIM-PERF-MODEL 独立设置同类图层质量，保留原件、临时隐藏和代理均不进入工程', async () => {
  const doc = build([house, { ...house, id: 'second' }, { ...house, id: 'third' }]);
  const before = JSON.stringify(doc);
  const boxes = setPreviewQuality(doc, null, 'structure', 'box', measured);
  const hide = setPreviewQuality(doc, boxes, ['third'], 'hidden', {});
  const mixed = setPreviewQuality(doc, hide, ['second'], 'original', {});
  expect(previewRows(doc, mixed).map((r) => r.quality)).toEqual(['box', 'original', 'hidden']);
  const forPicking = proxyDoc(doc, mixed);
  expect(forPicking.layers[0]).not.toHaveProperty('editorProxyBox');
  const frame = proxyPreviewDoc(forPicking, mixed);
  expect(frame.layers[0]).toHaveProperty('editorProxyBox', [-3, 0, -2, 3, 4, 2]);
  expect(frame.layers[1]).toBe(doc.layers[1]);
  expect(frame.layers[2]!.hidden).toBe(true);
  expect(parseAnimation(JSON.stringify(frame)).ok).toBe(false);
  const preview = await draw(frame);
  expect(preview.requests.map((q) => q.kind)).toEqual(['structure']);
  const restored = setPreviewQuality(doc, mixed, 'structure', 'original', {});
  expect(restored).toBeNull();
  expect(proxyPreviewDoc(doc, restored)).toBe(doc);
  expect((await draw(doc)).requests).toHaveLength(3);
  expect(JSON.stringify(doc)).toBe(before);
});

it('T-ANIM-PERF-MODEL 真实的三维盒保留边界、父级、变换、透明度和重复份数，不向引擎索取原资产', async () => {
  const doc = build([
    { id: 'scene', name: 'Scene', type: 'group', composite: true, scene3d: true, props: { x: 50 } },
    { ...model, parent: 'scene', props: { x: { keys: [{ t: 0, v: 10 }, { t: 1, v: 110 }] }, rotY: 30, opacity: 0.6 } },
    { ...house, parent: 'scene', from: 0.5, repeat: { mode: 'linear', count: 3, spacing: { x: 100, y: 0 } } },
    { ...actor, parent: 'scene' },
    { name: 'Pig', id: 'pig', type: 'entity', entity: 'minecraft:pig', parent: 'scene', props: {} },
  ]);
  const proxy = setPreviewQuality(doc, null, ['model', 'home', 'person', 'pig'], 'box', measured);
  const run = await draw(proxyPreviewDoc(doc, proxy));
  expect(run.requests).toEqual([]);
  expect(run.textures).toEqual([]);
  expect(run.drawn).toHaveLength(6);
  const bounds = contentBounds(run.instance.content!());
  expect(bounds.home).toEqual(measured.home);
  expect(bounds.model).toEqual(measured.model);
  expect(bounds.person!.max[1]).toBe(1);
  expect(bounds.person!.min[1]).toBe(-1);
  const geometry = new Set<InstanceType<typeof THREE.BufferGeometry>>();
  run.scene.traverse((o) => {
    if (o instanceof THREE.Mesh) {
      expect(o.geometry.index?.count).toBe(36);
      expect(o.geometry.attributes.color?.count).toBe(24);
      geometry.add(o.geometry);
    }
  });
  expect(geometry.size).toBe(4);
  const subject = run.drawn[0]!;
  for (const time of [0.75, 0.1, 1, 0.75, 0.5]) {
    run.instance.update(time);
    expect(pos(subject.matrix()).x).toBeCloseTo(60 + 100 * time);
    expect(scaleOf(subject.matrix()).x).toBeCloseTo(40);
    expect(subject.matrix().elements[2]).toBeCloseTo(-20);
    expect(subject.opacity()).toBeCloseTo(0.6);
    expect(run.drawn.filter((o) => o.visible())).toHaveLength(time < 0.5 ? 3 : 6);
  }
  const disposed = vi.fn();
  for (const g of geometry) g.addEventListener('dispose', disposed);
  run.instance.dispose?.();
  expect(disposed).toHaveBeenCalledTimes(4);
});

it('T-ANIM-PERF-MODEL 未量取时显示一格占位，恶意或失效尺寸不得生成异常几何，正式模板不接受预览标志', async () => {
  const doc = build([house]);
  for (const bad of [{}, { home: { min: [0, 0, 0], max: [1, NaN, 2] } }, { home: { min: [3, 0, 0], max: [1, 4, 1] } }] as ContentBounds[]) {
    const proxy = setPreviewQuality(doc, null, 'structure', 'box', bad);
    expect(proxy && 'hide' in proxy && proxy.overrides?.get('home')).toMatchObject({ fallback: true, bounds: [-0.5, 0, -0.5, 0.5, 1, 0.5] });
  }
  const temp = proxyPreviewDoc(doc, setPreviewQuality(doc, null, 'structure', 'box', measured));
  expect((await runAnimation(temp)).requests).toHaveLength(1);
  const invalid = { ...temp, layers: temp.layers.map((l) => ({ ...l, editorProxyBox: [1, 0, 0, 0, 1, 1] })) };
  expect((await draw(invalid)).requests).toHaveLength(1);
});

it('T-ANIM-PERF-MODEL 换了模型、挂了物品或系上绳子时撤下失效代理，保留其余选项', () => {
  const doc = build([model, actor, house]);
  const proxy = setPreviewQuality(doc, null, ['model', 'person', 'home'], 'box', measured)!;
  const changed = build([
    { ...model, model: 'b'.repeat(64) }, actor, house,
    { id: 'hat', name: 'Hat', type: 'item', item: 'minecraft:stone', props: {}, parent: 'person', attach: 'head' },
  ]);
  const next = validateProxy(changed, proxy);
  expect(previewRows(changed, next).map((r) => r.quality)).toEqual(['original', 'original', 'box', 'original']);
  const tied = build([model, { id: 'rope', name: 'Rope', type: 'fx', kind: 'rope', target: 'model', targetPart: 'arm', props: {} }]);
  expect(setPreviewQuality(tied, null, 'model', 'box', measured)).toBeNull();
  expect(validateProxy(tied, proxy)).toBeNull();
  expect(proxyPreviewDoc(tied, proxy)).toBe(tied);
});

it('T-ANIM-PERF-MODEL 挂到代理角色的部位只问原件，失败时也释放临时引擎，交互视图不切换', async () => {
  const doc = build([actor]);
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
  const project = useProjectStore.getState();
  const proxy = setPreviewQuality(doc, null, 'actors', 'box', {});
  useStage.setState({ proxy });
  const onScreen = vi.spyOn(previewEngine, 'rig');
  const load = vi.fn(async () => ({ duration: 2, cutTime: null, warnings: [] }));
  const matrix = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0.4, 0.8, -0.7, 1];
  const rig = vi.fn().mockResolvedValueOnce({ anchors: [matrix] }).mockRejectedValueOnce(new Error('unavailable'));
  const dispose = vi.fn();
  vi.spyOn(EngineHost, 'create').mockResolvedValue({ load, rig, dispose } as unknown as EngineHost);
  try {
    const ask = () => readSockets(doc, 0.75, { host: 'person', part: 'rightHand' });
    expect((await ask()).extra).toEqual(matrix);
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ params: project.params }));
    expect(rig).toHaveBeenCalledWith({ layer: 'person', t: 0.75, anchors: ['rightHand'] });
    expect((await ask()).extra).toBeNull();
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(onScreen).not.toHaveBeenCalled();
    expect(useStage.getState().proxy).toBe(proxy);
    expect(useProjectStore.getState()).toBe(project);
  } finally {
    useStage.setState({ proxy: null });
    vi.restoreAllMocks();
  }
});

it('T-ANIM-PERF-MODEL 分层中的变换写回原件，编辑皮肤、骨骼和单格自动恢复，历史只有用户的编辑', async () => {
  await initI18n('en');
  const doc = build([actor]);
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), name: null, handle: null });
  clearHistory();
  const changes = vi.spyOn(previewEngine, 'viewChanged').mockImplementation(() => undefined);
  const view = vi.spyOn(previewEngine, 'setView');
  const ready = vi.spyOn(previewEngine, 'paintReady', 'get').mockReturnValue(false);
  const paint = vi.spyOn(previewEngine, 'paintSource').mockResolvedValue([{ id: 'skin', width: 64, height: 64, pixels: new Uint8Array(blankSkin()) }]);
  vi.spyOn(previewEngine, 'setPaint').mockImplementation(() => undefined);
  try {
    startStageView();
    const show = view.mock.calls[0]![0];
    const s = useProjectStore.getState();
    useStage.setState({ proxy: setPreviewQuality(doc, null, 'actors', 'box', {}) });
    expect(show(s.params)[DOC_PARAM]).toContain('editorProxyBox');
    expect(s.params[DOC_PARAM]).not.toContain('editorProxyBox');
    expect(viewed(doc)).toBe(doc);
    expect(isDirty(useProjectStore.getState())).toBe(false);
    expect(editDoc((d) => { d.layers[0]!.props.x = 41; })).toBe(true);
    const edited = useProjectStore.getState();
    expect(show(edited.params)[DOC_PARAM]).toContain('editorProxyBox');
    expect(edited.template!.animation!.doc.layers[0]).toMatchObject({ type: 'player', props: { x: 41 } });
    expect(edited.params[DOC_PARAM]).not.toContain('editorProxyBox');
    vi.useFakeTimers();
    const opening = startPaint('person', 'skin');
    await vi.advanceTimersByTimeAsync(120);
    expect(useStage.getState().proxy).toBeNull();
    expect(vi.mocked(notify)).toHaveBeenCalledWith('info', expect.stringContaining('original'));
    expect(show(edited.params)).toBe(edited.params);
    expect(paint).not.toHaveBeenCalled();
    ready.mockReturnValue(true);
    await vi.advanceTimersByTimeAsync(120);
    expect(await opening).toBe(true);
    expect(paint).toHaveBeenCalledOnce();
    expect(changes).toHaveBeenCalledTimes(2);
    expect(useProjectStore.getState()).toBe(edited);
    expect(useProjectStore.temporal.getState().pastStates).toHaveLength(1);
    usePaintSession.setState({ session: null });
    const parts = build([
      model, house,
      { id: 'joint', name: 'Joint', type: 'bone', parent: 'model', bone: 'arm', props: {} },
      { id: 'cell', name: 'Cell', type: 'cell', parent: 'home', at: [0, 0, 0], props: {} },
    ]);
    const next = { template: sourceFromDoc(draftRef(), parts), name: null, handle: null };
    useProjectStore.getState().reset(next);
    const mode = setPreviewQuality(parts, null, ['model', 'home'], 'box', measured);
    expect(mode).not.toBeNull();
    for (const selected of ['joint', 'cell']) {
      useStage.setState({ proxy: mode });
      useAnimationUi.getState().selectLayers([selected]);
      expect(useStage.getState().proxy).toBeNull();
      expect(isDirty(useProjectStore.getState())).toBe(false);
    }
    useStage.setState({ proxy: mode });
    useProjectStore.getState().reset(next);
    expect(useStage.getState().proxy).toBeNull();
  } finally {
    usePaintSession.setState({ session: null });
    useStage.setState({ proxy: null });
    vi.useRealTimers();
    vi.restoreAllMocks();
  }
});
