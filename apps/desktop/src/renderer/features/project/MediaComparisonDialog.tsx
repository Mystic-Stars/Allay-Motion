import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { Spinner } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { cn } from '@allay/ui/lib/utils';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../stores/projectStore';
import { FACTS, mediaSnapshot, missingBindings, type MediaSnapshot } from './media-comparison';
import { currentReview, type MediaReview, type ReviewScope } from './media-operations';
import type { MediaPixels } from './media-poster';

function Poster({ pixels, label }: { pixels: MediaPixels; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (ctx) ctx.putImageData(new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height), 0, 0);
  }, [pixels]);
  return <canvas ref={ref} width={pixels.width} height={pixels.height} aria-label={label} className="h-full w-full object-contain [image-rendering:pixelated]" />;
}

function Snapshot({ side, snapshot }: { side: 'before' | 'after'; snapshot: MediaSnapshot }) {
  const { t } = useTranslation();
  return (
    <div className="min-w-0" data-testid={'media-' + side}>
      <div className="mb-2 flex min-w-0 items-baseline gap-2">
        <span className="shrink-0 text-xs text-fg-muted">{t(`mediaFlow.compare.${side}`)}</span>
        <span className="truncate font-medium" title={snapshot.name}>{snapshot.name}</span>
      </div>
      <div className="flex h-32 items-center justify-center rounded-lg bg-well p-1 text-center text-xs leading-relaxed text-fg-muted">
        {snapshot.poster ? <Poster pixels={snapshot.poster} label={snapshot.name} /> : t(snapshot.unavailable && side === 'before' ? 'mediaFlow.compare.offline' : 'mediaFlow.compare.noImage')}
      </div>
    </div>
  );
}

interface Props {
  review: MediaReview;
  busy: boolean;
  allowShared: boolean;
  cancel(): void;
  approve(selection: ReadonlySet<number>, scope: ReviewScope, shared: boolean): void;
}
type Pair = { index: number; before: MediaSnapshot; after: MediaSnapshot };

/** 两边读取完才给出确认。通过检查器发起时只改当前层，改共用库必须再明确确认一次。 */
export function MediaComparisonDialog({ review, busy, allowShared, cancel, approve }: Props) {
  const { t } = useTranslation();
  const { rows, layerId } = review;
  const [selected, setSelected] = useState(() => new Set(rows.map((_, index) => index)));
  const [index, setIndex] = useState(0);
  const [scope, setScope] = useState<ReviewScope>(layerId ? 'layer' : 'project');
  const [confirmed, setConfirmed] = useState(false);
  const [pair, setPair] = useState<Pair | null>(null);
  const [unavailable, setUnavailable] = useState(() => new Set<number>());
  const stale = useProjectStore((s) => s.epoch !== review.before.epoch || s.revision !== review.before.revision);
  const item = rows[index]!.item;
  const disabled = busy || stale || !currentReview(review);
  useEffect(() => {
    let active = true;
    const read = async (side: 'before' | 'after'): Promise<MediaSnapshot> => {
      try { return await mediaSnapshot(review, index, side); }
      catch { return { name: item.name, unavailable: true, facts: {} }; }
    };
    void Promise.all([read('before'), read('after')]).then(([before, after]) => {
      if (!active) return;
      setPair({ index, before, after });
      setUnavailable((list) => {
        if (list.has(index) === !!after.unavailable) return list;
        const next = new Set(list);
        if (after.unavailable) next.add(index);
        else next.delete(index);
        return next;
      });
    });
    return () => { active = false; };
  }, [index, item, review]);
  const shown = pair?.index === index ? pair : null;
  const shared = scope === 'library';
  const doc = review.before.template?.animation?.doc;
  const mismatch = shown && doc && shown.after.model ? missingBindings(doc, item, scope, shown.after, layerId) : null;
  const uses = scope === 'layer' ? item.uses.filter((u) => u.layerId === layerId && !u.coverVersion) : item.uses;
  const libraryOption = !!review.model?.preview.originalHash && allowShared;
  const scopes: ReviewScope[] = [...(layerId ? ['layer' as const] : []), 'project', ...(libraryOption ? ['library' as const] : [])];
  const count = selected.size;
  const badSelection = [...unavailable].some((i) => selected.has(i));
  const canApply = !disabled && count > 0 && !!shown && !badSelection && (!shared || confirmed);
  return (
    <Dialog open onOpenChange={(open) => { if (!open && !busy) cancel(); }}>
      <DialogContent closeLabel={t('common.close')} showClose={!busy} className="h-[608px] w-[860px] gap-0 p-0" data-testid="media-comparison">
        <div className="shrink-0 space-y-1.5 px-5 pt-5 pr-12 pb-3">
          <DialogTitle>{t('mediaFlow.compare.title')}</DialogTitle>
          <DialogDescription className="text-xs">
            {review.model ? t('mediaFlow.compare.modelIntro') : review.adopt ? t('mediaFlow.compare.adoptIntro') : t('mediaFlow.compare.intro')}
          </DialogDescription>
        </div>
        <div className="flex min-h-0 flex-1 border-y border-divider">
          {rows.length > 1 && (
            <div className="w-[224px] shrink-0 overflow-y-auto border-r border-divider p-2">
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setSelected(new Set(count === rows.length ? [] : rows.map((_, i) => i)))}>
                {t(count === rows.length ? 'mediaFlow.compare.clear' : 'mediaFlow.compare.selectAll')}
              </Button>
              {rows.map((row, i) => (
                <div className={cn('flex h-10 items-center gap-2 rounded-lg px-2', i === index && 'bg-control')} key={i}>
                  <Switch aria-label={row.item.name} checked={selected.has(i)} disabled={busy} data-testid={'media-include-' + i} onCheckedChange={(on) => {
                    const copy = new Set(selected);
                    if (on) copy.add(i); else copy.delete(i);
                    setSelected(copy);
                  }} />
                  <button type="button" className={cn('h-8 min-w-0 flex-1 truncate text-left text-xs', unavailable.has(i) && 'text-danger')} aria-pressed={i === index} disabled={busy}
                    title={row.item.name} onClick={() => setIndex(i)}>{row.item.name}</button>
                </div>
              ))}
            </div>
          )}
          <div className="min-w-0 flex-1 space-y-3 overflow-y-auto p-4" aria-busy={!shown}>
            {!shown && <div role="status" className="flex items-center gap-2 text-fg-muted"><Spinner />{t('mediaFlow.checking')}</div>}
            {shown && <>
              <div className="grid grid-cols-2 gap-3">
                <Snapshot side="before" snapshot={shown.before} />
                <Snapshot side="after" snapshot={shown.after} />
              </div>
              {shown.after.unavailable && <p className="text-xs text-danger" role="alert">{t('mediaFlow.compare.unreadable')}</p>}
              {item.kind === 'model' && <p className="text-xs text-fg-muted">{t('mediaFlow.compare.poster')}</p>}
              {item.kind === 'image' && !item.hash && item.status === 'missing' && <p className="text-xs text-warning">{t('mediaFlow.compare.noDigest')}</p>}
              <dl className="space-y-1 text-xs" data-testid="media-compare-facts">
                {FACTS.map((key) => {
                  const before = shown.before.facts[key], after = shown.after.facts[key];
                  if (!before && !after) return null;
                  return (
                    <div className="grid min-h-5 grid-cols-[90px_1fr_1fr] items-baseline gap-2" key={key}>
                      <dt className="text-fg-muted">{t(`mediaFlow.compare.facts.${key}`)}</dt>
                      {[before, after].map((value, i) => (
                        <dd key={i} className={cn('min-w-0 truncate select-text', key === 'hash' && 'num', before !== after && i === 1 && 'font-medium text-primary-text')} title={value}>
                          {value && key === 'hash' ? value.slice(0, 12) + '…' : value ?? '—'}
                        </dd>
                      ))}
                    </div>
                  );
                })}
              </dl>
              {!!mismatch?.clips.length && <p className="text-xs text-warning" data-testid="media-missing-clips">{t('mediaFlow.compare.noClips', { names: mismatch.clips.join(', ') })}</p>}
              {!!mismatch?.bones.length && <p className="text-xs text-warning" data-testid="media-missing-bones">{t('mediaFlow.compare.noBones', { names: mismatch.bones.join(', ') })}</p>}
              {!!shown.after.model?.skipped && <p className="text-xs text-warning">{t('mediaFlow.compare.unsupported', { count: shown.after.model.skipped })}</p>}
            </>}
            <div className="space-y-1.5" data-testid="media-compare-uses">
              <div className="text-xs font-medium">{t('mediaFlow.compare.affected', { count: uses.length })}</div>
              <p className="text-xs leading-relaxed break-words text-fg-muted">{uses.map((u) => u.label).join(' · ')}</p>
            </div>
          </div>
        </div>
        <div className="shrink-0 space-y-2 px-5 py-3">
          {scopes.length > 1 && (
            <div className="flex items-center gap-2">
              <span className="text-xs text-fg-muted">{t('mediaFlow.compare.scope')}</span>
              {scopes.map((option) => (
                <Button key={option} variant={option === scope ? 'secondary' : 'ghost'} aria-pressed={scope === option} disabled={disabled}
                  onClick={() => { setScope(option); setConfirmed(false); }} data-testid={'media-scope-' + option}>
                  {t(`mediaFlow.compare.scopeName.${option}`)}
                </Button>
              ))}
            </div>
          )}
          {shared && <label className="flex min-h-8 items-center gap-3 text-xs leading-relaxed text-danger">
            <Switch checked={confirmed} onCheckedChange={setConfirmed} disabled={disabled} data-testid="media-confirm-shared" aria-label={t('mediaFlow.compare.globalWarning')} />
            {t('mediaFlow.compare.globalWarning')}
          </label>}
          <div className="flex items-center gap-3">
            <p role="status" className="min-w-0 flex-1 text-xs text-fg-muted">
              {stale ? t('mediaFlow.stale') : badSelection ? t('mediaFlow.compare.unreadable') : review.unmatched ? t('mediaFlow.compare.unmatched', { count: review.unmatched }) :
                review.limited ? t('mediaFlow.limited') : t(`mediaFlow.compare.scopeHint.${scope}`)}
            </p>
            <Button size="lg" variant="ghost" disabled={busy} onClick={cancel} data-testid="media-cancel">{t('common.cancel')}</Button>
            <Button size="lg" variant={shared ? 'destructive' : 'secondary'} disabled={!canApply}
              onClick={() => approve(selected, scope, confirmed)} data-testid="media-confirm">
              {busy && <Spinner />}
              {t(shared ? 'mediaFlow.compare.replaceShared' : 'mediaFlow.compare.apply', { count })}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
