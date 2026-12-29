import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { decodePng, parseBbmodel, parseBdf } from '../../packages/assets/src';
import { UserModelStore } from '../../apps/desktop/src/main/resources/models';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { collectProjectMedia, remapProjectMedia, type ProjectMediaItem } from '../../apps/desktop/src/shared/project-media';
import { ProjectDataSchema } from '../../apps/desktop/src/shared/project';
import { ModelReplacementDecisionSchema, ModelReplacementPreviewSchema, type ModelReplacementDecision } from '../../apps/desktop/src/shared/models';
import { resourceReferences } from '../../apps/desktop/src/renderer/features/project/media-catalog';
import { bitmapFontPoster, modelPoster } from '../../apps/desktop/src/renderer/features/project/media-poster';
import { mediaShots } from '../../apps/desktop/src/renderer/features/project/media-usage';
import { missingBindings } from '../../apps/desktop/src/renderer/features/project/media-comparison';
import { cancelReview, confirmReview, relinkFolder, replaceMedia } from '../../apps/desktop/src/renderer/features/project/media-operations';
import { commitDocument, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { clearHistory, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { referenceModel, robotModel } from './helpers/bbmodel-fixtures';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
let root: string;
let library: UserModelStore;
let id: string;
let candidate: string;
const source = robotModel();
const red = robotModel({ body: [220, 60, 50] });
const project = () => useProjectStore.getState();
const modelRequest = () => ({ id, revision: 2, epoch: 3 });
const preview = async () => {
  const request = modelRequest();
  const plan = ModelReplacementPreviewSchema.parse(await library.previewReplacement(request, candidate));
  if (!('ticket' in plan)) throw new Error('缺失替换票据');
  return { ...request, ticket: plan.ticket };
};
const review = async () => {
  const item: ProjectMediaItem = { kind: 'model', name: 'actor', status: 'ok', id, uses: [{ layerId: 'left', label: 'Left' }, { layerId: 'right', label: 'Right' }] };
  const result = await replaceMedia(item, false, 'left');
  if (result.status !== 'review') throw new Error('无法进入模型对比');
  return result.review;
};
const doc = () => AnimationDocSchema.parse({
  ...newAnimationDoc('Models'), layers: [
    { type: 'model', id: 'left', name: 'Left', model: id, animation: 'walk', speed: 0.75, props: {} },
    { type: 'model', id: 'right', name: 'Right', model: id, animation: 'wave', props: { x: 20 } },
    { type: 'bone', id: 'bone', name: 'Head', parent: 'left', bone: 'head', props: { rotX: 20 } },
    { type: 'item', id: 'prop', name: 'Prop', parent: 'right', item: 'test:prop', attach: 'armL', props: {} },
  ],
});

beforeAll(async () => { await initI18n('zh-CN'); });
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'allay-compare-'));
  library = new UserModelStore(root);
  const result = await library.save('actor', Buffer.from(JSON.stringify(source)));
  if (!('model' in result)) throw new Error('模型写入失败');
  id = result.model.id;
  candidate = join(root, 'red.bbmodel');
  await writeFile(candidate, JSON.stringify(red));
  vi.stubGlobal('window', { allay: { models: {
    previewReplacement: (request: ReturnType<typeof modelRequest>) => library.previewReplacement(request, candidate),
    replace: (decision: ModelReplacementDecision) => library.decideReplacement(ModelReplacementDecisionSchema.parse(decision)),
    read: (key: string) => library.read(key), list: () => library.list(),
  } } });
  project().reset({ template: sourceFromDoc({ id: 'test.original', version: '1.0.0' }, doc()), name: 'Models', handle: null });
  clearHistory();
});
afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  await library.close();
  await rm(root, { recursive: true, force: true });
});

describe('T-MEDIA 共用模型确认与局部重连', () => {
  it('T-MEDIA-14 候选只读，取消不导入文件、不改工程、不写共用库，票据不能重放', async () => {
    const before = project();
    const plan = await review();
    expect(await library.list()).toHaveLength(1);
    expect(plan.model!.preview.originalHash).not.toBe(plan.model!.preview.candidateHash);
    expect(Buffer.from(plan.model!.preview.bytes)).toEqual(await readFile(candidate));
    await cancelReview(plan);
    expect(await confirmReview(plan, new Set([0]), 'library', true)).toEqual({ status: 'stale' });
    expect(project().revision).toBe(before.revision);
    expect(await library.list()).toHaveLength(1);
    expect(Buffer.from((await library.read(id))!).toString()).toBe(JSON.stringify(source));
  });

  it('T-MEDIA-15 确认前修改工程、候选或共用原件，换 ID、替换另一份票据、超时，全都拒绝', async () => {
    const plan = await review();
    expect(commitDocument({ ...doc(), name: '改过了' })).toBeNull();
    expect(await confirmReview(plan, new Set([0]), 'library', true)).toEqual({ status: 'stale' });
    const apply = (args: Awaited<ReturnType<typeof preview>>) => library.decideReplacement({ ...args, scope: 'library', confirmShared: true });
    const stale = { ok: false, error: 'stale' };
    const changed = await preview();
    await writeFile(candidate, JSON.stringify(referenceModel()));
    expect(await apply(changed)).toEqual(stale);
    const moved = await preview();
    expect(await apply({ ...moved, id: 'a'.repeat(64) })).toEqual(stale);
    expect(await apply({ ...await preview(), epoch: 4 })).toEqual(stale);
    const old = await preview();
    const newer = await preview();
    expect(await apply(old)).toEqual(stale);
    vi.spyOn(Date, 'now').mockReturnValueOnce(Date.now() + 301_000);
    expect(await apply(newer)).toEqual(stale);
    const different = await preview();
    await writeFile(join(root, 'models', id, 'model.bbmodel'), JSON.stringify(red));
    expect(await apply(different)).toEqual(stale);
    expect(await library.list()).toHaveLength(1);
  });

  it('T-MEDIA-16 默认仅改指定图层，保留动作、速度、骨骼与挂点，撤销一步恢复', async () => {
    const plan = await review();
    expect(await confirmReview(plan, new Set([0]), 'layer')).toMatchObject({ status: 'ok' });
    const model = (await library.list()).find((m) => m.id !== id);
    expect(model?.hash).toBe(plan.model!.preview.candidateHash);
    const changed = project().template!.animation!.doc;
    expect(changed.layers).toMatchObject([
      { model: model!.id, animation: 'walk', speed: 0.75 }, { model: id, animation: 'wave' }, { bone: 'head', props: { rotX: 20 } }, { attach: 'armL' },
    ]);
    undo();
    expect(project().template!.animation!.doc).toEqual(doc());
    expect(Buffer.from((await library.read(id))!).toString()).toBe(JSON.stringify(source));
  });

  it('T-MEDIA-17 当前工程模式替换所有引用，不覆盖库中原件；共用模式须明确二次确认', async () => {
    const plan = await review();
    expect(await confirmReview(plan, new Set([0]), 'project')).toMatchObject({ status: 'ok' });
    const model = (await library.list()).find((m) => m.id !== id)!;
    expect(project().template!.animation!.doc.layers.slice(0, 2)).toMatchObject([{ model: model.id }, { model: model.id }]);
    expect(Buffer.from((await library.read(id))!).toString()).toBe(JSON.stringify(source));
    undo();
    const shared = await review();
    expect(await confirmReview(shared, new Set([0]), 'library')).toEqual({ status: 'invalid' });
    expect(Buffer.from((await library.read(id))!).toString()).toBe(JSON.stringify(source));
    expect(await confirmReview(shared, new Set([0]), 'library', true)).toMatchObject({ status: 'ok' });
    expect(Buffer.from((await library.read(id))!).toString()).toBe(JSON.stringify(red));
    expect(project().template!.animation!.doc).toEqual(doc());
  });

  it('T-MEDIA-18 缺失动作、骨骼与挂点按作用域列出，可见静帧区分贴图变化', async () => {
    const snapshots = await Promise.all([source, red].map(async (raw) => {
      const model = parseBbmodel(JSON.stringify(raw));
      const textures = await Promise.all(model.images.map((bytes) => decodePng(bytes, async (z) => inflateSync(z))));
      return modelPoster(model.data, textures);
    }));
    const [first, second] = snapshots;
    let changed = 0, silhouette = 0;
    for (let i = 0; i < first!.data.length; i += 4) {
      if (first!.data[i] !== second!.data[i]) changed++;
      if (first!.data[i + 3] !== second!.data[i + 3]) silhouette++;
    }
    expect(silhouette).toBe(0);
    expect(changed).toBeGreaterThan(100);
    const item = (await review()).rows[0]!.item;
    const next = { name: 'other', facts: {}, model: { bones: ['body'], clips: ['wave'], skipped: 0 } };
    expect(missingBindings(doc(), item, 'layer', next, 'right')).toEqual({ bones: ['armL'], clips: [] });
    expect(missingBindings(doc(), item, 'project', next)).toEqual({ bones: ['head', 'armL'], clips: ['walk'] });
  });

  it('T-MEDIA-19 镜头切点按主时钟与父组平移取交集，隐藏层和其他版本不会误报', () => {
    const camera = { type: 'perspective', fov: 32 };
    const shots = { main: '正面', cameras: [{ id: 'b', name: '侧面', camera }], cuts: [{ t: 0, camera: 'main' }, { t: 1, camera: 'b' }, { t: 2, camera: 'main' }] };
    const scene = { type: 'group', props: {}, id: 's', name: 'Scene', composite: true, scene3d: true, offset: 0.5, camera, shots };
    const actor = { type: 'model', props: {}, id: 'actor', name: 'Actor', model: id, parent: 's', from: 0.5, to: 1.7 };
    const animation = AnimationDocSchema.parse({ ...newAnimationDoc('shot'), duration: 3, layers: [scene, actor, { ...actor, id: 'other', hidden: true }], sounds: [{ id: 'beat', sound: 'test:hit', at: 0.9, duration: 0.2 }] });
    const [visible, hidden, otherVersion, sound] = mediaShots(animation, [
      { layerId: 'actor', label: 'A' }, { layerId: 'other', label: 'B' }, { layerId: 'actor', label: 'C', coverVersion: 'v3' }, { soundId: 'beat', label: 'Beat' },
    ]);
    expect(visible).toMatchObject([{ camera: '侧面', at: 1, until: 2 }, { camera: '正面', at: 2, until: 2.2 }]);
    expect(hidden).toEqual([]);
    expect(otherVersion).toEqual([]);
    expect(sound).toMatchObject([{ camera: '正面', at: 0.9 }, { camera: '侧面', at: 1 }]);
  });

  it('T-MEDIA-20 资源依赖覆盖绑定方块、手持物、头饰及绘制的纹理；同名字幕保持原样', () => {
    const tex = 'user-texture:' + 'a'.repeat(64);
    const next = 'user-texture:' + 'b'.repeat(64);
    const held = { id: 'test:helmet', textures: { 'test:cloth': tex } };
    const animation = AnimationDocSchema.parse({ ...newAnimationDoc('assets'),
      params: [{ type: 'block', key: 'tile', label: '地板', default: 'pack:tile' }],
      layers: [
        { id: 'block', type: 'block', name: 'Tile', block: { $param: 'tile' }, props: {} },
        { id: 'p', type: 'player', name: 'Player', items: { mainHand: held }, armor: { head: { item: held } }, props: {} },
        { id: 'caption', type: 'text', name: 'Caption', text: tex, props: {} },
      ],
    });
    const data = ProjectDataSchema.parse({ name: 'scene', template: { id: 'user.demo', version: '1.0.0' }, animation,
      params: {}, resourceHint: [], preview: { background: 'checker' }, output: { width: 640, height: 360, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 } });
    const stock = resourceReferences(data, []);
    expect(stock.map((m) => m.name)).toEqual(expect.arrayContaining(['test:helmet', 'pack:tile']));
    expect(stock.find((m) => m.name === 'pack:tile')!.uses).toEqual([{ layerId: 'block', label: 'Tile' }]);
    expect(collectProjectMedia(data).filter((m) => m.id === tex)).toHaveLength(1);
    const result = remapProjectMedia(data, [{ kind: 'texture', id: tex, nextId: next }]);
    expect(result.animation!.layers[1]).toMatchObject({ items: { mainHand: { textures: { 'test:cloth': next } } }, armor: { head: { item: { textures: { 'test:cloth': next } } } } });
    expect(result.animation!.layers[2]).toMatchObject({ text: tex });
  });

  it('T-MEDIA-21 文件夹搜索只交回候选，取消不改工程，选择一项只改该引用，选中的图变化则整批拒绝', async () => {
    const ids = [1, 2, 3, 4].map((n) => 'file:3f2504e0-4f89-41d3-9a0c-0305e82c330' + n);
    const files: ProjectMediaItem[] = ids.slice(0, 2).map((id, i) => ({
      kind: 'image', status: 'missing', name: 'pic' + i, id, uses: [{ layerId: 'slot-' + i, label: 'Photo ' + i }],
    }));
    const targets = files.map((e) => ({ kind: 'image' as const, id: e.id }));
    const animation = AnimationDocSchema.parse({ ...newAnimationDoc('Pics'), layers: files.map((e, i) => ({
      id: 'slot-' + i, name: e.name, type: 'image', image: e.id, props: {},
    })) });
    project().reset({ template: sourceFromDoc({ id: 'test.gallery', version: '1.0.0' }, animation), name: null, handle: null });
    clearHistory();
    let changed = false;
    vi.stubGlobal('window', { allay: { project: {
      relinkFolder: async () => ({ canceled: false, limited: false, replacements: files.map((e, i) => ({ kind: e.kind, id: e.id, nextId: ids[i + 2] })) }),
      inspectImages: async (keys: string[]) => keys.map((key) => ({ id: key, name: 'x.png', status: 'ok', hash: (changed && key === ids[3] ? 'b' : 'a').repeat(64) })),
    } } });
    const prepare = async () => {
      const r = await relinkFolder(targets, files);
      if (r.status !== 'review') throw new Error('目录结果没有经过对比');
      return r.review;
    };
    const canceled = await prepare();
    await cancelReview(canceled);
    expect(project().template?.animation?.doc).toEqual(animation);
    const plan = await prepare();
    changed = true;
    expect(await confirmReview(plan, new Set([0, 1]), 'project')).toEqual({ status: 'stale' });
    expect(project().template?.animation?.doc).toEqual(animation);
    expect(await confirmReview(plan, new Set([0]), 'project')).toMatchObject({ status: 'ok', count: 1 });
    expect(project().template!.animation!.doc.layers).toMatchObject([{ image: ids[2] }, { image: ids[1] }]);
    undo();
    expect(project().template?.animation?.doc).toEqual(animation);
  });

  it('T-MEDIA-22 原件已离线时不能覆盖共用库，关闭窗口后旧票据失效', async () => {
    const missing = 'e'.repeat(64);
    const request = { ...modelRequest(), id: missing };
    const r = await library.previewReplacement(request, candidate);
    if (!('ticket' in r)) throw new Error('无法预览离线模型');
    expect(r.originalHash).toBeNull();
    expect(await library.decideReplacement({ ...request, ticket: r.ticket, scope: 'library', confirmShared: true })).toEqual({ ok: false, error: 'stale' });
    const closing = await preview();
    await library.close();
    expect(await library.decideReplacement({ ...closing, scope: 'project' })).toEqual({ ok: false, error: 'stale' });
    expect(await library.list()).toHaveLength(1);
  });

  it('T-MEDIA-23 位图字体可以直接核对字形，样本文字缺失时使用真实存在的图标', () => {
    const font = parseBdf('STARTFONT 2.1\nSTARTCHAR a\nENCODING 65\nDWIDTH 4 0\nBBX 3 3 0 0\nBITMAP\n40\nA0\nE0\nENDCHAR\nENDFONT');
    const sample = bitmapFontPoster(font, 'A')!;
    expect(sample.data.filter((v, i) => i % 4 === 3 && v > 0)).toHaveLength(6);
    expect(bitmapFontPoster(font, '图标')).toEqual(sample);
  });
});
