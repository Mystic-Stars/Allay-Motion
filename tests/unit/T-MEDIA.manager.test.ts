import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema, type ParamDef } from '../../packages/template-sdk/src';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { ProjectDataSchema, type ProjectData } from '../../apps/desktop/src/shared/project';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { applyOpened, projectData } from '../../apps/desktop/src/renderer/features/project/actions';
import { activeMediaData, inspectProjectMedia } from '../../apps/desktop/src/renderer/features/project/media';
import { acceptCurrentMedia, applyMediaChanges, folderTarget } from '../../apps/desktop/src/renderer/features/project/media-operations';
import { commitDocument, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';

vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn() }));
const readTemplate = vi.hoisted(() => vi.fn());
vi.mock('../../apps/desktop/src/renderer/templates/catalog', async (original) => ({ ...(await original<object>()), readTemplate }));
const template = { id: 'test.house', version: '1.0.0' };
const id = 'user:' + 'a'.repeat(32);
const source = (): TemplateSource => {
  const manifest = TemplateManifestSchema.parse({
    formatVersion: 1, ...template, name: 'House', category: 'overlay', params: [
      { type: 'structure', key: 'build', label: 'House', default: 'minecraft:village/tree' },
      { type: 'text', key: 'label', label: 'Caption', default: 'Default' },
    ],
  });
  return { ref: template, manifest, params: manifest.params as ParamDef[], hidden: [], code: 'export default {}', assets: template };
};
const data = (patch: Partial<ProjectData> = {}): ProjectData => ProjectDataSchema.parse({
  template, name: 'House', params: { build: id }, output: { width: 512, height: 288, fps: 30 }, resourceHint: [],
  export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 }, preview: { background: 'checker' }, ...patch,
});
const opened = (project: ProjectData) => ({
  ok: true as const, handle: '00000000-0000-4000-8000-000000000001', name: 'House', data: project, missingFiles: [], missingSkins: [], missingVideos: [],
});
const store = useProjectStore.getState;
const originalHash = 'a'.repeat(64);
const currentHash = 'b'.repeat(64);
const oldModel = 'e'.repeat(64);
const newModel = 'f'.repeat(64);

beforeAll(async () => { await initI18n('en'); });
beforeEach(() => {
  vi.stubGlobal('window', { allay: {
    templates: { list: async () => [{ ...template, baseMissing: false }], readAsset: async () => new Uint8Array([1]) },
    structures: { list: async () => ({ user: [], vanilla: { ids: [] } }) },
    settings: { set: vi.fn(async () => undefined) },
    models: { list: async () => [
      { id: oldModel, name: 'changed', hash: currentHash }, { id: newModel, name: 'original', hash: originalHash },
    ], read: async () => new Uint8Array([1]) },
  } });
  readTemplate.mockImplementation(async () => source());
  useProjectStore.setState({ shader: undefined });
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('T-MEDIA 素材管理器与工程状态', () => {
  it('T-MEDIA-8 结构缺失时临时显示默认值；只改字幕后存盘保留原编号，重链可撤销', async () => {
    expect(await applyOpened(opened(data()))).toBe(true);
    expect(store().params.build).toBe('minecraft:village/tree');
    store().setParams({ label: 'Updated' });
    expect(projectData()!.params).toEqual({ build: id, label: 'Updated' });
    expect(activeMediaData()!.params.build).toBe(id);
    const [entry] = await inspectProjectMedia();
    expect(entry).toMatchObject({ kind: 'structure', id, status: 'missing', uses: [{ label: 'House', key: 'build' }] });
    expect(folderTarget(entry!)).toMatchObject({ kind: 'structure', id });
    const before = store();
    const nextId = 'user:' + 'b'.repeat(32);
    expect(applyMediaChanges(before, [{ kind: 'structure', id, nextId }])).toBe('ok');
    expect(store().params.build).toBe(nextId);
    expect(projectData()!.params.build).toBe(nextId);
    undo();
    expect(store().params.build).toBe('minecraft:village/tree');
    expect(projectData()!.params).toEqual({ build: id, label: 'Updated' });
    redo();
    expect(projectData()!.params.build).toBe(nextId);
    expect(applyMediaChanges(before, [{ kind: 'structure', id: nextId, nextId: id }])).toBe('stale');
    expect(projectData()!.params.build).toBe(nextId);
  });

  it('T-MEDIA-9 模型被替换会预警，能核对库里另一份原件；明确采用新版或改回原件均不丢动作', async () => {
    const animation = AnimationDocSchema.parse({ ...newAnimationDoc('actor'), layers: [
      { type: 'model', id: 'm', name: 'M', model: oldModel, animation: 'walk', props: {} },
    ] });
    const project = data({ animation, params: {}, mediaHints: [{ kind: 'model', id: oldModel, hash: originalHash, name: 'Actor' }] });
    expect(await applyOpened(opened(project))).toBe(true);
    const [model] = await inspectProjectMedia();
    expect(model).toMatchObject({ kind: 'model', status: 'changed', matchedId: newModel, currentHash, hash: originalHash, id: oldModel });
    expect(folderTarget(model!)).toMatchObject({ kind: 'model', id: oldModel, hash: originalHash });
    expect(await acceptCurrentMedia(model!)).toMatchObject({ status: 'ok' });
    expect((await inspectProjectMedia())[0]!.status).toBe('ok');
    undo();
    expect((await inspectProjectMedia())[0]!.status).toBe('changed');
    expect(applyMediaChanges(store(), [{ kind: 'model', id: oldModel, nextId: newModel }])).toBe('ok');
    expect(projectData()!.animation!.layers[0]).toMatchObject({ model: newModel, animation: 'walk' });
    expect((await inspectProjectMedia())[0]!.status).toBe('ok');
  });

  it('T-MEDIA-10 从模板重编、存盘重开、再编辑，保留图片读取来源，不恢复写回模板权限', async () => {
    const animation = AnimationDocSchema.parse({ ...newAnimationDoc('logo'), layers: [
      { type: 'image', id: 'logo', name: 'Logo', image: 'asset:image-logo.png', props: {} },
    ] });
    const origin = { id: 'user.demo.source', version: '1.0.0' };
    const current = sourceFromDoc(template, animation, undefined, undefined, origin);
    expect(current.assets).toEqual(origin);
    store().reset({ template: current, name: 'Logo', handle: null });
    const saved = projectData()!;
    expect(saved.assetSource).toEqual(origin);
    expect(await applyOpened(opened(saved))).toBe(true);
    expect(store().template!.animation!.origin).toBeUndefined();
    expect(commitDocument({ ...animation, name: 'Edited' })).toBeNull();
    expect(projectData()!.assetSource).toEqual(origin);
    expect((await inspectProjectMedia())[0]).toMatchObject({ kind: 'asset', name: 'image-logo.png', status: 'ok' });
    expect(store().template!.animation!.origin).toBeUndefined();
  });
});
