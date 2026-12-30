import { readFileSync } from 'node:fs';
import { afterEach, expect, it, vi } from 'vitest';
import { VideoAccess, loadVideoPayload } from '../../apps/desktop/src/renderer/engine-host/video-client';
import { reverseVideo } from '../../apps/desktop/src/renderer/features/videos/library';
import { animationManifest, animationTemplateCode, draftManifest, draftTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { LocalRefs } from '../../apps/desktop/src/shared/animation/local-refs';
import { exposeAsParam, unbind } from '../../apps/desktop/src/shared/animation/params';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { AnimationDocSchema, AnimationDocShape, newAnimationDoc, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { subframeTimes } from '../../packages/engine/src/frames';
import { FramePipeline } from '../../packages/engine/src/pipeline';
import { VideoTextures } from '../../packages/engine/src/video';
import { TemplateManifestSchema, VideoValueSchema, sanitizeParams, videoFrameAt, type LoadRequest, type ParamValue } from '../../packages/template-sdk/src';
import { runAnimation, THREE } from './helpers/anim-runtime';

const video = { id: 'a'.repeat(64), loop: false, offset: 0, speed: 1 };
const metadata = { width: 1, height: 2, fps: { num: 4, den: 1 }, frameCount: 4 };
const info = { ...metadata, id: video.id, importedAt: '2026-12-28T00:00:00Z', name: 'clip', duration: 1, hasAlpha: true };
const ref = { id: 'user.screen', version: '1.0.0' };
const image = { type: 'image', name: 'screen', id: 'screen', width: 200, height: 100, props: {}, image: 'minecraft:block/stone', video };
const make = (fields: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('test'), duration: 2, layers: [{ ...image, ...fields }] });
const request = (doc = make(), draft = true): LoadRequest => ({
  manifest: draft ? draftManifest(doc, ref) : animationManifest(doc, ref),
  code: draft ? draftTemplateCode() : animationTemplateCode(doc),
  params: draft ? { animationSource: JSON.stringify(doc) } : {},
  resourceStamp: 'k3', output: { width: 64, height: 36, fps: 60 },
});
const host = () => ({
  resolveResource: vi.fn(async () => ({ kind: 'video' as const, ...metadata })),
  videoFrame: vi.fn(async (_id: string, index: number, _edge: number) => ({ width: 1, height: 2, data: new Uint8Array([index, 10, 20, 128, 33, 44, 55, 70]) })),
});
afterEach(() => { vi.unstubAllGlobals(); });

it('T-K3-7 同一子帧的复制和相邻帧合并请求，取样顺序不影响颜色、行序和直通 alpha', async () => {
  const callbacks = host();
  const textures = new VideoTextures(callbacks, 8192, true);
  const [a, b] = await Promise.all([textures.open(video, false, vi.fn()), textures.open(video, false, vi.fn())]);
  expect(a?.aspect).toBe(0.5);
  expect(callbacks.resolveResource).toHaveBeenCalledTimes(1);
  const at = async (t: number) => {
    textures.begin();
    a!.sample(t);
    b!.sample(t);
    await textures.prepare();
    return Array.from((a!.texture.image as { data: Uint8Array }).data);
  };
  const first = await at(0.25);
  expect(first).toEqual([33, 44, 55, 70, 1, 10, 20, 128]);
  await at(0.26);
  expect(callbacks.videoFrame).toHaveBeenCalledTimes(1);
  expect(callbacks.videoFrame).toHaveBeenCalledWith(video.id, 1, 4096);
  await at(0.91);
  expect(await at(0.25)).toEqual(first);
  callbacks.videoFrame.mockClear();
  for (const t of subframeTimes(0.5, 16, 180, 30, 1)) await at(t);
  expect(callbacks.videoFrame.mock.calls.map(([, n]) => n)).toEqual([2]);
  textures.begin();
  await textures.prepare();
  expect((a!.texture.image as { width: number; height: number }).height).toBe(1);
  expect(await at(0.25)).toEqual(first);
  textures.dispose();
  expect(textures.active).toBe(false);
});

it('T-K3-16 导出预取只保留相邻帧，乱序跳转不会拿到上一帧预取的像素', async () => {
  const callbacks = host();
  const textures = new VideoTextures(callbacks, 64, false);
  const stream = await textures.open(video, false, vi.fn());
  const draw = async (time: number, next?: number) => {
    textures.begin();
    stream!.sample(time);
    await textures.prepare(time, next);
    return (stream!.texture.image as { data: Uint8Array }).data[4];
  };
  expect(await draw(0, 0.25)).toBe(0);
  expect(callbacks.videoFrame.mock.calls.map(([, n]) => n)).toEqual([0, 1]);
  expect(await draw(0.25, 0.5)).toBe(1);
  expect(callbacks.videoFrame.mock.calls.map(([, n]) => n)).toEqual([0, 1, 2]);
  expect(await draw(0.75)).toBe(3);
  expect(callbacks.videoFrame.mock.calls.map(([, n]) => n)).toEqual([0, 1, 2, 3]);
  textures.dispose();
});

it('T-K3-8 缺素材可回退，读帧损坏必须报错且不能沿用上一帧，导出底片连元信息都不取', async () => {
  const callbacks = host();
  const textures = new VideoTextures(callbacks, 1920, false);
  const warn = vi.fn();
  expect(await textures.open(video, true, warn)).toBeNull();
  expect(await textures.open(null, false, warn)).toBeNull();
  expect(callbacks.resolveResource).not.toHaveBeenCalled();
  const stream = await textures.open(video, false, warn);
  callbacks.videoFrame.mockResolvedValueOnce({ width: 1, height: 2, data: new Uint8Array(2) });
  stream!.sample(0.9);
  await expect(textures.prepare()).rejects.toThrow();
  await textures.prepare();
  expect(callbacks.videoFrame).toHaveBeenCalledTimes(2);
  expect(() => stream!.sample(Number.NaN)).toThrow();
  const empty = new VideoTextures({ resolveResource: async () => null }, 1280, false);
  expect(await empty.open(video, false, warn)).toBeNull();
  expect(warn).toHaveBeenCalledTimes(1);
  textures.dispose();
});

it('T-K3-9 播放、倒放、定格与自定义偏移共用帧率映射，不更改视频 ID', async () => {
  const reversed = reverseVideo(video, info);
  expect(reversed).toMatchObject({ id: video.id, speed: -1 });
  expect(reverseVideo(reversed, info)).toEqual(video);
  expect(reverseVideo({ ...video, offset: 0.25 }, info).offset).toEqual(0.25);
  const callbacks = host();
  const textures = new VideoTextures(callbacks, 64, true);
  const stream = await textures.open({ ...reversed, loop: true }, false, vi.fn());
  for (const t of [0, 0.25, 0.5, 0.75, 1, 0.75]) {
    textures.begin();
    stream!.sample(t);
    await textures.prepare();
  }
  expect(callbacks.videoFrame.mock.calls.map(([, n]) => n)).toEqual([3, 2, 1, 0, 3, 0]);
  expect(videoFrameAt(500, { ...info, ...video, offset: 0.51, speed: 0 })).toBe(2);
  textures.dispose();
});

it('T-K3-10 视频屏按图层入点采样，等比放入框内，显式清空和底片导出不误用默认素材', async () => {
  const doc = make({ from: 0.25, to: 1.8 });
  const target = { kind: 'field', layer: 'screen', field: 'video' } as const;
  const bound = exposeAsParam(doc, target, 'Screen', 'screen')!;
  expect(bound.doc.params).toMatchObject([{ type: 'video', default: video }]);
  expect(unbind(bound.doc, target)).toEqual({ ...doc, params: bound.doc.params });
  expect(resolveDoc(bound.doc, { screen: null }).layers[0]).toMatchObject({ video: null });
  expect(resolveDoc(bound.doc, { screen: { ...video, id: '../bad' } }).layers[0]).toMatchObject({ video });
  const sample = vi.fn();
  const read = vi.fn(async (_: ParamValue | undefined) => ({ aspect: 1.5, texture: new THREE.Texture(), sample }));
  const run = await runAnimation(bound.doc, { screen: video }, undefined, { video: read });
  expect(run.textures).toEqual([]);
  for (const time of [0, 0.5, 1.5, 0.5, 1.9]) run.instance.update(time);
  expect(sample.mock.calls.flat()).toEqual([0.25, 1.25, 0.25]);
  expect(run.drawn[0]!.matrix().elements[0]).toBeCloseTo(150);
  const cleared = await runAnimation(bound.doc, { screen: null }, undefined, { video: read });
  expect(cleared.textures).toEqual([image.image]);
  const plate = await runAnimation(make({ referenceOnly: true }), {}, undefined, { video: async (_, opts) => {
    expect(opts?.referenceOnly).toBe(true);
    return null;
  } });
  expect(plate.textures).toEqual([]);
  expect(plate.drawn).toEqual([]);
});

it('T-K3-11 文档重开、草稿和模板中的视频引用受宿主和本地连接双向约束', async () => {
  const doc = make();
  expect(AnimationDocSchema.parse(JSON.parse(serializeAnimation(doc)))).toEqual(doc);
  expect(() => make({ video: { ...video, url: 'unexpected' } })).toThrow();
  const refs = new LocalRefs();
  const hidden = refs.hide(doc, AnimationDocShape);
  expect(JSON.stringify(hidden)).not.toContain(video.id);
  expect(refs.restore(hidden, AnimationDocShape)).toEqual({ value: doc, issues: [] });
  expect(refs.restore(doc, AnimationDocShape).issues).toHaveLength(1);
  const access = new VideoAccess(false);
  const frame = vi.fn(async () => ({ width: 1, height: 2, rgba: new Uint8Array(8) }));
  vi.stubGlobal('window', { allay: { videos: { frame, list: async () => [info], onChanged: () => () => undefined } } });
  expect(await loadVideoPayload(video.id)).toEqual({ kind: 'video', ...metadata });
  for (const draft of [true, false]) {
    access.load(request(doc, draft));
    expect(access.allows(video.id)).toBe(true);
    const forged = request(doc, draft);
    access.load({ ...forged, code: forged.code + '\n// foreign script' });
    expect(access.allows(video.id)).toBe(false);
    access.load(request(make({ referenceOnly: true }), draft));
    expect(access.allows(video.id)).toBe(false);
    await expect(access.frame(video.id, 0, 32)).rejects.toThrow();
  }
  expect(frame).not.toHaveBeenCalled();
  const preview = new VideoAccess(true);
  preview.load(request(doc));
  await expect(preview.frame(video.id, 1, 32)).resolves.toMatchObject({ width: 1, height: 2 });
  preview.update({ animationSource: JSON.stringify({ layers: [{ type: 'text', text: video }] }) });
  expect(preview.allows(video.id)).toBe(false);
  await expect(preview.frame(video.id, 0, 32)).rejects.toThrow();
  expect(frame).toHaveBeenCalledTimes(1);
});

it('T-K3-17 组合平移和复制器的局部延迟独立取样，同步复制件复用一份贴图', async () => {
  const sample = vi.fn();
  const read = vi.fn(async () => ({ aspect: 1.5, texture: new THREE.Texture(), sample }));
  const repeat = { mode: 'linear', count: 3, stagger: 0 };
  const shared = await runAnimation(make({ repeat }), {}, undefined, { video: read });
  expect(shared.drawn).toHaveLength(3);
  expect(read).toHaveBeenCalledTimes(1);
  read.mockClear();
  const doc = AnimationDocSchema.parse({ ...make(), layers: [
    { id: 'offset', type: 'group', name: 'offset', composite: true, props: {}, offset: 0.5, length: 1.5 },
    { ...image, parent: 'offset', from: 0.25, repeat: { ...repeat, stagger: 0.25 } },
  ] });
  const staggered = await runAnimation(doc, {}, undefined, { video: read });
  expect(read).toHaveBeenCalledTimes(3);
  staggered.instance.update(0.25);
  expect(sample).not.toHaveBeenCalled();
  staggered.instance.update(1.25);
  expect(sample.mock.calls.flat()).toEqual([0.5, 0.25, 0]);
});

it('T-K3-18 嵌套媒体框只授权真实子模板的 video 参数，文本里伪造的引用不能取帧', () => {
  const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/archive-evidence/manifest.json', import.meta.url), 'utf8')));
  const other = { ...video, id: 'b'.repeat(64) };
  const doc = AnimationDocSchema.parse({ ...make(), layers: [
    { id: 'nested', type: 'template', name: 'nested', template: { id: manifest.id, version: manifest.version }, props: {},
      paramTypes: { video: 'video', caption: 'text' }, params: { video, caption: 'test' } },
  ] });
  const access = new VideoAccess(false);
  const load = request(doc);
  access.load({ ...load, layerModules: [{ manifest, hidden: [], code: 'export default {}' }] });
  expect(access.allows(video.id)).toBe(true);
  const refs = new LocalRefs();
  expect(JSON.stringify(refs.hide(doc, AnimationDocShape))).not.toContain(video.id);
  access.update({ animationSource: JSON.stringify({ layers: [{ ...doc.layers[0], params: { caption: other, video: null } }] }) });
  expect(access.allows(video.id)).toBe(false);
  expect(access.allows(other.id)).toBe(false);
});

it('T-K3-20 同一个子帧先等像素再合成。解码失败也要清理合成引用、恢复渲染状态，下一帧可继续', async () => {
  const events: string[] = [];
  const scene = new THREE.Scene();
  const renderer = {
    autoClear: true,
    getContext: () => ({ getParameter: () => 4096 }),
    setRenderTarget: vi.fn(),
    clear: vi.fn(),
    setClearColor: vi.fn(),
    render: (target: unknown) => { if (target === scene) events.push('scene'); },
    readRenderTargetPixels: vi.fn(),
  };
  const pipeline = new FramePipeline(renderer as unknown as InstanceType<typeof THREE.WebGLRenderer>, 16, 16, true);
  const draw = (broken: boolean) => pipeline.renderToPixelsAsync({
    scene, camera: new THREE.OrthographicCamera(), times: [0.1, 0.4],
    update: (t) => { events.push('update ' + t); },
    prepare: async (t) => {
      await Promise.resolve();
      events.push('frame ' + t);
      if (broken) throw new Error('cannot decode');
    },
    compose: (t) => { events.push('compose ' + t); },
    afterScene: () => { events.push('release'); },
  }, 'straight', [0, 0, 0]);
  try {
    await expect(draw(true)).rejects.toThrow('cannot decode');
    expect(renderer.autoClear).toBe(true);
    expect(renderer.setRenderTarget).toHaveBeenLastCalledWith(null);
    expect(renderer.readRenderTargetPixels).not.toHaveBeenCalled();
    expect(events.splice(0)).toEqual(['update 0.1', 'frame 0.1', 'release']);
    await draw(false);
    expect(events).toEqual(['update 0.1', 'frame 0.1', 'compose 0.1', 'scene', 'release', 'update 0.4', 'frame 0.4', 'compose 0.4', 'scene', 'release']);
    expect(renderer.readRenderTargetPixels).toHaveBeenCalledTimes(1);
  } finally {
    pipeline.dispose();
  }
});

it('T-K3-21 连续调速和多图层共用一次库扫描，删除和重新导入立即失效', async () => {
  const other = { ...info, id: 'b'.repeat(64) };
  const list = vi.fn(async () => [info, other]);
  let changed: () => void = () => undefined;
  const onChanged = (listener: () => void) => {
    changed = listener;
    return () => undefined;
  };
  vi.stubGlobal('window', { allay: { videos: { list, onChanged } } });
  for (let i = 0; i < 12; i++) expect(await loadVideoPayload(i % 2 === 0 ? info.id : other.id)).toEqual({ kind: 'video', ...metadata });
  expect(list).toHaveBeenCalledTimes(1);
  list.mockResolvedValueOnce([other]);
  changed();
  expect(await loadVideoPayload(info.id)).toBeNull();
  changed();
  expect(await loadVideoPayload(info.id)).toEqual({ kind: 'video', ...metadata });
  expect(list).toHaveBeenCalledTimes(3);
});

it.each(['archive-evidence', 'night-slide'])('T-K3-12 %s 默认保留图片，只有 video 参数可以授权模板取帧', (name) => {
  const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL(`../../packages/templates/${name}/manifest.json`, import.meta.url), 'utf8')));
  const clean = (value: unknown) => sanitizeParams(manifest.params!, { video: value });
  expect(clean(undefined)).toMatchObject({ image: '', video: null });
  expect(clean({ ...video, speed: -1 })).toMatchObject({ video: { ...video, speed: -1 } });
  const access = new VideoAccess(true);
  access.load({ ...request(), manifest, params: { other: video }, code: 'export default {};' });
  expect(access.allows(video.id)).toBe(false);
  access.update(clean(video));
  expect(access.allows(video.id)).toBe(true);
  access.update(clean(VideoValueSchema.parse(null)));
  expect(access.allows(video.id)).toBe(false);
});
