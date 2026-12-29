import { Button } from '@allay/ui/components/button';
import { Switch } from '@allay/ui/components/switch';
import { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RESUME_DAYS, RESUME_LIMIT, type ResumeEntry } from '../../../shared/export-resume';
import { PRESET_KEY } from './exportInfo';
import type { ExportOptions } from './exportTasks';

function cacheSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return (bytes / 1024 ** 3).toFixed(2) + ' GiB';
  if (bytes >= 1024 ** 2) return (bytes / 1024 ** 2).toFixed(1) + ' MiB';
  return Math.ceil(bytes / 1024) + ' KiB';
}

interface ResumeProps {
  enabled: boolean;
  onChange(value: boolean): void;
  onRestore?(options: ExportOptions): void;
}

/** 跨工程共享的本机缓存。即使没打开续渲，也能看到和删除上次留下的记录。 */
export function ResumeControls({ enabled, onChange, onRestore }: ResumeProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [entries, setEntries] = useState<ResumeEntry[] | null>(null);
  const [error, setError] = useState<'listError' | 'deleteError' | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [confirm, setConfirm] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let alive = true;
    void window.allay.export.listResumes().then((items) => {
      if (!alive) return;
      setEntries(items);
      setError(null);
    }, () => { if (alive) setError('listError'); });
    return () => { alive = false; };
  }, [reload]);

  const discard = async (key: string) => {
    setBusy(true);
    const deleted = await window.allay.export.discardResume(key).catch(() => false);
    setBusy(false);
    if (deleted) {
      setEntries((items) => items?.filter((entry) => entry.id !== key) ?? null);
      setError(null);
      setConfirm(null);
    } else setError('deleteError');
  };

  if (!entries && !error) return null; // 网页演示不提供磁盘缓存
  const records = entries ?? [];
  const usage = records.reduce((sum, item) => sum + item.bytes, 0);
  return (
    <section className="flex min-w-0 shrink-0 flex-col gap-1.5 text-xs" aria-label={t('resumeFlow.title')} data-testid="export-resume">
      <div className="flex min-h-6 flex-wrap items-center gap-2">
        <label className="cursor-pointer text-fg-muted" htmlFor={id}>{t('resumeFlow.title')}</label>
        <Switch id={id} aria-label={t('resumeFlow.title')} aria-describedby={id + '-hint'} checked={enabled} onCheckedChange={onChange} data-testid="export-resume-switch" />
        {records.length > 0 && (
          <Button variant="secondary" size="xs" className="ml-auto" aria-expanded={expanded} aria-controls={id + '-records'} data-testid="export-resume-manage"
            onClick={() => { setExpanded(!expanded); setConfirm(null); }}>
            {t('resumeFlow.manage', { total: records.length, size: cacheSize(usage) })}
          </Button>
        )}
      </div>
      <p id={id + '-hint'} className="text-fg-subtle">
        {enabled || records.length
          ? t('resumeFlow.hint', { limit: RESUME_LIMIT / 1024 ** 3, days: RESUME_DAYS })
          : t('resumeFlow.brief')}
      </p>
      {error && (
        <div className="flex items-center gap-2 text-warning" role="alert">
          {t(`resumeFlow.${error}`)}
          <Button variant="secondary" size="xs" disabled={busy} onClick={() => setReload((n) => n + 1)}>{t('resumeFlow.refresh')}</Button>
        </div>
      )}
      <ul id={id + '-records'} hidden={!expanded || !records.length} className="max-h-56 space-y-1.5 overflow-y-auto">
        {records.map((entry) => {
          const { width, height, fps, settings, preset, name } = entry;
          const subtitle = [t(`export.presets.${PRESET_KEY[preset]}`), width + '×' + height, fps + ' fps'];
          if (settings) {
            subtitle.push(t(`export.qualityShort.${settings.quality}`));
            if (settings.pass) subtitle.push(t(`passesFlow.kinds.${settings.pass.kind}`));
            if (settings.range) subtitle.push(t('resumeFlow.range', settings.range));
          }
          return (
            <li key={entry.id} className="flex min-w-0 flex-col gap-1 rounded-md bg-well px-2.5 py-2" data-testid="export-resume-record">
              <span className="truncate font-medium" title={name}>{name}</span>
              <span className="text-fg-muted">{subtitle.join(' · ')}</span>
              <span className="num text-fg-muted">
                {t('resumeFlow.progress', { frames: entry.frames, total: entry.total })} · {cacheSize(entry.bytes)} · {new Date(entry.updated).toLocaleString(i18n.language)}
              </span>
              {entry.active ? <span className="text-fg-muted">{t('resumeFlow.active')}</span> : confirm === entry.id ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span>{t('resumeFlow.confirm')}</span>
                  <Button variant="secondary" size="xs" disabled={busy} onClick={() => setConfirm(null)}>{t('resumeFlow.keep')}</Button>
                  <Button variant="destructive" size="xs" disabled={busy} data-testid="export-resume-discard-confirm" onClick={() => void discard(entry.id)}>{t('resumeFlow.delete')}</Button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  {onRestore && settings && (
                    <Button variant="secondary" size="xs" disabled={busy} data-testid="export-resume-restore" aria-label={t('resumeFlow.restoreName', { name })}
                      onClick={() => { onChange(true); onRestore({ ...settings, preset, output: { width, height, fps }, fileName: name, resume: true }); setExpanded(false); }}>
                      {t('resumeFlow.restore')}
                    </Button>
                  )}
                  <Button variant="ghost" size="xs" disabled={busy} data-testid="export-resume-discard" aria-label={t('resumeFlow.discardName', { name })}
                    onClick={() => setConfirm(entry.id)}>{t('resumeFlow.delete')}</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
