import { AllayEmpty, AllayLoader } from '@allay/mascot';
import { Button } from '@allay/ui/components/button';
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@allay/ui/components/context-menu';
import { Input, Skeleton } from '@allay/ui/components/misc';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { Tabs, TabsList, TabsTrigger } from '@allay/ui/components/tabs';
import { TemplateCard } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CircleNotch, DotsThree, MagnifyingGlass, Plus, Star, X } from '@phosphor-icons/react';
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react';
import type { TFunction } from 'i18next';
import { useTranslation } from 'react-i18next';
import type { TemplateEntry } from '../../../shared/templates';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';
import { usePresets } from '../params/ParamsPanel';
import { applyPresetEntry } from '../templates/presets';
import { installViaDialog, removeTemplate } from '../templates/actions';
import { pickTemplate } from '../templates/pick';
import { beginTemplateDrag, endTemplateDrag, insertTemplateLayer } from '../animation/templateLayers';
import { useAnimArea } from '../animation/areas';
import { TemplateLayerHint } from './TemplateLayerHint';
import { BACKFILL_BATCH, CardMountStore, INITIAL_CARDS, nextBackfill } from './card-mount';
import { coverKey, covers, useCoverStore } from './covers';
import { toggleFavorite } from './collections';
import { GalleryFilterButton, GalleryFilterSummary, hasFilters, resetFilters } from './GalleryFilters';
import { HoverPlayer } from './HoverPlayer';
import {
  CATEGORY_TABS,
  checkedCover,
  GRID_KEYS,
  gridRows,
  itemKey,
  LIBRARY_GROUPS,
  libraryView,
  moveInGrid,
  prepareItems,
  type CategoryTab,
  type GridKey,
  type GroupFilter,
  type SearchLabels,
  type LibraryGroup,
  type LibraryItem,
  type LibraryView,
} from './library';

// 左面板（6.4）的两个标签页（经注册表挂到 TabbedPanel 上，见 app/core.tsx）：“模板 | 预设”；模板页的标题行右侧是搜索和导入图标。
// 模板页（docs/decisions.md“模板库撑到一百个模板”）：
// - 上面两行筛选：类别（全部 / 转场 / 叠加 / 标题 / 我的，安静的文字切换）；分组（下拉，带每组的数量）和结果数。
// - 列表按组分段（段头吸顶，写组名和数量），每段两列缩略图；顺序见 library.ts 的 compareItems。
// - 封面只给可见范围附近的卡片要（两个 IntersectionObserver：可见、上下各一屏），悬停预览等指针停够了才要（covers.ts）。
// - 完整卡片按需挂载（card-mount.ts，T-PERF-3）：先是同样大小的占位，第一屏、进了“上下各一屏”的、键盘要去的立即挂上，其余空闲时分批补齐。
// - 键盘：类别、分组、卡片各是一个 Tab 停靠点；卡片之间用方向键、Home/End、PageUp/PageDown 移动（漫游 tabindex），回车选中。
// 预设页：当前模板的预设（沿用已有的预设存取），点一下应用。

/** 每行几张：面板宽 240–360，两列 */
const COLUMNS = 2;

/** 骨架：形状与第一段一致（段头一行加三行卡片） */
function GridSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="flex h-8 items-center px-3.5">
        <Skeleton className="h-3 w-16 rounded-sm" />
      </div>
      <div className="grid grid-cols-2 gap-x-2.5 gap-y-3 px-3">
        {Array.from({ length: 6 }, (_, i) => (
          <div key={i} className="flex flex-col gap-[7px]">
            <Skeleton className="aspect-video w-full" />
            <Skeleton className="h-3 w-2/3 rounded-sm" />
          </div>
        ))}
      </div>
    </div>
  );
}

function warningOf(e: TemplateEntry, t: (k: string) => string): string | undefined {
  if (e.baseMissing) return t('gallery.baseMissing');
  if (e.trialWarnings.length > 0) return e.trialWarnings.map((w) => t(`templates.warnings.${w}`)).join(t('templates.listSeparator'));
  return undefined;
}

/** 组名、类别名的两种语言（搜索用） */
function useSearchLabels(): SearchLabels {
  const { i18n } = useTranslation();
  return useMemo(() => {
    const zh = i18n.getFixedT('zh-CN');
    const en = i18n.getFixedT('en');
    const both = (key: string) => [zh(key), en(key)];
    return {
      groups: Object.fromEntries(LIBRARY_GROUPS.map((g) => [g, both(`gallery.groups.${g}`)])) as unknown as SearchLabels['groups'],
      categories: { transition: both('gallery.categories.transition'), overlay: both('gallery.categories.overlay'), title: both('gallery.categories.title') },
    };
  }, [i18n]);
}

/**
 * 可见范围：两个 IntersectionObserver（可见；上下各一屏），结果按界面上的先后报给封面服务（每帧最多一次）。
 * 卡片用 register 登记自己的外层元素；卸载（换到别的标签页）时把请求全部撤掉。
 */
function useCoverRequests(scroller: RefObject<HTMLDivElement | null>, order: readonly LibraryItem[], mounts: CardMountStore) {
  const state = useRef({
    order,
    near: new Set<string>(),
    visible: new Set<string>(),
    keys: new Map<Element, string>(),
    io: null as { near: IntersectionObserver; view: IntersectionObserver } | null,
    raf: 0,
  });
  state.current.order = order;
  const report = useCallback(() => {
    const s = state.current;
    s.raf = 0;
    const items: { entry: TemplateEntry; lane: 'visible' | 'near' }[] = [];
    for (const it of s.order) {
      if (s.visible.has(it.key)) items.push({ entry: it.entry, lane: 'visible' });
      else if (s.near.has(it.key)) items.push({ entry: it.entry, lane: 'near' });
    }
    covers.setView(items);
  }, []);
  const schedule = useCallback(() => {
    const s = state.current;
    if (!s.raf) s.raf = requestAnimationFrame(report);
  }, [report]);
  useLayoutEffect(() => {
    const root = scroller.current;
    if (!root) return;
    const s = state.current;
    const track = (set: Set<string>, mark: boolean) => (entries: IntersectionObserverEntry[]) => {
      const entering: string[] = [];
      for (const e of entries) {
        const key = s.keys.get(e.target);
        if (!key) continue;
        if (e.isIntersecting) {
          set.add(key);
          entering.push(key);
        } else set.delete(key);
        if (mark) (e.target as HTMLElement).dataset.inView = String(e.isIntersecting);
      }
      // 进了可见或上下各一屏的范围：挂上完整卡片（还是占位的话）
      mounts.mount(entering);
      schedule();
    };
    s.io = { near: new IntersectionObserver(track(s.near, false), { root, rootMargin: '100% 0px' }), view: new IntersectionObserver(track(s.visible, true), { root }) };
    for (const el of s.keys.keys()) {
      s.io.near.observe(el);
      s.io.view.observe(el);
    }
    return () => {
      s.io?.near.disconnect();
      s.io?.view.disconnect();
      s.io = null;
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
      s.near.clear();
      s.visible.clear();
      covers.setView([]);
      covers.setHover(null);
    };
  }, [scroller, schedule, mounts]);
  // 筛选变了：顺序变了，重新报一次（新出现的卡片由观察者的第一次回调报上来）
  useEffect(() => schedule(), [order, schedule]);
  const register = useCallback((key: string, el: HTMLElement) => {
    const s = state.current;
    s.keys.set(el, key);
    s.io?.near.observe(el);
    s.io?.view.observe(el);
    return () => {
      s.keys.delete(el);
      s.io?.near.unobserve(el);
      s.io?.view.unobserve(el);
      s.near.delete(key);
      s.visible.delete(key);
      schedule();
    };
  }, [schedule]);
  return register;
}

interface CardProps {
  item: LibraryItem;
  animation: boolean;
  insertable: boolean;
  selected: boolean;
  tabbable: boolean;
  duration: string | undefined;
  mounts: CardMountStore;
  register(key: string, el: HTMLElement): () => void;
  setButton(key: string, el: HTMLButtonElement | null): void;
  onActive(key: string): void;
}

/**
 * 一张卡片的外层：登记给可见范围观察者（封面请求和按需挂载共用），里面是完整卡片或同样大小的占位（T-PERF-3）。
 * 外层元素从占位到完整卡片一直是同一个，观察不用重新登记
 */
const LibraryCard = memo(function LibraryCard({ item, mounts, register, ...rest }: CardProps) {
  const key = item.key;
  const mounted = useSyncExternalStore(
    useCallback((cb: () => void) => mounts.subscribe(key, cb), [mounts, key]),
    () => mounts.has(key),
  );
  const wrapper = useCallback((el: HTMLDivElement | null) => (el ? register(key, el) : undefined), [register, key]);
  return (
    <div ref={wrapper} className="group/card relative" data-card-key={key} data-group={item.group} draggable={rest.insertable}
      onClickCapture={rest.animation ? (event) => {
        // 浏览器在 dblclick 之前已经派发两次 click。第一下立即插入，后续点击不再添加副本。
        if (event.detail > 1 && (event.target as Element).closest('[data-cover]')) event.stopPropagation();
      } : undefined}
      onDragStart={rest.insertable ? (e) => beginTemplateDrag(e.dataTransfer, item.entry) : undefined} onDragEnd={endTemplateDrag}>
      {mounted ? <LibraryCardBody item={item} {...rest} /> : <CardPlaceholder name={item.name} duration={rest.duration} />}
    </div>
  );
});

/**
 * 还没挂上完整内容的卡片：和 TemplateCard 同样的盒子（封面 16:9、7 px 间距、同字号的标题行），所以挂上时不跳动。
 * 不能聚焦、读屏跳过；只在打开后的头几帧、或者快速拖滚动条时短暂出现
 */
function CardPlaceholder({ name, duration }: { name: string; duration: string | undefined }) {
  return (
    <div className="flex w-full min-w-0 flex-col gap-[7px]" aria-hidden="true" data-card-placeholder="">
      <div className="preview-checker-sm aspect-video w-full rounded-lg" />
      <span className="flex min-w-0 items-baseline justify-between gap-2 px-px">
        <span className="line-clamp-2 break-words text-fg-muted">{name}</span>
        {duration && <span className="shrink-0 num text-xs text-fg-subtle">{duration}</span>}
      </span>
    </div>
  );
}

/** 完整卡片：只订阅自己的封面和悬停预览，别的卡片的封面到了不重画它 */
function LibraryCardBody({ item, animation, insertable, selected, tabbable, duration, setButton, onActive }: Omit<CardProps, 'mounts' | 'register'>) {
  const { t, i18n } = useTranslation();
  const e = item.entry;
  const ck = coverKey(e.id, e.version);
  const cover = useCoverStore((s) => s.covers[ck]);
  const failure = useCoverStore((s) => s.failures[ck]);
  const checked = useCoverStore((s) => checkedCover(item, s.checks));
  const available = e.baseMissing ? 'review' : checked?.status ?? 'unknown';
  const favorite = useUiStore((s) => s.settings.editor.favoriteTemplates.includes(e.id));
  const hover = useCoverStore((s) => (s.hover?.key === ck ? s.hover : null));
  const button = useCallback((el: HTMLButtonElement | null) => setButton(item.key, el), [setButton, item.key]);
  const warning = warningOf(e, t);
  const [pending, setPending] = useState(false);
  const more = t('layersFlow.more', { name: item.name });
  const chooseProject = () => void pickTemplate(e.id, e.version, i18n.language);
  const activate = () => {
    if (!animation) return chooseProject();
    // 动画里的主操作始终只改当前文档。不能插入时也不退回到切换工程。
    if (!insertable) return notify('info', t('layersFlow.nested'));
    if (pending) return;
    setPending(true);
    void insertTemplateLayer({ id: e.id, version: e.version }, i18n.language).finally(() => setPending(false));
  };
  const star = t(favorite ? 'presetFlow.filters.removeFavorite' : 'presetFlow.filters.addFavorite', { name: item.name });
  const detail = [
    t('gallery.detail', { category: t(`gallery.categories.${e.manifest.category}`), group: t(`gallery.groups.${item.group}`) }),
    t(`presetFlow.filters.status.${available}`),
    star,
    ...(animation && !e.baseMissing ? [t(insertable ? 'layersFlow.drag' : 'layersFlow.nested'), more] : []),
  ].join('\n');
  const previewCard = (
    <TemplateCard
      ref={button}
      testId={`template-${e.id}`}
      name={item.name}
      duration={checked?.duration != null ? `${checked.duration.toFixed(1)} s` : duration}
      coverUrl={cover?.url ?? null}
      // 基模板缺失的不会有封面：静止的占位，不是一直呼吸的骨架
      coverState={e.baseMissing || cover === null ? 'failed' : cover ? 'ready' : 'loading'}
      coverError={failure ? t('gallery.coverFailed', { reason: failure }) : undefined}
      selected={selected}
      user={e.source === 'user'}
      userLabel={t('gallery.user')}
      warning={warning}
      disabled={e.baseMissing}
      description={detail}
      detail={detail}
      preview={hover && hover.state !== 'failed' && (hover.sheet ?? hover.partial) && hover.ready > 0 ? <HoverPlayer source={(hover.sheet ?? hover.partial)!} frames={hover.frames} ready={hover.ready} cols={hover.cols} /> : undefined}
      previewProgress={hover?.state === 'loading' ? hover.progress : null}
      onPreviewIntent={(on) => {
        if (on) covers.setHover(e);
        else if (useCoverStore.getState().hover?.key === ck) covers.setHover(null);
      }}
      tabIndex={tabbable ? 0 : -1}
      onKeyDown={(event) => {
        if (animation && event.altKey && !event.ctrlKey && !event.metaKey && !event.nativeEvent.isComposing && event.key === 'Enter') {
          event.preventDefault();
          if (!event.repeat) chooseProject();
          return;
        }
        if (animation && event.repeat && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault();
          return;
        }
        if (event.code !== 'KeyF' || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (!event.repeat) toggleFavorite(e.id);
      }}
      onFocus={() => onActive(item.key)}
      onSelect={activate}
    />
  );
  const card = (
    <>
      {previewCard}
      {animation && !e.baseMissing && (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex aspect-video items-end justify-between p-1">
          <button type="button" tabIndex={-1} title={more} aria-label={more} aria-haspopup="dialog" aria-keyshortcuts="Alt+Enter"
            data-testid={`gallery-more-${e.id}`} onClick={chooseProject} onFocus={() => onActive(item.key)}
            className={`pointer-events-auto inline-flex size-6 items-center justify-center rounded-md bg-surface-1 text-fg-muted hover:bg-control-hi hover:text-foreground ${insertable ? 'invisible group-hover/card:visible group-focus-within/card:visible' : ''}`}>
            <DotsThree size={ICON.md} weight="bold" />
          </button>
          {insertable && (
            <span className="inline-flex size-6 items-center justify-center rounded-md bg-surface-1 text-fg-muted group-hover/card:text-primary-text group-focus-within/card:text-primary-text" aria-busy={pending}>
              {pending ? <><CircleNotch size={ICON.sm} className="animate-spin motion-reduce:animate-none" /><span role="status" className="sr-only">{t('layersFlow.loading')}</span></> : <Plus size={ICON.sm} weight="bold" />}
            </span>
          )}
        </div>
      )}
      <button
        type="button" tabIndex={-1} title={star} aria-label={star} aria-pressed={favorite} aria-keyshortcuts="F"
        data-testid={`gallery-favorite-${e.id}`} data-availability={available}
        className={`absolute top-1 ${e.source === 'user' ? 'left-5' : 'left-1'} inline-flex size-6 items-center justify-center rounded-md bg-surface-1 shadow-sm hover:bg-control-hi ${favorite ? 'text-warning' : 'invisible text-fg-muted group-hover/card:visible group-focus-within/card:visible hover:text-foreground'}`}
        onClick={() => toggleFavorite(e.id)}
      >
        <Star size={ICON.sm} weight={favorite ? 'fill' : 'regular'} />
      </button>
    </>
  );
  return e.source === 'user' ? (
    <ContextMenu>
      <ContextMenuTrigger render={<div />}>{card}</ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem
          onClick={() =>
            void window.allay.templates.exportPackage(e.id, e.version).then((r) => {
              if (!r.canceled) notify('info', t('gallery.exported'));
            })
          }
        >
          {t('gallery.exportPackage')}
        </ContextMenuItem>
        <ContextMenuItem className="text-danger" onClick={() => void removeTemplate(e.id, e.version, i18n.language).catch(() => notify('error', t('gallery.removeFailed')))}>
          {t('gallery.remove')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  ) : (
    card
  );
}

/** 结果数：搜索时是“n 个结果”，否则是当前类别、分组下的模板数 */
function countText(view: LibraryView, searching: boolean, t: TFunction): string {
  if (searching) return view.shown === 1 ? t('gallery.resultsOne') : t('gallery.results', { count: view.shown });
  return view.shown === 1 ? t('gallery.totalOne') : t('gallery.total', { count: view.shown });
}

/** 类别、分组两行筛选 */
function FilterBar({ view, searching, items }: { view: LibraryView; searching: boolean; items: readonly LibraryItem[] }) {
  const { t } = useTranslation();
  const tab = useUiStore((s) => s.galleryTab);
  const group = useUiStore((s) => s.galleryGroup);
  const groupName = (g: GroupFilter) => (g === 'all' ? t('gallery.groupAll') : t(`gallery.groups.${g}`));
  return (
    <div className="flex shrink-0 flex-col gap-1.5 px-2.5">
      <Tabs value={tab} onValueChange={(v) => useUiStore.setState({ galleryTab: v as CategoryTab })}>
        <TabsList className="flex-wrap" aria-label={t('gallery.categoriesLabel')}>
          {CATEGORY_TABS.map((k) => (
            <TabsTrigger key={k} value={k} className="px-[7px]" data-testid={`gallery-tab-${k}`}>
              {t(`gallery.tabs.${k}`)}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
      <div className="flex h-control items-center justify-between gap-2">
        <Select value={group} onValueChange={(v) => useUiStore.setState({ galleryGroup: v as GroupFilter })}>
          <SelectTrigger className="h-6 max-w-[52%] gap-1 px-2 text-xs" aria-label={t('gallery.groupLabel')} data-testid="gallery-group">
            <SelectValue>{(v: unknown) => <span className="truncate">{groupName(v as GroupFilter)}</span>}</SelectValue>
          </SelectTrigger>
          <SelectContent className="min-w-48">
            <SelectItem value="all" data-testid="gallery-group-all">
              <span className="flex-1 truncate">{t('gallery.groupAll')}</span>
              <span className="num text-xs text-fg-subtle">{view.inCategory}</span>
            </SelectItem>
            <SelectSeparator />
            {LIBRARY_GROUPS.filter((g) => g !== 'other' || view.groupCounts.other > 0 || group === 'other').map((g) => (
              <SelectItem key={g} value={g} disabled={view.groupCounts[g] === 0 && group !== g} data-testid={`gallery-group-${g}`}>
                <span className="flex-1 truncate">{t(`gallery.groups.${g}`)}</span>
                <span className="num text-xs text-fg-subtle">{view.groupCounts[g]}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="ml-auto truncate num text-xs text-fg-subtle" role="status" data-testid="gallery-count">
          {countText(view, searching, t)}
        </span>
        <GalleryFilterButton items={items} />
      </div>
      <GalleryFilterSummary />
    </div>
  );
}

/** 没有结果时：说明为什么、给一个出路 */
function EmptyResults({ view, query, setQuery }: { view: LibraryView; query: string; setQuery(q: string): void }) {
  const { t, i18n } = useTranslation();
  const tab = useUiStore((s) => s.galleryTab);
  const group = useUiStore((s) => s.galleryGroup);
  const filters = useUiStore((s) => s.galleryFilters);
  const showAll = () => {
    useUiStore.setState({ galleryTab: 'all', galleryGroup: 'all' });
    resetFilters();
  };
  if (query.trim()) {
    const elsewhere = view.anywhere - view.shown;
    return (
      <div className="flex flex-col items-center gap-2 px-5 py-8 text-center" data-testid="gallery-no-results">
        <p className="text-foreground">{t('gallery.noResults', { query: query.trim() })}</p>
        <p className="max-w-64 text-xs text-fg-subtle">{elsewhere > 0 ? t('gallery.noResultsElsewhere', { count: elsewhere }) : t('gallery.noResultsHint')}</p>
        <div className="mt-1 flex flex-wrap justify-center gap-1.5">
          {elsewhere > 0 && (
            <Button variant="secondary" onClick={showAll} data-testid="gallery-show-everywhere">
              {t('gallery.showEverywhere')}
            </Button>
          )}
          <Button variant={elsewhere > 0 ? 'ghost' : 'secondary'} onClick={() => setQuery('')} data-testid="gallery-clear-search">
            {t('gallery.clearSearch')}
          </Button>
        </div>
      </div>
    );
  }
  if (hasFilters(filters)) {
    const reason = filters.availability !== 'all' ? 'uncheckedHint' : filters.collection === 'favorites' ? 'favoriteHint' : 'empty';
    return (
      <div className="flex flex-col items-center gap-2 px-5 py-8 text-center" data-testid="gallery-refined-empty">
        <p className="text-xs leading-relaxed text-fg-subtle">{t(`presetFlow.filters.${reason}`)}</p>
        <Button variant="secondary" onClick={resetFilters}>{t('presetFlow.filters.reset')}</Button>
      </div>
    );
  }
  if (tab === 'mine' && group === 'all') {
    return (
      <AllayEmpty
        title={t('gallery.mineEmptyTitle')}
        description={t('gallery.mineEmpty')}
        action={
          <Button variant="secondary" onClick={() => void installViaDialog(t, i18n.language)}>
            {t('gallery.import')}
          </Button>
        }
      />
    );
  }
  if (group !== 'all') {
    return (
      <div className="flex flex-col items-center gap-2 px-5 py-8 text-center" data-testid="gallery-filtered-empty">
        <p className="text-xs text-fg-subtle">{t('gallery.filteredEmpty', { category: t(`gallery.tabs.${tab}`), group: t(`gallery.groups.${group}`) })}</p>
        <Button variant="secondary" onClick={() => useUiStore.setState({ galleryGroup: 'all' })}>
          {t('gallery.showAllGroups')}
        </Button>
      </div>
    );
  }
  return <p className="p-4 text-xs text-fg-subtle">{t('gallery.empty')}</p>;
}

function TemplatesPage({ query, setQuery }: { query: string; setQuery(q: string): void }) {
  const { t, i18n } = useTranslation();
  const entries = useTemplateStore((s) => s.entries);
  const loaded = useTemplateStore((s) => s.loaded);
  const current = useProjectStore((s) => s.template?.ref);
  const animation = useProjectStore((s) => !!s.template?.animation && !s.template.animation.doc.cover);
  const leftOpen = useAnimArea('left');
  const currentDuration = useTransportStore((s) => s.duration);
  const redrawing = useCoverStore((s) => s.redrawing);
  const anyCover = useCoverStore((s) => Object.keys(s.covers).length > 0);
  const tab = useUiStore((s) => s.galleryTab);
  const group = useUiStore((s) => s.galleryGroup);
  const locale = i18n.language;
  const labels = useSearchLabels();
  const extra = useUiStore((s) => s.galleryFilters);
  const favorites = useUiStore((s) => extra.collection === 'favorites' ? s.settings.editor.favoriteTemplates : undefined);
  const recent = useUiStore((s) => extra.collection === 'recent' ? s.settings.editor.recentTemplates : undefined);
  // 缺省不订阅整库的封面检查信息，避免每画好一张就把几百张卡片都重新排一遍。
  const checks = useCoverStore((s) => extra.availability === 'all' && extra.duration === 'all' ? undefined : s.checks);

  const items = useMemo(() => prepareItems(entries, locale, labels), [entries, locale, labels]);
  const view = useMemo(() => libraryView(items, { tab, group, query, extra, favorites, recent, checks }), [items, tab, group, query, extra, favorites, recent, checks]);
  const flat = useMemo(() => view.sections.flatMap((s) => s.items), [view]);
  const rows = useMemo(() => gridRows(view.sections, COLUMNS), [view]);
  const searching = query.trim() !== '';
  const headers = group === 'all' && extra.collection !== 'recent';

  // 漫游 tabindex：Tab 进来落在上次聚焦的、或者当前选中的、或者第一张
  const currentKey = current ? itemKey(current) : null;
  const [active, setActive] = useState<string | null>(null);
  // 基模板缺失的卡片是禁用的，拿不到焦点：不当停靠点，方向键也跳过它
  const present = useMemo(() => new Set(flat.filter((i) => !i.entry.baseMissing).map((i) => i.key)), [flat]);
  const tabbable = active && present.has(active) ? active : currentKey && present.has(currentKey) ? currentKey : (flat.find((i) => !i.entry.baseMissing)?.key ?? null);
  // 按需挂载（T-PERF-3）：第一屏和 Tab 停靠的那张随第一次渲染就挂上，其余见 card-mount.ts
  const [mounts] = useState(() => new CardMountStore([...flat.slice(0, INITIAL_CARDS).map((i) => i.key), ...(tabbable ? [tabbable] : [])]));
  useLayoutEffect(() => {
    mounts.mount([...flat.slice(0, INITIAL_CARDS).map((i) => i.key), ...(tabbable ? [tabbable] : [])]);
  }, [mounts, flat, tabbable]);
  // 其余的空闲时按界面顺序分批补齐，每批一个任务
  useEffect(() => {
    const order = flat.map((i) => i.key);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const step = () => {
      const batch = nextBackfill(order, mounts.keys, BACKFILL_BATCH);
      if (batch.length === 0) return;
      mounts.mount(batch);
      timer = setTimeout(step, 0);
    };
    timer = setTimeout(step, 0);
    return () => clearTimeout(timer);
  }, [mounts, flat]);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  /** 键盘要去、但还没挂上的卡片：挂上以后再聚焦 */
  const pendingFocus = useRef<string | null>(null);
  const setButton = useCallback((key: string, el: HTMLButtonElement | null) => {
    if (el) {
      buttons.current.set(key, el);
      if (pendingFocus.current === key) {
        pendingFocus.current = null;
        el.focus();
      }
    } else buttons.current.delete(key);
  }, []);
  const scroller = useRef<HTMLDivElement>(null);
  const register = useCoverRequests(scroller, flat, mounts);

  const onGridKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!GRID_KEYS.has(e.key) || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const from = (e.target as HTMLElement).closest('[data-card-key]')?.getAttribute('data-card-key');
    if (!from) return;
    // 方向键归卡片：不再交给全局快捷键（逐帧、回到开头）
    e.preventDefault();
    const sample = buttons.current.get(from);
    const rowHeight = (sample?.offsetHeight ?? 90) + 12;
    const pageRows = Math.max(1, Math.floor((scroller.current?.clientHeight ?? rowHeight * 3) / rowHeight) - 1);
    const next = moveInGrid(rows, from, e.key as GridKey, pageRows, (k) => !present.has(k));
    if (!next || next === from) return;
    setActive(next);
    const target = buttons.current.get(next);
    if (target) target.focus();
    else {
      pendingFocus.current = next;
      mounts.mount([next]);
    }
  };

  // 换了筛选：滚回顶上（结果是另一批，停在原来的位置没有意义）
  useLayoutEffect(() => {
    scroller.current?.scrollTo({ top: 0 });
  }, [tab, group, extra]);

  const loaderLabel = !loaded ? t('gallery.loading') : anyCover ? t('gallery.redrawing') : t('gallery.rendering');
  return (
    <>
      <FilterBar view={view} searching={searching} items={items} />
      {animation && leftOpen && <TemplateLayerHint items={flat} />}
      <div className="relative min-h-0 flex-1">
        <div ref={scroller} className="h-full overflow-y-auto overscroll-contain" data-testid="template-scroll"
          onWheel={() => covers.scrolled(true)} onScroll={() => covers.scrolled()}>
          {!loaded ? (
            <GridSkeleton />
          ) : view.shown === 0 ? (
            <EmptyResults view={view} query={query} setQuery={setQuery} />
          ) : (
            <div role="group" aria-label={t('gallery.listLabel')} className="pb-3" data-testid="template-list" onKeyDown={onGridKey}>
              {view.sections.map((section) => (
                <Section key={section.group} group={section.group} count={section.items.length} header={headers}>
                  {section.items.map((item) => {
                    const selected = current?.id === item.entry.id && current.version === item.entry.version;
                    const d = item.duration ?? (selected && currentDuration > 0 ? currentDuration : null);
                    return (
                      <LibraryCard
                        key={item.key}
                        item={item}
                        animation={animation}
                        insertable={animation && !item.entry.baseMissing && !item.entry.manifest.templateLayers?.length}
                        selected={selected}
                        tabbable={item.key === tabbable}
                        duration={d !== null ? `${d.toFixed(1)} s` : undefined}
                        mounts={mounts}
                        register={register}
                        setButton={setButton}
                        onActive={setActive}
                      />
                    );
                  })}
                </Section>
              ))}
            </div>
          )}
        </div>
        {/* 加载编排盖在列表上面（不包住它：重画封面时列表照常显示、滚动位置不丢） */}
        <div className="pointer-events-none absolute inset-0">
          <AllayLoader loading={!loaded || redrawing} label={loaderLabel} priority="gallery" className="h-full" testId="gallery-loader">
            <span />
          </AllayLoader>
        </div>
      </div>
    </>
  );
}

/** 一个组：吸顶的段头（组名、数量）加两列卡片 */
function Section({ group, count, header, children }: { group: LibraryGroup; count: number; header: boolean; children: React.ReactNode }) {
  const { t } = useTranslation();
  const id = `gallery-section-${group}`;
  return (
    <section aria-labelledby={header ? id : undefined} data-testid={id}>
      {header && (
        <h3 id={id} className="gallery-section-head sticky top-0 z-[1] flex h-8 items-center gap-2 bg-surface-1 px-3.5 text-sm font-semibold text-foreground">
          <span className="truncate">{t(`gallery.groups.${group}`)}</span>
          <span className="num text-xs font-normal text-fg-subtle">{count}</span>
          <span className="gallery-section-rule pointer-events-none absolute inset-x-0 bottom-0 h-px bg-divider" aria-hidden="true" />
        </h3>
      )}
      <div className={`grid grid-cols-2 gap-x-2.5 gap-y-3 px-3 ${header ? 'pb-2' : 'pt-1 pb-2'}`}>{children}</div>
    </section>
  );
}

function PresetsPage() {
  const { t, i18n } = useTranslation();
  const template = useProjectStore((s) => s.template);
  const presets = usePresets(template?.ref.id);
  if (presets.length === 0) return <p className="px-3.5 py-3 text-xs leading-relaxed text-fg-subtle" data-testid="gallery-presets-empty">{t('gallery.presetsEmpty')}</p>;
  return (
    <ul className="flex flex-col gap-0.5 overflow-y-auto px-2 pb-3" data-testid="gallery-presets">
      {presets.map((p) => (
        <li key={p.id}>
          <button
            type="button"
            className="flex h-8 w-full items-center rounded-md px-2.5 text-left text-fg-muted hover:bg-control hover:text-foreground"
            onClick={() =>
              void applyPresetEntry(p, i18n.language).then((ok) => {
                if (!ok) notify('error', t('params.presets.applyFailed'));
              })
            }
          >
            <span className="truncate">{p.name}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/** 模板页标题行右侧：搜索（展开搜索框，Ctrl+F 同）和导入 */
export function TemplatesActions() {
  const { t, i18n } = useTranslation();
  const searchOpen = useUiStore((s) => s.searchOpen);
  const query = useUiStore((s) => s.galleryQuery);
  const showSearch = searchOpen || query !== '';
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="text-fg-subtle"
        aria-label={t('gallery.searchToggle')}
        aria-pressed={showSearch}
        data-testid="gallery-search-toggle"
        onClick={() => {
          if (showSearch) useUiStore.setState({ searchOpen: false, galleryQuery: '' });
          else {
            useUiStore.setState({ searchOpen: true });
            requestAnimationFrame(() => document.getElementById('gallery-search')?.focus());
          }
        }}
      >
        <MagnifyingGlass size={ICON.md - 1} />
      </Button>
      <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('gallery.import')} title={t('gallery.import')} data-testid="template-import" onClick={() => void installViaDialog(t, i18n.language)}>
        <Plus size={ICON.md - 1} />
      </Button>
    </>
  );
}

/** 模板页：搜索框（展开时）、筛选、按组分段的缩略图网格 */
export function TemplatesTab() {
  const { t } = useTranslation();
  const searchOpen = useUiStore((s) => s.searchOpen);
  const query = useUiStore((s) => s.galleryQuery);
  const setQuery = (galleryQuery: string) => useUiStore.setState({ galleryQuery });
  const showSearch = searchOpen || query !== '';
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1.5">
      {showSearch && (
        <div className="relative mx-2.5">
          <MagnifyingGlass size={ICON.sm} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <Input
            id="gallery-search"
            value={query}
            onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query === '') useUiStore.setState({ searchOpen: false });
              // 下方向键：到结果的第一张卡片（之后用方向键在卡片间走）
              if (e.key === 'ArrowDown') {
                const first = document.querySelector<HTMLButtonElement>('[data-testid="template-list"] [data-card-key] button[data-cover]:not([disabled])');
                if (first) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
            placeholder={t('gallery.search')}
            aria-label={t('gallery.search')}
            className="h-7 pr-8 pl-8"
            data-testid="gallery-search"
          />
          {query && (
            <button type="button" aria-label={t('gallery.clearSearch')} className="absolute top-1/2 right-1 inline-flex size-6 -translate-y-1/2 items-center justify-center rounded-sm text-fg-subtle hover:text-foreground" onClick={() => setQuery('')}>
              <X size={ICON.sm} />
            </button>
          )}
        </div>
      )}
      <TemplatesPage query={query} setQuery={setQuery} />
    </div>
  );
}

/** 预设页 */
export function PresetsTab() {
  return <PresetsPage />;
}
