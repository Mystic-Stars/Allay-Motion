import type { VideoValue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { FilmStrip, PencilSimple, Plus, Trash, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ImportVideoResultSchema, type UserVideoInfo } from '../../../shared/videos';
import { useProjectStore } from '../../stores/projectStore';
import { refreshVideos, reverseVideo, useVideos } from './library';

type Edit = { id: string; kind: 'rename'; name: string } | { id: string; kind: 'remove' };
type VideoProps = { value: VideoValue; onChange(value: VideoValue): void; label: string; testId: string };

const details = (v: UserVideoInfo) => `${v.width} × ${v.height} · ${Number((v.fps.num / v.fps.den).toFixed(3))} fps · ${v.duration.toFixed(2)} s`;

/** 用户选取和管理视频的同一个入口。导入完成时若已关闭或切换工程，仅将文件留在库中。 */
function VideoLibrary({ current, pick, close }: { current: string | undefined; pick(id: string): void; close(): void }) {
  const { t } = useTranslation();
  const { list, loading, failed } = useVideos();
  const [query, setQuery] = useState('');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; };
  }, []);
  const search = query.trim().toLowerCase();
  const rows = list.filter((v) => v.name.toLowerCase().includes(search) || v.id.startsWith(search));
  const load = async () => {
    const epoch = useProjectStore.getState().epoch;
    setBusy(true);
    setError('');
    try {
      const result = ImportVideoResultSchema.parse(await window.allay.videos?.import());
      if ('canceled' in result) return;
      if (!result.ok) setError(t(`videoFlow.errors.${result.error}`));
      else {
        await refreshVideos();
        if (alive.current && useProjectStore.getState().epoch === epoch) pick(result.video.id);
      }
    } catch {
      setError(t('videoFlow.errors.unreadable'));
    } finally {
      setBusy(false);
    }
  };
  const save = async (change: Edit) => {
    setBusy(true);
    setError('');
    try {
      const ok = change.kind === 'rename' ? await window.allay.videos?.rename(change.id, change.name.trim()) : await window.allay.videos?.remove(change.id);
      if (ok) {
        setEdit(null);
        setQuery('');
        await refreshVideos();
      } else setError(t('videoFlow.errors.edit'));
    } catch {
      setError(t('videoFlow.errors.edit'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) { alive.current = false; close(); } }}>
      <DialogContent className="w-[510px] max-w-[92vw]" data-testid="video-library">
        <DialogTitle>{t('videoFlow.library')}</DialogTitle>
        <DialogDescription>{t('videoFlow.libraryHint')}</DialogDescription>
        <div className="flex gap-2">
          <Input value={query} onChange={(e) => setQuery(e.currentTarget.value)} aria-label={t('videoFlow.search')} placeholder={t('videoFlow.search')} disabled={!!edit || busy} className="min-w-0 flex-1" />
          <Button variant="secondary" onClick={() => void load()} disabled={!!edit || busy} data-testid="video-import">
            <Plus size={ICON.sm} />{t('videoFlow.import')}
          </Button>
        </div>
        <ul className="flex max-h-[min(40vh,320px)] min-h-20 flex-col gap-1 overflow-y-auto" aria-busy={busy || loading} aria-label={t('videoFlow.library')}>
          {rows.map((v) => {
            const action = edit?.id === v.id ? edit : null;
            return (
              <li key={v.id} className="flex min-w-0 items-center gap-1 rounded-md py-0.5 pr-1 hover:bg-control" data-testid="video-row">
                {action?.kind === 'rename' ? (
                  <form className="flex min-w-0 flex-1 gap-1" onSubmit={(e) => { e.preventDefault(); if (action.name.trim() && !busy) void save(action); }}
                    onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setEdit(null); } }}>
                    <Input autoFocus value={action.name} maxLength={200} aria-label={t('videoFlow.name')} onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setEdit({ ...action, name: e.currentTarget.value })} className="min-w-0 flex-1" data-testid="video-name" />
                    <Button variant="secondary" type="submit" disabled={busy || !action.name.trim()} data-testid="video-rename-confirm">{t('videoFlow.save')}</Button>
                    <Button variant="ghost" type="button" disabled={busy} onClick={() => setEdit(null)}>{t('videoFlow.cancel')}</Button>
                  </form>
                ) : action?.kind === 'remove' ? (
                  <>
                    <span className="min-w-0 flex-1 pl-2 text-xs break-words">{t('videoFlow.removeHint', { name: v.name })}</span>
                    <Button variant="ghost" autoFocus disabled={busy} onClick={() => setEdit(null)}>{t('videoFlow.cancel')}</Button>
                    <Button variant="destructive" disabled={busy} onClick={() => void save(action)} data-testid="video-remove-confirm">{t('videoFlow.remove')}</Button>
                  </>
                ) : (
                  <>
                    <Button variant="ghost" className="h-auto min-w-0 flex-1 justify-start py-1.5 text-left" onClick={() => pick(v.id)} aria-pressed={v.id === current} disabled={busy || !!edit} data-testid="video-pick">
                      <FilmStrip size={ICON.md} />
                      <span className="min-w-0">
                        <span className="block truncate text-foreground" title={v.name}>{v.name}</span>
                        <span className="num block truncate text-xs text-fg-muted">{details(v)}{v.hasAlpha && ` · ${t('videoFlow.alpha')}`}</span>
                      </span>
                    </Button>
                    <Button size="icon-sm" variant="ghost" disabled={busy || !!edit} aria-label={t('videoFlow.renameOne', { name: v.name })} title={t('videoFlow.renameOne', { name: v.name })} onClick={() => setEdit({ id: v.id, kind: 'rename', name: v.name })} data-testid="video-rename">
                      <PencilSimple size={ICON.sm} />
                    </Button>
                    <Button size="icon-sm" variant="ghost" disabled={busy || !!edit} aria-label={t('videoFlow.removeOne', { name: v.name })} title={t('videoFlow.removeOne', { name: v.name })} onClick={() => setEdit({ id: v.id, kind: 'remove' })} data-testid="video-remove">
                      <Trash size={ICON.sm} />
                    </Button>
                  </>
                )}
              </li>
            );
          })}
          {!loading && !failed && !busy && !rows.length && <li className="py-6 text-center text-sm text-fg-muted">{t(search ? 'videoFlow.noMatch' : 'videoFlow.empty')}</li>}
        </ul>
        {(loading || busy) && <p role="status" className="text-xs text-fg-muted">{t(busy && !edit ? 'videoFlow.importing' : 'videoFlow.loading')}</p>}
        {(error || failed) && <p role="alert" className="text-xs text-danger">{error || t('videoFlow.errors.read')}</p>}
        <div className="flex justify-end gap-2">
          {failed && <Button variant="secondary" onClick={() => void refreshVideos()}>{t('videoFlow.retry')}</Button>}
          <Button variant="secondary" onClick={close} data-testid="video-library-close">{t('videoFlow.close')}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function VideoField({ value, onChange, label, testId }: VideoProps) {
  const { t } = useTranslation();
  const { list, loading, failed } = useVideos();
  const [open, setOpen] = useState(false);
  const info = list.find((v) => v.id === value?.id);
  const selected = info?.name ?? (value ? t(loading ? 'videoFlow.loading' : failed ? 'videoFlow.errors.read' : 'videoFlow.missing') : t('videoFlow.choose'));
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid={testId}>
      <div className="flex min-w-0 items-center gap-1">
        <Button variant="secondary" className="min-w-0 flex-1 justify-start px-2" onClick={() => setOpen(true)} aria-label={`${label} · ${selected}`} title={selected} data-testid={`${testId}-select`}>
          <FilmStrip size={ICON.sm} /><span className="truncate">{selected}</span>
        </Button>
        {value && <Button variant="ghost" size="icon-sm" onClick={() => onChange(null)} aria-label={t('videoFlow.clear')} title={t('videoFlow.clear')} data-testid={`${testId}-clear`}><X size={ICON.sm} /></Button>}
      </div>
      {value && (
        <>
          {info && <p className="num text-xs leading-snug text-fg-muted" data-testid={`${testId}-info`}>{details(info)}</p>}
          {!info && !loading && !failed && <p className="text-xs text-fg-muted">{t('videoFlow.missingHint', { id: value.id.slice(0, 12) })}</p>}
          <ScrubNumberField value={value.offset} step={0.01} decimals={4} unit="s" label={t('videoFlow.offset')} lead={t('videoFlow.offset')} commitOnBlur testId={`${testId}-offset`} onChange={(offset) => onChange({ ...value, offset })} />
          <ScrubNumberField value={value.speed} step={0.05} decimals={3} unit="×" label={t('videoFlow.speed')} lead={t('videoFlow.speed')} commitOnBlur testId={`${testId}-speed`} onChange={(speed) => onChange({ ...value, speed })} />
          <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
            <label className="inline-flex min-h-6 items-center gap-1 text-fg-muted">
              <Switch aria-label={t('videoFlow.loop')} checked={value.loop} onCheckedChange={(loop) => onChange({ ...value, loop })} data-testid={`${testId}-loop`} />
              {t('videoFlow.loop')}
            </label>
            <Button size="xs" variant="secondary" disabled={!info} onClick={() => info && onChange(reverseVideo(value, info))} data-testid={`${testId}-reverse`}>{t(value.speed < 0 ? 'videoFlow.forward' : 'videoFlow.reverse')}</Button>
          </div>
          <p className="text-xs leading-snug text-fg-subtle">{t('videoFlow.playbackHint')}</p>
        </>
      )}
      {open && <VideoLibrary current={value?.id} close={() => setOpen(false)} pick={(id) => {
        if (id !== value?.id) onChange(value ? { ...value, id } : { id, loop: false, offset: 0, speed: 1 });
        setOpen(false);
      }} />}
    </div>
  );
}
