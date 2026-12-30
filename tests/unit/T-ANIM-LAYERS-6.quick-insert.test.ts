// 直接从图库添加的落点、时间、撤销和异步读取保护。模板有明确分段，测试不用启动引擎。
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveScript, TemplateManifestSchema } from '../../packages/template-sdk/src';
import { AnimationDocSchema, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { TemplateBundle, TemplateEntry } from '../../apps/desktop/src/shared/templates';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { insertTemplateLayer } from '../../apps/desktop/src/renderer/features/animation/templateLayers';
import { templatePlacement } from '../../apps/desktop/src/renderer/features/animation/templatePlacement';
import { inspectTemplateLayer, isCurrentFocus, useTemplateFocus } from '../../apps/desktop/src/renderer/features/animation/templateInspector';
import { currentAreas, useAreas } from '../../apps/desktop/src/renderer/features/animation/areas';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { notify } from '../../apps/desktop/src/renderer/stores/noticeStore';
import { clearHistory, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTemplateStore } from '../../apps/desktop/src/renderer/stores/templateStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';

vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn(), useNoticeStore: { getState: () => ({ show: vi.fn() }) } }));
const ref = { id: 'user.test.title', version: '1.0.0' };
const manifest = TemplateManifestSchema.parse({
  ...ref, formatVersion: 1, category: 'title', name: { en: 'Title', 'zh-CN': '标题' },
  params: [
    { key: 'title', type: 'text', label: 'Title', default: { en: 'Scene one', 'zh-CN': '第一场' } },
    { key: 'intro', type: 'duration', label: 'In', min: 0.1, max: 2, default: 0.75 },
    { key: 'exit', type: 'duration', label: 'Out', min: 0.1, max: 2, default: 0.5 },
  ],
  timeline: { segments: [{ param: 'intro' }, { param: 'exit' }] },
});
const entry: TemplateEntry = { ...ref, source: 'user', manifest, baseMissing: false, trialWarnings: [], contentHash: '0'.repeat(16), kind: 'script' };
const bundle: TemplateBundle = { entry, resolved: resolveScript(manifest), code: 'export default {}' };
const read = vi.fn<() => Promise<TemplateBundle | null>>();
const project = useProjectStore.getState;
const doc = () => project().template!.animation!.doc;

function open(layers: unknown[] = [{ type: 'rect', id: 'box', name: 'A', props: {} }, { type: 'ellipse', id: 'circle', name: 'B', props: {} }], patch: Partial<AnimationDoc> = {}) {
  const value = AnimationDocSchema.parse({ ...newAnimationDoc('Original', undefined, { blank: true }), layers, duration: 4, ...patch });
  project().reset({ template: sourceFromDoc(draftRef(), value), name: 'Original', handle: 'original', output: { width: 192, height: 108, fps: 20 } });
  clearHistory();
  useTransportStore.getState().setTimeline(4, null);
  useTransportStore.getState().setTime(1);
}

beforeAll(() => initI18n('zh-CN'));
beforeEach(() => {
  vi.stubGlobal('window', { allay: { templates: { read } } });
  useTemplateStore.setState({ entries: [entry], loaded: true });
  useAnimationUi.setState(useAnimationUi.getInitialState(), true);
  useAreas.setState(useAreas.getInitialState(), true);
  useTemplateFocus.setState({ request: null });
  useUiStore.setState({
    ...useUiStore.getInitialState(), setEditor: vi.fn(),
    setAnimLayout: (patch) => useUiStore.setState(({ settings }) => ({
      settings: { ...settings, layout: { ...settings.layout, anim: { ...settings.layout.anim, ...patch } } },
    })),
  }, true);
  read.mockReset().mockResolvedValue(bundle);
  vi.mocked(notify).mockClear();
  open();
});
afterEach(() => vi.unstubAllGlobals());

describe('T-ANIM-LAYERS-6 一键把模板叠加到当前工程', () => {
  it('连续分段的总长从播放头计，保留原图层的值和顺序、文件和工程标识，一步撤销和重做', async () => {
    const before = project();
    const old = doc();
    expect(await insertTemplateLayer(ref, 'zh-CN')).toBe(true);
    const next = doc();
    expect(next.layers.slice(0, 2)).toEqual(old.layers);
    expect(next.layers[2]).toMatchObject({
      type: 'template', template: ref, from: 1, to: 2.25, name: '标题', params: { title: '第一场', intro: 0.75, exit: 0.5 },
    });
    expect(project()).toMatchObject({ epoch: before.epoch, handle: 'original', name: 'Original', template: { ref: before.template!.ref } });
    expect(useAnimationUi.getState().layer).toBe(next.layers[2]!.id);
    expect(useTransportStore.getState().time).toBe(1.625);
    expect(vi.mocked(notify).mock.lastCall?.[1]).toContain('00:01:00–00:02:05');
    undo();
    expect(doc()).toEqual(old);
    redo();
    expect(doc()).toEqual(next);
  });

  it('靠近片尾时原速靠右放，时间轴落点优先于播放头，合成更短时才整体变速', async () => {
    expect(await insertTemplateLayer(ref, 'en', { at: 3.95 })).toBe(true);
    expect(doc().layers.at(-1)).toMatchObject({ from: 2.75, to: 4 });
    expect(vi.mocked(notify).mock.lastCall?.[1]).toContain('00:02:15–00:04:00');
    expect(templatePlacement(0.1, 0.45, 2)).toEqual({ from: 0, to: 0.45, shortened: true, shifted: true });
    expect(templatePlacement(4, 4, 1.25)).toMatchObject({ from: 2.75, to: 4, shortened: false });
    expect(templatePlacement(1, 1.9, 0.9)).toMatchObject({ from: 1, to: 1.9, shifted: false });
    expect(templatePlacement(0, 4, NaN)).toBeNull();
    expect(templatePlacement(0, 0, 1)).toBeNull();
  });

  it('二维子合成使用局部播放头和自己的时长，预设中的分段直接生效', async () => {
    open([{ type: 'group', id: 'inset', name: 'Inset', composite: true, length: 2, offset: 1, props: {} }]);
    useAnimationUi.getState().setInside('inset');
    useTransportStore.getState().setTime(2.9);
    expect(await insertTemplateLayer(ref, 'en', { preset: { template: ref, name: 'Hello', id: 'demo', createdAt: '', params: { intro: 0.5, title: 'Hello world' } } })).toBe(true);
    expect(doc().layers.at(-1)).toMatchObject({ type: 'template', name: 'Hello', from: 1, to: 2, parent: 'inset', params: { title: 'Hello world', intro: 0.5, exit: 0.5 } });
    expect(useTransportStore.getState().time).toBe(2.5);
  });

  it('版本缺失、递归引用、读取中切换工程时不会误换工程或污染新文档', async () => {
    const original = project();
    read.mockResolvedValueOnce(null);
    expect(await insertTemplateLayer(ref, 'en')).toBe(false);
    expect(project()).toBe(original);
    read.mockResolvedValueOnce({ ...bundle, resolved: resolveScript({ ...manifest, templateLayers: [ref] }) });
    expect(await insertTemplateLayer(ref, 'en')).toBe(false);
    expect(project()).toBe(original);
    const pending = insertTemplateLayer(ref, 'en');
    open([]);
    const other = project();
    expect(await pending).toBe(false);
    expect(project()).toBe(other);
  });

  it('锁定、三维场景、封面都不能由添加路径改写', async () => {
    for (const patch of [{ locked: true }, { scene3d: true }]) {
      open([{ ...patch, type: 'group', id: 'room', name: 'Room', composite: true, props: {} }]);
      useAnimationUi.getState().setInside('room');
      const before = project();
      expect(await insertTemplateLayer(ref, 'en')).toBe(false);
      expect(project()).toBe(before);
    }
    useAnimationUi.getState().setInside(null);
    open([], { cover: { t: 0 } });
    expect(await insertTemplateLayer(ref, 'en')).toBe(false);
    expect(read).not.toHaveBeenCalled();
  });

  it('初次载入时用文档时长定位，不受旧工程空时间轴限制。双击只改选择和面板，保留已有撤销', async () => {
    const original = doc();
    useTransportStore.getState().setTimeline(0, null);
    expect(await insertTemplateLayer(ref, 'en')).toBe(true);
    expect(useTransportStore.getState()).toMatchObject({ duration: 4, time: 0.625, playing: false });
    expect(useTemplateFocus.getState().request).toBeNull();
    const first = doc().layers.at(-1)!.id;
    expect(await insertTemplateLayer(ref, 'en', { at: 2 })).toBe(true);
    const second = doc().layers.at(-1)!.id;
    const animation = project();
    const ui = useUiStore.getState();
    const layout = ui.settings.layout.anim;
    ui.setAnimLayout({ areas: { ...layout.areas, [layout.workspace]: { ...currentAreas(), layerTab: 'transform', side: false } } });
    useAreas.setState({ max: 'timeline', query: 'old', tab: 'output' });
    expect(inspectTemplateLayer(first)).toBe(true);
    expect(currentAreas()).toMatchObject({ layerTab: 'content', side: true });
    expect(useAreas.getState()).toMatchObject({ max: null, query: '', tab: null });
    expect(useAnimationUi.getState()).toMatchObject({ layer: first, layers: [first] });
    expect(useTransportStore.getState().time).toBe(0.625);
    const request = useTemplateFocus.getState().request!;
    expect(isCurrentFocus(request)).toBe(true);
    expect(inspectTemplateLayer(second)).toBe(true);
    expect(isCurrentFocus(request)).toBe(false);
    expect(useTransportStore.getState().time).toBe(2.625);
    useTransportStore.getState().setTime(2.2);
    expect(inspectTemplateLayer(second)).toBe(true);
    expect(useTransportStore.getState().time).toBe(2.2);
    expect(project()).toBe(animation);
    undo();
    expect(doc().layers.at(-1)!.id).toBe(first);
    undo();
    expect(doc()).toEqual(original);
  });

  it('锁定实例不可双击编辑，无关图层、失效请求不能抢焦点', () => {
    open([{ id: 'old', type: 'template', name: 'Old', template: ref, props: {}, locked: true }, { id: 'new', type: 'template', name: 'New', template: ref, props: {} }]);
    expect(inspectTemplateLayer('old')).toBe(false);
    expect(inspectTemplateLayer('new')).toBe(true);
    const request = useTemplateFocus.getState().request!;
    useAnimationUi.getState().selectLayers(['old']);
    expect(isCurrentFocus(request)).toBe(false);
    open();
    expect(isCurrentFocus(request)).toBe(false);
    expect(inspectTemplateLayer('box')).toBe(false);
    expect(inspectTemplateLayer('new')).toBe(false);
  });
});
