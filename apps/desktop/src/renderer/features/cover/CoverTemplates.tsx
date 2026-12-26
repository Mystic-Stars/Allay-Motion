// 左栏和新建对话框共用同一份目录。浏览和放大都不改工程，选好以后才建文档或写入一次撤销。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input, Spinner, ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Switch } from '@allay/ui/components/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CaretLeft, CaretRight, MagnifyingGlass, X } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { coverSearchKeys, isPopularCover, type CoverLayout } from '../../../shared/animation/cover-catalog';
import { COVER_GROUPS, COVER_IDS, COVER_LAYOUTS, personalParts, type CoverLayoutId } from '../../../shared/animation/cover-layouts';
import { hasCoverBackground, type CoverPlacement } from '../../../shared/animation/cover-merge';
import type { AnimationDoc } from '../../../shared/animation/schema';
import { dispatch, trigger } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { normalizeText } from '../gallery/library';
import { coverVanilla, placeLayout, requestLayoutPreview } from './layout-preview';

interface Size {
  width: number;
  height: number;
}

interface PreviewFrame {
  doc: AnimationDoc;
  fps: number;
  stamp: string;
}

interface ImageProps extends Size {
  id: CoverLayoutId;
  large?: boolean;
  /** 通用样式的小图可给独立缓存键；含工程数据的图不传键。 */
  doc?: AnimationDoc;
  keyId?: string;
  frame?: PreviewFrame;
  onReady?(frame: PreviewFrame): void;
}

export function LayoutImage({ id, width, height, large = false, doc, keyId, frame, onReady }: ImageProps) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  // 字效样张自带完整文档，不需要等原版三维布景的探测。
  const vanilla = useResourceStore((s) => doc && keyId ? false : coverVanilla(s.state));
  const ref = useRef<HTMLCanvasElement>(null);
  const [attempt, setAttempt] = useState(0);
  const source = frame?.doc ?? doc;
  const key = [id, locale, width, height, large, stamp, attempt, vanilla, keyId].join('/');
  const [result, setResult] = useState<{ key: string; ok: boolean; source?: AnimationDoc; issue?: string }>();
  const done = result?.key === key && result.source === source;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || vanilla === null) return;
    let cancel: (() => void) | undefined;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) {
        cancel?.();
        cancel = undefined;
      } else if (!cancel) {
        cancel = requestLayoutPreview({ id, width, height, large, locale, stamp, vanilla, doc: source, keyId, fps: frame?.fps ?? 60 }, (image, issue) => {
          observer.disconnect();
          if (image) {
            canvas.width = image.width;
            canvas.height = image.height;
            canvas.getContext('2d')?.putImageData(image, 0, 0);
            if (frame) onReady?.(frame);
          }
          setResult({ key, source, ok: !!image, issue });
        });
      }
    }, { rootMargin: '140px 0px' });
    observer.observe(canvas);
    return () => { observer.disconnect(); cancel?.(); };
  }, [id, width, height, large, locale, stamp, key, source, keyId, frame, vanilla, onReady]);

  return (
    <span className="relative flex size-full items-center justify-center overflow-hidden rounded-md bg-well" aria-busy={!done}>
      <canvas ref={ref} aria-hidden="true" className={cn('size-full object-contain', !done && 'opacity-0')} />
      {!done && <span className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-fg-muted">
        {large ? <Spinner /> : <span aria-hidden className="allay-breathe absolute inset-0 bg-skeleton" />}
        <span className={large || keyId ? 'relative' : 'sr-only'}>{t('cover.library.loading')}</span>
      </span>}
      {done && !result.ok && (
        <span className="absolute flex max-w-full flex-col items-center gap-1 px-2 text-center text-xs wrap-anywhere text-fg-muted">
          {result.issue ?? t('cover.library.failed')}
          {large && <Button variant="secondary" size="sm" onClick={() => setAttempt((n) => n + 1)}>{t('cover.library.retry')}</Button>}
        </span>
      )}
    </span>
  );
}

interface BrowserProps extends Size {
  selected?: CoverLayoutId;
  onChoose(id: CoverLayoutId, visible: CoverLayoutId[]): void;
  dialog?: boolean;
}

export function CoverBrowser({ width, height, selected, onChoose, dialog = false }: BrowserProps) {
  const { t, i18n } = useTranslation();
  const vanilla = useResourceStore((s) => coverVanilla(s.state));
  const [query, setQuery] = useState('');
  const [group, setGroup] = useState('all');
  const [focused, setFocused] = useState<CoverLayoutId>();
  const search = useRef<HTMLInputElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  // 搜索同时匹配标题的每一行、人物动作和原版装备。建一次索引，输入时不重复查文案表。
  const index = useMemo(() => new Map(COVER_IDS.map((id) => {
    const layout: CoverLayout = COVER_LAYOUTS[id];
    const keys = coverSearchKeys(id);
    const parts = [id, ...layout.actors.flatMap((a) => [a.main, a.off, a.armor]),
      ...['zh-CN', 'en'].flatMap((lng) => keys.map((k) => i18n.t(k, { lng })))];
    return [id, normalizeText(parts.join(' ')).replaceAll('_', ' ')] as const;
  })), [i18n]);
  const words = normalizeText(query).replaceAll('_', ' ').split(/\s+/).filter(Boolean);
  const visible = COVER_IDS.filter((id) => {
    const layout = COVER_LAYOUTS[id];
    if (group === 'popular' ? !isPopularCover(id) : group !== 'all' && group !== layout.group) return false;
    if (!words.length) return true;
    return words.every((word) => index.get(id)!.includes(word));
  });
  const focus = (i: number) => grid.current?.querySelectorAll('button')[i]?.focus();
  useEffect(() => { grid.current?.scrollTo(0, 0); }, [query, group]);
  const tabStop = focused && visible.includes(focused) ? focused : selected && visible.includes(selected) ? selected : visible[0];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2" data-testid="cover-library">
      <div className={cn('flex shrink-0 gap-2', !dialog && 'flex-col px-2.5')}>
        <div className="relative flex-1">
          <MagnifyingGlass size={ICON.sm} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle" aria-hidden />
          <Input ref={search} id={dialog ? 'new-cover-search' : 'gallery-search'} data-testid="cover-search" className="h-7 pr-8 pl-8"
            placeholder={t('cover.library.search')} aria-label={t('cover.library.search')} value={query} onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown' || e.key === 'Enter') { e.preventDefault(); focus(0); }
              if (e.key === 'Escape' && query) { e.stopPropagation(); e.preventDefault(); setQuery(''); }
            }} />
          {query && <Button type="button" variant="ghost" size="icon-sm" className="absolute top-1/2 right-0.5 -translate-y-1/2" aria-label={t('gallery.clearSearch')} onClick={() => { setQuery(''); search.current?.focus(); }}><X size={ICON.sm} /></Button>}
        </div>
        <div className="flex items-center justify-between gap-2">
          <Select value={group} onValueChange={(v) => v && setGroup(v)}>
            <SelectTrigger className="h-7 gap-1 px-2 text-xs" aria-label={t('cover.library.filter')} data-testid="cover-group">
              <SelectValue>{t(`cover.library.groups.${group}`)}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {['all', 'popular', ...COVER_GROUPS].map((g) => (
                <SelectItem key={g} value={g} data-testid={`cover-group-${g}`}>{t(`cover.library.groups.${g}`)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="num text-xs whitespace-nowrap text-fg-subtle" role="status" data-testid="cover-count">{t('cover.library.count', { count: visible.length })}</span>
        </div>
      </div>
      {!dialog && vanilla === false && (
        <p className="px-2.5 text-xs text-fg-subtle">
          {t('cover.library.offline')}{' '}
          <button type="button" className="text-primary-text hover:underline" data-testid="cover-assets" onClick={() => trigger('resources')}>{t('cover.library.resources')}</button>
        </p>
      )}
      {visible.length === 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 px-3 text-center text-sm text-fg-muted">
          <span>{t('cover.library.empty')}</span>
          <Button variant="secondary" size="sm" type="button" onClick={() => { setQuery(''); setGroup('all'); search.current?.focus(); }}>{t('cover.library.clear')}</Button>
        </div>
      ) : (
        <div ref={grid} className={cn('grid min-h-0 grid-cols-2 content-start overflow-y-auto pt-1 pb-3', dialog ? 'gap-3 px-1.5' : 'gap-x-2 gap-y-2.5 px-2.5')} data-testid="cover-list">
          {visible.map((id, i) => (
            <button type="button" key={id} data-testid={`cover-card-${id}`} aria-pressed={dialog ? selected === id : undefined} aria-haspopup={dialog ? undefined : 'dialog'}
              title={`${t(`cover.library.names.${id}`)} · ${t(`cover.library.groups.${COVER_LAYOUTS[id].group}`)}`}
              tabIndex={tabStop === id ? 0 : -1} onFocus={() => setFocused(id)}
              className="group flex min-w-0 scroll-my-2 flex-col gap-1 rounded-md text-left focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-1 focus-visible:outline-none"
              onClick={() => onChoose(id, visible)}
              onKeyDown={(e) => {
                const page = 2 * Math.max(1, Math.floor((grid.current?.clientHeight ?? 0) / e.currentTarget.offsetHeight));
                const next = { ArrowLeft: i - 1, ArrowRight: i + 1, ArrowUp: i - 2, ArrowDown: i + 2, PageUp: i - page, PageDown: i + page, Home: 0, End: visible.length - 1 }[e.key];
                if (next === undefined) return;
                e.preventDefault();
                e.stopPropagation();
                if (next < 0 && e.key === 'ArrowUp') search.current?.focus();
                else focus(Math.max(0, Math.min(visible.length - 1, next)));
              }}>
              <span className={cn('block w-full rounded-md transition-shadow duration-(--dur-1)', selected === id ? 'ring-2 ring-primary' : 'group-hover:ring-2 group-hover:ring-fg-subtle')}
                style={{ aspectRatio: Math.max(1, Math.min(2, width / height)) }}>
                <LayoutImage id={id} width={width} height={height} />
              </span>
              <span className={cn('w-full truncate text-xs font-medium', selected === id ? 'text-primary-text' : 'text-foreground')}>
                {t(`cover.library.names.${id}`)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

interface Preview {
  id: CoverLayoutId;
  visible: CoverLayoutId[];
  revision: number;
  doc: AnimationDoc;
  canKeep: boolean;
  skin: ReturnType<typeof personalParts>['skin'];
}

const modes = ['replace', 'keep', 'overlay'] as const;
const hints = { replace: 'replace', keep: 'keepHint', overlay: 'overlayHint' } as const;

function LayoutDialog({ preview, close }: { preview: Preview; close(): void }) {
  const { t, i18n } = useTranslation();
  const { doc, visible, revision, canKeep, skin } = preview;
  const output = useProjectStore((s) => s.output);
  const stale = useProjectStore((s) => s.revision !== revision || !!s.template?.animation?.issues.length);
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const vanilla = useResourceStore((s) => coverVanilla(s.state));
  const [layout, setLayout] = useState(preview.id);
  const [mode, setMode] = useState<CoverPlacement>('replace');
  const [keepSkin, setKeepSkin] = useState(skin?.source === 'user');
  const [ready, setReady] = useState<PreviewFrame>();
  const [blocked, setBlocked] = useState(false);
  const locale = i18n.language;
  // 只有当前选项、素材版本和工程快照都已画好时才能提交。切换时不能拿上一张的完成状态。
  const frame = useMemo(() => {
    if (stale || vanilla === null) return null;
    try {
      const next = placeLayout(doc, output, { layout, mode, keepSkin, vanilla, locale });
      return { doc: next, fps: output.fps, stamp };
    } catch {
      return null;
    }
  }, [stale, vanilla, doc, output, layout, mode, keepSkin, locale, stamp]);

  const step = (by: number) => {
    setBlocked(false);
    setLayout(visible[(visible.indexOf(layout) + by + visible.length) % visible.length]!);
  };
  const apply = async () => {
    if (!frame || frame !== ready) return;
    const ok = await dispatch('coverApplyLayout', { layout, revision, mode, keepSkin, stamp: frame.stamp, locale }).catch(() => false);
    if (ok) close();
    else setBlocked(true);
  };
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="w-[800px] gap-3" data-testid="cover-layout-preview" closeLabel={t('anim.menu.cancel')} onKeyDown={(e) => {
        if (!e.defaultPrevented && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
          e.preventDefault();
          step(e.key === 'ArrowLeft' ? -1 : 1);
        }
        if (e.key !== 'Escape') e.stopPropagation();
      }}>
        <DialogTitle aria-live="polite">{t(`cover.library.names.${layout}`)}</DialogTitle>
        <div className="flex h-[min(53vh,428px)] min-h-0 items-center justify-center rounded-md bg-well">
          {frame ? (
            <LayoutImage id={layout} width={output.width} height={output.height} frame={frame} onReady={setReady} large />
          ) : vanilla === null && !stale ? <Spinner label={t('cover.library.loading')} /> : (
            <p role="alert" className="px-6 text-center text-sm text-fg-muted">{t(stale ? 'cover.library.blocked' : 'cover.library.unsafe')}</p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-3">
          <span className="text-xs text-fg-muted">{t('cover.library.placement')}</span>
          <ToggleGroup value={[mode]} aria-label={t('cover.library.placement')}
            onKeyDown={(e) => { if (e.key !== 'Escape') e.stopPropagation(); }}
            onValueChange={([value]) => {
              const next = modes.find((m) => m === value);
              if (next) { setMode(next); setBlocked(false); }
            }}>
            {modes.map((m) => (
              <ToggleGroupItem key={m} value={m} data-testid={`cover-mode-${m}`} className="flex-none px-3 disabled:opacity-50"
                disabled={m === 'keep' && !canKeep}>{t(`cover.library.modes.${m}`)}</ToggleGroupItem>
            ))}
          </ToggleGroup>
          {skin && <label className="ml-auto flex items-center gap-2 text-xs text-fg-muted">
            <Switch checked={keepSkin} onCheckedChange={setKeepSkin} data-testid="cover-keep" />
            {t('cover.library.keepSkin')}
          </label>}
        </div>
        <DialogDescription className="text-xs text-fg-muted">{t(`cover.library.${hints[mode]}`)}</DialogDescription>
        <DialogFooter className="mt-0 shrink-0 items-center">
          <div className="mr-auto flex shrink-0 items-center gap-2">
            <Button variant="secondary" size="icon" aria-label={t('cover.library.prev')} disabled={visible.length < 2} onClick={() => step(-1)}><CaretLeft size={ICON.md} /></Button>
            <span className="num text-xs text-fg-muted">{visible.indexOf(layout) + 1} / {visible.length}</span>
            <Button variant="secondary" size="icon" aria-label={t('cover.library.next')} disabled={visible.length < 2} onClick={() => step(1)}><CaretRight size={ICON.md} /></Button>
          </div>
          {blocked && !stale && <p role="alert" className="text-xs text-warning">{t('cover.library.blocked')}</p>}
          <Button variant="ghost" onClick={close}>{t('anim.menu.cancel')}</Button>
          <Button data-testid="cover-apply" disabled={!frame || ready !== frame} onClick={() => void apply()}>{t('cover.library.apply')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function CoverTemplates() {
  const { width, height } = useProjectStore((s) => s.output);
  const [preview, setPreview] = useState<Preview | null>(null);
  const open = (id: CoverLayoutId, visible: CoverLayoutId[]) => {
    const { template, revision } = useProjectStore.getState();
    const doc = template?.animation?.doc;
    if (!doc?.cover) return;
    setPreview({ id, visible, revision, doc, canKeep: hasCoverBackground(doc), skin: personalParts(doc).skin });
  };
  return (
    <>
      <CoverBrowser width={width} height={height} onChoose={open} />
      {preview && <LayoutDialog preview={preview} close={() => setPreview(null)} />}
    </>
  );
}
