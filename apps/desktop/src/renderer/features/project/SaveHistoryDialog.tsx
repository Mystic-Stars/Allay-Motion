import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { ICON } from '@allay/ui/lib/icons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectVersion, RecoveryInfo } from '../../../shared/project';
import { useProjectStore } from '../../stores/projectStore';
import { confirmDiscard, openProjectVersion, restoreRecovery } from './actions';
import { kindIcon } from './kinds';

export function SaveHistoryDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const handle = useProjectStore((s) => s.handle);
  const name = useProjectStore((s) => s.name);
  const [state, setState] = useState<{ handle: string; versions: ProjectVersion[] | null }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<RecoveryInfo | null>(null);
  useEffect(() => {
    let stopped = false;
    void window.allay.project.recoveryInfo().then((left) => {
      if (!stopped) setPending(left);
    }).catch(() => { if (!stopped) setFailed(true); });
    return () => { stopped = true; };
  }, []);
  useEffect(() => {
    if (!handle) return;
    let stopped = false;
    void window.allay.project.versions(handle).then((versions) => {
      if (!stopped) setState({ handle, versions });
    }, () => {
      if (!stopped) setState({ handle, versions: null });
    });
    return () => { stopped = true; };
  }, [handle]);
  const open = async (id: string) => {
    if (!handle || busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (await openProjectVersion(handle, id)) onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const recover = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (await confirmDiscard() && await restoreRecovery()) onClose();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const versions = state?.handle === handle ? state.versions : undefined;
  const info = !handle ? 'unsaved' : versions === undefined ? 'loading' : versions === null ? 'failed' : versions.length === 0 ? 'empty' : null;
  return (
    <Dialog open onOpenChange={(value) => { if (!value && !busy) onClose(); }}>
      <DialogContent closeLabel={t('common.close')} data-testid="project-history">
        <DialogTitle className="truncate">{t('saveFlow.title')}{name && ' · ' + name}</DialogTitle>
        <DialogDescription>{t('saveFlow.intro')}</DialogDescription>
        {pending && (
          <div className="flex items-center gap-3 rounded-lg bg-control p-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{t('saveFlow.pending', { name: pending.name || t('project.untitled') })}</p>
              <time dateTime={pending.savedAt} className="num text-xs text-fg-subtle">{new Date(pending.savedAt).toLocaleString(i18n.language)}</time>
            </div>
            <Button variant="secondary" disabled={busy} data-testid="history-recover" onClick={() => void recover()}>{t('project.recovery.restore')}</Button>
          </div>
        )}
        {info && <p className="py-5 text-center text-sm text-fg-muted" role="status">{t(`saveFlow.${info}`)}</p>}
        {failed && <p role="alert" className="text-sm text-danger">{t('saveFlow.failed')}</p>}
        {!!versions?.length && (
          <ol className="max-h-[55vh] overflow-auto rounded-lg bg-well px-3">
            {versions.map((v) => {
              const Icon = kindIcon(v.kind);
              const date = new Date(v.savedAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'medium' });
              return (
                <li key={v.id} className="flex items-center gap-3 py-2">
                  <Icon size={ICON.md} className="text-fg-muted" />
                  <div className="flex-1">
                    <time className="num text-sm" dateTime={v.savedAt}>{date}</time>
                    <p className="text-xs text-fg-subtle">{t(`saveFlow.kind.${v.kind}`)} · {t('saveFlow.size', { size: Math.ceil(v.bytes / 1024) })}</p>
                  </div>
                  <Button variant="secondary" disabled={busy} aria-label={t('saveFlow.copy') + ' ' + date} onClick={() => void open(v.id)}>{t('saveFlow.copy')}</Button>
                </li>
              );
            })}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
}
