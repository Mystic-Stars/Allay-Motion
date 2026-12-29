import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CoverService, UnknownCoverError } from '../../apps/desktop/src/main/export/cover-service';
import { EngineHost } from '../../apps/desktop/src/renderer/engine-host/EngineHost';
import * as shaders from '../../apps/desktop/src/renderer/engine-host/shaders';
import { sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { coverDrafts, coverPlan, outputSize, saveCoverPlan, sourceForItem, type CoverSource } from '../../apps/desktop/src/renderer/features/cover/output-plan';
import { renderCover, CoverRenderProblem } from '../../apps/desktop/src/renderer/features/cover/render';
import { encodePng } from '../../apps/desktop/src/renderer/features/cover/png';
import { PngInput, PngOutput } from '../../apps/desktop/src/renderer/features/cover/png-protocol';
import { layoutDoc } from '../../apps/desktop/src/shared/animation/cover-layouts';
import { DOC_PARAM, newAnimationDoc, type AnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { CoverBatchSchema, MAX_COVER_BATCH } from '../../apps/desktop/src/shared/cover';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { shaderFixture } from '../fixtures/shader-pack';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/features/cover/png-encoding', () => ({
  encodePngInWorker: async (image: { pixels: Uint8Array; width: number; height: number; opaque: boolean }) => encodePng(image.pixels, image.width, image.height, image),
}));

const output = { width: 128, height: 72, fps: 24 };
const source = (doc: AnimationDoc): CoverSource => ({
  template: sourceFromDoc({ id: 'user.abcdef.animation', version: '0.0.0' }, doc),
  params: { [DOC_PARAM]: JSON.stringify(doc) }, reframe: true, quality: 90, locale: 'en', mode: 'realtime',
});
const tiny = () => ({ ...newAnimationDoc('tiny', '', { blank: true }), cover: { t: 0.25 } });
const input = (doc: AnimationDoc = tiny()) => ({
  drafts: coverDrafts(doc, output, doc.cover!.t), ...output, part: 'all' as const, format: 'png' as const, background: null, fileName: 'Test',
  batch: { versions: ['current', 'v1'], sizes: ['native', 'chosen', 'wide'], layered: false },
});
const paths: string[] = [];
function service(cancel = false) {
  const dir = mkdtempSync(join(tmpdir(), 'cover-batch-'));
  paths.push(dir);
  const pickFolder = vi.fn(async () => cancel ? null : dir);
  const showItem = vi.fn();
  const svc = new CoverService({ defaultFolder: () => dir, testTarget: null, pickFolder, pickPath: async () => null, showItem });
  return { dir, svc, pickFolder, showItem };
}
function engine(warnings: string[] = [], late: string[] = []) {
  const load = vi.fn(async () => ({ duration: 1, warnings }));
  const renderFrame = vi.fn(async () => new Uint8Array(output.width * output.height * 4));
  const dispose = vi.fn();
  const create = vi.spyOn(EngineHost, 'create').mockResolvedValue({ load, renderFrame, warnings: async () => late, dispose } as unknown as EngineHost);
  return { create, load, renderFrame, dispose };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const path of paths.splice(0)) rmSync(path, { recursive: true, force: true });
});

describe('T-COVER-26 分层、跨版本批次、落盘授权和取消', () => {
  it('两个版本保留不同取帧、帧率和标题，去重相同尺寸，透明层强制 PNG，超长名称不截断规格和扩展名', () => {
    const doc = layoutDoc('duel', 'Wide', output, () => 'A');
    const other = layoutDoc('team', 'Tall', { width: 1080, height: 1920 }, () => 'B');
    other.cover!.t = 0.875;
    doc.cover!.versions = [{ id: 'v1', name: 'B:portrait', doc: other, width: 1080, height: 1920, fps: 60 }];
    const settings = input(doc);
    const { items, unavailable } = coverPlan({
      ...settings, fileName: '标题'.repeat(60), format: 'jpg', background: '#FF0000', batch: { ...settings.batch, layered: true },
    });
    expect(unavailable).toEqual([]);
    expect(items).toHaveLength((2 + 3) * 4);
    expect(items.filter((i) => i.draft.id === 'current')).toHaveLength(8);
    expect(items.filter((i) => i.part === 'players' || i.part === 'foreground').every((i) => i.format === 'png' && i.background === null)).toBe(true);
    expect(items.filter((i) => i.part === 'all' || i.part === 'background').every((i) => i.format === 'jpg' && i.background === '#FF0000')).toBe(true);
    expect(CoverBatchSchema.safeParse(items.map(({ format, suggestedName }) => ({ format, suggestedName }))).success).toBe(true);
    expect(new Set(items.map((i) => i.suggestedName)).size).toBe(items.length);
    const actor = items.find((i) => i.part === 'players' && i.draft.id === 'v1')!;
    expect(actor.suggestedName).toMatch(/1080x1920_players$/);
    expect(actor.draft.output.fps).toBe(60);
    expect(actor.draft.time).toBe(0.875);
    const target = sourceForItem(actor, source(doc));
    expect(target.template.animation?.doc.name).toBe('Tall');
    expect(target.params[DOC_PARAM]).toContain('"name":"Tall"');
    expect(target.params[DOC_PARAM]).not.toContain('"versions"');
    expect(target.template.animation?.doc.layers.find((l) => l.id === 'background')?.hidden).toBe(true);
    expect(other.layers.find((l) => l.id === 'background')?.hidden).toBeFalsy();
    expect(outputSize({ width: 8192, height: 8 })).toEqual({ width: 3840, height: 64 });
  });

  it('IPC 拒绝目录、设备名、未知扩展名、过大批次和无效编码缓冲', () => {
    const begin = IPC_ARGS['cover:beginBatch'];
    for (const suggestedName of ['../a', '..', 'D:\\imgs', 'x/', 'A:stream', '.hidden', 'NUL', 'com1.foo', 'LPT¹', 'a.', '标题'.repeat(60)]) {
      expect(begin.safeParse([[{ suggestedName, format: 'png' }]]).success, suggestedName).toBe(false);
    }
    const entry = { suggestedName: 'test', format: 'png' };
    expect(begin.safeParse([[]]).success).toBe(false);
    expect(begin.safeParse([[{ ...entry, path: 'target' }]]).success).toBe(false);
    expect(begin.safeParse([[{ ...entry, format: 'gif' }]]).success).toBe(false);
    expect(begin.safeParse([Array(MAX_COVER_BATCH + 1).fill(entry)]).success).toBe(false);
    expect(begin.safeParse([[entry]]).success).toBe(true);
    expect(PngInput.safeParse({ width: 100, height: 100, opaque: true, pixels: new Uint8Array(3) }).success).toBe(false);
    expect(PngOutput.safeParse(new Uint8Array(12)).success).toBe(false);
  });

  it('只选一次目录、严格按清单和格式保存、重名不覆盖、结束后授权失效', async () => {
    const { dir, svc, pickFolder, showItem } = service();
    const request = { suggestedName: 'A', format: 'png' as const };
    const other = { suggestedName: 'B', format: 'png' as const };
    const bytes = await encodePng(new Uint8Array([120, 60, 30, 90]), 1, 1);
    writeFileSync(join(dir, 'A.png'), 'old');
    const batch = await svc.beginBatch([request, other]);
    if (!('id' in batch)) throw new Error('expected a batch grant');
    const { id } = batch;
    await expect(svc.writeBatch(id, { ...other, bytes })).rejects.toThrow(UnknownCoverError);
    await expect(svc.writeBatch(id, { ...request, bytes: new Uint8Array(2) })).rejects.toThrow(UnknownCoverError);
    const first = svc.writeBatch(id, { ...request, bytes });
    await expect(svc.writeBatch(id, { ...request, bytes })).rejects.toThrow(UnknownCoverError);
    expect(await first).toMatchObject({ fileName: 'A (2).png' });
    const saved = await svc.writeBatch(id, { ...other, bytes });
    if (!('id' in saved)) throw new Error('expected saved image');
    expect(pickFolder).toHaveBeenCalledTimes(1);
    await expect(svc.writeBatch(id, { ...other, bytes })).rejects.toThrow(UnknownCoverError);
    expect(svc.finishBatch(id)).toBe(true);
    expect(svc.finishBatch(id)).toBe(false);
    await expect(svc.writeBatch(id, { ...request, bytes })).rejects.toThrow(UnknownCoverError);
    expect(readFileSync(join(dir, 'A.png'), 'utf8')).toBe('old');
    expect(readdirSync(dir).sort()).toEqual(['A (2).png', 'A.png', 'B.png']);
    expect(() => svc.reveal(id)).toThrow(UnknownCoverError);
    svc.reveal(saved.id);
    expect(showItem).toHaveBeenCalledWith(join(dir, 'B.png'));
    expect(await service(true).svc.beginBatch([request])).toEqual({ canceled: true });
  });

  it('取消保留已落盘图片，未画下一张，不留下授权。工程变化后不写过时帧', async () => {
    const { items } = coverPlan(input());
    const { create } = engine();
    const { svc, dir } = service();
    const finish = vi.spyOn(svc, 'finishBatch');
    vi.stubGlobal('window', { allay: { cover: {
      beginBatch: svc.beginBatch.bind(svc),
      writeBatch: svc.writeBatch.bind(svc),
      finishBatch: async (id: string) => { if (!svc.finishBatch(id)) throw new UnknownCoverError(); },
    } } });
    const abort = new AbortController();
    await expect(saveCoverPlan(items, source(tiny()), true, abort.signal, vi.fn(), () => abort.abort(), () => true)).rejects.toMatchObject({ name: 'AbortError' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(finish).toHaveBeenCalledTimes(1);
    expect(readdirSync(dir)).toHaveLength(1);
    let fresh = true;
    await expect(saveCoverPlan(items, source(tiny()), true, new AbortController().signal, () => { fresh = false; }, vi.fn(), () => fresh)).rejects.toThrow(CoverRenderProblem);
    expect(finish).toHaveBeenCalledTimes(2);
    expect(readdirSync(dir)).toHaveLength(1);
  });
});

describe('T-COVER-27 实时光影与错误隔离', () => {
  const req = () => {
    const { template, params } = source(tiny());
    return { ...output, source: template, params, background: null, t: 0.25, locale: 'en', shader: shaderFixture().settings };
  };
  it('用视频导出同一模式，重新核实包，保留时间、选项、灯光，按工程帧率取帧', async () => {
    const fixture = shaderFixture();
    const loadShader = vi.spyOn(shaders, 'loadShader').mockResolvedValue(fixture);
    const { create, load, renderFrame, dispose } = engine();
    await renderCover(req());
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ mode: 'export' }));
    expect(loadShader).toHaveBeenCalledWith(fixture.settings, true);
    expect(load).toHaveBeenCalledWith(expect.objectContaining({ shader: fixture, output }));
    expect(renderFrame).toHaveBeenCalledWith(6, { subframes: 1, shutterAngle: 0 }, undefined);
    expect(dispose).toHaveBeenCalledTimes(1);
  });

  it('路径追踪与启用的包互斥，缺包拒绝降级；离屏渲染也阻止超预算、模型缺失', async () => {
    const { create } = engine(['model abc is not available']);
    const shader = vi.spyOn(shaders, 'loadShader').mockResolvedValue({ settings: shaderFixture().settings, data: null });
    await expect(renderCover({ ...req(), traced: { samples: 64, onProgress: vi.fn() } })).rejects.toMatchObject({ reason: 'shader' });
    expect(shader).not.toHaveBeenCalled();
    await expect(renderCover(req())).rejects.toMatchObject({ shaderIssue: { code: 'missing' } });
    expect(create).not.toHaveBeenCalled();
    shader.mockResolvedValue(shaderFixture());
    await expect(renderCover(req())).rejects.toThrow(CoverRenderProblem);
    create.mockRestore();
    engine([], ['structure user:' + 'a'.repeat(32) + ' exceeds triangles limit 200 on layer town']);
    await expect(renderCover(req())).rejects.toThrow(CoverRenderProblem);
  });
});
