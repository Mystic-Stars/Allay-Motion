import i18next from 'i18next';
import { codeEditLimit } from '../../../shared/code-window';

/** 超长的整次输入不接收，不截断，也不动上次输入的防抖。CodeMirror 更新回调里不能同步改编辑器。 */
export function rejectLongInput(target: 'doc' | 'script', text: string, restore: () => void): string | null {
  const limit = codeEditLimit(target);
  if (text.length <= limit) return null;
  queueMicrotask(restore);
  return i18next.t('anim.code.tooLong', { tab: i18next.t(`anim.code.tabs.${target}`), limit });
}
