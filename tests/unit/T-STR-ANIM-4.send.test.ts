// 只替换读写和视口，故意让保存回执、模板读取晚于下一次编辑。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TemplateManifestSchema } from '../../packages/template-sdk/src';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { startEditorDrafts } from '../../apps/desktop/src/renderer/features/drafts/controller';
import {
  REVEAL_TEMPLATE_ID, captureStructureDraft, clearHistory, closeStructureEditor, editCells, exportStructure, hasUnsavedStructure, newStructure,
  openStructureEditor, sendToAnimation, setStructureName, useStructureEditor,
} from '../../apps/desktop/src/renderer/features/structure-editor/store';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTemplateStore } from '../../apps/desktop/src/renderer/stores/templateStore';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';

const mocks = vi.hoisted(() => ({
  read: vi.fn<() => Promise<TemplateSource>>(),
  confirm: vi.fn<() => Promise<boolean>>(),
  bake: vi.fn(async (states: readonly string[]) => ({ baked: states.map(() => null), warnings: [] })),
  retry: vi.fn(), notify: vi.fn(),
}));
vi.mock('../../apps/desktop/src/renderer/engine-host/structure-client', () => ({
  bakeStatesForEditor: mocks.bake, forgetStructure: vi.fn(), readBlockstateJson: async () => null, loadStructureForEngine: async () => null,
}));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: mocks.retry } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: mocks.notify }));
vi.mock('../../apps/desktop/src/renderer/features/project/actions', async (original) => ({ ...await original<object>(), confirmDiscard: mocks.confirm }));
vi.mock('../../apps/desktop/src/renderer/templates/catalog', async (original) => ({ ...await original<object>(), readTemplate: mocks.read }));

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/structure-reveal/manifest.json'), 'utf8')));
const ref = { id: REVEAL_TEMPLATE_ID, version: manifest.version };
const reveal: TemplateSource = { ref, manifest, params: manifest.params!, hidden: [], code: '', assets: null };
const project = useProjectStore.getState;
const editor = useStructureEditor.getState;
const save = vi.fn();
const exportFile = vi.fn();
const clear = vi.fn();
const write = vi.fn();
const id = 'user:' + 'c'.repeat(32);
const saved = { ok: true, structure: { id, name: 'Tower' } };
let stop: (() => void) | undefined;

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

async function sendWhileSaving() {
  const started = gate();
  const finish = gate();
  save.mockImplementationOnce(async () => { started.resolve(); await finish.promise; return saved; });
  const sending = sendToAnimation('Tower', 'en');
  await started.promise;
  return { sending, finish: finish.resolve };
}

beforeEach(async () => {
  vi.clearAllMocks();
  save.mockResolvedValue(saved);
  mocks.read.mockResolvedValue(reveal);
  mocks.confirm.mockResolvedValue(true);
  vi.stubGlobal('window', { allay: {
    structures: { save, export: exportFile.mockResolvedValue({ ok: true }) },
    editorDrafts: { clear: clear.mockResolvedValue(undefined), write: write.mockResolvedValue({ savedAt: new Date().toISOString() }) },
  } });
  useTemplateStore.setState({ entries: [{ ...ref, kind: 'script', source: 'builtin', baseMissing: false, manifest, trialWarnings: [], contentHash: 'a'.repeat(16) }] });
  project().reset({ template: reveal, name: 'Current', handle: null });
  await openStructureEditor();
  await editCells([{ index: 0, state: 'test:stone' }]);
  setStructureName('Tower');
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
  useStructureEditor.setState(useStructureEditor.getInitialState(), true);
  clearHistory();
  vi.unstubAllGlobals();
});

describe('T-STR-ANIM-4 用在动画里不能丢失正在编辑的结构', () => {
  it.each(['改名', '放方块'])('先存后发期间%s，保留编辑器、最新草稿和原工程', async (action) => {
    vi.useFakeTimers();
    stop = startEditorDrafts();
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).toHaveBeenCalledOnce();
    const before = project();
    const { sending, finish } = await sendWhileSaving();
    if (action === '改名') setStructureName('New name');
    else await editCells([{ index: 1, state: 'test:stone' }]);
    finish();
    expect(await sending).toBe(false);
    expect(editor().open).toBe(true);
    expect(editor().structure?.sourceId).toBe(id);
    expect(hasUnsavedStructure()).toBe(true);
    expect(project().revision).toBe(before.revision);
    expect(clear).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2000);
    expect(write).toHaveBeenCalledTimes(2);
    expect(write).toHaveBeenLastCalledWith(captureStructureDraft('Untitled'));
    if (action === '改名') expect(editor().draftName).toBe('New name');
    else expect(editor().structure?.data.stats.solid).toBe(2);
  });

  it('方块已加入但还在等烘焙，不能按旧编辑计数关窗', async () => {
    const before = project();
    const { sending, finish } = await sendWhileSaving();
    const started = gate();
    const bake = gate();
    mocks.bake.mockImplementationOnce(async (states) => {
      started.resolve();
      await bake.promise;
      return { baked: states.map(() => null), warnings: [] };
    });
    const placing = editCells([{ index: 1, state: 'test:other' }]);
    await started.promise;
    finish();
    try {
      expect(await sending).toBe(false);
      expect(hasUnsavedStructure()).toBe(true);
    } finally {
      bake.resolve();
      await placing;
    }
    expect(hasUnsavedStructure()).toBe(true);
    expect(project().revision).toBe(before.revision);
  });

  it('保存时关闭再新建，即使编辑计数相同也不能误发旧结构、关掉新结构', async () => {
    const before = project();
    const { sending, finish } = await sendWhileSaving();
    closeStructureEditor();
    await openStructureEditor();
    await editCells([{ index: 0, state: 'test:stone' }]);
    setStructureName('Other');
    finish();
    expect(await sending).toBe(false);
    expect(editor()).toMatchObject({ open: true, draftName: 'Other', structure: { sourceId: null } });
    expect(hasUnsavedStructure()).toBe(true);
    expect(project().revision).toBe(before.revision);
  });

  it('关闭后迟到的保存不能再给已关闭的编辑器写状态或改动工程', async () => {
    const before = project();
    const { sending, finish } = await sendWhileSaving();
    closeStructureEditor();
    finish();
    await sending;
    expect(editor()).toMatchObject({ open: false, savedEdits: null, structure: { sourceId: null } });
    expect(project().revision).toBe(before.revision);
  });

  it('保存期间换到另一个工程，不能把旧结构写进新工程', async () => {
    const sourceId = 'user:' + 'b'.repeat(32);
    useStructureEditor.setState({ structure: { ...editor().structure!, sourceId }, savedEdits: 0 });
    project().setParams({ structure: sourceId });
    const { sending, finish } = await sendWhileSaving();
    project().reset({ template: reveal, name: 'New', handle: null, params: { structure: sourceId } });
    const before = project();
    finish();
    expect(await sending).toBe(false);
    expect(project().revision).toBe(before.revision);
    expect(project().params.structure).toBe(sourceId);
    expect(editor().open).toBe(true);
  });

  it.each(['结构参数', '输出设置'])('保存期间只改同一个模板的%s，旧操作不能覆盖它或关闭编辑器', async (what) => {
    const { sending, finish } = await sendWhileSaving();
    if (what === '结构参数') project().setParams({ structure: 'user:' + 'e'.repeat(32) });
    else project().setOutput({ width: 720, height: 1280, fps: 30 });
    const changed = project();
    finish();
    expect(await sending).toBe(false);
    expect(project().revision).toBe(changed.revision);
    expect(project().params).toBe(changed.params);
    expect(project().output).toBe(changed.output);
    expect(editor().open).toBe(true);
  });

  it('覆盖时内容哈希变化，工程自动改指向的这一步仍允许继续发送', async () => {
    const oldId = 'user:' + 'a'.repeat(32);
    useStructureEditor.setState({ structure: { ...editor().structure!, sourceId: oldId }, savedEdits: 0 });
    project().setParams({ structure: oldId });
    expect(await sendToAnimation('Tower', 'en')).toBe(true);
    expect(save).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ replaces: oldId }));
    expect(project().params).toMatchObject({ structure: id, entrance: 'build', buildOrder: 'build' });
    expect(editor().open).toBe(false);
  });

  it('自动改指向时工程订阅者又选择了其他结构，不能把这次修改也当成自己的', async () => {
    const oldId = 'user:' + 'a'.repeat(32);
    const otherId = 'user:' + 'e'.repeat(32);
    useStructureEditor.setState({ structure: { ...editor().structure!, sourceId: oldId }, savedEdits: 0 });
    project().setParams({ structure: oldId });
    const off = useProjectStore.subscribe((s) => {
      if (s.params.structure === id) s.setParams({ structure: otherId });
    });
    try {
      expect(await sendToAnimation('Tower', 'en')).toBe(false);
    } finally {
      off();
    }
    expect(project().params.structure).toBe(otherId);
    expect(editor().open).toBe(true);
  });

  it('导出也要先存，保存期间改了名称不弹出旧版本的文件对话框', async () => {
    const started = gate();
    const finish = gate();
    save.mockImplementationOnce(async () => { started.resolve(); await finish.promise; return saved; });
    const exporting = exportStructure('Tower', 'schem');
    await started.promise;
    setStructureName('Changed');
    finish.resolve();
    expect(await exporting).toEqual({ canceled: true });
    expect(exportFile).not.toHaveBeenCalled();
    expect(hasUnsavedStructure()).toBe(true);
  });

  it('异步读取登场模板时又改了结构，不能把新工程换成旧结构的模板', async () => {
    const before = { ...reveal, ref: { ...ref, id: 'test.other' } };
    project().reset({ template: before, name: 'Other', handle: null });
    const started = gate();
    const finish = gate();
    mocks.read.mockImplementationOnce(async () => { started.resolve(); await finish.promise; return reveal; });
    const sending = sendToAnimation('Tower', 'en');
    await started.promise;
    setStructureName('Updated');
    finish.resolve();
    expect(await sending).toBe(false);
    expect(project().template).toBe(before);
    expect(editor()).toMatchObject({ open: true, draftName: 'Updated' });
    expect(hasUnsavedStructure()).toBe(true);
  });

  it('工程变动的订阅者打开了另一结构，旧操作不能关闭刚打开的画布', async () => {
    const off = useProjectStore.subscribe(() => newStructure([4, 2, 2]));
    try {
      expect(await sendToAnimation('Tower', 'en')).toBe(false);
    } finally {
      off();
    }
    expect(editor()).toMatchObject({ open: true, structure: { sourceId: null, data: { size: [4, 2, 2] } } });
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it('等用户确认放下动画工程时改了结构，保留原动画和本次编辑', async () => {
    const template = sourceFromDoc(draftRef(), newAnimationDoc('Original'));
    project().reset({ template, name: 'Original', handle: null });
    const started = gate();
    const finish = gate();
    mocks.confirm.mockImplementationOnce(async () => { started.resolve(); await finish.promise; return true; });
    const sending = sendToAnimation('Tower', 'en');
    await started.promise;
    setStructureName('Changed during confirmation');
    finish.resolve();
    expect(await sending).toBe(false);
    expect(project().template).toBe(template);
    expect(hasUnsavedStructure()).toBe(true);
  });

  it('改名中断后重试，按新名称覆盖在库中的那一份，切换模板并关闭编辑器', async () => {
    project().reset({ template: { ...reveal, ref: { ...ref, id: 'test.other' } }, name: 'Other', handle: null });
    const { sending, finish } = await sendWhileSaving();
    setStructureName('New name');
    finish();
    expect(await sending).toBe(false);
    save.mockResolvedValueOnce({ ok: true, structure: { id, name: 'New name' } });
    expect(await sendToAnimation('New name', 'en')).toBe(true);
    expect(save).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'New name', replaces: id }));
    expect(project().template?.ref.id).toBe(REVEAL_TEMPLATE_ID);
    expect(project().params.structure).toBe(id);
    expect(editor().open).toBe(false);
  });

  it('正常保存并发送时仍然选中刚存的结构，只有发送成功才关闭', async () => {
    expect(await sendToAnimation('Tower', 'en')).toBe(true);
    expect(project().params).toMatchObject({ structure: id, entrance: 'build', buildOrder: 'build' });
    expect(editor().open).toBe(false);
    expect(mocks.notify).toHaveBeenCalledOnce();
  });
});
