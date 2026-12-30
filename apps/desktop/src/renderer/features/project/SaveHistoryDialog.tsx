import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { ICON } from '@allay/ui/lib/icons';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RecoveryListSchema, type ProjectVersion, type RecoveryInfo } from '../../../shared/project';
import { useProjectStore } from '../../stores/projectStore';
import { openProjectVersion, restoreRecovery } from './actions';
import { kindIcon } from './kinds';

export function SaveHistoryDialog({ onClose }: { onClose: () => void }) {
  const { t, i18n } = useTranslation();
  const handle = useProjectStore((s) => s.handle);
  const name = useProjectStore((s) => s.name);
  const [state, setState] = useState<{ handle: string; versions: ProjectVersion[] | null }>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState<RecoveryInfo[]>([]);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    let stopped = false;
    void window.allay.project.recoveryList().then((left) => {
      if (!stopped) setPending(RecoveryListSchema.parse(left));
    }).catch(() => { if (!stopped) setFailed(true); });
    return () => { stopped = true; };
  }, [refresh]);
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
  const recover = async (id: string) => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      if (await restoreRecovery(id)) onClose();
      else setRefresh((n) => n + 1);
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
      <DialogContent className="w-[520px]" showClose={!busy} closeLabel={t('common.close')} data-testid="project-history">
        <DialogTitle className="truncate">{t('saveFlow.title')}{name && ' · ' + name}</DialogTitle>
        <DialogDescription>{t('saveFlow.intro')}</DialogDescription>
        <div className="min-h-0 space-y-3 overflow-y-auto">
          {pending.length > 0 && (
            <section className="space-y-1.5">
              <h3 className="text-sm font-semibold">{t('saveFlow.pending')}</h3>
              <p className="text-xs text-fg-muted">{t('saveFlow.pendingHint')}</p>
              <ul className="divide-y divide-divider rounded-lg bg-control px-3">
                {pending.map((v, i) => {
                  const Icon = kindIcon(v.kind);
                  const title = v.name || t('project.untitled');
                  const date = new Date(v.savedAt).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'medium' });
                  return (
                    <li key={v.id} className="flex items-center gap-3 py-2" data-testid="history-recovery-item">
                      <Icon size={ICON.md} className="shrink-0 text-fg-muted" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium" title={title}>{title}</p>
                        <p className="text-xs text-fg-muted">
                          {t(`saveFlow.kind.${v.kind}`)} · <time dateTime={v.savedAt} className="num">{date}</time>
                        </p>
                      </div>
                      <Button variant="outline" disabled={busy} data-testid="history-recover" onClick={() => void recover(v.id)}
                        aria-label={t('saveFlow.restoreItem', { n: i + 1, name: title, date })}>{t('project.recovery.restore')}</Button>
                    </li>
                  );
                })}
              </ul>
              <h3 className="pt-2 text-sm font-semibold">{t('saveFlow.versions')}</h3>
            </section>
          )}
          {info && <p className="py-5 text-center text-sm text-fg-muted" role="status">{t(`saveFlow.${info}`)}</p>}
          {failed && <p role="alert" className="text-sm text-danger">{t('saveFlow.failed')}</p>}
          {!!versions?.length && (
            <ol className="rounded-lg bg-well px-3">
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
        </div>
      </DialogContent>
    </Dialog>
  );
}
