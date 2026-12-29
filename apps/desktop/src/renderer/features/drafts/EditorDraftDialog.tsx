import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { EDITOR_DRAFT_DAYS, type DraftInfo } from '../../../shared/editor-drafts';
import { useResourceStore } from '../../stores/resourceStore';
import { onboardingVisible, tourVisible, useUiStore } from '../../stores/uiStore';
import { closeStartPage } from '../start/open';
import { restoreEditorDraft } from './controller';

const NOTICE = 'editor-drafts';
function DraftNotice({ total }: { total: number }) {
  const { t } = useTranslation();
  return (
    <div role="status" data-testid="editor-draft-notice" className="flex w-[min(420px,calc(100vw-32px))] flex-col gap-2 rounded-xl bg-surface-2 px-3.5 py-3 text-sm shadow-float">
      <span className="font-medium">{t('draftsFlow.notice', { total })}</span>
      <p className="text-xs text-fg-muted">{t('draftsFlow.laterHint')}</p>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={() => toast.dismiss(NOTICE)}>{t('draftsFlow.later')}</Button>
        <Button variant="secondary" data-testid="editor-draft-review" onClick={() => {
          toast.dismiss(NOTICE);
          useUiStore.getState().openDialog('editorDrafts');
        }}>{t('draftsFlow.review')}</Button>
      </div>
    </div>
  );
}

/** 等工程恢复、首次引导和资源授权结束再提示；通知不挡启动或关联文件打开。 */
export async function offerEditorDrafts(): Promise<void> {
  const all = await window.allay.editorDrafts?.list().catch(() => null);
  if (!all?.length) return;
  const offer = () => {
    const ui = useUiStore.getState();
    const { state, discoveryHandled } = useResourceStore.getState();
    if (ui.dialog || onboardingVisible(ui) || tourVisible(ui) || state?.detecting || (state && state.vanilla.consent === null && state.vanilla.local && !discoveryHandled)) return;
    stopUi();
    stopResources();
    toast.custom(() => <DraftNotice total={all.length} />, { id: NOTICE, duration: 30_000 });
  };
  const stopUi = useUiStore.subscribe(offer);
  const stopResources = useResourceStore.subscribe(offer);
  offer();
}

export function EditorDraftDialog({ onClose }: { onClose(): void }) {
  const { t, i18n } = useTranslation();
  const [entries, setEntries] = useState<DraftInfo[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const api = window.allay.editorDrafts;
  useEffect(() => {
    let current = true;
    toast.dismiss(NOTICE);
    void (api?.list() ?? Promise.resolve([])).then((items) => {
      if (current) setEntries(items);
    }, () => {
      if (current) setError('listFailed');
    });
    return () => { current = false; };
  }, [api, reload]);

  const act = async (info: DraftInfo, action: 'restore' | 'copy' | 'discard') => {
    if (!api || busy) return;
    setBusy(true);
    setError('');
    setCopied(null);
    setConfirm(null);
    try {
      if (action === 'discard') {
        if (!(await api.discard(info.id))) return setError('clearFailed');
        setEntries((items) => items?.filter((item) => item.id !== info.id) ?? []);
        return;
      }
      const failure = await restoreEditorDraft(info, action === 'copy');
      if (failure) return setError(failure);
      if (action === 'copy') return setCopied(info.id);
      closeStartPage();
      onClose();
    } catch {
      setError(action === 'discard' ? 'clearFailed' : 'unreadable');
    } finally {
      setBusy(false);
    }
  };
  const date = (time: string) => new Date(time).toLocaleString(i18n.language, { dateStyle: 'medium', timeStyle: 'short' });
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
      <DialogContent className="w-[min(640px,calc(100vw-48px))]" closeLabel={t('common.close')} data-testid="editor-drafts">
        <DialogTitle>{t('draftsFlow.title')}</DialogTitle>
        <DialogDescription>{t('draftsFlow.description', { days: EDITOR_DRAFT_DAYS })}</DialogDescription>
        <div aria-busy={busy || (!entries && !error)} className="flex max-h-[52vh] flex-col gap-2 overflow-y-auto">
          {!entries && !error && <p role="status" className="text-sm text-fg-muted">{t('draftsFlow.loading')}</p>}
          {entries?.length === 0 && <p role="status" className="py-3 text-sm text-fg-muted">{t('draftsFlow.empty')}</p>}
          {entries?.map((item) => (
            <section key={item.id} className="flex flex-col gap-2 rounded-lg bg-surface-1 p-3" data-testid={`editor-draft-row-${item.kind}`}>
              <h3 className="break-words text-sm font-medium">{t(`draftsFlow.kind.${item.kind}`)} · {item.name}</h3>
              <p className="text-xs text-fg-muted">{t('draftsFlow.dates', { saved: date(item.savedAt), expires: date(item.expiresAt) })}</p>
              {item.kind === 'component' && <p className="text-xs text-fg-muted">{t('draftsFlow.componentHint')}</p>}
              {copied === item.id && <p role="status" className="text-xs text-fg-muted">{t('draftsFlow.savedCopy')}</p>}
              {confirm === item.id ? (
                <div className="flex flex-wrap items-center justify-end gap-2">
                  <span className="mr-auto text-xs">{t('draftsFlow.confirmDiscard')}</span>
                  <Button size="sm" variant="secondary" onClick={() => setConfirm(null)}>{t('common.cancel')}</Button>
                  <Button size="sm" variant="destructive" data-testid="editor-draft-confirm" onClick={() => void act(item, 'discard')}>{t('draftsFlow.discard')}</Button>
                </div>
              ) : (
                <div className="flex flex-wrap justify-end gap-2">
                  <Button size="sm" variant="ghost" className="mr-auto" disabled={busy} data-testid="editor-draft-discard" onClick={() => setConfirm(item.id)}>{t('draftsFlow.discard')}</Button>
                  {(item.kind === 'skin' || item.kind === 'model' || item.kind === 'component') && <Button size="sm" variant={item.kind === 'component' ? 'secondary' : 'ghost'} disabled={busy} data-testid="editor-draft-copy" onClick={() => void act(item, 'copy')}>{t('draftsFlow.copy')}</Button>}
                  {item.kind !== 'unreadable' && item.kind !== 'component' && <Button size="sm" variant="secondary" disabled={busy} data-testid="editor-draft-restore" onClick={() => void act(item, 'restore')}>{t('draftsFlow.restore')}</Button>}
                </div>
              )}
            </section>
          ))}
        </div>
        {busy && <p role="status" className="text-xs text-fg-muted">{t('draftsFlow.working')}</p>}
        {error && <p role="alert" className="text-sm text-danger">{t(`draftsFlow.${error}`)}</p>}
        <DialogFooter>
          {error === 'listFailed' && <Button variant="secondary" onClick={() => { setError(''); setReload((n) => n + 1); }}>{t('draftsFlow.retry')}</Button>}
          <Button variant="secondary" disabled={busy} onClick={onClose}>{t('common.close')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
