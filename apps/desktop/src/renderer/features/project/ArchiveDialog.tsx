import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Switch } from '@allay/ui/components/switch';
import { ICON } from '@allay/ui/lib/icons';
import { Archive, FolderOpen, SpinnerGap } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ArchiveError, ArchiveReport, ArchiveResult } from '../../../shared/project-archive';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { projectData } from './actions';
import { openArchiveCopy } from './archiveActions';

const close = () => useUiStore.getState().openDialog(null);

/** 全长指纹可以通过键盘选中和复制，用于另一台电脑上逐项核对。 */
function Fingerprints({ report }: { report: ArchiveReport }) {
  const { t } = useTranslation();
  const lines = [
    ...report.templates.map((r) => r.hash && [r.id + '@' + r.version, r.hash]),
    ...report.stack.map((r) => r.hash && [r.name, r.hash]),
    ...report.media.map((r) => r.hash && [r.name, r.hash]),
  ].flatMap((r) => r ? [r.join('  ')] : []);
  if (!lines.length) return null;
  return (
    <details>
      <summary className="min-h-6 cursor-pointer text-xs text-fg-muted">{t('archiveFlow.fingerprints')}</summary>
      <textarea aria-label={t('archiveFlow.fingerprints')} className="num mt-1 h-24 w-full resize-none rounded-md bg-surface-2 p-2 text-xs select-text"
        readOnly value={lines.join('\n')} />
    </details>
  );
}

function size(bytes: number, locale: string): string {
  const unit = bytes >= 1024 ** 3 ? 'gigabyte' : bytes >= 1024 ** 2 ? 'megabyte' : 'kilobyte';
  const value = bytes / (unit === 'gigabyte' ? 1024 ** 3 : unit === 'megabyte' ? 1024 ** 2 : 1024);
  return new Intl.NumberFormat(locale, { style: 'unit', unit, maximumFractionDigits: 1 }).format(value);
}

function Dependencies({ report }: { report: ArchiveReport }) {
  const { t } = useTranslation();
  const mismatch = report.templates.some((r) => r.state !== 'match');
  return (
    <>
      {report.hasScript && <p className="text-fg-muted">{t('archiveFlow.script')}</p>}
      {report.templates.length > 0 && (
        <section className="space-y-1">
          <h3 className="font-medium">{t('archiveFlow.templates')}</h3>
          {mismatch && <p role="alert" className="text-danger">{t('archiveFlow.errors.template')}</p>}
          {report.templates.map((r) => (
            <div key={r.id + '@' + r.version} className="flex items-center gap-2 text-xs">
              <span className="min-w-0 flex-1 break-all select-text">{r.id}@{r.version}</span>
              <span title={r.hash ?? undefined} className="num text-fg-subtle select-text">{r.hash?.slice(0, 12)}</span>
              <span className={r.state === 'match' ? 'text-fg-muted' : 'text-danger'}>{t(`archiveFlow.states.${r.state}`)}</span>
            </div>
          ))}
        </section>
      )}
      {(report.stack.length > 0 || !report.stackMatches) && (
        <section className="space-y-1">
          <h3 className="font-medium">{t('archiveFlow.stack')}</h3>
          <p className="text-xs text-fg-muted">{t(report.stackMatches ? 'archiveFlow.stackInfo' : 'archiveFlow.stackWarning')}</p>
          <ol className="space-y-1">
            {report.stack.map((r, i) => (
              <li key={i} className="flex items-center gap-2 text-xs">
                <span className="num text-fg-muted">{i + 1}</span>
                <span className="min-w-0 flex-1 break-all select-text">{t(`archiveFlow.kinds.${r.kind}`)} · {r.name}{r.version && r.name !== r.version ? ' · ' + r.version : ''}</span>
                <span title={r.hash ?? undefined} className="num text-fg-subtle select-text">{r.hash?.slice(0, 12)}</span>
                <span className={r.state === 'match' ? 'text-fg-muted' : 'text-danger'}>{t(`archiveFlow.states.${r.state}`)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}
    </>
  );
}

export function ArchiveDialog() {
  const { t, i18n } = useTranslation();
  const template = useProjectStore((s) => s.template);
  const revision = useProjectStore((s) => s.revision);
  const invalidDraft = !!template?.animation?.issues.length;
  const [report, setReport] = useState<ArchiveReport>();
  const [reviewedAt, setReviewedAt] = useState<number>();
  const [selection, setSelection] = useState(new Set<number>());
  const [authorized, setAuthorized] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ArchiveError>();
  const running = useRef(false);
  const save = report?.mode === 'save';
  const changed = save && revision !== reviewedAt;
  const blocked = changed || (save && invalidDraft) || report?.templates.some((l) => l.state !== 'match');
  const total = report?.media.reduce((n, m, i) => n + (selection.has(i) ? m.bytes : 0), 0) ?? 0;
  const selectable = report?.media.flatMap((m, i) => m.state === 'select' ? [i] : []) ?? [];
  const missing = report?.media.filter((m) => m.state === 'missing' || m.state === 'changed').length ?? 0;
  useEffect(() => () => {
    if (report) void window.allay.project.archive({ action: 'discard', token: report.token }).catch(() => undefined);
  }, [report]);

  const run = async (operation: () => Promise<ArchiveResult>) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const result = await operation();
      if (result.status === 'error') setError(result.error);
      if (result.status === 'review') {
        setReport(result.report);
        setReviewedAt(revision);
        setSelection(new Set());
        setAuthorized(false);
      }
      if (result.status === 'saved') {
        close();
        notify('info', t('archiveFlow.saved', { files: result.count }));
      }
      if (result.status === 'restored') close();
    } catch {
      setError('read');
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const review = () => {
    const data = projectData();
    if (data) void run(() => window.allay.project.archive({ action: 'review', data, locale: i18n.language === 'zh-CN' ? 'zh-CN' : 'en' }));
  };
  const choose = () => void run(() => window.allay.project.archive({ action: 'choose' }));
  const proceed = () => {
    if (!report || blocked || (save && !authorized)) return;
    void run(() => save
      ? window.allay.project.archive({ action: 'save', token: report.token, include: [...selection], authorized: true })
      : openArchiveCopy(report.token));
  };
  const select = (indices: Set<number>) => {
    for (const i of indices) {
      const parents = report?.media[i]?.viaStructures;
      if (parents && !parents.some((p) => indices.has(p))) indices.delete(i);
    }
    setSelection(indices);
    setAuthorized(false);
  };

  return (
    <Dialog open onOpenChange={(value) => { if (!value && !busy) close(); }}>
      <DialogContent closeLabel={t('common.close')} showClose={!busy} className="w-[640px]" data-testid="project-archive">
        <DialogTitle className="truncate">{report ? report.name : t('archiveFlow.title')}</DialogTitle>
        <DialogDescription>{t(!report ? 'archiveFlow.intro' : save ? 'archiveFlow.exportIntro' : 'archiveFlow.importIntro', { version: report?.appVersion })}</DialogDescription>
        {!report && (
          <div className="flex flex-wrap gap-2">
            <Button size="lg" variant="secondary" disabled={!template || busy || invalidDraft} onClick={review} data-testid="archive-review">
              <Archive size={ICON.md} />{t('archiveFlow.review')}
            </Button>
            <Button size="lg" variant="secondary" disabled={busy} onClick={choose} data-testid="archive-choose">
              <FolderOpen size={ICON.md} />{t('archiveFlow.choose')}
            </Button>
          </div>
        )}
        {report && (
          <div className="min-h-0 space-y-4 overflow-auto rounded-lg bg-well p-3" aria-busy={busy}>
            <Dependencies report={report} />
            <section className="space-y-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-medium">{t('archiveFlow.media', { files: report.media.length })}</h3>
                {save && selectable.length > 0 && (
                  <Button variant="ghost" size="sm" disabled={busy} data-testid="archive-select-all" onClick={() => select(new Set(selection.size === selectable.length ? [] : selectable))}>
                    {t(selection.size === selectable.length ? 'archiveFlow.clear' : 'archiveFlow.selectAll')}
                  </Button>
                )}
              </div>
              {report.media.map((m, i) => (
                <div key={i} className="flex min-h-8 items-center gap-3 py-1">
                  <div className="min-w-0 flex-1">
                    <div className="truncate" title={m.name}>{m.name}</div>
                    {m.viaStructures && <div className="truncate text-xs text-fg-muted">{t('archiveFlow.inventory', { name: m.viaStructures.map((p) => report.media[p]?.name).join(', ') })}</div>}
                    <div className="text-xs text-fg-subtle">
                      {t(`archiveFlow.kinds.${m.kind}`)}{m.referenceOnly && ' · ' + t('archiveFlow.reference')}
                      {m.bytes > 0 && ' · ' + size(m.bytes, i18n.language)}
                      {m.hash && <span title={m.hash} className="num select-text"> · {m.hash.slice(0, 12)}</span>}
                    </div>
                  </div>
                  {m.state === 'select' ? (
                    <Switch checked={selection.has(i)} disabled={busy || (!!m.viaStructures && !m.viaStructures.some((p) => selection.has(p)))} aria-label={t('archiveFlow.include', { name: m.name })}
                      data-testid={'archive-item-' + i} onCheckedChange={(checked) => {
                        const next = new Set(selection);
                        if (checked) next.add(i); else next.delete(i);
                        select(next);
                      }} />
                  ) : <span className={'text-xs ' + (['missing', 'changed'].includes(m.state) ? 'text-danger' : 'text-fg-muted')}>{t(`archiveFlow.states.${m.state}`)}</span>}
                </div>
              ))}
              {report.media.some((m) => m.kind === 'model' && m.state === 'external') && <p className="text-xs text-fg-muted">{t('archiveFlow.modelPaths')}</p>}
              {report.media.some((m) => m.kind === 'shader') && <p className="text-xs text-fg-muted">{t('archiveFlow.shaderGuide')}</p>}
              {report.media.some((m) => m.kind === 'texture') && <p className="text-xs text-fg-muted">{t('archiveFlow.textureGuide')}</p>}
              {missing > 0 && <p className="pt-1 text-xs text-fg-muted">{t('archiveFlow.missing', { files: missing })}</p>}
            </section>
            <Fingerprints report={report} />
          </div>
        )}
        {save && (
          <div className="space-y-2">
            <p className="text-xs text-fg-muted">{t('archiveFlow.selected', { files: selection.size, size: size(total, i18n.language) })}</p>
            <label className="flex min-h-6 items-start gap-3 text-sm">
              <Switch className="mt-0.5" checked={authorized} disabled={busy} onCheckedChange={setAuthorized} data-testid="archive-rights" />
              <span>{t('archiveFlow.rights')}</span>
            </label>
          </div>
        )}
        {busy && <p className="flex items-center gap-2 text-fg-muted" role="status"><SpinnerGap size={ICON.sm} className="motion-safe:animate-spin" />{t('archiveFlow.busy')}</p>}
        {(!report || save) && invalidDraft && <p role="alert" className="text-sm text-danger">{t('archiveFlow.invalidDraft')}</p>}
        {(error || changed) && <p role="alert" className="text-sm text-danger">{t(`archiveFlow.errors.${changed ? 'changed' : error}`)}</p>}
        {report && (
          <DialogFooter className="flex-wrap">
            <Button variant="ghost" disabled={busy} className="mr-auto" onClick={() => { setReport(undefined); setError(undefined); }}>{t('archiveFlow.back')}</Button>
            <Button variant="secondary" disabled={busy} onClick={save ? review : choose}>{t(save ? 'archiveFlow.refresh' : 'archiveFlow.choose')}</Button>
            <Button size="lg" onClick={proceed} disabled={busy || blocked || (save && !authorized)} data-testid="archive-confirm">{t(save ? 'archiveFlow.save' : 'archiveFlow.restore')}</Button>
          </DialogFooter>
        )}
      </DialogContent>
    </Dialog>
  );
}
