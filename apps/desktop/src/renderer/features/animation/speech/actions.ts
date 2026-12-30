import type { CaptionEdit } from '../../../../shared/animation/dialogue';
import type { LipResult } from '../../../../shared/animation/lip-sync';
import type { AnimationDoc } from '../../../../shared/animation/schema';
import { projectRevision, useProjectStore, withOrigin } from '../../../stores/projectStore';
import { commitDocument } from '../source';
import { useAnimationUi } from '../uiState';

export type SpeechChange = 'add' | 'captions' | 'style' | 'sync' | 'split';
export type ApplySpeech = (kind: SpeechChange, result: CaptionEdit | LipResult) => boolean;
export interface SpeechProps {
  doc: AnimationDoc;
  selected: string[];
  apply: ApplySpeech;
}

/** 一次批操作只有一个撤销步骤。使用原始文档提交，避免正在组内编辑时重复平移子层的时间。 */
export function commitSpeechEdit(revision: number, kind: SpeechChange, result: CaptionEdit | LipResult) {
  const animation = useProjectStore.getState().template?.animation;
  if (!animation || animation.doc.cover || animation.issues.length || revision !== projectRevision()) return 'stale';
  if ('error' in result) return result.error;
  const error = withOrigin({ labelKey: 'speechFlow.history.' + kind, source: 'ui' }, () => commitDocument(result.doc));
  if (error) return error === 'too-large' ? 'size' : 'invalid';
  const ui = useAnimationUi.getState();
  if (ui.inside) ui.setInside(null);
  ui.selectLayers(result.ids);
  return null;
}
