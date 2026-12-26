import { beforeAll, describe, expect, it, vi } from 'vitest';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { EngineHost } from '../../apps/desktop/src/renderer/engine-host/EngineHost';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { COVER_COMMANDS, newCover } from '../../apps/desktop/src/renderer/features/cover/commands';
import { coverVanilla, placeLayout, requestLayoutPreview } from '../../apps/desktop/src/renderer/features/cover/layout-preview';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useResourceStore } from '../../apps/desktop/src/renderer/stores/resourceStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { newCoverDoc } from '../../apps/desktop/src/shared/animation/cover';
import { COVER_IDS, layoutDoc } from '../../apps/desktop/src/shared/animation/cover-layouts';
import { hasCoverBackground, mergeCover } from '../../apps/desktop/src/shared/animation/cover-merge';
import { AnimationDocSchema, parseAnimation, serializeAnimation, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { ResourceState } from '../../apps/desktop/src/shared/resources';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/features/project/actions', () => ({ confirmDiscard: async () => true }));

const output = { width: 1280, height: 720 };
const original = newCoverDoc('原工程', output, { background: '底色', block: '方块', title: '标题', titleText: '旧标题' });
const file = 'file:12345678-1234-1234-1234-123456789abc';
const image = { id: 'background', type: 'image', name: '照片', image: file, props: { x: 71, scale: 2 } };
const scene = { id: 'environment', type: 'group', name: '布景', composite: true, scene3d: true, props: {} };
const title = { id: 'title', type: 'text', name: '标题', text: '新标题', props: {} };
const camera = { type: 'perspective', fov: 30, motion: { target: 'hero', keys: [{ t: 0, fov: 30 }] } };
const doc = (layers: unknown[], extra = {}) => AnimationDocSchema.parse({ ...original, layers, ...extra });
const ids = (d: AnimationDoc) => d.layers.map((l) => l.id);

describe('T-COVER-13 套用封面模板', () => {
  it('整张替换保留工程名；同一张无变化，不重复提交', () => {
    const incoming = layoutDoc('duel', '模板', output, () => '示例');
    const next = mergeCover(original, incoming, 'replace');
    expect(next).toEqual({ ...incoming, name: original.name });
    expect(mergeCover(next, incoming, 'replace')).toBe(next);
    expect(mergeCover(next, incoming, 'keep')).toBe(next);
  });

  it('全部内置构图在离线和启用原版层时都能单独取出前景，保持演员和装饰的绘制顺序', () => {
    for (const id of COVER_IDS) for (const vanilla of [false, true]) {
      const template = layoutDoc(id, '模板', output, () => '示例', { vanilla });
      const foreground = mergeCover(doc([]), template, 'overlay');
      expect(foreground.layers).toEqual(template.layers.slice(ids(template).indexOf('grade') + 1));
      expect(hasCoverBackground(foreground)).toBe(false);
      expect(mergeCover(template, template, 'keep')).toBe(template);
    }
  });

  it('保留双背景、取景、分隔线、调色和布景的全部子孙，只换前景', () => {
    const current = doc([
      image, { ...image, id: 'background-b' }, scene, { ...scene, id: 'environment-b' },
      { id: 'hill', parent: 'environment', type: 'group', name: '山', props: {} },
      { id: 'tree', parent: 'hill', type: 'block', name: '树', props: {}, block: 'minecraft:oak_log' },
      { id: 'sun', parent: 'environment-b', type: 'light', name: '光', props: {} },
      { id: 'split', type: 'rect', name: '线', props: {} },
      { id: 'grade', type: 'adjust', name: '调色', props: { saturation: -0.55 } },
      { ...title, text: '旧标题' },
    ]);
    const next = mergeCover(current, doc([image, scene, title]), 'keep');
    expect(next.layers.slice(0, -1)).toEqual(current.layers.slice(0, -1));
    expect(next.layers.at(-1)).toMatchObject(title);
    const over = mergeCover(original, current, 'overlay');
    expect(ids(over)).toEqual([...ids(original), 'title-1']);
  });

  it('识别旧版底色、底层本机图片和自建场景；不把演员或装饰当背景', () => {
    const incoming = doc([image, title]);
    const photo = { ...image, id: 'photo' };
    const world = { ...scene, id: 'world' };
    const block = { ...original.layers[1]!, parent: 'world' };
    for (const current of [original, doc([photo]), doc([world, block])]) {
      expect(hasCoverBackground(current)).toBe(true);
      const next = mergeCover(current, incoming, 'keep');
      expect(next.layers.slice(0, -1)).toEqual(current === original ? [original.layers[0]] : current.layers);
    }
    for (const empty of [doc([]), doc([{ ...scene, id: 'cast' }]), doc([{ ...photo, image: 'cover:art/prism' }])]) {
      expect(hasCoverBackground(empty)).toBe(false);
      expect(() => mergeCover(empty, incoming, 'keep')).toThrow();
    }
    expect(mergeCover(original, doc([image]), 'overlay')).toBe(original);
  });

  it('重复叠加不动原来的时刻、脚本和相机，每份演员、灯、镜头与链接仍成套', () => {
    const incoming = doc([
      image,
      { ...scene, id: 'cast', camera, look: { focus: { target: 'hero' } } },
      { id: 'light', type: 'light', name: '光', parent: 'cast', props: {} },
      { id: 'hero', type: 'player', name: '演员', parent: 'cast', props: {}, gaze: { target: 'goal' }, ik: { rightHand: { target: 'goal' } } },
      { id: 'goal', type: 'null', name: '目标', parent: 'cast', props: {} },
      { id: 'rope', type: 'fx', kind: 'rope', name: '绳子', parent: 'cast', start: 'hero', target: 'goal', props: {} },
      { id: 'mask', type: 'rect', name: '遮罩', props: {} },
      { ...title, matte: { source: 'mask' }, links: { x: { source: 'goal', prop: 'y' }, y: { formula: 'a + 1', inputs: { a: { source: 'hero', prop: 'x' } } } } },
    ]);
    const current = doc(incoming.layers, { duration: 5, cover: { t: 3.25 }, camera, script: { code: 'const actor = layer("hero");' } });
    const before = structuredClone([current, incoming]);
    const once = mergeCover(current, incoming, 'overlay');
    const twice = mergeCover(once, incoming, 'overlay');
    expect([current, incoming]).toEqual(before);
    expect({ ...twice, layers: twice.layers.slice(0, current.layers.length) }).toEqual(current);
    expect(twice.layers.slice(0, once.layers.length)).toEqual(once.layers);
    expect(ids(twice).slice(once.layers.length)).toEqual(ids(incoming).slice(1).map((id) => id + '-2'));
    const [cast, light, hero, , rope, , heading] = twice.layers.slice(once.layers.length);
    expect(cast).toMatchObject({ camera: { motion: { target: 'hero-2' } }, look: { focus: { target: 'hero-2' } } });
    expect(light?.parent).toBe('cast-2');
    expect(hero).toMatchObject({ parent: 'cast-2', gaze: { target: 'goal-2' }, ik: { rightHand: { target: 'goal-2' } } });
    expect(rope).toMatchObject({ start: 'hero-2', target: 'goal-2' });
    expect(heading).toMatchObject({ matte: { source: 'mask-2' }, links: { x: { source: 'goal-2' }, y: { inputs: { a: { source: 'hero-2' } } } } });
    expect(parseAnimation(serializeAnimation(twice))).toEqual({ ok: true, doc: twice });
  });

  it('保留原参数绑定，前景同名参数单独可调，不导入只属于背景的参数', () => {
    const size = { key: 'size', type: 'number', label: '尺寸', default: 20, min: 1, max: 100 };
    const current = doc([{ ...image, props: { x: { $param: 'size' } } }], { params: [size] });
    const incoming = doc([
      { ...image, width: { $param: 'width' } },
      { ...title, size: { $param: 'size' }, props: { y: { keys: [{ t: 0, v: { $param: 'size' } }] } } },
    ], { params: [{ ...size, default: 30 }, { ...size, key: 'width' }] });
    const next = mergeCover(current, incoming, 'keep');
    expect(next.params).toEqual([size, { ...size, key: 'size2', default: 30 }]);
    expect(next.layers[0]).toEqual(current.layers[0]);
    expect(next.layers[1]).toMatchObject({ size: { $param: 'size2' }, props: { y: { keys: [{ v: { $param: 'size2' } }] } } });
    expect(mergeCover(next, incoming, 'keep')).toBe(next);
    const over = mergeCover(next, incoming, 'overlay');
    expect(over.params.map((p) => p.key)).toEqual(['size', 'size2', 'size3']);
    expect(over.layers.at(-1)).toMatchObject({ size: { $param: 'size3' } });
  });

  it('给重名层分配的编号不占用模板中另一层的原 id', () => {
    const incoming = doc([title, { ...title, id: 'title-1', links: { y: { source: 'title', prop: 'y' } } }]);
    const next = mergeCover(original, incoming, 'overlay');
    expect(ids(next).slice(-2)).toEqual(['title-2', 'title-1']);
    expect(next.layers.at(-1)?.links?.y).toMatchObject({ source: 'title-2' });
  });

  it('拒绝跨越删除边界的引用，即使另一侧有同名图层；不猜测脚本里的动态引用', () => {
    const bound = doc([image, { ...title, links: { x: { source: 'background', prop: 'x' } } }]);
    const tracked = doc([image, { ...title, id: 'hero' }], { camera });
    const scripted = doc([image, title], { script: { code: 'const x = layer("title");' } });
    expect(() => mergeCover(original, bound, 'overlay')).toThrow();
    expect(() => mergeCover(tracked, doc([{ ...title, id: 'hero' }]), 'keep')).toThrow();
    expect(() => mergeCover(scripted, original, 'keep')).toThrow();
    expect(() => mergeCover(original, scripted, 'overlay')).toThrow();
  });
});

describe('T-COVER-13 封面库命令', () => {
  const project = useProjectStore.getState;
  const current = () => project().template!.animation!.doc;
  const resources = (detecting: boolean, consent: boolean): ResourceState => ({
    detecting, stamp: 'test', hasAssets: consent && !detecting, layers: [], brokenPacks: [], download: { status: 'idle' },
    vanilla: { consent, enabled: true, local: null, cached: null, active: null, problem: null, baseId: consent && !detecting ? 'vanilla:test' : null, baseVersion: null, missingSources: [] },
  });
  beforeAll(async () => {
    await initI18n('en');
    for (const command of COVER_COMMANDS) registerCommand(command);
  });

  it('替换可单独沿用主角皮肤，叠加选中新演员；与预览内容一致，可一步撤销，旧版本不能覆盖新改动', async () => {
    const skin = { source: 'user', id: 'a'.repeat(64), model: 'wide' };
    const initial = doc([image, { id: 'hero', type: 'player', name: '主角', props: {}, skin }]);
    useResourceStore.getState().replace(resources(false, false));
    project().reset({ template: sourceFromDoc(draftRef(), initial), output: { ...output, fps: 30 }, name: initial.name, handle: null });
    clearHistory();
    const options = { layout: 'duel', mode: 'replace', keepSkin: true } as const;
    const preview = placeLayout(initial, output, { ...options, vanilla: false, locale: 'en' });
    const revision = project().revision;
    expect(await dispatch('coverApplyLayout', { ...options, revision, stamp: 'stale' })).toBe(false);
    expect(await dispatch('coverApplyLayout', { ...options, revision, locale: 'zh-CN' })).toBe(false);
    expect(await dispatch('coverApplyLayout', { ...options, revision })).toBe(true);
    expect(current()).toEqual(preview);
    expect(current().layers[0]).not.toMatchObject({ image: file });
    expect(current().layers.find((l) => l.id === 'hero')).toMatchObject({ skin });
    expect(useAnimationUi.getState().folded).toMatchObject({ environment: true, 'environment-b': true });
    expect(useUiStore.getState().leftTab).toBe('coverEdit');
    expect(await dispatch('coverApplyLayout', { ...options, revision, mode: 'overlay' })).toBe(false);
    expect(await dispatch('coverApplyLayout', { ...options, revision: project().revision, mode: 'overlay', keepSkin: false })).toBe(true);
    expect(useAnimationUi.getState().layer).toBe('hero-1');
    expect(current().layers.find((l) => l.id === 'hero-1')).not.toMatchObject({ skin });
    undo();
    expect(current()).toEqual(preview);
    undo();
    expect(current()).toEqual(initial);
  });

  it('新建模板等待已授权的原版层完成探测；未授权或空白封面直接可用', async () => {
    const set = useResourceStore.getState().replace;
    expect(coverVanilla(resources(true, false))).toBe(false);
    set(resources(true, true));
    expect(await newCover({ name: '空白', blank: true })).toBe(true);
    const pending = newCover({ name: '原版', layout: 'hundred-days' });
    await Promise.resolve();
    expect(current().name).toBe('空白');
    set(resources(false, true));
    expect(await pending).toBe(true);
    expect(current().layers.find((l) => l.id === 'hero')).toMatchObject({ skin: { source: 'default' } });
    set(resources(true, false));
    expect(await newCover({ name: '离线', layout: 'hundred-days' })).toBe(true);
    expect(current().layers.find((l) => l.id === 'hero')).toMatchObject({ skin: { source: 'preset' } });
  });

  it('按工程帧率和封面时刻请求预览；标题样本可缓存，未授权脚本既不命中样本缓存也不送进引擎', async ({ onTestFinished }) => {
    const load = vi.fn(async () => ({ duration: 5 }));
    const renderFrame = vi.fn(async () => new Uint8Array(16 * 16 * 4));
    const create = vi.spyOn(EngineHost, 'create').mockResolvedValue({ load, renderFrame, dispose: vi.fn() } as unknown as EngineHost);
    vi.stubGlobal('ImageData', class {});
    onTestFinished(() => { create.mockRestore(); vi.unstubAllGlobals(); });
    const sample = doc([title], { duration: 5, cover: { t: 3.25 } });
    const paint = (source: AnimationDoc, large: boolean) => new Promise<ImageData | null>((resolve) => {
      requestLayoutPreview({ id: 'duel', width: 16, height: 16, locale: 'en', vanilla: false, stamp: 'test', fps: 24, large, doc: source, keyId: 'style-test' }, resolve);
    });
    await paint(sample, true);
    expect(renderFrame).toHaveBeenCalledWith(78, expect.objectContaining({ subframes: 1 }), undefined);
    const thumbnail = await paint(sample, false);
    expect(await paint(sample, false)).toBe(thumbnail);
    expect(await paint({ ...sample, script: { code: 'const hero = layer("hero");' } }, false)).toBeNull();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('字效打断正在加载的重场景，大图先画；取消的订阅不回调，仍在看的卡片会补画', async ({ onTestFinished }) => {
    let begin!: () => void;
    const started = new Promise<void>((resolve) => { begin = resolve; });
    let stop!: () => void;
    const slow = {
      load: () => new Promise((_, reject) => { stop = () => reject(new Error('disposed')); begin(); }),
      dispose: () => stop(),
    };
    const fast = { load: vi.fn(async () => ({ duration: 1 })), renderFrame: async () => new Uint8Array(16 * 16 * 4), dispose: vi.fn() };
    const create = vi.spyOn(EngineHost, 'create').mockResolvedValueOnce(slow as unknown as EngineHost).mockResolvedValue(fast as unknown as EngineHost);
    vi.stubGlobal('ImageData', class {});
    onTestFinished(() => { create.mockRestore(); vi.unstubAllGlobals(); });
    const req = { id: 'duel', width: 16, height: 16, locale: 'en', vanilla: true, fps: 24, stamp: 'order', large: false } as const;
    const order: string[] = [];
    const finish = new Promise<void>((resolve) => {
      requestLayoutPreview(req, (image) => { order.push(image ? 'card' : 'error'); resolve(); });
    });
    await started;
    const style = { ...req, keyId: 'sample', doc: doc([title]) };
    const unsubscribe = requestLayoutPreview(style, () => order.push('cancelled'));
    requestLayoutPreview(style, () => order.push('sample'));
    unsubscribe();
    requestLayoutPreview({ ...req, large: true }, () => order.push('old'))();
    requestLayoutPreview({ ...req, large: true }, () => order.push('large'));
    await finish;
    expect(order).toEqual(['large', 'sample', 'card']);
    expect(fast.load).toHaveBeenCalledTimes(3);
  });
});
