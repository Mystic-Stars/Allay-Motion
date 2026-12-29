// 大纲（docs/animation-editor.md 6.2、4.3、6.24）：动画里的对象，最上面的画在最前面，子图层缩进排在父级下面，能折起来。
// 最上面一行是整段动画和镜头，点了在下面的属性编辑器里改；标题行能按名字、种类搜索图层。
// - 点选；Ctrl 点击加选或取消；Shift 点击连选。双击整组合成进入组内。Enter 或 F2 重命名，Enter 确定、Esc 取消。
// - 每行右边的开关：隐藏（眼睛）、独显（耳机）、锁定（锁）；开着的一直显示，关着的悬停时显示。
// - 拖动排序：拖到两行之间是挪位置，拖到组那一行的中间是放进组里（成为它的子图层）。锁定的图层不能拖。
// - 标题行右侧的 + 加图层；底部一行是成组、解组、复制、删除（与快捷键 Ctrl+G、Ctrl+Shift+G、Ctrl+D、Delete 同一组命令）。
import { Button } from '@allay/ui/components/button';
import { WEATHERS } from '../../../shared/animation/weather';
import { Subtitles } from '@phosphor-icons/react';
import { DropdownMenuGroup, DropdownMenuLabel, DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIcon, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { Input, ScrollArea } from '@allay/ui/components/misc';
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CaretRight, FilmSlate, MagnifyingGlass, VideoCamera, X, BezierCurve, Boat, Bone, CloudLightning, CloudRain, CloudSnow, Lightning, LinkSimple, CastleTurret, Crosshair, CubeFocus, CubeTransparent, Lightbulb, StackPlus, AlignLeft, Circle, Copy, Cube, Image, LineSegment, Eye, EyeSlash, Fire, FolderSimple, FolderSimpleMinus, FolderSimplePlus, Headphones, Lock, LockOpen, PencilSimple, Plus, SlidersHorizontal, Square, Sword, TextT, User, PawPrint, Trash, SelectionAll, type Icon } from '@phosphor-icons/react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { tagInk } from './TimelineTools';
import { isObject } from '../../../shared/animation/creatures';
import { ALIGNMENTS } from '../../../shared/animation/layer-edit';
import { layerTree, type TreeEntry } from '../../../shared/animation/layers';
import { isScene, sceneForNew } from '../../../shared/animation/scene3d';
import { isPartLayer, LIGHT_KINDS, SCENE_LAYER_TYPES, type Layer, type LayerType } from '../../../shared/animation/schema';
import { commandEnabled, trigger, useRegistry } from '../../app/registry';
import { useProjectStore } from '../../stores/projectStore';
import { trackPointer } from './pointer';
import { useEditDoc } from './composition';
import { TimelineContextMenu } from './TimelineContextMenu';
import { useClientEdits } from './clientEdits';
import { useAnimationUi } from './uiState';
import { canParent } from './parenting';
import { currentAnimation } from './source';
import { PickWhip } from './PickWhip';
import { MaximizeButton } from '../../app/Area';
import { showTab, useAreas } from './areas';
import { useRowWindow } from './rowWindow';
import { EventComposer } from './EventComposer';
import { browseLayerTemplates } from './templateLayers';
import { inspectTemplateLayer } from './templateInspector';

export const LAYER_ICONS: Record<LayerType, Icon> = { block: Cube, item: Sword, player: User, entity: PawPrint, text: TextT, rect: Square, ellipse: Circle, line: LineSegment, shape: BezierCurve, image: Image, template: FilmSlate, structure: CastleTurret, model: CubeTransparent, bone: Bone, cell: SelectionAll, light: Lightbulb, fx: Fire, group: FolderSimple, null: Crosshair, adjust: SlidersHorizontal };
/** 三维场景是整组合成的一种，图标单独给 */
const WEATHER_ICONS = { rain: CloudRain, snow: CloudSnow, thunder: CloudLightning } as const;
const FX_ICONS = { rain: CloudRain, snow: CloudSnow, lightning: Lightning } as const;
export const layerIcon = (layer: Layer): Icon => (layer.type === 'image' && (layer.video || layer.referenceOnly) ? FilmSlate : isScene(layer) ? CubeFocus : layer.type === 'entity' && isObject(layer.entity) ? Boat : layer.type === 'fx' && layer.kind === 'rope' ? LinkSimple : layer.type === 'fx' && layer.kind in FX_ICONS ? FX_ICONS[layer.kind as keyof typeof FX_ICONS] : LAYER_ICONS[layer.type]);

const ROW_H = 24;
/** 一行连同行间的缝 */
const STEP = ROW_H;
const INDENT = 14;

/** 加图层菜单的分组；灯和三维场景单独一组。新增图层种类要放进其中一组（T-ANIM-95 核对） */
export const ADD_GROUPS = {
  content: ['block', 'item', 'player', 'entity', 'structure', 'model', 'image', 'fx'],
  graphics: ['text', 'rect', 'ellipse', 'line', 'shape', 'template'],
  organize: ['group', 'null', 'adjust'],
} as const satisfies Record<string, readonly LayerType[]>;

/** “添加”菜单的条目：图层标题行的 + 和画面上的添加菜单（StageControls）共用 */
export function AddLayerItems() {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const inside = useAnimationUi((s) => s.inside);
  const selected = useAnimationUi((s) => s.layer);
  const inScene = !!doc && isScene(doc.layers.find((l) => l.id === inside));
  const canLight = !!doc && sceneForNew(doc, 'light', inside, selected) !== null;
  const item = (type: LayerType) => (
    <DropdownMenuItem key={type} disabled={inScene && !SCENE_LAYER_TYPES.includes(type)} onClick={() => type === 'template' ? browseLayerTemplates() : trigger('animAddLayer', { type })} data-testid={`anim-add-${type}`}>
      <DropdownMenuItemIcon icon={LAYER_ICONS[type]} />
      {t(`anim.layerTypes.${type}`)}
    </DropdownMenuItem>
  );
  return (
    <>
      <div role="presentation">
        <DropdownMenuGroup>
          <DropdownMenuLabel>{t('anim.addMenu.content')}</DropdownMenuLabel>
          {ADD_GROUPS.content.map(item)}
          <DropdownMenuItem onClick={() => trigger('animAddLayer', { type: 'entity', entity: 'minecraft:boat' })} data-testid="anim-add-object">
            <DropdownMenuItemIcon icon={Boat} />
            {t('anim.creatures.object')}
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => trigger('animAddLayer', { type: 'fx', fx: 'rope' })} data-testid="anim-add-rope">
            <DropdownMenuItemIcon icon={LinkSimple} />
            {t('anim.fx.kinds.rope')}
          </DropdownMenuItem>
          {WEATHERS.map((weather) => (
            <DropdownMenuItem key={weather} onClick={() => trigger('animAddWeather', { weather })} data-testid={`anim-add-${weather}`}>
              <DropdownMenuItemIcon icon={WEATHER_ICONS[weather]} />
              {t(`anim.weather.${weather}`)}
            </DropdownMenuItem>
          ))}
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
          {ADD_GROUPS.graphics.map((type) => type === 'template' && doc?.cover ? null : item(type))}
          {doc && !doc.cover && (
            <DropdownMenuItem onClick={() => trigger('animOpenDialogue')} data-testid="anim-open-dialogue">
              <DropdownMenuItemIcon icon={Subtitles} />
              {t('speechFlow.title')}…
            </DropdownMenuItem>
          )}
          {window.allay.videos && (['screen', 'reference'] as const).map((mode) => (
            <DropdownMenuItem key={mode} disabled={inScene} data-testid={`anim-add-video-${mode}`} onClick={() => {
              trigger('animAddVideo', { referenceOnly: mode === 'reference' });
              showTab('content');
            }}>
              <DropdownMenuItemIcon icon={mode === 'screen' ? FilmSlate : VideoCamera} />
              {t(`videoFlow.${mode}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuGroup className="mt-1.5">
          <DropdownMenuLabel>{t('anim.addMenu.space')}</DropdownMenuLabel>
          <DropdownMenuItem disabled={inScene} onClick={() => trigger('animAddScene')} data-testid="anim-add-scene">
            <DropdownMenuItemIcon icon={CubeFocus} />
            {t('anim.scene3d.name')}
          </DropdownMenuItem>
          {doc && !doc.cover && (
            <DropdownMenuItem disabled={!!inside} onClick={() => trigger('animEventComposer')} data-testid="anim-add-event">
              <DropdownMenuItemIcon icon={Sword} />
              {t('eventsFlow.title')}…
            </DropdownMenuItem>
          )}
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
    </>
  );
}

export function LayersActions() {
  const { t } = useTranslation();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.layers.add')} title={t('anim.layers.add')} data-testid="anim-add-layer" />}>
        <Plus size={ICON.md - 1} />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="grid w-88 grid-cols-2 items-start gap-x-1" data-testid="anim-add-menu">
        <AddLayerItems />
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
  /** 有没有子图层；有的话是不是折着 */
  fold: 'none' | 'open' | 'closed';
  /** 在第几行、一共几行（只画了看得见的那些时，读屏要靠它） */
  row: number;
  total: number;
  /** 没有主选图层时，第一行接 Tab 焦点 */
  first: boolean;
  dragging: boolean;
  act: { order(): string[]; startDrag(e: ReactPointerEvent, entry: TreeEntry): void };
}

/** entry 每次都是新建的，看里面的东西变没变；act 一直是同一个对象 */
const sameRow = (a: RowProps, b: RowProps) => a.entry.layer === b.entry.layer && a.entry.depth === b.entry.depth && a.entry.index === b.entry.index && a.fold === b.fold && a.row === b.row && a.total === b.total && a.first === b.first && a.dragging === b.dragging && a.act === b.act;

const Row = memo(function Row({ entry, fold, row, total, first, act, dragging }: RowProps) {
  const { t } = useTranslation();
  const { layer, depth } = entry;
  const selected = useAnimationUi((s) => s.layers.includes(layer.id));
  const primary = useAnimationUi((s) => s.layer === layer.id);
  const touched = useClientEdits((s) => s.flash.has(layer.id));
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
        touched && 'ring-1 ring-mark ring-inset',
        layer.hidden && 'opacity-60',
        dragging && 'opacity-40',
      )}
      style={{ height: ROW_H, paddingLeft: 2 + depth * INDENT }}
      onPointerDown={(e) => {
        if (e.button !== 0 || editing) return;
        e.currentTarget.focus({ preventScroll: true });
        const mode = e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'replace';
        if (mode !== 'replace' || !selected) useAnimationUi.getState().selectLayers([layer.id], mode, act.order());
        else useAnimationUi.setState({ layer: layer.id });
        if (mode === 'replace' && !layer.locked) act.startDrag(e, entry);
      }}
      tabIndex={primary || first ? 0 : -1}
      title={layer.type === 'template' ? t('layersFlow.outlineHint') : undefined}
      aria-keyshortcuts={layer.type === 'template' ? 'Alt+Enter F2' : undefined}
      onKeyDown={(e) => {
        if (layer.type === 'template' && e.target === e.currentTarget && e.altKey && e.key === 'Enter' && !e.nativeEvent.isComposing) {
          e.preventDefault();
          if (!e.repeat) inspectTemplateLayer(layer.id);
          return;
        }
        if (e.target !== e.currentTarget || e.nativeEvent.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'Enter' || e.key === 'F2') {
          e.preventDefault();
          rename();
        }
      }}
      onDoubleClick={(e) => {
        if (editing || (e.target as Element).closest('button')) return;
        if (layer.type === 'group' && layer.composite) trigger('animEnterComposition');
        else if (layer.type === 'template') inspectTemplateLayer(layer.id);
        else rename();
      }}
      data-testid="anim-layer"
      data-layer={layer.id}
      data-depth={depth}
      data-selected={selected}
      data-touched={touched || undefined}
      aria-selected={selected}
      aria-current={primary || undefined}
      role="option"
      aria-posinset={row + 1}
      aria-setsize={total}
      aria-label={layer.tagColor ? `${layer.name} · ${t(`anim.tag.${layer.tagColor}`)}` : layer.name}
    >
      {fold === 'none' ? (
        <span className="w-4 shrink-0" />
      ) : (
        <button
          type="button"
          tabIndex={-1}
          aria-expanded={fold === 'open'}
          aria-label={t(fold === 'open' ? 'anim.layers.fold' : 'anim.layers.unfold', { name: layer.name })}
          className="-mr-0.5 grid h-6 w-[18px] shrink-0 place-items-center rounded-sm text-fg-subtle hover:text-foreground"
          data-testid="anim-layer-fold"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => useAnimationUi.getState().toggleFolded(layer.id)}
        >
          <CaretRight size={ICON.xs - 1} weight={ICON_WEIGHT.active} className={cn('transition-transform duration-(--dur-2)', fold === 'open' && 'rotate-90')} />
        </button>
      )}
      {layer.tagColor && <span className="size-3 shrink-0 rounded-sm" title={t(`anim.tag.${layer.tagColor}`)} style={{ backgroundColor: tagInk[layer.tagColor] }} />}
      <LayerIcon size={ICON.sm} weight={selected ? 'fill' : 'regular'} className="shrink-0" />
      {editing ? (
        <input
          autoFocus
          aria-label={t('anim.layers.rename')}
          data-testid="anim-layer-rename"
          className="h-5 min-w-0 flex-1 rounded-sm bg-well px-1.5 text-sm text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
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
      {!layer.locked && layer.type !== 'adjust' && !isPartLayer(layer.type) && (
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
      {!isPartLayer(layer.type) && <Flag on={!!layer.solo} label={t('anim.layers.solo')} icon={Headphones} testId="anim-layer-solo" onToggle={() => trigger('animSetLayerFlags', { layer: layer.id, solo: !layer.solo })} />}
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
      <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={label} title={label} data-testid={testId} disabled={!count || !cmd || !commandEnabled(cmd)} onClick={() => trigger(id)}>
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

/** 搜索时留下的行：名字或种类对得上的，加上它们的上级（看得出在哪个组里） */
export function matchLayers(tree: readonly TreeEntry[], match: (layer: Layer) => boolean): TreeEntry[] {
  const keep = new Set<string>();
  const byId = new Map(tree.map((e) => [e.layer.id, e.layer]));
  for (const { layer } of tree) {
    if (!match(layer)) continue;
    for (let l: Layer | undefined = layer; l && !keep.has(l.id); l = l.parent ? byId.get(l.parent) : undefined) keep.add(l.id);
  }
  return tree.filter((e) => keep.has(e.layer.id));
}

/** 整段动画、镜头：不是图层，但也是场景里能改的东西 */
function DocumentRow({ name }: { name: string }) {
  const { t } = useTranslation();
  const layer = useAnimationUi((s) => s.layer);
  const tab = useAreas((s) => s.tab);
  const open = (to: 'document' | 'camera') => {
    useAnimationUi.getState().select({ layer: null, key: null });
    showTab(to);
  };
  return (
    <div className="flex h-8 shrink-0 items-center gap-1 px-1.5">
      <button type="button" className={cn('flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 text-left text-sm', !layer ? 'text-foreground' : 'text-fg-muted hover:bg-control hover:text-foreground')} title={t('anim.props.document')} data-testid="outliner-document" onClick={() => open('document')}>
        <FilmSlate size={ICON.sm} className="shrink-0" />
        <span className="truncate">{name}</span>
      </button>
      <button type="button" aria-pressed={tab === 'camera'} className="flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 text-sm text-fg-muted hover:bg-control hover:text-foreground" data-testid="outliner-camera" onClick={() => open('camera')}>
        <VideoCamera size={ICON.sm} className="shrink-0" />
        {t('anim.props.camera')}
      </button>
    </div>
  );
}

export function LayersPanel() {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const inside = useAnimationUi((s) => s.inside);
  const folded = useAnimationUi((s) => s.folded);
  const primary = useAnimationUi((s) => s.layer);
  const [query, setQuery] = useState('');
  const listRef = useRef<HTMLUListElement>(null);
  const [drag, setDrag] = useState<{ id: string; target: DropTarget | null } | null>(null);
  const full = useMemo(() => (doc ? layerTree(doc, inside) : []), [doc, inside]);
  const parents = useMemo(() => new Set(full.map((e) => e.layer.parent)), [full]);
  const q = query.trim().toLowerCase();
  const tree = useMemo(() => {
    if (q) return matchLayers(full, (l) => l.name.toLowerCase().includes(q) || t(isScene(l) ? 'anim.scene3d.name' : `anim.layerTypes.${l.type}`).toLowerCase().includes(q));
    // 折起来的图层：跳过后面缩进比它深的
    let hide = Infinity;
    return full.filter((e) => {
      if (e.depth > hide) return false;
      hide = folded[e.layer.id] ? e.depth : Infinity;
      return true;
    });
  }, [full, folded, q, t]);
  const offsets = useMemo(() => Array.from({ length: tree.length + 1 }, (_, i) => i * STEP), [tree.length]);
  const rows = useRowWindow(listRef, offsets);
  // 在画面、时间轴上选中（或外部工具选中）的图层：展开它的上级，滚到看得见
  const reveal = useRef<(id: string) => void>(() => undefined);
  useLayoutEffect(() => {
    reveal.current = (id) => rows.reveal(tree.findIndex((e) => e.layer.id === id));
  });
  useEffect(() => {
    if (!primary) return;
    const cur = currentAnimation()?.doc;
    const ui = useAnimationUi.getState();
    const up: string[] = [];
    for (let p = cur?.layers.find((l) => l.id === primary)?.parent; p && up.length < 32; p = cur?.layers.find((l) => l.id === p)?.parent) if (ui.folded[p]) up.push(p);
    if (up.length > 0) useAnimationUi.setState({ folded: { ...ui.folded, ...Object.fromEntries(up.map((id) => [id, false])) } });
    const frame = requestAnimationFrame(() => reveal.current(primary));
    return () => cancelAnimationFrame(frame);
  }, [primary]);
  const actions = useRef<RowProps['act']>(null);
  const [act] = useState<RowProps['act']>(() => ({ order: () => actions.current?.order() ?? [], startDrag: (...a) => actions.current?.startDrag(...a) }));
  useLayoutEffect(() => {
    actions.current = { order: () => tree.map((e) => e.layer.id), startDrag };
  });
  if (!doc) return null;

  /** 指针在列表里的位置 → 落点。显示顺序第 r 行之上是 doc.layers 里它后面一位（画在它前面），之下是它这一位 */
  const targetAt = (clientY: number, dragged: string): DropTarget | null => {
    const ul = listRef.current;
    if (!ul || tree.length === 0) return null;
    const at = clientY - ul.getBoundingClientRect().top;
    if (at > tree.length * STEP) return { index: 0, into: null, row: tree.length - 1, edge: 'below' };
    const r = Math.min(tree.length - 1, Math.max(0, Math.floor((at + STEP - ROW_H) / STEP)));
    const entry = tree[r]!;
    if (entry.layer.id === dragged) return null;
    const y = (at - r * STEP) / ROW_H;
    if ((entry.layer.type === 'group' || entry.layer.type === 'null') && y > 0.3 && y < 0.7) return { index: entry.index, into: entry.layer.id, row: r, edge: 'into' };
    return y < 0.5 ? { index: entry.index + 1, into: null, row: r, edge: 'above' } : { index: entry.index, into: null, row: r, edge: 'below' };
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
  const focusable = rows.start + Math.max(0, tree.slice(rows.start, rows.end).findIndex((e) => e.layer.id === primary));
  return (
    <section aria-label={t('anim.layers.title')} className="flex h-full min-w-0 flex-col overflow-hidden rounded-xl bg-surface-1" data-testid="panel-outliner">
      <div className="flex h-panel-head shrink-0 items-center gap-1 pr-2 pl-3.5">
        <h2 className="mr-1.5 shrink-0 text-base font-semibold">{t('anim.layers.title')}</h2>
        <label className="relative min-w-0 flex-1">
          <MagnifyingGlass size={ICON.xs} className="pointer-events-none absolute top-1/2 left-2 -translate-y-1/2 text-fg-subtle" aria-hidden="true" />
          <Input value={query} className="pl-6 text-sm" aria-label={t('anim.layers.search')} placeholder={t('anim.layers.search')} data-testid="outliner-search" onChange={(e) => setQuery(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' || !query) return;
              e.stopPropagation();
              setQuery('');
            }} />
          {query && (
            <button type="button" className="absolute top-1/2 right-1 grid size-5 -translate-y-1/2 place-items-center rounded-sm text-fg-subtle hover:text-foreground" aria-label={t('anim.areas.clearSearch')} data-testid="outliner-search-clear" onClick={() => setQuery('')}>
              <X size={ICON.xs} />
            </button>
          )}
        </label>
        <LayersActions />
        <MaximizeButton area="outliner" />
      </div>
      {!inside && <DocumentRow name={doc.name} />}
      <ScrollArea className="min-h-0 flex-1" data-testid="anim-layers">
        {tree.length === 0 ? (
          <p className="px-3.5 py-2 text-xs leading-snug text-fg-subtle">{t(q ? 'anim.layers.noMatch' : 'anim.layers.empty')}</p>
        ) : (
          <TimelineContextMenu resolve={(e) => {
            const layer = (e.target as Element).closest<HTMLElement>('[data-testid="anim-layer"]')?.dataset.layer;
            if (e.target instanceof HTMLInputElement) return null;
            return layer ? { kind: 'layer', layer } : { kind: 'stage' };
          }}>
            <ul data-anim-layers="" ref={listRef} className="relative flex flex-col px-1.5 pb-2" role="listbox" aria-multiselectable aria-label={t('anim.layers.title')}>
              {rows.before > 0 && <li role="presentation" aria-hidden="true" style={{ height: rows.before }} />}
              {tree.slice(rows.start, rows.end).map((entry, i) => (
                <Row key={entry.layer.id} entry={entry} row={rows.start + i} total={tree.length} fold={!parents.has(entry.layer.id) ? 'none' : folded[entry.layer.id] && !q ? 'closed' : 'open'}
                  first={rows.start + i === focusable} act={act} dragging={drag?.id === entry.layer.id} />
              ))}
              {rows.after > 0 && <li role="presentation" aria-hidden="true" style={{ height: rows.after }} />}
              {indicator && (
                <span
                  aria-hidden="true"
                  data-testid="anim-layer-drop"
                  className={cn('pointer-events-none absolute right-1.5 left-1.5 rounded-md', indicator.edge === 'into' ? 'bg-primary-soft' : 'h-0.5 bg-primary')}
                  style={
                    indicator.edge === 'into'
                      ? { top: indicator.row * STEP, height: ROW_H }
                      : { top: (indicator.edge === 'above' ? indicator.row : indicator.row + 1) * STEP - 1 }
                  }
                />
              )}
            </ul>
          </TimelineContextMenu>
        )}
      </ScrollArea>
      <Footer />
      <EventComposer />
    </section>
  );
}
