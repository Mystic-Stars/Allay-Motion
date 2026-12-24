import { useVirtualizer } from '@tanstack/react-virtual';
import { cn } from 'cn';
import { Cube, GlobeHemisphereEast, MagnifyingGlass, PencilSimple, Plus, Trash, UploadSimple } from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import { Button } from '../components/ui/button';
import { Input } from '../components/ui/misc';
import { Popover, PopoverContent, PopoverTrigger } from '../components/ui/popover';
import { ICON } from '../lib/icons';
import { StructureReport } from './BlockReportList';
import { useEditor, type EditorServices, type StructureSummary } from './context';
import { groupStructures, KNOWN_STRUCTURE_GROUPS, userEntry, vanillaEntry, type StructureEntry } from './structureList';

// 结构选择器（docs/structures.md 6.4）：弹层里搜索、按组列出原版结构（来自用户的游戏文件）和导入的结构，
// 可导入（按钮或拖放 .litematic / .schem / .nbt）、删除导入的。尺寸和方块数按需向宿主要（看得见的行才查）。

const ROW = 32;
const HEADER = 24;

type Row = { kind: 'header'; label: string; count: number } | { kind: 'entry'; entry: StructureEntry };

function groupLabel(editor: EditorServices, key: string): string {
  if (key === 'user') return editor.t('structure.groupUser');
  if (key === '') return editor.t('structure.groupOther');
  return (KNOWN_STRUCTURE_GROUPS as readonly string[]).includes(key) ? editor.t(`structure.groups.${key}`) : key;
}

/** 尺寸、方块数：按（结构 ID、资源栈）缓存在组件外，弹层开关之间不重复查 */
const infoCache = new Map<string, Promise<StructureSummary | null>>();

function useStructureInfo(id: string | null, entry: StructureEntry | undefined): StructureSummary | null | undefined {
  const editor = useEditor();
  const [info, setInfo] = useState<StructureSummary | null | undefined>(entry?.size && entry.solid !== undefined ? { size: entry.size, solid: entry.solid, unknown: entry.unknown ?? 0 } : undefined);
  useEffect(() => {
    if (!id || !editor.structures) return;
    if (entry?.size && entry.solid !== undefined) {
      setInfo({ size: entry.size, solid: entry.solid, unknown: entry.unknown ?? 0 });
      return;
    }
    let alive = true;
    const key = `${editor.resourceStamp}|${id}`;
    let p = infoCache.get(key);
    if (!p) {
      p = editor.structures.info(id).catch(() => null);
      infoCache.set(key, p);
      if (infoCache.size > 2000) infoCache.delete(infoCache.keys().next().value!);
    }
    setInfo(undefined);
    void p.then((r) => alive && setInfo(r));
    return () => {
      alive = false;
    };
  }, [id, entry, editor.structures, editor.resourceStamp]);
  return info;
}

function SizeLabel({ id, entry }: { id: string; entry?: StructureEntry }) {
  const editor = useEditor();
  const info = useStructureInfo(id, entry);
  if (info === undefined) return <span className="text-fg-subtle">…</span>;
  if (info === null) return null;
  return (
    <span>
      {editor.t('structure.size', { x: info.size[0], y: info.size[1], z: info.size[2], count: info.solid })}
      {info.unknown > 0 && <span className="text-warning" data-testid="structure-unknown">{editor.t('structure.unknown', { count: info.unknown })}</span>}
    </span>
  );
}

function PickerList({ value, onPick, allowImport, editorActions = true, onLeave }: { value: string | null; onPick(id: string): void; allowImport: boolean; editorActions?: boolean; onLeave?(): void }) {
  const editor = useEditor();
  const raw = editor.structures;
  // 参数不允许导入时，去掉导入和拖放
  const services = useMemo(() => (raw && !allowImport ? { ...raw, importDropped: undefined } : raw), [raw, allowImport]);
  const [q, setQ] = useState('');
  const [dragging, setDragging] = useState(false);
  // 正在改名的那一行（只有后端支持改名时才有这个入口）
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const rows = useMemo<Row[]>(() => {
    if (!services) return [];
    const groups = groupStructures(services.vanilla.ids, services.user, q, (key) => groupLabel(editor, key));
    const out: Row[] = [];
    for (const g of groups) {
      out.push({ kind: 'header', label: g.label, count: g.entries.length });
      for (const entry of g.entries) out.push({ kind: 'entry', entry });
    }
    return out;
  }, [services, q, editor]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({ count: rows.length, getScrollElement: () => scrollRef.current, estimateSize: (i) => (rows[i]!.kind === 'header' ? HEADER : ROW), overscan: 8 });
  if (!services) return null;

  const importFile = async () => {
    const id = await services.importStructure();
    if (id) onPick(id);
  };
  // 对话框盖在上面：先收起选择器，选好以后照样换上
  const importWorld = async () => {
    const picked = services.importFromWorld!();
    onLeave?.();
    const id = await picked;
    if (id) onPick(id);
  };
  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (!file || !services.importDropped) return;
    const id = await services.importDropped(file);
    if (id) onPick(id);
  };
  const anyMatch = rows.some((r) => r.kind === 'entry');

  return (
    <div
      className={cn('flex flex-col gap-2', dragging && 'rounded-md outline-2 outline-primary outline-dashed')}
      onDragOver={
        services.importDropped
          ? (e) => {
              e.preventDefault();
              setDragging(true);
            }
          : undefined
      }
      onDragLeave={() => setDragging(false)}
      onDrop={services.importDropped ? (e) => void onDrop(e) : undefined}
      data-testid="structure-picker"
    >
      <div className="relative">
        <MagnifyingGlass size={ICON.sm} className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
        <Input autoFocus value={q} onChange={(e) => setQ(e.currentTarget.value)} placeholder={editor.t('structure.search')} aria-label={editor.t('structure.search')} className="pl-8" data-testid="structure-search" />
      </div>
      {!services.vanilla.available && (
        <div className="flex items-center justify-between gap-2 rounded-md bg-control px-2.5 py-1.5 text-xs text-fg-muted" data-testid="structure-needs-vanilla">
          <span>{editor.t('structure.needsVanilla')}</span>
          {editor.openResources && (
            <Button size="xs" variant="secondary" onClick={editor.openResources}>
              {editor.t('picker.addAssets')}
            </Button>
          )}
        </div>
      )}
      <div ref={scrollRef} className="h-[320px] overflow-y-auto" role="listbox" aria-label={editor.t('structure.label')}>
        {!anyMatch && <p className="py-6 text-center text-xs text-fg-muted">{services.loading ? editor.t('structure.loading') : q ? editor.t('picker.empty', { q }) : editor.t('structure.none')}</p>}
        <div style={{ height: virtualizer.getTotalSize(), position: 'relative' }}>
          {virtualizer.getVirtualItems().map((vi) => {
            const row = rows[vi.index]!;
            return (
              <div key={vi.key} className="absolute inset-x-0" style={{ transform: `translateY(${vi.start}px)`, height: vi.size }}>
                {row.kind === 'header' ? (
                  <div className="flex h-6 items-end justify-between px-1 pb-1 text-xs text-fg-subtle">
                    <span>{row.label}</span>
                    <span>{row.count}</span>
                  </div>
                ) : (
                  <div className={cn('group flex h-8 items-center gap-1 rounded-md pr-1 hover:bg-control', value === row.entry.id && 'bg-primary-soft shadow-[inset_0_0_0_1.5px_var(--primary)]')}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={value === row.entry.id}
                      title={row.entry.id}
                      data-testid={`structure-${row.entry.id}`}
                      className="flex min-w-0 flex-1 items-center gap-2 px-1.5 text-left text-sm"
                      onClick={() => onPick(row.entry.id)}
                    >
                      <span className="truncate">{row.entry.name}</span>
                      {row.entry.sub && <span className="truncate text-xs text-fg-subtle">{row.entry.sub}</span>}
                      <span className="ml-auto shrink-0 text-xs text-fg-muted">
                        <SizeLabel id={row.entry.id} entry={row.entry} />
                      </span>
                    </button>
                    {row.entry.group === 'user' && services.rename && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={editor.t('structure.rename', { name: row.entry.name })}
                        title={editor.t('structure.rename', { name: row.entry.name })}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() => setRenaming({ id: row.entry.id, name: row.entry.name })}
                        data-testid={`structure-rename-${row.entry.id}`}
                      >
                        <PencilSimple size={ICON.sm} />
                      </Button>
                    )}
                    {row.entry.group === 'user' && (
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        aria-label={editor.t('structure.remove', { name: row.entry.name })}
                        title={editor.t('structure.remove', { name: row.entry.name })}
                        className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                        onClick={() => void services.remove(row.entry.id)}
                      >
                        <Trash size={ICON.sm} />
                      </Button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
      {renaming && services.rename && (
        <form
          className="flex items-center gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            const name = renaming.name.trim();
            if (name) void services.rename!(renaming.id, name);
            setRenaming(null);
          }}
        >
          <Input autoFocus value={renaming.name} maxLength={200} onChange={(e) => setRenaming({ ...renaming, name: e.currentTarget.value })} aria-label={editor.t('structure.renameField')} className="h-7" data-testid="structure-rename-field" />
          <Button size="sm" type="submit">
            {editor.t('structure.renameOk')}
          </Button>
        </form>
      )}
      {editorActions && services.openEditor && (
        <div className="flex items-center gap-1 rounded-md bg-control px-2 py-1.5" data-testid="structure-editor-actions">
          <span className="mr-auto text-xs text-fg-muted">{editor.t('structure.buildYourOwn')}</span>
          <Button
            size="xs"
            variant="secondary"
            onClick={() => {
              services.openEditor!(null);
              onLeave?.();
            }}
            data-testid="structure-new-in-editor"
          >
            <Plus size={ICON.sm} />
            {editor.t('structure.newInEditor')}
          </Button>
          {value && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => {
                services.openEditor!(value);
                onLeave?.();
              }}
              data-testid="structure-edit-in-editor"
            >
              <PencilSimple size={ICON.sm} />
              {editor.t('structure.editInEditor')}
            </Button>
          )}
        </div>
      )}
      <div className="flex flex-col gap-2">
        <span className="text-xs text-fg-subtle">{services.importDropped ? editor.t('structure.dropHint') : ''}</span>
        {allowImport && (
          <div className="flex shrink-0 gap-1">
            {services.importFromWorld && (
              <Button size="sm" variant="secondary" onClick={() => void importWorld()} data-testid="structure-import-world">
                <GlobeHemisphereEast size={ICON.sm} />
                {editor.t('structure.importWorld')}
              </Button>
            )}
            <Button size="sm" variant="secondary" onClick={() => void importFile()} data-testid="structure-import">
              <UploadSimple size={ICON.sm} />
              {editor.t('structure.import')}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export interface StructureFieldProps {
  value: string;
  /** 选择器里有没有“新建结构 / 在编辑器里改”（结构编辑器自己的“打开结构”里没有）；默认有 */
  editorActions?: boolean;
  /** 参数的 allowImport（默认 true）：false 时选择器里不能导入 */
  allowImport?: boolean;
  onChange(v: string): void;
  label: string;
  testId?: string;
}

/** 属性面板里的结构控件：按钮显示当前结构的名字和尺寸，点开是选择器 */
export function StructureField({ value, onChange, label, testId, allowImport = true, editorActions = true }: StructureFieldProps) {
  const editor = useEditor();
  const [open, setOpen] = useState(false);
  const user = editor.structures?.user.find((s) => s.id === value);
  const entry = user ? userEntry(user) : vanillaEntry(value);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger data-testid={testId} aria-label={label} className="inline-flex h-control w-full min-w-0 items-center gap-2 rounded-md bg-control px-2 text-sm hover:bg-control-hi" title={value}>
          <Cube size={ICON.sm} className="shrink-0 text-fg-subtle" aria-hidden="true" />
          {value ? (
            <>
              {/* 名字先占位，尺寸用剩下的；放不下时尺寸截断，完整的在提示里 */}
              <span className="max-w-full shrink-0 truncate">{entry.name}</span>
              <span className="ml-auto min-w-0 truncate text-xs text-fg-muted">
                <SizeLabel id={value} entry={entry} />
              </span>
            </>
          ) : (
            // 还没选（例如结构编辑器里新建的结构）：显示控件的名字，不去查尺寸
            <span className="truncate text-fg-subtle">{label}</span>
          )}
        </PopoverTrigger>
        <PopoverContent side="left" align="start" className="w-[340px]" aria-label={label}>
          {open && (
            <PickerList
              value={value}
              allowImport={allowImport}
              editorActions={editorActions}
              onLeave={() => setOpen(false)}
              onPick={(id) => {
                onChange(id);
                setOpen(false);
              }}
            />
          )}
        </PopoverContent>
      </Popover>
      {editorActions && value && <StructureReport id={value} />}
    </div>
  );
}
