// 命令面板会列出所有模板预设。在动画或封面里套用时，紧接着按保存不能覆盖原工程。
import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseManifest, resolveScript } from '../../packages/template-sdk/src/index';
import type { PresetEntry, TemplateBundle, TemplateEntry } from '../../apps/desktop/src/shared/templates';
import type { ProjectData } from '../../apps/desktop/src/shared/project';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { projectData, saveProject } from '../../apps/desktop/src/renderer/features/project/actions';
import type * as Confirm from '../../apps/desktop/src/renderer/features/project/confirm';
import { applyPresetEntry } from '../../apps/desktop/src/renderer/features/templates/presets';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTemplateStore } from '../../apps/desktop/src/renderer/stores/templateStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { sourceFromBundle } from '../../apps/desktop/src/renderer/templates/catalog';

const ask = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', async (importOriginal) => ({
  ...(await importOriginal<typeof Confirm>()),
  askChoice: ask,
}));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), loadedProjectRevision: -1 } }));

const ref = { id: 'user.test.logo', version: '1.0.0' };
const parsed = parseManifest({ formatVersion: 1, ...ref, name: 'Logo', category: 'overlay', params: [{ key: 'size', type: 'number', label: 'Size', min: 0, max: 100, default: 10 }] });
if (!parsed.ok) throw new Error('bad fixture');
const entry: TemplateEntry = { ...ref, source: 'user', manifest: parsed.manifest, kind: 'script', baseMissing: false, trialWarnings: [], contentHash: '0'.repeat(16) };
const bundle: TemplateBundle = { entry, resolved: resolveScript(parsed.manifest), code: '' };
const preset: PresetEntry = { template: ref, id: 'a'.repeat(32), name: 'My Logo', params: { size: 75 }, createdAt: '' };
const project = useProjectStore.getState;
const savedHandle = randomUUID();
const save = vi.fn(async (_handle: string | null, _data: ProjectData) => ({ ok: true, name: 'saved', handle: randomUUID() }));
const read = vi.fn(async () => bundle);

function openOriginal(cover = false) {
  const doc = newAnimationDoc('Episode');
  if (cover) doc.cover = { t: 0 };
  const source = sourceFromDoc(draftRef(), doc);
  project().reset({ template: source, handle: savedHandle, name: 'original' });
  clearHistory();
}

beforeAll(() => initI18n('en'));
beforeEach(() => {
  vi.stubGlobal('window', { allay: { templates: { read }, project: { save } } });
  vi.stubGlobal('document', { documentElement: { dataset: { reducedMotion: 'true' } } });
  useTemplateStore.setState({ entries: [entry], loaded: true });
  ask.mockReset();
  save.mockClear();
  read.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('T-TPL-8 跨工程套用预设', () => {
  it.each([false, true])('已保存的工程（封面 %s）取消时原样保留，确认后原文件不能被覆盖', async (cover) => {
    openOriginal(cover);
    const before = project();
    ask.mockResolvedValueOnce(null);
    expect(await applyPresetEntry(preset, 'en')).toBe(false);
    expect(project()).toBe(before);
    expect(projectData()?.animation).toEqual(before.template!.animation!.doc);
    ask.mockResolvedValueOnce('new');
    expect(await applyPresetEntry(preset, 'en')).toBe(true);
    expect(project()).toMatchObject({ handle: null, name: null, epoch: before.epoch + 1, params: { size: 75 } });
    expect(undoInfo()).toEqual({ undo: null, redo: null });
    undo();
    expect(project().template?.ref).toEqual(ref);
    await saveProject();
    expect(save.mock.calls[0]![0]).toBeNull();
    expect(save.mock.calls[0]![1].animation).toBeUndefined();
  });

  it('有改动时再次取消或保存原动画，再另存新模板工程', async () => {
    openOriginal();
    project().setOutput({ width: 1280, height: 720, fps: 30 });
    const before = project();
    ask.mockResolvedValueOnce('new').mockResolvedValueOnce(null);
    expect(await applyPresetEntry(preset, 'en')).toBe(false);
    expect(project()).toBe(before);
    expect(save).not.toHaveBeenCalled();
    ask.mockResolvedValueOnce('new').mockResolvedValueOnce('save');
    expect(await applyPresetEntry(preset, 'en')).toBe(true);
    await saveProject();
    expect(save.mock.calls.map(([handle]) => handle)).toEqual([savedHandle, null]);
    expect(save.mock.calls[0]![1].animation).toEqual(before.template!.animation!.doc);
  });

  it('在普通模板内套用保留文件、播放位置与撤销，原版本丢失时可回退', async () => {
    project().reset({ template: sourceFromBundle(bundle), handle: savedHandle, name: 'regular', params: { size: 5 } });
    clearHistory();
    useTransportStore.setState({ duration: 1, time: 0.4 });
    expect(await applyPresetEntry({ ...preset, template: { ...ref, version: '0.9.0' } }, 'en')).toBe(true);
    expect(project()).toMatchObject({ params: { size: 75 }, handle: savedHandle, name: 'regular' });
    expect(useTransportStore.getState().time).toBe(0.4);
    expect(ask).not.toHaveBeenCalled();
    undo();
    expect(project()).toMatchObject({ params: { size: 5 }, handle: savedHandle });
  });

  it('读模板期间换了工程，旧请求不能覆盖刚打开的动画', async () => {
    project().reset({ template: sourceFromBundle(bundle), handle: null, name: null });
    const applying = applyPresetEntry(preset, 'en');
    expect(read).toHaveBeenCalledOnce();
    openOriginal();
    const before = project();
    expect(await applying).toBe(false);
    expect(project()).toBe(before);
  });
});
