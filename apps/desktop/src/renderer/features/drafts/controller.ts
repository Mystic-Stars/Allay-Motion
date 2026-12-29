import i18next from 'i18next';
import { draftSlot, type DraftInfo, type DraftSlot } from '../../../shared/editor-drafts';
import { notify } from '../../stores/noticeStore';
import { hasUnsavedPaint, startPaint, usePaintSession } from '../animation/paintSession';
import { modelToolOpen } from '../models/modelTool';
import { saveModel } from '../models/modelLibrary';
import { captureStructureDraft, hasUnsavedStructure, restoreStructureDraft, useStructureEditor } from '../structure-editor/store';
import { capturePaintDraft, saveDraftCopy } from './paintDraft';
import { useDraftStatus } from './status';
import { trackDraft } from './tracker';

let trackers: Record<DraftSlot, ReturnType<typeof trackDraft>> | null = null;

export function startEditorDrafts(): () => void {
  const api = window.allay.editorDrafts;
  if (!api || trackers) return () => undefined;
  const failed = (clearing: boolean) => notify('error', i18next.t(clearing ? 'draftsFlow.clearFailed' : 'draftsFlow.writeFailed'));
  const structure = trackDraft('structure', api, () => captureStructureDraft(i18next.t('structureEditor.untitled')), (value) => useDraftStatus.setState({ structure: value }), failed);
  const paint = trackDraft('paint', api, () => {
    const s = usePaintSession.getState().session;
    return s && hasUnsavedPaint() ? capturePaintDraft(s) : null;
  }, (value) => useDraftStatus.setState({ paint: value }), failed);
  trackers = { structure, paint };
  const stops = [
    useStructureEditor.subscribe((s, prev) => {
      if (s.open !== prev.open || s.revision !== prev.revision || s.edits !== prev.edits || s.savedEdits !== prev.savedEdits) structure.changed(hasUnsavedStructure());
    }),
    usePaintSession.subscribe(({ session: s }, { session: prev }) => {
      if (s?.images !== prev?.images || s?.model?.shape !== prev?.model?.shape) paint.changed(hasUnsavedPaint());
    }),
  ];
  if (hasUnsavedStructure()) structure.changed(true);
  if (hasUnsavedPaint()) paint.changed(true);
  return () => {
    for (const stop of stops) stop();
    structure.stop();
    paint.stop();
    trackers = null;
  };
}

/** 先读、检查和载入，最后才把该文件交给当前编辑器管理。 */
export async function restoreEditorDraft(info: DraftInfo, copy = false): Promise<'busy' | 'unreadable' | 'mismatch' | 'saveFailed' | null> {
  const api = window.allay.editorDrafts;
  if (!api || !trackers || modelToolOpen()) return 'busy';
  const draft = await api.read(info.id).catch(() => null);
  if (!draft || draft.kind !== info.kind) return 'unreadable';
  if (draft.kind === 'component') {
    if (!copy) return 'mismatch';
    const name = i18next.t('draftsFlow.copyName', { name: draft.name.slice(0, 175) });
    if (!(await saveModel(name, new TextDecoder('utf-8', { fatal: true }).decode(draft.model)))) return 'saveFailed';
    notify('info', i18next.t('draftsFlow.savedCopy'));
    return null;
  }
  if (copy && draft.kind !== 'structure') {
    const name = i18next.t('draftsFlow.copyName', { name: draft.name.slice(0, 175) });
    if (!(await saveDraftCopy(draft, name).catch(() => false))) return 'saveFailed';
    notify('info', i18next.t('draftsFlow.savedCopy'));
    return null;
  }
  if (useStructureEditor.getState().open || usePaintSession.getState().session) return 'busy';
  const restored = draft.kind === 'structure' ? await restoreStructureDraft(draft) : await startPaint(draft.layer, draft.kind, null, undefined, draft);
  if (!restored) return draft.kind === 'structure' ? 'unreadable' : 'mismatch';
  await trackers[draftSlot(draft.kind)].resume(info);
  return null;
}
