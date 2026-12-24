// “图层”标签页（docs/animation-editor.md 6.2、4.3）：动画里的对象，最上面的画在最前面，子图层缩进排在父级下面。
// - 点选；Ctrl 点击加选或取消；Shift 点击连选。双击整组合成进入组内。Enter 或 F2 重命名，Enter 确定、Esc 取消。
// - 每行右边的开关：隐藏（眼睛）、独显（耳机）、锁定（锁）；开着的一直显示，关着的悬停时显示。
// - 拖动排序：拖到两行之间是挪位置，拖到组那一行的中间是放进组里（成为它的子图层）。锁定的图层不能拖。
// - 标题行右侧的 + 加图层；底部一行是成组、解组、复制、删除（与快捷键 Ctrl+G、Ctrl+Shift+G、Ctrl+D、Delete 同一组命令）。
import { Button } from '@allay/ui/components/button';
import { DropdownMenuGroup, DropdownMenuLabel, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIcon, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { ScrollArea } from '@allay/ui/components/misc';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { BezierCurve, Bone, CastleTurret, Crosshair, CubeFocus, CubeTransparent, Lightbulb, StackPlus, AlignLeft, Circle, Copy, Cube, Image, LineSegment, Eye, EyeSlash, Fire, FolderSimple, FolderSimpleMinus, FolderSimplePlus, Headphones, Lock, LockOpen, PencilSimple, Plus, SlidersHorizontal, Square, Sword, TextT, User, PawPrint, Trash, type Icon } from '@phosphor-icons/react';
import { memo, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { tagInk } from './TimelineTools';
import { ALIGNMENTS } from '../../../shared/animation/layer-edit';
import { layerTree, type TreeEntry } from '../../../shared/animation/layers';
import { isScene, sceneForNew } from '../../../shared/animation/scene3d';
import { LIGHT_KINDS, SCENE_LAYER_TYPES, type Layer, type LayerType } from '../../../shared/animation/schema';
import { commandEnabled, trigger, useRegistry } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { trackPointer } from './pointer';
import { useEditDoc } from './composition';
import { TimelineContextMenu } from './TimelineContextMenu';
import { useAnimationUi } from './uiState';
import { canParent } from './parenting';
import { currentAnimation } from './source';
import { PickWhip } from './PickWhip';

export const LAYER_ICONS: Record<LayerType, Icon> = { block: Cube, item: Sword, player: User, entity: PawPrint, text: TextT, rect: Square, ellipse: Circle, line: LineSegment, shape: BezierCurve, image: Image, structure: CastleTurret, model: CubeTransparent, bone: Bone, light: Lightbulb, fx: Fire, group: FolderSimple, null: Crosshair, adjust: SlidersHorizontal };
/** 三维场景是整组合成的一种，图标单独给 */
export const layerIcon = (layer: Layer): Icon => (isScene(layer) ? CubeFocus : LAYER_ICONS[layer.type]);

const ROW_H = 32;
const INDENT = 14;

/** 加图层菜单的分组；灯和三维场景单独一组。新增图层种类要放进其中一组（T-ANIM-95 核对） */
export const ADD_GROUPS = {
  content: ['block', 'item', 'player', 'entity', 'structure', 'model', 'image', 'fx'],
  graphics: ['text', 'rect', 'ellipse', 'line', 'shape'],
  organize: ['group', 'null', 'adjust'],
} as const satisfies Record<string, readonly LayerType[]>;


export function LayersActions() {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const inside = useAnimationUi((s) => s.inside);
  const selected = useAnimationUi((s) => s.layer);
  const inScene = !!doc && isScene(doc.layers.find((l) => l.id === inside));
  const canLight = !!doc && sceneForNew(doc, 'light', inside, selected) !== null;
  const item = (type: LayerType) => (
    <DropdownMenuItem key={type} disabled={inScene && !SCENE_LAYER_TYPES.includes(type)} onClick={() => trigger('animAddLayer', { type })} data-testid={`anim-add-${type}`}>
      <DropdownMenuItemIcon icon={LAYER_ICONS[type]} />
      {t(`anim.layerTypes.${type}`)}
    </DropdownMenuItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.layers.add')} title={t('anim.layers.add')} data-testid="anim-add-layer" />}>
        <Plus size={ICON.md - 1} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="grid w-88 grid-cols-2 items-start gap-x-1" data-testid="anim-add-menu">
        <div role="presentation">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('anim.addMenu.content')}</DropdownMenuLabel>
            {ADD_GROUPS.content.map(item)}
            <DropdownMenuItem onClick={() => trigger('animNewModel')} data-testid="anim-new-model">
              <DropdownMenuItemIcon icon={PencilSimple} />
              {t('anim.commands.newModel')}…
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuGroup className="mt-1.5">
            <DropdownMenuLabel>{t('anim.addMenu.organize')}</DropdownMenuLabel>
            {ADD_GROUPS.organize.map(item)}
          </DropdownMenuGroup>
        </div>
        <div role="presentation">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('anim.addMenu.graphics')}</DropdownMenuLabel>
            {ADD_GROUPS.graphics.map(item)}
          </DropdownMenuGroup>
          <DropdownMenuGroup className="mt-1.5">
            <DropdownMenuLabel>{t('anim.addMenu.space')}</DropdownMenuLabel>
            <DropdownMenuItem disabled={inScene} onClick={() => trigger('animAddScene')} data-testid="anim-add-scene">
              <DropdownMenuItemIcon icon={CubeFocus} />
              {t('anim.scene3d.name')}
            </DropdownMenuItem>
            {LIGHT_KINDS.map((light) => (
              <DropdownMenuItem key={light} disabled={!canLight} onClick={() => trigger('animAddLayer', { type: 'light', light })} data-testid={`anim-add-light-${light}`}>
                <DropdownMenuItemIcon icon={Lightbulb} />
                {t(`anim.scene3d.kinds.${light}`)}
              </DropdownMenuItem>
            ))}
            {!canLight && (
              <p className="px-2 pt-0.5 pb-1 text-xs leading-snug text-fg-subtle" data-testid="anim-add-light-hint">
                {t('anim.scene3d.lightNeedsScene')}
              </p>
            )}
          </DropdownMenuGroup>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 行右边的一个开关：开着的一直显示，关着的悬停时显示 */
function Flag({ on, label, onToggle, icon: On, off: Off, testId }: { on: boolean; label: string; onToggle(): void; icon: Icon; off?: Icon; testId: string }) {
  const Shown = on ? On : (Off ?? On);
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={label}
      aria-pressed={on}
      title={label}
      data-testid={testId}
      className={cn('shrink-0', on ? 'text-primary-text' : 'text-fg-subtle opacity-0 group-hover:opacity-100 focus-visible:opacity-100')}
      onClick={(e) => {
        e.stopPropagation();
        onToggle();
      }}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <Shown size={ICON.xs} weight={on ? 'fill' : 'regular'} />
    </Button>
  );
}

interface DropTarget {
  /** 落到 doc.layers 的第几位（排序）；into 时是放进这个组 */
  index: number;
  into: string | null;
  /** 指示线 / 高亮画在显示顺序的第几行 */
  row: number;
  edge: 'above' | 'below' | 'into';
}

interface RowProps {
  entry: TreeEntry;
  /** 没有主选图层时，第一行接 Tab 焦点 */
  first: boolean;
  dragging: boolean;
  act: { order(): string[]; startDrag(e: ReactPointerEvent, entry: TreeEntry): void };
}

/** entry 每次都是新建的，看里面的东西变没变；act 一直是同一个对象 */
const sameRow = (a: RowProps, b: RowProps) => a.entry.layer === b.entry.layer && a.entry.depth === b.entry.depth && a.entry.index === b.entry.index && a.first === b.first && a.dragging === b.dragging && a.act === b.act;

const Row = memo(function Row({ entry, first, act, dragging }: RowProps) {
  const { t } = useTranslation();
  const { layer, depth } = entry;
  const selected = useAnimationUi((s) => s.layers.includes(layer.id));
  const primary = useAnimationUi((s) => s.layer === layer.id);
  const nothing = useAnimationUi((s) => !s.layer);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(layer.name);
  const LayerIcon = layerIcon(layer);
  const rename = () => {
    if (layer.locked || editing) return;
    setDraft(layer.name);
    setEditing(true);
  };
  const commit = () => {
    setEditing(false);
    if (draft.trim() && draft.trim() !== layer.name) trigger('animRenameLayer', { layer: layer.id, name: draft.trim() });
  };
  return (
    <li
      className={cn(
        'group flex cursor-default items-center gap-1.5 rounded-md pr-1 text-sm',
        selected ? 'bg-control-hi text-foreground' : 'text-fg-muted hover:bg-control hover:text-foreground',
        layer.hidden && 'opacity-60',
        dragging && 'opacity-40',
      )}
      style={{ height: ROW_H, paddingLeft: 8 + depth * INDENT }}
      onPointerDown={(e) => {
        if (e.button !== 0 || editing) return;
        e.currentTarget.focus({ preventScroll: true });
        const mode = e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'replace';
        if (mode !== 'replace' || !selected) useAnimationUi.getState().selectLayers([layer.id], mode, act.order());
        else useAnimationUi.setState({ layer: layer.id });
        if (mode === 'replace' && !layer.locked) act.startDrag(e, entry);
      }}
      tabIndex={primary || (nothing && first) ? 0 : -1}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          rename();
        }
      }}
      onDoubleClick={(e) => {
        if (editing || (e.target as Element).closest('button')) return;
        if (layer.type === 'group' && layer.composite) trigger('animEnterComposition');
        else rename();
      }}
      data-testid="anim-layer"
      data-layer={layer.id}
      data-depth={depth}
      data-selected={selected}
      aria-selected={selected}
      aria-current={primary || undefined}
      role="option"
      aria-label={layer.tagColor ? `${layer.name} · ${t(`anim.tag.${layer.tagColor}`)}` : layer.name}
    >
      {layer.tagColor && <span className="size-3 shrink-0 rounded-sm" title={t(`anim.tag.${layer.tagColor}`)} style={{ backgroundColor: tagInk[layer.tagColor] }} />}
      <LayerIcon size={ICON.sm} weight={selected ? 'fill' : 'regular'} className="shrink-0" />
      {editing ? (
        <input
          autoFocus
          aria-label={t('anim.layers.rename')}
          data-testid="anim-layer-rename"
          className="h-6 min-w-0 flex-1 rounded-sm bg-well px-1.5 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
          value={draft}
          maxLength={60}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === 'Enter') commit();
            if (e.key === 'Escape') setEditing(false);
            e.stopPropagation();
          }}
        />
      ) : (
        <span className="min-w-0 flex-1 truncate">{layer.name}</span>
      )}
      {!layer.locked && layer.type !== 'adjust' && layer.type !== 'bone' && (
        <span className={cn('flex', !primary && 'invisible group-hover:visible')}>
          <PickWhip
            label={t('anim.layers.pickParent')}
            testId="anim-layer-whip"
            tabIndex={-1}
            canPick={(id) => canParent(currentAnimation()?.doc, layer.id, id, useAnimationUi.getState().inside)}
            onPick={(id) => trigger('animSetParent', { layer: layer.id, parent: id })}
          />
        </span>
      )}
      <Flag on={!!layer.hidden} label={t(layer.hidden ? 'anim.layers.show' : 'anim.layers.hide')} icon={EyeSlash} off={Eye} testId="anim-layer-hide" onToggle={() => trigger('animSetLayerFlags', { layer: layer.id, hidden: !layer.hidden })} />
      {layer.type !== 'bone' && <Flag on={!!layer.solo} label={t('anim.layers.solo')} icon={Headphones} testId="anim-layer-solo" onToggle={() => trigger('animSetLayerFlags', { layer: layer.id, solo: !layer.solo })} />}
      <Flag on={!!layer.locked} label={t(layer.locked ? 'anim.layers.unlock' : 'anim.layers.lock')} icon={Lock} off={LockOpen} testId="anim-layer-lock" onToggle={() => trigger('animSetLayerFlags', { layer: layer.id, locked: !layer.locked })} />
    </li>
  );
}, sameRow);

function Footer() {
  const { t } = useTranslation();
  const count = useAnimationUi((s) => s.layers.length);
  const commands = useRegistry((s) => s.commands);
  useProjectStore((s) => s.template);
  const btn = (id: string, icon: Icon, label: string, testId: string) => {
    const cmd = commands[id];
    const I = icon;
    return (
      <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={label} title={label} data-testid={testId} disabled={!cmd || !commandEnabled(cmd)} onClick={() => trigger(id)}>
        <I size={ICON.sm} />
      </Button>
    );
  };
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5 border-t border-divider px-2">
      <span className="min-w-0 flex-1 truncate pl-1 text-xs text-fg-subtle">{count > 1 ? t('anim.layers.selected', { count }) : ''}</span>
      <DropdownMenu>
        <DropdownMenuTrigger disabled={!count} render={<Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.layerEdit.align')} title={t('anim.layerEdit.align')} data-testid="anim-align" />}>
          <AlignLeft size={ICON.sm} />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-52">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t(count === 1 ? 'anim.layerEdit.canvas' : 'anim.layerEdit.selected')}</DropdownMenuLabel>
            {ALIGNMENTS.map((alignment) => (
              <DropdownMenuItem key={alignment} disabled={alignment.startsWith('distribute') && count < 3} data-testid={`anim-align-${alignment}`} onClick={() => trigger('animAlignLayers', { alignment })}>
                {t(`anim.layerEdit.${alignment}`)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      {btn('animPrecompose', StackPlus, t('anim.commands.precompose'), 'anim-precompose')}
      {btn('animGroupSelection', FolderSimplePlus, t('anim.commands.groupSelection'), 'anim-layers-group')}
      {btn('animUngroupSelection', FolderSimpleMinus, t('anim.commands.ungroupSelection'), 'anim-layers-ungroup')}
      {btn('animDuplicateSelection', Copy, t('anim.commands.duplicateSelection'), 'anim-layers-duplicate')}
      {btn('animDeleteSelection', Trash, t('anim.layers.remove'), 'anim-remove-layer')}
    </div>
  );
}

export function LayersPanel() {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const inside = useAnimationUi((s) => s.inside);
  const listRef = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; target: DropTarget | null } | null>(null);
  const tree = useMemo(() => (doc ? layerTree(doc, inside) : []), [doc, inside]);
  const actions = useRef<RowProps['act']>(null);
  const [act] = useState<RowProps['act']>(() => ({ order: () => actions.current?.order() ?? [], startDrag: (...a) => actions.current?.startDrag(...a) }));
  useLayoutEffect(() => {
    actions.current = { order: () => tree.map((e) => e.layer.id), startDrag };
  });
  if (!doc) return null;

  /** 指针在列表里的位置 → 落点。显示顺序第 r 行之上是 doc.layers 里它后面一位（画在它前面），之下是它这一位 */
  const targetAt = (clientY: number, dragged: string): DropTarget | null => {
    const ul = listRef.current;
    if (!ul) return null;
    const rows = [...ul.querySelectorAll<HTMLElement>('[data-testid="anim-layer"]')];
    for (let r = 0; r < rows.length; r++) {
      const rect = rows[r]!.getBoundingClientRect();
      if (clientY > rect.bottom) continue;
      const entry = tree[r]!;
      if (entry.layer.id === dragged) return null;
      const y = (clientY - rect.top) / rect.height;
      if ((entry.layer.type === 'group' || entry.layer.type === 'null') && y > 0.3 && y < 0.7) return { index: entry.index, into: entry.layer.id, row: r, edge: 'into' };
      return y < 0.5 ? { index: entry.index + 1, into: null, row: r, edge: 'above' } : { index: entry.index, into: null, row: r, edge: 'below' };
    }
    return rows.length > 0 ? { index: 0, into: null, row: rows.length - 1, edge: 'below' } : null;
  };

  function startDrag(e: ReactPointerEvent, entry: TreeEntry) {
    const y0 = e.clientY;
    let moved = false;
    trackPointer(e, {
      move: (ev) => {
        if (!moved && Math.abs(ev.clientY - y0) < 4) return;
        moved = true;
        setDrag({ id: entry.layer.id, target: targetAt(ev.clientY, entry.layer.id) });
      },
      up: (ev) => {
        setDrag(null);
        if (!moved) return;
        const target = targetAt(ev.clientY, entry.layer.id);
        if (!target) return;
        if (target.into) {
          trigger('animSetParent', { layer: entry.layer.id, parent: target.into });
          return;
        }
        // 挪到另一处：父级换成落点那一行的父级（同一层级里排序），再挪到它的上面或下面
        const neighbour = tree[target.row]!.layer;
        if ((neighbour.parent ?? null) !== (entry.layer.parent ?? null)) trigger('animSetParent', { layer: entry.layer.id, parent: neighbour.parent ?? null });
        trigger('animMoveLayerRelative', { layer: entry.layer.id, neighbour: neighbour.id, place: target.edge === 'above' ? 'above' : 'below' });
      },
    }, { live: true });
  }

  const indicator = drag?.target;
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <ScrollArea className="min-h-0 flex-1" data-testid="anim-layers">
        {tree.length === 0 ? (
          <p className="px-3.5 py-2 text-xs leading-snug text-fg-subtle">{t('anim.layers.empty')}</p>
        ) : (
          <TimelineContextMenu resolve={(e) => {
            const layer = (e.target as Element).closest<HTMLElement>('[data-testid="anim-layer"]')?.dataset.layer;
            if (e.target instanceof HTMLInputElement) return null;
            return layer ? { kind: 'layer', layer } : { kind: 'stage' };
          }}>
            <ul data-anim-layers="" ref={listRef} className="relative flex flex-col gap-0.5 px-1.5 pb-2" role="listbox" aria-multiselectable aria-label={t('anim.layers.title')}>
              {tree.map((entry, i) => (
                <Row key={entry.layer.id} entry={entry} first={i === 0} act={act} dragging={drag?.id === entry.layer.id} />
              ))}
              {indicator && (
                <span
                  aria-hidden="true"
                  data-testid="anim-layer-drop"
                  className={cn('pointer-events-none absolute right-1.5 left-1.5 rounded-md', indicator.edge === 'into' ? 'bg-primary-soft' : 'h-0.5 bg-primary')}
                  style={
                    indicator.edge === 'into'
                      ? { top: indicator.row * (ROW_H + 2), height: ROW_H }
                      : { top: (indicator.edge === 'above' ? indicator.row : indicator.row + 1) * (ROW_H + 2) - 1 }
                  }
                />
              )}
            </ul>
          </TimelineContextMenu>
        )}
      </ScrollArea>
      <Footer />
    </div>
  );
}
