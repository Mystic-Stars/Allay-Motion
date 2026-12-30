import { Button } from '@allay/ui/components/button';
import { cn } from '@allay/ui/lib/utils';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectData } from '../../../shared/project';
import { lockKey, type ArchiveStack, type LockedTemplate, type LockChange } from '../../../shared/project-lock';
import { collectProjectMedia } from '../../../shared/project-media';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useUiStore } from '../../stores/uiStore';
import { setAreas } from '../animation/areas';
import { projectData } from './actions';
import { adoptProjectLock, checkProjectLock, completeLock, type LockReport } from './dependencyLocks';
import { locateMedia } from './media-operations';

function selectTemplate(id: string) {
  const { settings, setPanel } = useUiStore.getState();
  if (settings.layout.left.collapsed) setPanel('left', { ...settings.layout.left, collapsed: false });
  if (useProjectStore.getState().template?.animation) setAreas({ left: true });
  useUiStore.setState({ dialog: null, leftTab: 'templates', galleryTab: 'all', galleryGroup: 'all', galleryQuery: id, searchOpen: true });
}

type LockRow = LockChange<LockedTemplate | ArchiveStack>;
function LockValue({ item, index }: { item?: LockedTemplate | ArchiveStack; index?: number }) {
  const { t } = useTranslation();
  if (!item) return <span className="text-fg-subtle">{t('archiveFlow.lock.absent')}</span>;
  const name = 'id' in item ? lockKey(item) : [
    (index ?? 0) + 1, t(`archiveFlow.kinds.${item.kind}`), item.name, item.version !== item.name ? item.version : '',
  ].filter(Boolean).join(' · ');
  return (
    <span className="min-w-0 break-all select-text">
      {name}
      <span title={item.hash ?? undefined} className="num block text-fg-subtle">{item.hash?.slice(0, 12) ?? t('archiveFlow.lock.unverified')}</span>
    </span>
  );
}

function LockRows({ report, data, disabled }: { report: LockReport; data: ProjectData; disabled: boolean }) {
  const { t } = useTranslation();
  const uses = useMemo(() => new Map(collectProjectMedia(data).filter((m) => m.kind === 'template').map((m) => [m.id, m.uses])), [data]);
  const rows: LockRow[] = [...report.templates, ...report.stack];
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-[1fr_1fr_8rem] gap-2 text-xs text-fg-subtle">
        <span>{t('archiveFlow.lock.expected')}</span><span>{t('archiveFlow.lock.current')}</span><span>{t('archiveFlow.lock.check')}</span>
      </div>
      {rows.map((row, i) => {
        const entry = row.before ?? row.after;
        if (!entry) return <p key={i} className="text-warning">{t('archiveFlow.lock.unknownStack')}</p>;
        const sites = 'id' in entry ? uses.get(lockKey(entry)) : undefined;
        return (
          <div key={i} className="grid grid-cols-[1fr_1fr_8rem] items-start gap-2 py-1" data-state={row.state}>
            <LockValue item={row.before} index={row.from} />
            <LockValue item={row.after} index={row.to} />
            <div className="flex flex-col items-start">
              <span className={row.state === 'match' ? 'text-fg-muted' : 'text-warning'}>{t(`archiveFlow.lock.state.${row.state}`)}</span>
              {'id' in entry ? (
                <Button variant="link" size="xs" className="px-0" disabled={disabled} onClick={() => selectTemplate(entry.id)}>{t('archiveFlow.lock.findTemplate')}</Button>
              ) : (
                <Button variant="link" size="xs" className="px-0" disabled={disabled} onClick={() => useUiStore.setState({ dialog: null, resourcesOpen: true })}>{t('archiveFlow.lock.findStack')}</Button>
              )}
            </div>
            {!!sites?.length && (
              <div className="col-span-3 flex flex-wrap items-center gap-1 text-fg-muted">
                {t('archiveFlow.lock.usedIn')}
                {sites.map((site, j) => <Button key={j} variant="ghost" size="xs" disabled={disabled} onClick={() => locateMedia(site)}>{site.label}</Button>)}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

export function ProjectLockPanel({ refresh, disabled }: { refresh: number; disabled: boolean }) {
  const { t } = useTranslation();
  const revision = useProjectStore((s) => s.revision);
  const lock = useProjectStore((s) => s.dependencyLock);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const templates = useTemplateStore((s) => s.entries);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [open, setOpen] = useState<boolean>();
  const [retry, setRetry] = useState(0);
  const key = useMemo(() => ({ revision, stamp, refresh, lock, retry, templates }), [revision, stamp, refresh, lock, retry, templates]);
  const [checked, setChecked] = useState<{ key: typeof key; before: ReturnType<typeof useProjectStore.getState>; data: ProjectData; report: LockReport | null }>();
  useEffect(() => {
    const before = useProjectStore.getState();
    if (!key.lock || !before.template) return;
    const data = projectData(before);
    if (!data) return;
    let active = true;
    void checkProjectLock(data, before.template.ref, key.refresh > 0 || key.retry > 0).catch(() => null).then((report) => {
      if (active) setChecked({ key, before, data, report });
    });
    return () => { active = false; };
  }, [key]);
  if (!lock) return null;
  const view = checked?.key === key ? checked : undefined;
  const report = view?.report;
  const count = report?.issues.length ?? 0;
  const expanded = !!report && (open ?? count > 0);
  const adopt = async () => {
    if (!view || !report || busy || disabled) return;
    setBusy(true);
    setMessage('');
    try {
      const status = await adoptProjectLock(view.before, view.data, report.current);
      if (status === 'done') setMessage(t('archiveFlow.lock.adopted'));
      if (status === 'stale') {
        setMessage(t('archiveFlow.lock.stale'));
        setRetry((n) => n + 1);
      }
    } catch { setMessage(t('archiveFlow.lock.failed')); }
    finally { setBusy(false); }
  };
  return (
    <section className="mx-5 mb-2 shrink-0 rounded-lg bg-well px-2 py-1 text-xs" aria-busy={!view || busy} data-testid="project-lock-panel">
      <div className="flex flex-wrap items-center gap-1">
        <Button size="xs" variant="ghost" className={cn('mr-auto', !!count && 'text-warning')} aria-expanded={expanded}
          disabled={!report} onClick={() => setOpen(!expanded)} data-testid="project-lock-toggle">
          {t(!view ? 'archiveFlow.lock.loading' : !report ? 'archiveFlow.lock.failed' : count ? 'archiveFlow.lock.differences' : 'archiveFlow.lock.match', { issues: count })}
        </Button>
        {message && <span role="status" className="text-fg-muted">{message}</span>}
        {!!count && report && completeLock(report.current) && <Button size="xs" variant="secondary" disabled={busy || disabled} data-testid="project-lock-adopt" onClick={() => void adopt()}>{t('archiveFlow.lock.adopt')}</Button>}
      </div>
      {expanded && view && report && (
        <div className="max-h-[min(25vh,168px)] space-y-2 overflow-auto px-1 py-1">
          {!!count && <p className="text-fg-muted">{t('archiveFlow.lock.explain')}</p>}
          <LockRows report={report} data={view.data} disabled={busy || disabled} />
        </div>
      )}
    </section>
  );
}
