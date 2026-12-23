// 关窗口、退出、装更新之前（docs/decisions.md“关窗口不丢工作”）：主进程经命令通道请界面确认。
// 命令马上返回，表示界面收到了、对话框弹得出来；用户的选择之后经 window.closeAnswer 交回，不受命令时限管。
import i18next from 'i18next';
import { z } from 'zod';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { exportTaskActive } from '../export/exportTasks';
import { confirmDropWork } from '../structure-editor/StructureEditor';
import { hasUnsavedStructure } from '../structure-editor/store';
import { confirmDiscard } from './actions';
import { askConfirm, confirmReady } from './confirm';

async function confirmClose(): Promise<boolean> {
  const t = i18next.t.bind(i18next);
  if (exportTaskActive() && !(await askConfirm({ title: t('project.closing.exportTitle'), body: t('project.closing.exportBody'), confirm: t('project.closing.exportStop') }))) return false;
  if (hasUnsavedStructure() && !(await confirmDropWork(t))) return false;
  return confirmDiscard();
}

let asking = false;

export const CLOSE_COMMANDS: AnyCommand[] = [
  defineCommand({
    id: 'window.confirmClose',
    titleKey: 'command.items.confirmClose',
    effect: 'read',
    hideInPalette: true,
    output: z.undefined(),
    run: async () => {
      // 界面崩到只剩错误页时对话框弹不出来：报失败，主进程改用系统对话框
      if (!confirmReady()) throw new Error('confirm dialog is not mounted');
      if (asking) return;
      asking = true;
      void confirmClose()
        .catch((error: unknown) => (console.error('[close] confirm failed', error), false))
        .then((close) => window.allay.window.closeAnswer(close ? 'close' : 'stay'))
        .finally(() => (asking = false));
    },
  }),
];
