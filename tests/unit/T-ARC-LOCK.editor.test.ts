// 普通工程的版本提醒和显式采用。脚本、素材库和资源栈都维持原权限，单测不启动预览引擎。
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { applyOpened, projectData } from '../../apps/desktop/src/renderer/features/project/actions';
import { adoptProjectLock, checkProjectLock, lockAtOpen } from '../../apps/desktop/src/renderer/features/project/dependencyLocks';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, historyList, hotSwapTemplate, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';
import { ProjectDataSchema, type OpenedProject } from '../../apps/desktop/src/shared/project';
import type { ArchiveResult } from '../../apps/desktop/src/shared/project-archive';
import type { ProjectLock } from '../../apps/desktop/src/shared/project-lock';

const ask = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', () => ({ askChoice: ask }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify }));
const read = vi.hoisted(() => vi.fn<() => Promise<TemplateSource>>());
vi.mock('../../apps/desktop/src/renderer/templates/catalog', async (original) => ({ ...await original<object>(), readTemplate: read }));

const ref = { id: 'user.test.example', version: '1.0.0' };
const newer = { ...ref, version: '2.0.0' };
const retained: ProjectLock = { formatVersion: 1, templates: [{ ...ref, hash: '1'.repeat(64) }], stack: [] };
const local: ProjectLock = { ...retained, templates: [{ ...newer, hash: '2'.repeat(64) }] };
const actual = vi.fn<() => Promise<ArchiveResult>>();
const source = (): TemplateSource => {
  const manifest = TemplateManifestSchema.parse({ formatVersion: 1, ...newer, name: 'Demo', category: 'overlay', params: [
    { key: 'size', type: 'number', label: 'Size', min: 0, max: 10, default: 1 },
    { key: 'text', type: 'text', label: 'Caption', default: 'Default' },
  ] });
  return { ref: newer, code: '', manifest, params: manifest.params!, hidden: [], assets: null };
};
function opened(lock?: ProjectLock): OpenedProject {
  const data = ProjectDataSchema.parse({
    name: 'Example', template: ref, params: { size: 99, removed: 'keep', text: 'Before' }, resourceHint: [],
    output: { width: 640, height: 360, fps: 30 }, export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180 },
    preview: { background: 'checker' }, dependencyLock: lock,
  });
  return { ok: true, name: 'Example', handle: '00000000-0000-4000-8000-000000000001', data, missingFiles: [], missingSkins: [], missingVideos: [] };
}
beforeAll(async () => {
  await initI18n('zh-CN');
  vi.stubGlobal('window', { allay: {
    project: { archive: actual },
    templates: { list: async () => [{ ...newer, contentHash: '2'.repeat(16), baseMissing: false }] },
    settings: { set: vi.fn(async () => ({})) },
  } });
});
beforeEach(() => {
  read.mockResolvedValue(source());
  ask.mockResolvedValue('adopt');
  actual.mockResolvedValue({ status: 'dependencies', current: local });
  useUiStore.setState({ dialog: 'projectMedia' });
  notify.mockClear();
});
afterEach(() => {
  useProjectStore.getState().reset({ template: source(), name: null, handle: null });
  clearHistory();
  vi.clearAllMocks();
});

describe('T-ARC-LOCK 防止模板更新覆盖原工程引用', () => {
  it('T-ARC-LOCK-11 临时新版上换预设或热重载后，旧版本、被钳制的参数和已修改的文字仍可保存', async () => {
    await applyOpened(opened(retained));
    useProjectStore.getState().setTemplate(source(), { size: 10, text: 'Preset' });
    expect(projectData()).toMatchObject({ template: ref, params: { size: 99, removed: 'keep', text: 'Preset' } });
    const updated = source();
    hotSwapTemplate(updated, { size: 8, text: 'Preset' }, (_template, values) => ({ ...values, size: 8 }));
    expect(projectData()).toMatchObject({ template: ref, params: { size: 99, removed: 'keep', text: 'Preset' } });
    undo();
    expect(projectData()).toMatchObject({ template: ref, params: { size: 99, removed: 'keep', text: 'Before' } });
  });
  it('T-ARC-LOCK-7 临时预览最高版本，保留旧版参数和版本号；显式采用后可撤销重做，普通保存不增加历史', async () => {
    expect(await applyOpened(opened(retained))).toBe(true);
    const original = useProjectStore.getState();
    expect(original.params).toMatchObject({ size: 10, text: 'Before' });
    expect(original.template?.ref).toEqual(newer);
    expect(projectData()).toMatchObject({ template: ref, params: { size: 99, removed: 'keep' }, dependencyLock: retained });
    expect(notify).toHaveBeenCalled();
    original.setParams({ text: 'Revised' });
    const edited = useProjectStore.getState();
    const data = projectData()!;
    expect(data.params).toEqual({ size: 99, text: 'Revised', removed: 'keep' });
    const report = await checkProjectLock(data, newer, false);
    expect(report?.templates[0]).toMatchObject({ state: 'changed', before: ref, after: newer });
    expect(await adoptProjectLock(edited, data, local)).toBe('done');
    expect(projectData()).toMatchObject({ template: newer, dependencyLock: local, params: { text: 'Revised', size: 10 } });
    expect(projectData()?.params).not.toHaveProperty('removed');
    const accepted = useProjectStore.getState();
    const history = historyList();
    accepted.markSaved('Example', original.handle!, [], structuredClone(local));
    expect(historyList()).toEqual(history);
    undo();
    expect(projectData()).toMatchObject({ template: ref, params: { text: 'Revised', size: 99, removed: 'keep' }, dependencyLock: retained });
    redo();
    expect(projectData()).toMatchObject({ template: newer, dependencyLock: local });
  });

  it('T-ARC-LOCK-8 旧工程未写锁也不能把缺失版本悄悄更新。无签名的包名只保留安全名称', async () => {
    await applyOpened(opened());
    expect(projectData()).toMatchObject({ template: ref, dependencyLock: { templates: [{ ...ref, hash: null }] } });
    const hint = lockAtOpen({ ...opened().data, resourceHint: ['vanilla', 'pack:Original', 'pack:C:/unsafe'] }, newer, []);
    expect(hint?.stack?.map((r) => r.name)).toEqual(['vanilla', 'Original']);
    const start = useProjectStore.getState();
    ask.mockResolvedValueOnce(null);
    expect(await adoptProjectLock(start, projectData()!, local)).toBe('cancel');
    expect(useProjectStore.getState().revision).toBe(start.revision);
  });

  it('T-ARC-LOCK-9 确认期间被编辑、实际磁盘又发生变化或本机仍有缺失，都不得改写锁', async () => {
    await applyOpened(opened(retained));
    const before = useProjectStore.getState();
    ask.mockImplementationOnce(async () => { before.setParams({ text: 'Concurrent edit' }); return 'adopt'; });
    expect(await adoptProjectLock(before, projectData()!, local)).toBe('stale');
    const edited = useProjectStore.getState();
    actual.mockResolvedValueOnce({ status: 'dependencies', current: { ...local, stack: [{ kind: 'pack', version: '1', name: 'other', hash: 'e'.repeat(64) }] } });
    expect(await adoptProjectLock(edited, projectData()!, local)).toBe('stale');
    expect(await adoptProjectLock(edited, projectData()!, { ...local, stack: null })).toBe('stale');
    expect(useProjectStore.getState().revision).toBe(edited.revision);
    expect(projectData()).toMatchObject({ template: ref, params: { text: 'Concurrent edit' }, dependencyLock: retained });
  });
});
