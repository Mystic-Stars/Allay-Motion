// 不依赖真实素材和图形设备，走编辑器真实的画笔、模型、撤销与草稿入口。只替换视口和素材库。
import { parseBbmodel } from '../../packages/assets/src';
import type { PaintImage } from '../../packages/template-sdk/src';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { addModelBone, addToModel, beginStroke, editModelBone, hasUnsavedPaint, paintPixels, patchPaint, redoStroke, startPaint, undoStroke, usePaintSession } from '../../apps/desktop/src/renderer/features/animation/paintSession';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { capturePaintDraft, saveDraftCopy } from '../../apps/desktop/src/renderer/features/drafts/paintDraft';
import { restoreEditorDraft, startEditorDrafts } from '../../apps/desktop/src/renderer/features/drafts/controller';
import { useDraftStatus } from '../../apps/desktop/src/renderer/features/drafts/status';
import { useInventory, emptyInventory, toSavedInventory } from '../../apps/desktop/src/renderer/features/structure-editor/inventory';
import { captureStructureDraft, clearHistory, closeStructureEditor, editCells, hasUnsavedStructure, newStructure, restoreStructureDraft, saveStructure, setStructureName, useStructureEditor } from '../../apps/desktop/src/renderer/features/structure-editor/store';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { starterSheet, pngUrl, writeBoxes } from '../../apps/desktop/src/shared/animation/box-model';
import { encodePng } from '../../apps/desktop/src/renderer/features/cover/png';
import { AnimationDocSchema, newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import { blankSkin } from '../../apps/desktop/src/shared/animation/skin-paint';
import { EditorDraftSchema, type DraftInfo, type EditorDraft, type StructureDraft } from '../../apps/desktop/src/shared/editor-drafts';

const mocks = vi.hoisted(() => ({
  paintReady: true,
  source: vi.fn<() => Promise<PaintImage[]>>(),
  preview: vi.fn(),
  bake: vi.fn(async (states: readonly string[]) => ({ baked: states.map(() => null), warnings: [] })),
}));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({
  previewEngine: { setPaint: mocks.preview, paintSource: mocks.source, get paintReady() { return mocks.paintReady; } },
}));
vi.mock('../../apps/desktop/src/renderer/engine-host/structure-client', () => ({
  bakeStatesForEditor: mocks.bake, forgetStructure: vi.fn(), readBlockstateJson: async () => null, loadStructureForEngine: async () => null,
}));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn() }));
const readModel = vi.fn();
const saveSkin = vi.fn();
const saveModel = vi.fn();
const save = vi.fn();
const read = vi.fn();
const resume = vi.fn();
const clear = vi.fn();
let stop: (() => void) | undefined;
const info: DraftInfo = { id: '3f2504e0-4f89-41d3-9a0c-0305e82c3301', name: 'old', kind: 'skin', savedAt: new Date().toISOString(), expiresAt: new Date().toISOString() };
const modelId = 'f'.repeat(64);
const skinSource = () => [{ id: 'skin', width: 64, height: 64, pixels: new Uint8Array(blankSkin()) }];
const session = () => usePaintSession.getState().session!;
function project(layer: unknown) {
  const doc = AnimationDocSchema.parse({ ...newAnimationDoc('Demo', 'A', { blank: true }), layers: [layer] });
  useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), doc), handle: null, name: 'Demo' });
}

beforeAll(async () => { await initI18n('en'); });
beforeEach(() => {
  vi.clearAllMocks();
  const library = { onChanged: vi.fn(), list: async () => [] };
  vi.stubGlobal('window', { allay: {
    skins: { ...library, save: saveSkin.mockResolvedValue({ ok: true, skin: { id: modelId } }) },
    models: { ...library, read: readModel, save: saveModel.mockResolvedValue({ ok: true, model: { id: modelId } }) },
    structures: { save },
    editorDrafts: { read, resume: resume.mockResolvedValue(true), clear: clear.mockResolvedValue(undefined), write: async (_d: EditorDraft) => info },
  } });
  useTransportStore.getState().setTimeline(5, null);
  useTransportStore.getState().setTime(1.2);
});
afterEach(() => {
  stop?.();
  stop = undefined;
  usePaintSession.setState({ session: null });
  useStructureEditor.setState(useStructureEditor.getInitialState(), true);
  useInventory.setState(useInventory.getInitialState(), true);
  clearHistory();
  vi.unstubAllGlobals();
});

describe('T-MDL-53 恢复绘制', () => {
  it('T-MDL-22 撤销后立即打开皮肤编辑，等新预览画好，不能读取前一版像素', async () => {
    project({ type: 'player', id: 'player', name: 'A', props: {} });
    vi.useFakeTimers();
    mocks.paintReady = false;
    mocks.source.mockImplementation(async () => mocks.paintReady ? skinSource() : []);
    try {
      const opening = startPaint('player', 'skin');
      await vi.advanceTimersByTimeAsync(150);
      expect(mocks.source).not.toHaveBeenCalled();
      mocks.paintReady = true;
      await vi.advanceTimersByTimeAsync(200);
      expect(await opening).toBe(true);
      expect(mocks.source).toHaveBeenCalledOnce();
    } finally {
      mocks.paintReady = true;
      vi.useRealTimers();
    }
  });

  it('T-MDL-22 异步取图期间换了同工程的皮肤，不能用上次的图覆盖新编辑', async () => {
    project({ type: 'player', id: 'player', name: 'A', props: {} });
    let finish!: (images: PaintImage[]) => void;
    mocks.source.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
    const opening = startPaint('player', 'skin');
    const s = useProjectStore.getState();
    const doc = structuredClone(s.template!.animation!.doc);
    const player = doc.layers[0]!;
    if (player.type !== 'player') throw new Error('player missing');
    player.skin = { source: 'user', model: 'wide', id: modelId };
    s.setAnimationSource(sourceFromDoc(s.template!.ref, doc));
    finish(skinSource());
    expect(await opening).toBe(false);
    expect(usePaintSession.getState().session).toBeNull();
  });
  it('像素、图层、时刻与工具一起恢复；一次撤销和重做，未直接写入工程或素材库', async () => {
    project({ type: 'player', id: 'player', name: 'Player', props: {} });
    const initial = useProjectStore.getState().template;
    mocks.source.mockResolvedValue(skinSource());
    expect(await startPaint('player', 'skin')).toBe(true);
    patchPaint({ size: 2, color: '#FF0077', yaw: 12, all: true });
    beginStroke();
    paintPixels(0, [[12, 12]]);
    const pixels = session().images[0]!.pixels;
    const draft = EditorDraftSchema.parse(await capturePaintDraft(session()));
    usePaintSession.setState({ session: null });
    useTransportStore.getState().setTime(0);
    read.mockResolvedValue(draft);
    stop = startEditorDrafts();
    expect(await restoreEditorDraft(info)).toBeNull();
    expect(session()).toMatchObject({ layer: 'player', color: '#FF0077', yaw: 12, size: 2, all: false });
    expect(useTransportStore.getState().time).toBe(1.2);
    expect(session().images[0]!.pixels).toEqual(pixels);
    expect(hasUnsavedPaint()).toBe(true);
    expect(resume).toHaveBeenCalledWith(info.id);
    expect(useDraftStatus.getState().paint?.state).toBe('saved');
    expect(await restoreEditorDraft(info)).toBe('busy');
    undoStroke();
    expect(clear).toHaveBeenCalledWith('paint');
    expect(hasUnsavedPaint()).toBe(false);
    redoStroke();
    expect(session().images[0]!.pixels).toEqual(pixels);
    expect(useProjectStore.getState().template).toBe(initial);
    expect(saveSkin).not.toHaveBeenCalled();
  });

  it('原工程不匹配时拒绝接管；可以另存本机皮肤，原草稿仍在', async () => {
    project({ type: 'player', id: 'a', name: 'A', props: {} });
    mocks.source.mockResolvedValue(skinSource());
    expect(await startPaint('a', 'skin')).toBe(true);
    paintPixels(0, [[12, 12]]);
    read.mockResolvedValue(await capturePaintDraft(session()));
    usePaintSession.setState({ session: null });
    project({ type: 'player', id: 'a', name: 'A', props: {} });
    stop = startEditorDrafts();
    expect(await restoreEditorDraft(info)).toBe('mismatch');
    expect(await restoreEditorDraft(info, true)).toBeNull();
    expect(saveSkin).toHaveBeenCalledExactlyOnceWith(expect.any(String), expect.any(Uint8Array));
    expect(resume).not.toHaveBeenCalled();
    expect(clear).not.toHaveBeenCalled();
    expect(usePaintSession.getState().session).toBeNull();
  });

  it('重新打开同一个工程时也会退出先前已确认放弃的笔画', async () => {
    project({ type: 'player', id: 'a', name: 'A', props: {} });
    mocks.source.mockResolvedValue(skinSource());
    expect(await startPaint('a', 'skin')).toBe(true);
    paintPixels(0, [[12, 12]]);
    const { template, reset } = useProjectStore.getState();
    reset({ template: template!, handle: null, name: 'Again' });
    expect(usePaintSession.getState().session).toBeNull();
  });

  it('纹理只记录改过的图，按资源标识匹配，尺寸变化时保留草稿', async () => {
    project({ type: 'block', id: 'block', name: 'Block', block: 'test:cube', props: {} });
    const image = (id: string, n = 8) => ({ id, width: n, height: n, pixels: new Uint8Array(n * n * 4).fill(255) });
    mocks.source.mockResolvedValue([image('test:block/one'), image('test:block/two')]);
    expect(await startPaint('block', 'textures', null, [0.4, 0.6])).toBe(true);
    paintPixels(1, [[1, 1]]);
    const draft = await capturePaintDraft(session());
    expect(EditorDraftSchema.parse(draft)).toMatchObject({ at: { t: 1.2, point: [0.4, 0.6] }, images: [{ id: 'test:block/two' }] });
    usePaintSession.setState({ session: null });
    mocks.source.mockResolvedValue([image('test:block/two', 4)]);
    expect(await startPaint('block', 'textures', null, undefined, draft)).toBe(false);
    expect(usePaintSession.getState().session).toBeNull();
    mocks.source.mockResolvedValue([image('test:block/two'), image('test:block/one')]);
    expect(await startPaint('block', 'textures', null, undefined, draft)).toBe(true);
    expect(session().images[0]!.pixels).toEqual(draft.images[0]!.pixels);
  });

  it('拼块模型的形状、骨骼名和贴图能恢复；同 ID 换过源文件时拒绝，仍可存入模型库', async () => {
    project({ type: 'model', id: 'prop', name: 'Prop', model: modelId, props: {} });
    const sheet = starterSheet('Cube');
    const png = pngUrl(await encodePng(new Uint8Array(sheet.pixels), sheet.width, sheet.height));
    const original = new TextEncoder().encode(writeBoxes(sheet, 'Model', png));
    readModel.mockResolvedValue(original);
    mocks.source.mockResolvedValue([{ id: 'model-texture:0', width: sheet.width, height: sheet.height, pixels: new Uint8Array(sheet.pixels) }]);
    expect(await startPaint('prop', 'model')).toBe(true);
    addToModel(0, 'up');
    addModelBone();
    editModelBone({ name: 'Hand' });
    patchPaint({ tool: 'brush', color: '#12DD44' });
    paintPixels(0, [[10, 10]]);
    const draft = await capturePaintDraft(session());
    expect(EditorDraftSchema.parse(draft)).toMatchObject({ shape: true, kind: 'model' });
    const shape = session().model!.shape;
    usePaintSession.setState({ session: null });
    readModel.mockResolvedValueOnce(new TextEncoder().encode(writeBoxes(sheet, 'Replaced', png)));
    expect(await startPaint('prop', 'model', null, undefined, draft)).toBe(false);
    expect(await startPaint('prop', 'model', null, undefined, draft)).toBe(true);
    expect(session().model!.shape).toEqual(shape);
    expect(session().images[0]!.pixels).toEqual(draft.images[0]!.pixels);
    undoStroke();
    expect(session().model!.shape?.boxes).toHaveLength(1);
    expect(await saveDraftCopy(draft, 'Rescued')).toBe(true);
    const stored = parseBbmodel(new TextDecoder().decode(saveModel.mock.calls[0]![1] as Uint8Array));
    expect(stored.data.bones.some((bone) => bone.name === 'Hand')).toBe(true);
  });
});

describe('T-STR-ED-3 编辑中途恢复', () => {
  const structure = (): StructureDraft => ({
    kind: 'structure',
    data: {
      name: 'Tower', size: [3, 1, 1], palette: ['minecraft:air', 'test:chest'],
      blocks: Uint16Array.of(0, 1, 0), order: Uint32Array.of(0, 9, 0), dataVersion: 4790,
      inventory: toSavedInventory(emptyInventory(), 'survival'), blockEntities: [{ index: 1, data: { kind: 'chest', customName: 'My chest' } }],
      biomes: { offset: [0, 0, 0], palette: ['minecraft:plains'], cells: Uint8Array.of(1) },
    },
  });
  it('完整保留画布、物品栏、方块实体、生物群系和步号，恢复成不覆盖原件的新结构', async () => {
    const draft = structure();
    expect(await restoreStructureDraft(draft)).toBe(true);
    expect(captureStructureDraft('Untitled')).toEqual(structure());
    expect(useStructureEditor.getState().structure?.sourceId).toBeNull();
    expect(hasUnsavedStructure()).toBe(true);
    expect(await restoreStructureDraft(structure())).toBe(false);
    expect(save).not.toHaveBeenCalled();
    await editCells([{ index: 2, state: 'test:chest' }]);
    expect(captureStructureDraft('Untitled')?.data.order?.[2]).toBe(10);
    newStructure();
    expect(hasUnsavedStructure()).toBe(false);
    expect(captureStructureDraft('Untitled')).toBeNull();
  });
  it('异步保存期间的新改动不能被标为已保存', async () => {
    expect(await restoreStructureDraft(structure())).toBe(true);
    save.mockResolvedValue({ ok: true, structure: { id: 'user:' + '1'.repeat(32), name: 'Tower' } });
    const saving = saveStructure('Tower');
    setStructureName('New name');
    await saving;
    expect(hasUnsavedStructure()).toBe(true);
    expect(captureStructureDraft('Untitled')?.data.name).toBe('New name');
    await saveStructure('New name');
    expect(hasUnsavedStructure()).toBe(false);
    useInventory.setState({ mode: 'creative', selected: 2 });
    expect(hasUnsavedStructure()).toBe(true);
    expect(captureStructureDraft('Untitled')?.data.inventory).toMatchObject({ mode: 'creative', selected: 2 });
  });
  it('旧草稿还在烘焙时用户已新建或取消，迟到的结果不能再占用编辑器', async () => {
    const pending = restoreStructureDraft(structure());
    closeStructureEditor();
    expect(await pending).toBe(false);
    expect(useStructureEditor.getState().open).toBe(false);
  });
});
