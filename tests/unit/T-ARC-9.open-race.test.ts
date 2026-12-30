// 从确认放弃到文件、模板和依赖都读完，用户仍可编辑。用可控制的回执覆盖这段时间。
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { OpenedProject } from '../../apps/desktop/src/shared/project';
import { CodeSync, pendingCode } from '../../apps/desktop/src/renderer/features/animation/codeText';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { newProject, openAssociatedProject, openProject, openProjectVersion, openRecent, projectData } from '../../apps/desktop/src/renderer/features/project/actions';
import { loadInitialTemplate, removeTemplate } from '../../apps/desktop/src/renderer/features/templates/actions';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, isDirty, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';

const ask = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
const read = vi.hoisted(() => vi.fn<() => Promise<TemplateSource>>());
const notify = vi.hoisted(() => vi.fn());
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', () => ({ askChoice: ask }));
vi.mock('../../apps/desktop/src/renderer/templates/catalog', async (original) => ({ ...await original<object>(), readTemplate: read }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify }));

const project = useProjectStore.getState;
const handle = crypto.randomUUID();
const ref = { id: 'user.test.current', version: '2.0.0' };
const manifest = TemplateManifestSchema.parse({ ...ref, formatVersion: 1, name: 'Template', category: 'overlay',
  params: [{ key: 'title', type: 'text', label: 'Title', default: 'Original' }] });
const source: TemplateSource = { ref, manifest, code: '', params: manifest.params!, assets: null, hidden: [] };
const open = vi.fn<() => Promise<OpenedProject>>();
const remove = vi.fn<() => Promise<boolean>>();
const result = (): OpenedProject => ({
  ok: true, handle: crypto.randomUUID(), name: 'Next', data: { ...projectData()!, name: 'Next' },
  missingFiles: [], missingSkins: [], missingVideos: [],
});
const edit = () => project().setOutput({ width: 640, height: 360, fps: 30 });
const start = (template = sourceFromDoc(draftRef(), newAnimationDoc('Current'))) => {
  project().reset({ template, handle, name: 'Current' });
  clearHistory();
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { resolve, promise };
}

beforeAll(() => initI18n('en'));
beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal('window', { allay: {
    project: { open, openRequested: open, openRecent: open, openVersion: open },
    templates: { list: async () => [{ ...ref, baseMissing: false }], remove },
    settings: { set: vi.fn(async () => ({})) },
  } });
  vi.stubGlobal('requestAnimationFrame', vi.fn());
  read.mockResolvedValue(source);
  remove.mockResolvedValue(true);
  start();
});
afterEach(() => {
  pendingCode()?.flush();
  vi.unstubAllGlobals();
});

describe('T-ARC-9 只替换用户确认时的工程', () => {
  it.each([
    ['文件', openProject], ['双击关联', () => openAssociatedProject('token')], ['最近工程', () => openRecent('recent')],
  ] as const)('%s读取期间的新编辑不会被覆盖，保留撤销', async (_name, run) => {
    const next = result();
    const before = project();
    open.mockImplementationOnce(async () => { edit(); return next; });
    expect(await run()).toBe(false);
    expect(project()).toMatchObject({ epoch: before.epoch, handle, name: 'Current', output: { width: 640 } });
    expect(isDirty(project())).toBe(true);
    expect(notify).toHaveBeenCalledWith('error', expect.stringContaining('project changed'));
    undo();
    expect(project().output).toEqual(before.output);
  });

  it('新建的默认模板和打开文件交叠时，以最后一次打开为准', async () => {
    const waiting = deferred<void>();
    const file = deferred<OpenedProject>();
    const fetching = deferred<void>();
    const initial = deferred<TemplateSource>();
    const next = result();
    read.mockImplementationOnce(() => { fetching.resolve(); return initial.promise; });
    open.mockImplementationOnce(() => { waiting.resolve(); return file.promise; });
    const earlier = newProject();
    await fetching.promise;
    const later = openProject();
    await waiting.promise;
    initial.resolve(source);
    await earlier;
    file.resolve(next);
    expect(await later).toBe(true);
    expect(project()).toMatchObject({ name: 'Next', handle: next.handle });
    expect(notify).not.toHaveBeenCalledWith('error', expect.anything());
  });

  it('同时打开两份最近工程，即使第一次更快也只替换一次', async () => {
    const started = deferred<void>();
    const first = deferred<OpenedProject>();
    const second = deferred<OpenedProject>();
    const before = project().epoch;
    const next = result();
    open.mockImplementationOnce(() => { started.resolve(); return first.promise; });
    open.mockImplementationOnce(() => second.promise);
    const earlier = openRecent('old');
    await started.promise;
    const later = openRecent('new');
    first.resolve({ ...result(), name: 'Earlier' });
    const earlyResult = await earlier;
    second.resolve(next);
    expect(await later).toBe(true);
    expect(earlyResult).toBe(false);
    expect(project()).toMatchObject({ epoch: before + 1, handle: next.handle, name: 'Next' });
  });

  it('确认放弃时只放弃当时的修改，后续读模板期间的输入仍在', async () => {
    start(source);
    const next = result();
    project().setParams({ title: 'Before' });
    ask.mockResolvedValueOnce('discard');
    open.mockResolvedValueOnce(next);
    read.mockImplementationOnce(async () => { project().setParams({ title: 'After' }); return source; });
    expect(await openRecent('recent')).toBe(false);
    expect(ask).toHaveBeenCalledOnce();
    expect(project().params.title).toBe('After');
    undo();
    expect(project().params.title).toBe('Before');
  });

  it('仅读取旧工程时允许回退模板版本，恢复精确历史仍拒绝错版', async () => {
    start(source);
    const next = result();
    next.data.template = { ...ref, version: '1.0.0' };
    open.mockResolvedValue(next);
    expect(await openProjectVersion(handle, 'version')).toBe(false);
    expect(project().handle).toBe(handle);
    expect(await openProject()).toBe(true);
    expect(project().template?.ref).toEqual(ref);
    expect(projectData()?.template.version).toBe('1.0.0');
  });

  it('未解析的停靠代码仍在输入时不能切换工程', async () => {
    const next = result();
    const editor = new CodeSync(project().template!.animation!.text, vi.fn(), { valid: () => false, commit: vi.fn() });
    open.mockImplementationOnce(async () => { editor.typed('{'); return next; });
    expect(await openProject()).toBe(false);
    expect(pendingCode()).toBe(editor);
    expect(editor.current).toBe('{');
    expect(project().handle).toBe(handle);
  });

  it('重开同一模板的副本后，迟到的读盘结果不能清除它', async () => {
    const next = result();
    open.mockImplementationOnce(async () => {
      project().reset({ template: project().template!, handle, name: 'Copy' });
      return next;
    });
    expect(await openRecent('recent')).toBe(false);
    expect(project().name).toBe('Copy');
  });

  it.each([newProject, () => loadInitialTemplate('en')])('新建或初始化等待模板期间编辑了原稿', async (load) => {
    read.mockImplementationOnce(async () => { edit(); return source; });
    await load();
    expect(read).toHaveBeenCalledOnce();
    expect(project()).toMatchObject({ handle, name: 'Current', output: { width: 640 } });
  });

  it('删除没有改动的模板无需确认，仍可回到默认工程', async () => {
    start(source);
    const other = { ...ref, id: 'user.test.other' };
    read.mockResolvedValueOnce({ ...source, ref: other });
    expect(await removeTemplate(ref.id, ref.version, 'en')).toBe(true);
    expect(ask).not.toHaveBeenCalled();
    expect(project().template?.ref).toEqual(other);
    expect(project().handle).toBeNull();
  });

  it('删除当前模板前可以取消，模板和修改都保留', async () => {
    start(source);
    project().setParams({ title: 'Draft' });
    ask.mockResolvedValueOnce(null);
    expect(await removeTemplate(ref.id, ref.version, 'en')).toBe(false);
    expect(remove).not.toHaveBeenCalled();
    expect(project().params.title).toBe('Draft');
  });

  it('删除请求已发出后又有编辑，不能因为删除成功而清空工程', async () => {
    start(source);
    remove.mockImplementationOnce(async () => { project().setParams({ title: 'New' }); return true; });
    expect(await removeTemplate(ref.id, ref.version, 'en')).toBe(true);
    expect(project().params.title).toBe('New');
    expect(read).not.toHaveBeenCalled();
  });
});
