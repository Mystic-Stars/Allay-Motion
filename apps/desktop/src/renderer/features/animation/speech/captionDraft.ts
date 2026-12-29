import { useLayoutEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { projectRevision } from '../../../stores/projectStore';
import { askChoice } from '../../project/confirm';

type Save = () => boolean;

/** 表单只在用户确认后提交。换句、切换页签和关闭窗口共用同一次询问。 */
export function useCaptionGuard() {
  const { t } = useTranslation();
  const draft = useRef<{ save: Save | null } | null>(null);
  const leave = (next: () => void) => {
    const pending = draft.current;
    if (!pending) return next();
    const revision = projectRevision();
    void askChoice({
      title: t('speechFlow.draftTitle'),
      body: t('speechFlow.draftHint'),
      cancel: t('speechFlow.keepEditing'),
      choices: [
        { id: 'discard', label: t('speechFlow.discard'), variant: 'destructive', aside: true, testId: 'dialogue-discard' },
        ...(pending.save ? [{ id: 'apply', label: t('speechFlow.applyContinue'), testId: 'dialogue-apply-continue' }] : []),
      ],
    }).then((choice) => {
      if (!choice || !draft.current || projectRevision() !== revision) return;
      if (choice === 'apply' && !pending.save?.()) return;
      next();
    });
  };
  return { draft, leave };
}

export type CaptionGuard = ReturnType<typeof useCaptionGuard>;

/** 只保留当前已挂载表单的提交函数。尚未读完或有输入错误时，可留在原地修改或显式丢弃。 */
export function useCaptionDraft({ draft }: CaptionGuard, changed: boolean, save: Save | null) {
  useLayoutEffect(() => {
    draft.current = changed ? { save } : null;
    return () => { draft.current = null; };
  }, [draft, changed, save]);
}
