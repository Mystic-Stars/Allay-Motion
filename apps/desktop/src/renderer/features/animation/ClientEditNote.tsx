// 工作区条上的提示（docs/animation-editor.md 6.26）：AI 改了几个图层，点名字选中它们，旁边一键撤销。用户自己改过之后就收起。
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowUUpLeft, X } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { lastClientStep, useClientEdits } from './clientEdits';

export function ClientEditNote() {
  const { t } = useTranslation();
  const edits = useClientEdits();
  const template = useProjectStore((s) => s.template);
  const output = useProjectStore((s) => s.output);
  const step = lastClientStep(edits, { template, output });
  const shown = step && step !== edits.hidden ? step : null;
  const text = !shown ? '' : shown.changed.length > 0 ? t('anim.client.changed', { count: shown.changed.length }) : shown.removed > 0 ? t('anim.client.removed', { count: shown.removed }) : t('anim.client.settings');
  return (
    <div role="status" className="flex shrink-0 items-center" data-testid="client-edit">
      {shown && (
        <span className="flex h-7 items-center gap-0.5 rounded-lg bg-control pr-0.5 pl-1 text-sm">
          <button type="button" className="rounded-md px-1.5 whitespace-nowrap hover:text-primary-text disabled:pointer-events-none" disabled={shown.changed.length === 0} title={t('anim.client.show')} data-testid="client-edit-show" onClick={() => trigger('animShowClientEdit')}>
            {text}
          </button>
          <Button variant="ghost" size="sm" className="h-6 text-primary-text" data-testid="client-edit-undo" onClick={() => trigger('animUndoClientEdit')}>
            <ArrowUUpLeft size={ICON.sm} />
            {t('anim.client.undo')}
          </Button>
          <button type="button" className="grid size-6 place-items-center rounded-md text-fg-subtle hover:text-foreground" aria-label={t('anim.client.dismiss')} title={t('anim.client.dismiss')} onClick={() => useClientEdits.setState({ hidden: shown })}>
            <X size={ICON.xs} />
          </button>
        </span>
      )}
    </div>
  );
}
