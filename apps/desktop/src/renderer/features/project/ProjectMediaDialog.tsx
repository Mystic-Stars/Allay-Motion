import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { Input, Spinner } from '@allay/ui/components/misc';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ArrowsClockwise, CheckCircle, FolderOpen, LinkSimple, MagnifyingGlass, Warning } from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectMediaItem, ProjectMediaRef, ProjectMediaReplacement } from '../../../shared/project-media';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { useUiStore } from '../../stores/uiStore';
import { focusedMedia, inspectProjectMedia, type MediaVariant } from './media';
import { acceptCurrentMedia, canReplace, folderTarget, locateMedia, relinkFolder, replaceMedia, type MediaOperation } from './media-operations';

const keyOf = (item: Pick<ProjectMediaRef, 'kind' | 'id'>) => item.kind + ':' + item.id;
const needsWork = (item: ProjectMediaItem) => item.status === 'missing' || item.status === 'changed';
const order = { missing: 0, changed: 1, unverified: 2, ok: 3 };

interface ExportLink {
  focus: Pick<ProjectMediaRef, 'kind' | 'id'>;
  variants: readonly MediaVariant[];
  onRelink(changes: ProjectMediaReplacement[]): void;
  onReturn(index?: number): void;
}

const exitToEditor = () => useUiStore.getState().openDialog(null);

/** 预检入口嵌在导出框里。关闭时返回上层，只有明确定位图层、参数或光影时才回编辑器。 */
export function ProjectMediaDialog({ fromExport }: { fromExport?: ExportLink }) {
  const { t, i18n } = useTranslation();
  const [selection, setSelection] = useState(() => {
    const focus = fromExport?.focus ?? focusedMedia();
    return focus ? keyOf(focus) : null;
  });
  const [query, setQuery] = useState('');
  const [problems, setProblems] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [visible, setVisible] = useState(200);
  const revision = useProjectStore((s) => s.revision);
  const invalidDraft = useProjectStore((s) => !!s.template?.animation?.issues.length);
  const stamp = useResourceStore((s) => s.state?.stamp);
  const variants = fromExport?.variants;
  const key = useMemo(() => ({ revision, stamp, refresh, language: i18n.language, variants }), [revision, stamp, refresh, i18n.language, variants]);
  const [state, setState] = useState<{ key: typeof key; items: ProjectMediaItem[]; failed?: boolean } | null>(null);
  useEffect(() => {
    let alive = true;
    void inspectProjectMedia(undefined, undefined, key.variants).then((items) => {
      if (alive) setState({ key, items: items.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name)) });
    }).catch(() => {
      if (alive) setState({ key, items: [], failed: true });
    });
    return () => { alive = false; };
  }, [key]);
  const loading = state?.key !== key;
  const items = !loading && state ? state.items : [];
  const count = items.filter(needsWork).length;
  const targets = items.map(folderTarget).filter((r) => r !== null);
  const term = query.trim().toLowerCase();
  const rows = items.filter((item) => (!problems || needsWork(item)) && (!term || [item.name, item.id, t(`mediaFlow.kind.${item.kind}`), ...item.uses.map((u) => u.label)].some((value) => value.toLowerCase().includes(term))));
  const selected = rows.find((item) => keyOf(item) === selection) ?? rows[0];
  const disabled = busy || loading || invalidDraft;
  const close = () => fromExport ? fromExport.onReturn() : exitToEditor();
  const closeLabel = t(fromExport ? 'delivery.check.returnToExport' : 'common.close');
  const run = async (job: () => Promise<MediaOperation>) => {
    if (disabled) return;
    setBusy(true);
    setMessage('');
    try {
      const r = await job();
      if (r.status === 'canceled') return;
      if (r.status === 'ok') {
        if (r.replacements?.length) fromExport?.onRelink(r.replacements);
        setMessage(t(r.count ? 'mediaFlow.done' : 'mediaFlow.noMatch', { count: r.count }) + (r.limited ? ' ' + t('mediaFlow.limited') : ''));
      } else setMessage(t(`mediaFlow.${r.status}`));
    } catch {
      setMessage(t('mediaFlow.failed'));
    } finally {
      setBusy(false);
      setRefresh((r) => r + 1);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) close(); }}>
      <DialogContent className="h-[570px] w-[840px] gap-0 p-0" closeLabel={t('common.close')} showClose={!busy} data-testid="project-media-dialog">
        <div className="flex shrink-0 items-baseline gap-3 px-5 pt-5 pr-12 pb-3">
          <DialogTitle className="pr-0">{t('mediaFlow.title')}</DialogTitle>
          <DialogDescription className="text-xs">{t('mediaFlow.summary', { total: items.length, count })}</DialogDescription>
        </div>
        <div className="flex shrink-0 items-center gap-2 px-5 pb-3">
          <div className="relative min-w-0 flex-1">
            <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-fg-subtle" size={ICON.sm} />
            <Input className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('mediaFlow.search')} aria-label={t('mediaFlow.search')} data-testid="media-search" />
          </div>
          <Button variant={problems ? 'secondary' : 'ghost'} aria-pressed={problems} onClick={() => setProblems(!problems)} data-testid="media-problems">
            {t('mediaFlow.onlyProblems')}
          </Button>
          <Button variant="ghost" disabled={busy} onClick={() => { setRefresh((v) => v + 1); setMessage(''); }} data-testid="media-refresh">
            <ArrowsClockwise size={ICON.sm} /> {t('mediaFlow.refresh')}
          </Button>
        </div>
        <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] border-y border-divider" aria-busy={busy || loading}>
          <div className="overflow-y-auto border-r border-divider bg-well p-2" role="group" aria-label={t('mediaFlow.title')}>
            {!rows.length && <p className="flex items-center gap-2 px-3 py-4 text-sm text-fg-muted" role="status">
              {loading && <Spinner />}
              {t(loading ? 'mediaFlow.checking' : state?.failed ? 'mediaFlow.checkFailed' : items.length ? 'mediaFlow.emptyFilter' : 'mediaFlow.empty')}
            </p>}
            {rows.slice(0, visible).map((item) => (
              <button key={keyOf(item)} type="button" className={cn('flex min-h-12 w-full items-center gap-2 rounded-md px-3 py-1.5 text-left hover:bg-control', selected === item && 'bg-control')}
                aria-pressed={selected === item} disabled={busy} onClick={() => setSelection(keyOf(item))} data-testid={'media-item-' + item.kind} data-status={item.status}>
                {needsWork(item) ? <Warning size={ICON.md} className="shrink-0 text-warning" /> : item.status === 'ok' ? <CheckCircle size={ICON.md} className="shrink-0 text-fg-muted" /> : <MagnifyingGlass size={ICON.md} className="shrink-0 text-fg-muted" />}
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium" title={item.name}>{item.name}</span>
                  <span className="block truncate text-xs text-fg-muted">{t(`mediaFlow.kind.${item.kind}`)} · {t('mediaFlow.uses', { count: item.uses.length })}</span>
                </span>
                <span className={cn('text-xs text-fg-muted', needsWork(item) && 'text-warning')}>{t(item.needsPermission ? 'mediaFlow.needsPermission' : `mediaFlow.status.${item.status}`)}</span>
              </button>
            ))}
            {rows.length > visible && <Button variant="ghost" className="w-full" onClick={() => setVisible((n) => n + 200)}>{t('mediaFlow.more')}</Button>}
          </div>
          {selected && (
            <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-4">
              <h3 className="text-base font-medium break-all">{selected.name}</h3>
              {needsWork(selected) && <p className="text-xs leading-relaxed text-fg-muted">
                {t(selected.needsPermission ? 'mediaFlow.permissionHelp' : selected.status === 'changed' ? 'mediaFlow.changedHelp' : `mediaFlow.fallback.${selected.kind}`)}
              </p>}
              {selected.previewOnly && <p className="text-xs text-fg-muted">{t('mediaFlow.previewOnly')}</p>}
              <div className="flex flex-wrap gap-2">
                {selected.currentHash && <Button variant="secondary" disabled={disabled} onClick={() => void run(() => acceptCurrentMedia(selected))} data-testid="media-adopt">
                  {t('mediaFlow.accept')}
                </Button>}
                {selected.matchedId && <Button variant="secondary" disabled={disabled} onClick={() => void run(() => replaceMedia(selected, true))} data-testid="media-restore">
                  {t('mediaFlow.restore')}
                </Button>}
                {canReplace(selected) && <Button variant="secondary" disabled={disabled} onClick={() => void run(() => replaceMedia(selected))} data-testid="media-replace">
                  <LinkSimple size={ICON.sm} /> {t(needsWork(selected) ? 'mediaFlow.relink' : 'mediaFlow.replace')}
                </Button>}
                {selected.kind === 'shader' && <Button variant="secondary" disabled={busy} onClick={() => { exitToEditor(); requestAnimationFrame(() => document.querySelector<HTMLButtonElement>('[data-testid="shaders-button"]')?.click()); }}>
                  {t('shaders.title')}
                </Button>}
              </div>
              <p className="text-xs leading-relaxed text-fg-muted">{t('mediaFlow.affected', { count: selected.uses.length })}</p>
              <div className="space-y-0.5">
                {selected.uses.map((use, index) => (
                  <Button key={index} variant="ghost" size="sm" className="w-full justify-start" disabled={busy || selected.kind === 'shader'} title={use.label}
                    onClick={() => {
                      if (fromExport && 'variantIndex' in use && typeof use.variantIndex === 'number') fromExport.onReturn(use.variantIndex);
                      else locateMedia(use);
                    }} data-testid="media-locate">
                    <MagnifyingGlass size={ICON.sm} className="shrink-0" /><span className="truncate">{use.label}</span>
                  </Button>
                ))}
              </div>
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-3 px-5 py-4">
          <p className="min-w-0 flex-1 text-xs leading-relaxed text-fg-muted" role="status" data-testid="media-status">
            {busy ? t('mediaFlow.working') : invalidDraft ? t('mediaFlow.draft') : message || t('mediaFlow.folderHint')}
          </p>
          <Button variant="secondary" disabled={disabled || !targets.length} onClick={() => void run(() => relinkFolder(targets))} data-testid="media-relink-folder">
            {busy ? <Spinner /> : <FolderOpen size={ICON.sm} />} {t('mediaFlow.folder')}
          </Button>
          <Button variant={fromExport ? 'secondary' : 'ghost'} disabled={busy} onClick={close} data-testid="media-close">{closeLabel}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
