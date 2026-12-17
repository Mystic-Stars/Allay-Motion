// 结构编辑器的方块面板（docs/structures.md 13.3）：资源栈里所有可放的方块，按游戏创造模式物品栏的大类分组（组内也按物品栏的顺序），
// 最前面是最近使用；列表或格子两种样子；按 ID 和两种语言的名字搜索，点一下选中。下面是选中方块的状态（StatePanel）。
// 名字由主进程从资源栈的语言文件取，图标用烘焙后的模型在视口 Worker 里离屏画（icons.ts），只画看得见的行。
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { cn } from '@allay/ui/lib/utils';
import { useEditor } from '@allay/ui/editor';
import { Cube, List, MagnifyingGlass, SquaresFour } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useResourceStore } from '../../stores/resourceStore';
import { blockIdFromPath, buildBlockList, catalogBlockList, paletteRows, registerBlockNames, type BlockEntry, type PaletteRow } from './blocks';
import { blockIcon, ICON_PX } from './icons';
import { StatePanel } from './StatePanel';
import { selectBlock, setPaletteView, useStructureEditor } from './store';

const ROW = 32;
const HEADER = 26;
const CELL = 40;

/** 资源栈的方块列表和名字，按 stamp 重新取；没有原版素材时退到方块目录 */
function useBlockList(): { list: BlockEntry[]; loading: boolean } {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const hasAssets = useResourceStore((s) => s.state?.hasAssets ?? false);
  const [state, setState] = useState<{ list: BlockEntry[]; loading: boolean }>({ list: [], loading: true });
  useEffect(() => {
    let alive = true;
    void (async () => {
      // 方块列表和名字同时取
      const [paths, names] = hasAssets
        ? await Promise.all([window.allay.resources.list('assets/minecraft/blockstates/').catch(() => [] as string[]), window.allay.resources.blockNames().catch(() => ({ zh: null, en: null }))])
        : [[] as string[], { zh: null, en: null }];
      const ids = paths.map(blockIdFromPath).filter((x): x is string => x !== null);
      if (ids.length === 0) {
        if (alive) {
          const list = catalogBlockList();
          registerBlockNames(list);
          setState({ list, loading: false });
        }
        return;
      }
      if (alive) {
        const list = buildBlockList(ids, names.zh, names.en);
        registerBlockNames(list);
        setState({ list, loading: false });
      }
    })();
    return () => {
      alive = false;
    };
  }, [stamp, hasAssets]);
  return state;
}

/** 一个方块的图标：画好之前是方块图标的轮廓 */
export function BlockIcon({ id, size }: { id: string; size: number }) {
  const stamp = useResourceStore((s) => s.state?.stamp ?? '');
  const ref = useRef<HTMLCanvasElement>(null);
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    let alive = true;
    setDrawn(false);
    void blockIcon(id).then((icon) => {
      const c = ref.current;
      if (!alive || !icon || !c) return;
      const g = c.getContext('2d');
      if (!g) return;
      g.clearRect(0, 0, c.width, c.height);
      g.imageSmoothingEnabled = false;
      g.drawImage(icon.sheet, icon.x, icon.y, icon.size, icon.size, 0, 0, c.width, c.height);
      setDrawn(true);
    });
    return () => {
      alive = false;
    };
  }, [id, stamp]);
  return (
    <span className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      {!drawn && <Cube className="absolute text-fg-faint" style={{ width: size, height: size }} aria-hidden="true" />}
      <canvas ref={ref} width={ICON_PX} height={ICON_PX} style={{ width: size, height: size }} aria-hidden="true" />
    </span>
  );
}

/** 画出来的一行：标题、一个方块（列表），或一排方块（格子） */
type Line = { kind: 'header'; row: Extract<PaletteRow, { kind: 'header' }> } | { kind: 'block'; block: BlockEntry } | { kind: 'cells'; blocks: BlockEntry[]; key: string };

/** 列表的行换成格子的行：每组的方块按 columns 个一排 */
export function toLines(rows: readonly PaletteRow[], view: 'list' | 'grid', columns: number): Line[] {
  if (view === 'list') return rows.map((r) => (r.kind === 'header' ? { kind: 'header', row: r } : { kind: 'block', block: r.block }));
  const out: Line[] = [];
  let pending: BlockEntry[] = [];
  let group = '';
  const flush = () => {
    if (pending.length > 0) out.push({ kind: 'cells', blocks: pending, key: `${group}-${out.length}` });
    pending = [];
  };
  for (const r of rows) {
    if (r.kind === 'header') {
      flush();
      group = r.key;
      out.push({ kind: 'header', row: r });
      continue;
    }
    pending.push(r.block);
    if (pending.length >= Math.max(1, columns)) flush();
  }
  flush();
  return out;
}

export function BlockPalette() {
  const { t, i18n } = useTranslation();
  const editor = useEditor();
  const selected = useStructureEditor((s) => s.selected);
  const recent = useStructureEditor((s) => s.recent);
  const view = useStructureEditor((s) => s.paletteView);
  const { list, loading } = useBlockList();
  const [q, setQ] = useState('');
  const rows = useMemo(() => paletteRows(list, q, recent), [list, q, recent]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ top: 0, height: 600, width: 240 });
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const update = () => setBox({ top: el.scrollTop, height: el.clientHeight, width: el.clientWidth });
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', update);
      ro.disconnect();
    };
  }, []);
  const columns = Math.max(1, Math.floor(box.width / CELL));
  const lines = useMemo(() => toLines(rows, view, columns), [rows, view, columns]);
  const offsets = useMemo(() => {
    const out: number[] = [];
    let y = 0;
    for (const l of lines) {
      out.push(y);
      y += l.kind === 'header' ? HEADER : l.kind === 'cells' ? CELL : ROW;
    }
    out.push(y);
    return out;
  }, [lines]);
  // 简单的窗口化：只画看得见的行（上下各多 300 像素）
  const visible: number[] = [];
  for (let i = 0; i < lines.length; i++) if (offsets[i + 1]! >= box.top - 300 && offsets[i]! <= box.top + box.height + 300) visible.push(i);
  const zh = i18n.language.startsWith('zh');
  const blockCount = rows.filter((r) => r.kind === 'block').length;
  const nameOf = (b: BlockEntry) => (zh ? b.zh : b.en);
  const selectedEntry = list.find((b) => b.id === selected);
  return (
    <aside className="flex w-64 shrink-0 flex-col gap-2 rounded-xl bg-surface-1 p-2" data-testid="structure-editor-blocks" aria-label={t('structureEditor.blocks.title')}>
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-semibold text-fg-muted">{t('structureEditor.blocks.title')}</span>
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={t(view === 'list' ? 'structureEditor.blocks.toGrid' : 'structureEditor.blocks.toList')}
          title={t(view === 'list' ? 'structureEditor.blocks.toGrid' : 'structureEditor.blocks.toList')}
          onClick={() => setPaletteView(view === 'list' ? 'grid' : 'list')}
          data-testid="structure-editor-palette-view"
        >
          {view === 'list' ? <SquaresFour /> : <List />}
        </Button>
      </div>
      <div className="relative">
        <MagnifyingGlass className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <Input value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder={t('structureEditor.blocks.search')} aria-label={t('structureEditor.blocks.search')} className="pl-8" data-testid="structure-editor-block-search" />
      </div>
      {!editor.hasAssets && <p className="px-1 text-xs text-fg-subtle">{t('structureEditor.blocks.noAssets')}</p>}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto" role="listbox" aria-label={t('structureEditor.blocks.title')}>
        {loading && <p className="py-4 text-center text-xs text-fg-muted">{t('structureEditor.blocks.loading')}</p>}
        {!loading && blockCount === 0 && <p className="py-4 text-center text-xs text-fg-muted">{t('structureEditor.blocks.empty', { q })}</p>}
        <div style={{ height: offsets[lines.length] ?? 0, position: 'relative' }}>
          {visible.map((i) => {
            const line = lines[i]!;
            const top = offsets[i]!;
            if (line.kind === 'header') {
              return (
                <div key={`h-${line.row.key}`} className="absolute inset-x-0 flex h-[26px] items-end justify-between px-1.5 pb-1 text-xs text-fg-subtle" style={{ transform: `translateY(${top}px)` }} data-testid={`structure-block-group-${line.row.key}`}>
                  <span>{t(`structureEditor.blocks.groups.${line.row.key}`)}</span>
                  <span>{line.row.count}</span>
                </div>
              );
            }
            if (line.kind === 'cells') {
              return (
                <div key={line.key} className="absolute inset-x-0 flex" style={{ transform: `translateY(${top}px)`, height: CELL }}>
                  {line.blocks.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      role="option"
                      aria-selected={selected === b.id}
                      aria-label={nameOf(b)}
                      title={`${nameOf(b)}\n${b.id}`}
                      data-testid={`structure-block-${b.id}`}
                      onClick={() => selectBlock(b.id)}
                      className={cn('flex shrink-0 items-center justify-center rounded-md hover:bg-control', selected === b.id && 'bg-primary-soft shadow-[inset_0_0_0_1.5px_var(--primary)]')}
                      style={{ width: CELL, height: CELL }}
                    >
                      <BlockIcon id={b.id} size={32} />
                    </button>
                  ))}
                </div>
              );
            }
            const b = line.block;
            return (
              <button
                key={`${i}-${b.id}`}
                type="button"
                role="option"
                aria-selected={selected === b.id}
                title={`${nameOf(b)}\n${b.id}`}
                data-testid={`structure-block-${b.id}`}
                onClick={() => selectBlock(b.id)}
                className={cn('absolute inset-x-0 flex h-8 items-center gap-2 rounded-md px-1.5 text-left text-sm hover:bg-control', selected === b.id && 'bg-primary-soft shadow-[inset_0_0_0_1.5px_var(--primary)]')}
                style={{ transform: `translateY(${top}px)` }}
              >
                <BlockIcon id={b.id} size={20} />
                <span className="truncate">{nameOf(b)}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="flex flex-col gap-1.5 rounded-lg bg-surface-2 p-2" data-testid="structure-editor-selected">
        <div className="flex items-center gap-2 px-1 text-sm">
          <BlockIcon id={selected} size={24} />
          <span className="truncate">{selectedEntry ? nameOf(selectedEntry) : selected}</span>
        </div>
        <StatePanel />
      </div>
    </aside>
  );
}
