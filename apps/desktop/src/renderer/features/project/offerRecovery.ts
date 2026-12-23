import i18next from 'i18next';
import { askChoice } from './confirm';
import { restoreRecovery } from './actions';

/** 启动时：上次没有正常退出、留下了没保存的工程，就问要不要恢复。直接关掉这个对话框是“下次再问”。返回有没有恢复成 */
export async function offerRecovery(): Promise<boolean> {
  const left = await window.allay.project.recoveryInfo();
  if (!left) return false;
  const t = i18next.t.bind(i18next);
  const time = new Date(left.savedAt).toLocaleString(i18next.language, { dateStyle: 'medium', timeStyle: 'short' });
  const answer = await askChoice({
    title: t('project.recovery.title'),
    body: t('project.recovery.body', { name: left.name || t('project.untitled'), time }),
    cancel: null,
    choices: [
      { id: 'discard', label: t('project.recovery.discard'), variant: 'secondary', testId: 'recovery-discard' },
      { id: 'restore', label: t('project.recovery.restore'), testId: 'recovery-restore' },
    ],
  });
  if (answer === 'restore') return restoreRecovery();
  if (answer === 'discard') await window.allay.project.discardRecovery();
  return false;
}
