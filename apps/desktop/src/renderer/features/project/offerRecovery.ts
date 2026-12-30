import i18next from 'i18next';
import { RecoveryInfoSchema } from '../../../shared/project';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { askChoice } from './confirm';
import { restoreRecovery } from './actions';

/** 启动时：上次没有正常退出、留下了没保存的工程，就问要不要恢复。直接关掉这个对话框是“下次再问”。返回有没有恢复成 */
export async function offerRecovery(): Promise<boolean> {
  const before = useProjectStore.getState();
  const left = RecoveryInfoSchema.nullable().parse(await window.allay.project.recoveryInfo());
  if (!left) return false;
  const t = i18next.t.bind(i18next);
  const time = new Date(left.savedAt).toLocaleString(i18next.language, { dateStyle: 'medium', timeStyle: 'short' });
  const answer = await askChoice({
    title: t('project.recovery.title'),
    body: t('project.recovery.body', { name: left.name || t('project.untitled'), time }) + ' ' + t('saveFlow.laterHint'),
    cancel: t('saveFlow.later'),
    choices: [
      { id: 'discard', label: t('saveFlow.discardOne'), variant: 'secondary', testId: 'recovery-discard', aside: true },
      { id: 'restore', label: t('project.recovery.restore'), testId: 'recovery-restore' },
    ],
  });
  const now = useProjectStore.getState();
  if (before.epoch !== now.epoch || before.revision !== now.revision) return false;
  if (answer === 'restore') return restoreRecovery(left.id);
  if (answer === 'discard' && !await window.allay.project.discardRecovery(left.id)) notify('error', t('saveFlow.keepPending'));
  return false;
}
