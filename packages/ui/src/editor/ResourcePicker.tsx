import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from 'cn';
import { ImageBroken, MagnifyingGlass } from '@phosphor-icons/react';
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Button } from '../components/ui/button';
import { Input, Skeleton } from '../components/ui/misc';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { ICON } from '../lib/icons';
import { useEditor, type CatalogEntry, type EditorServices } from './context';
import { createFillQueue, postTask, type FillQueue } from './fill-queue';

// BlockPicker / ItemPicker（6.5）：弹层网格，可搜索（ID、中文名、英文名），分组，最近使用，虚拟滚动；
// 缩略图来自当前资源栈（引擎的缩略图服务）。没有素材层时显示占位和引导。

type Kind = 'block' | 'item';

/** 选择器网格里还没取到的缩略图数（7.5 第 4 项：缩略图未就绪时网格上有加载编排） */
const PendingThumbs = createContext<((delta: 1 | -1) => void) | null>(null);

/** 待取缩略图计数：只在“有没有在等的”变了时通知加载编排，计数本身不让网格重渲染（上千项时打开选择器不出长任务） */
function createPendingCounter() {
  let n = 0;
  const listeners = new Set<() => void>();
  return {
    report(delta: 1 | -1) {
      const was = n > 0;
      n = Math.max(0, n + delta);
      if (was !== n > 0) for (const l of listeners) l();
    },
    subscribe(l: () => void) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    busy: () => n > 0,
  };
}
type PendingCounter = ReturnType<typeof createPendingCounter>;

/** 格子所在的行此刻在不在可见范围里（预先挂上的行不在）；不在选择器里的缩略图没有，算看得见 */
const RowInView = createContext<(() => boolean) | undefined>(undefined);

function PickerLoaderSlot({ counter }: { counter: PendingCounter }) {
  const editor = useEditor();
  const busy = useSyncExternalStore(counter.subscribe, counter.busy);
  return <>{editor.pickerLoader?.(busy)}</>;
}

/**
 * 游戏的缺失贴图（docs/03-assets.md 3.2、3.7.2）：品红黑四格。两个颜色是游戏的画法，不是界面配色，所以不走设计变量；
 * 用渐变画，不放贴图文件（硬性规则 1）
 */
const MISSING_TEXTURE = 'repeating-conic-gradient(#000000 0 25%, #f800f8 0 50%)';

/** 画不出来时的样子：选择器里是游戏的黑紫缺失贴图，其他地方（引导、导出页的装饰）是“图片坏了”图标 */
type ThumbFallback = 'icon' | 'missing';

/** 不用等就知道的结果：取到过的图、画不出来（null）；还要去取是 undefined */
function knownThumb(editor: EditorServices, kind: Kind, id: string, local: boolean): string | null | undefined {
  if (!editor.hasAssets && !local) return null;
  return editor.thumbnailNow(kind, id);
}

/**
 * 一张缩略图：取到之前是骨架块，像素化显示。
 * 没有素材层时只有 local（默认包里的，不靠原版素材）的去取；其余直接按 fallback 显示画不出来
 */
export function ResourceThumb({ kind, id, size = 32, className, local = false, fallback = 'icon' }: { kind: Kind; id: string; size?: number; className?: string; local?: boolean; fallback?: ThumbFallback }) {
  const editor = useEditor();
  const [url, setUrl] = useState<string | null | undefined>(() => knownThumb(editor, kind, id, local));
  const report = useContext(PendingThumbs);
  const inView = useContext(RowInView);
  useEffect(() => {
    let alive = true;
    const known = knownThumb(editor, kind, id, local);
    setUrl(known);
    if (known !== undefined) return;
    let pending = true;
    report?.(1);
    const settle = () => {
      if (pending) report?.(-1);
      pending = false;
    };
    const leave = new AbortController();
    void editor.thumbnail(kind, id, { signal: leave.signal, inView }).then((u) => {
      settle();
      if (alive) setUrl(u);
    });
    return () => {
      alive = false;
      leave.abort();
      settle();
    };
    // resourceStamp 变了要重新取
  }, [kind, id, local, editor, editor.hasAssets, editor.resourceStamp, report, inView]);
  if (url === undefined) return <Skeleton className={cn('shrink-0 rounded-[4px]', className)} style={{ width: size, height: size }} />;
  if (url === null && fallback === 'missing')
    return <span className={cn('inline-block shrink-0', className)} style={{ width: size, height: size, background: MISSING_TEXTURE }} aria-hidden="true" data-missing-texture="" />;
  if (url === null)
    return (
      <span className={cn('inline-flex shrink-0 items-center justify-center rounded-[4px] bg-skeleton text-fg-subtle', className)} style={{ width: size, height: size }} aria-hidden="true">
        <ImageBroken size={ICON.sm} />
      </span>
    );
  // 同步解码：换上来的那一帧就有图，不空一帧
  return <img src={url} alt="" decoding="sync" width={size} height={size} draggable={false} className={cn('pixelated shrink-0', className)} />;
}

/** 条目是否不靠原版素材也画得出来（默认包的） */
export const isLocalEntry = (entry: CatalogEntry | undefined): boolean => entry?.origin === 'builtin';

export function entryName(entry: CatalogEntry | undefined, id: string, locale: string): string {
  if (!entry) return id;
  return locale.startsWith('zh') ? entry.names['zh-CN'] : entry.names.en;
}

/** 搜索：ID、英文名（不分大小写）或中文名里含有这段文字 */
export function matchesEntry(entry: CatalogEntry, q: string): boolean {
  if (!q) return true;
  const s = q.toLowerCase();
  return entry.id.toLowerCase().includes(s) || entry.names.en.toLowerCase().includes(s) || entry.names['zh-CN'].includes(q);
}

const COLS = 7;
const CELL = 40;

/** key：内容不变的行（搜索词变了、位置挪了）键不变，格子留着不重画 */
type Row = { kind: 'header'; key: string; label: string } | { kind: 'cells'; key: string; entries: CatalogEntry[] };

/** 一格；滚动时已有的格子不重渲染 */
const PickerCell = memo(function PickerCell({ kind, entry, name, source, selected, onPick }: { kind: Kind; entry: CatalogEntry; name: string; source: string | undefined; selected: boolean; onPick(id: string): void }) {
  return (
    <button
      type="button"
      role="option"
      aria-selected={selected}
      aria-label={name}
      title={[name, entry.id, ...(source ? [source] : [])].join('\n')}
      data-source={source}
      data-testid={`pick-${entry.id}`}
      className={cn('flex h-10 items-center justify-center rounded-md hover:bg-control', selected && 'bg-primary-soft shadow-[inset_0_0_0_1.5px_var(--primary)]')}
      onClick={() => onPick(entry.id)}
    >
      <ResourceThumb kind={kind} id={entry.id} local={isLocalEntry(entry)} fallback="missing" />
    </button>
  );
});

/** 占位里的一格：32 px，画在第 col 列正中。和格子同一套 7 列网格：列距是（行宽 + 2 px 间距）/ 7，背景位置的 100% 是行宽减 32 px */
const placeholderAt = (col: number): string => `calc((100% + 34px) * ${(col + 0.5) / COLS} - 17px) 4px / 32px 32px no-repeat`;

/** 还没轮到填的行：只有一个元素，用背景画出每一格——取到过的图直接画上，没取到的是骨架块，换成真的格子时画面不变 */
function rowPlaceholder(editor: EditorServices, kind: Kind, entries: readonly CatalogEntry[]): string {
  return entries
    .map((e, col) => {
      const known = knownThumb(editor, kind, e.id, isLocalEntry(e));
      const image = known === undefined ? 'linear-gradient(var(--color-skeleton), var(--color-skeleton))' : known === null ? MISSING_TEXTURE : `url("${known}")`;
      return `${image} ${placeholderAt(col)}`;
    })
    .join(', ');
}

/** 一行格子：先占位，轮到了再挂上真的格子（fill-queue.ts） */
function PickerRow({ queue, kind, entries, index, visible, children }: { queue: FillQueue; kind: Kind; entries: readonly CatalogEntry[]; index: number; visible(index: number): boolean; children(): ReactNode }) {
  const editor = useEditor();
  const [filled, setFilled] = useState(false);
  useEffect(() => queue.add(() => setFilled(true)), [queue]);
  // 交给缩略图的函数保持不变（格子不重画），行挪了位置时改它看的行号
  const at = useRef(index);
  useEffect(() => {
    at.current = index;
  });
  const [inView] = useState(() => () => visible(at.current));
  if (!filled) return <div className="pixelated h-10" style={{ background: rowPlaceholder(editor, kind, entries) }} data-row-placeholder="" aria-hidden="true" />;
  return (
    <RowInView.Provider value={inView}>
      <div className="grid grid-cols-7 gap-0.5">{children()}</div>
    </RowInView.Provider>
  );
}

/** 列表里的行：分组、搜索、虚拟滚动 */
function PickerRows({ kind, value, onPick, q, scrollRef }: { kind: Kind; value: string | null; onPick(id: string): void; q: string; scrollRef: RefObject<HTMLDivElement | null> }) {
  const editor = useEditor();
  const entries = kind === 'block' ? editor.blocks : editor.items;
  const groups = kind === 'block' ? editor.blockGroups : editor.itemGroups;
  const byId = useMemo(() => new Map(entries.map((e) => [e.id, e])), [entries]);
  // 按来源层分的组：格子的提示里写上来自哪个包
  const sourceOf = useMemo(() => new Map(groups.filter((g) => g.source).map((g) => [g.key, g.label])), [groups]);
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const push = (group: string, label: string, list: CatalogEntry[]) => {
      if (list.length === 0) return;
      out.push({ kind: 'header', key: `h:${group}`, label });
      for (let i = 0; i < list.length; i += COLS) out.push({ kind: 'cells', key: `${group}:${list[i]!.id}`, entries: list.slice(i, i + COLS) });
    };
    if (!q) {
      const recent = editor
        .recent(kind)
        .map((id) => byId.get(id))
        .filter((e): e is CatalogEntry => !!e)
        .slice(0, COLS);
      push('recent', editor.t('picker.recent'), recent);
    }
    // 一趟分桶，不按组各扫一遍
    const buckets = new Map<string, CatalogEntry[]>();
    for (const e of entries) {
      if (!matchesEntry(e, q)) continue;
      const b = buckets.get(e.group);
      if (b) b.push(e);
      else buckets.set(e.group, [e]);
    }
    for (const g of groups) push(g.key, g.label, buckets.get(g.key) ?? []);
    return out;
  }, [q, entries, groups, editor, kind, byId]);
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => (rows[i]!.kind === 'header' ? 24 : CELL + 2),
    overscan: 6,
  });
  const anyMatch = rows.some((r) => r.kind === 'cells');
  const [queue] = useState(() => createFillQueue());
  const [visible] = useState(() => (index: number) => {
    const range = virtualizer.range;
    return !!range && index >= range.startIndex && index <= range.endIndex;
  });
  // 格子拿到的回调保持不变（memo 才有用），调用时取最新的 editor 和 onPick
  const pickRef = useRef((id: string) => {
    editor.addRecent(kind, id);
    onPick(id);
  });
  useEffect(() => {
    pickRef.current = (id: string) => {
      editor.addRecent(kind, id);
      onPick(id);
    };
  });
  const [pick] = useState(() => (id: string) => pickRef.current(id));
  return (
    <>
      {!anyMatch && <p className="py-6 text-center text-xs text-fg-muted">{editor.t('picker.empty', { q })}</p>}
      <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
        {virtualizer.getVirtualItems().map((vi) => {
          const row = rows[vi.index]!;
          return (
            <div key={row.key} className="absolute inset-x-0" style={{ transform: `translateY(${vi.start}px)`, height: vi.size }}>
              {row.kind === 'header' ? (
                <div className="flex h-6 items-end px-0.5 pb-1 text-xs text-fg-subtle">{row.label}</div>
              ) : (
                <PickerRow queue={queue} kind={kind} entries={row.entries} index={vi.index} visible={visible}>
                  {() => row.entries.map((e) => <PickerCell key={e.id} kind={kind} entry={e} name={entryName(e, e.id, editor.locale)} source={sourceOf.get(e.group)} selected={value === e.id} onPick={pick} />)}
                </PickerRow>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}

function PickerGrid({ kind, value, onPick }: { kind: Kind; value: string | null; onPick(id: string): void }) {
  const editor = useEditor();
  const [q, setQ] = useState('');
  // 点开的那个任务只挂弹层、搜索框和定高的空列表（弹层定位要反复读布局，本身就不便宜）；行在之后的任务里挂
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let alive = true;
    postTask(() => alive && setReady(true));
    return () => {
      alive = false;
    };
  }, []);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [counter] = useState(createPendingCounter);
  return (
    <div className="flex flex-col gap-2">
      <div className="relative">
        <MagnifyingGlass size={ICON.sm} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder={editor.t('picker.search')} aria-label={editor.t('picker.search')} className="pl-8" />
      </div>
      {!editor.hasAssets && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-control px-2.5 py-1.5 text-xs text-fg-muted" data-testid="picker-no-assets">
          <span>{editor.t('picker.noAssets')}</span>
          {editor.openResources && (
            <Button size="xs" variant="secondary" onClick={editor.openResources}>
              {editor.t('picker.addAssets')}
            </Button>
          )}
        </div>
      )}
      <PendingThumbs.Provider value={counter.report}>
      <div className="relative">
      <div ref={scrollRef} className="h-[300px] overflow-y-auto" role="listbox" aria-label={editor.t(kind === 'block' ? 'picker.blocks' : 'picker.items')}>
        {ready && <PickerRows kind={kind} value={value} onPick={onPick} q={q} scrollRef={scrollRef} />}
      </div>
      {ready && <PickerLoaderSlot counter={counter} />}
      </div>
      </PendingThumbs.Provider>
    </div>
  );
}

/** 弹出选择器；trigger 由调用方给（单个方块的按钮、方块列表的“+”芯片） */
export function ResourcePickerPopover({ kind, value, onPick, trigger, label }: { kind: Kind; value: string | null; onPick(id: string): void; trigger: ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {trigger}
      <PopoverContent side="left" align="start" className="w-[304px]" aria-label={label}>
        {open && (
          <PickerGrid
            kind={kind}
            value={value}
            onPick={(id) => {
              onPick(id);
              setOpen(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function SinglePicker({ kind, value, onChange, label, testId }: { kind: Kind; value: string; onChange(v: string): void; label: string; testId?: string }) {
  const editor = useEditor();
  const entries = kind === 'block' ? editor.blocks : editor.items;
  const entry = entries.find((e) => e.id === value);
  return (
    <ResourcePickerPopover
      kind={kind}
      value={value}
      onPick={onChange}
      label={label}
      trigger={
        <PopoverTrigger
          data-testid={testId}
          aria-label={label}
          className="inline-flex h-control w-full min-w-0 items-center gap-2 rounded-md bg-control px-1 text-sm hover:bg-control-hi"
        >
          <ResourceThumb kind={kind} id={value} size={20} local={isLocalEntry(entry)} fallback="missing" />
          <span className="truncate">{entryName(entry, value, editor.locale)}</span>
        </PopoverTrigger>
      }
    />
  );
}

export function BlockPicker(props: { value: string; onChange(v: string): void; label: string; testId?: string }) {
  return <SinglePicker kind="block" {...props} />;
}

export function ItemPicker(props: { value: string; onChange(v: string): void; label: string; testId?: string }) {
  return <SinglePicker kind="item" {...props} />;
}
