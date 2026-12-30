import { Button } from '@allay/ui/components/button';
import { cn } from '@allay/ui/lib/utils';
import { useTranslation } from 'react-i18next';
import type { DraftSlot } from '../../../shared/editor-drafts';
import { useDraftStatus } from './status';

export function DraftStatus({ slot }: { slot: DraftSlot }) {
  const status = useDraftStatus((s) => s[slot]);
  const { t, i18n } = useTranslation();
  if (!status) return null;
  const failed = status.state === 'failed';
  const time = status.savedAt ? new Date(status.savedAt).toLocaleTimeString(i18n.language, { timeStyle: 'short' }) : '';
  const hint = failed ? t('draftsFlow.writeFailed') : t('draftsFlow.statusHint');
  return (
    <div className={cn('flex min-w-0 items-center gap-1.5 text-xs', slot === 'paint' && 'px-3.5 py-1.5', failed ? 'text-danger' : 'text-fg-muted')} data-testid={`editor-draft-${slot}`} data-state={status.state} title={hint}>
      <span role={failed ? 'alert' : 'status'} className="truncate" aria-busy={status.state === 'saving'}>{t(`draftsFlow.status.${status.state}`, { time })}</span>
      {failed && <Button size="sm" variant="secondary" onClick={status.retry}>{t('draftsFlow.retry')}</Button>}
    </div>
  );
}
