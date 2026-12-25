// 动画的时间轴（docs/animation-editor.md 6.4–6.6）：动画工作区里替代模板的阶段时间轴（不碰 TimelineTrack）。
// 上面是播放条和视图切换（关键帧 / 曲线 / 动作片段）；关键帧视图里左侧是图层名（可展开成各属性），右侧是刻度、可见区间条、
// 关键帧菱形、音效轨和播放头；曲线视图见 GraphEditor。
//
// 关键帧：点选；Shift / Ctrl 点击加选或取消；在空白处拖出框选；拖选中的任意一个，整组一起挪（吸附到帧、播放头、
// 别的关键帧和标记，按住 Alt 临时不吸附）；选中两个以上时选择框两端的手柄拖动是缩放时间；方向键按一帧挪，Shift 十帧。
// 图层条：按下选中，拖动整条平移（dragBar），两端单独拖改出现区间；框选从空白处开始。
// 复制、粘贴、删除、全选是带快捷键的命令（commands-r3.ts）。一次拖动一步撤销。
import { CoverCollapseButton } from '../cover/CoverStrip';
import { propLabel } from './InspectorFields';
import { ScriptMark } from './ScriptMark';
import { Diamond } from './Diamond';
import { CameraTrack } from './CameraTrack';
import { frameCount } from '@allay/engine/frames';
import { Button } from '@allay/ui/components/button';
import { ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { ArrowsOutLineHorizontal, CaretDown, CaretRight, CaretUp, Funnel, MagnetStraight, MagnifyingGlassMinus, MagnifyingGlassPlus, Pause, Play, Plus, Repeat, SkipBack, SkipForward, SpeakerHigh } from '@phosphor-icons/react';
import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { useTranslation } from 'react-i18next';
import { KEY_EPSILON, keysOf, layerKeyTimes, loopKeyTimes, sameKey, scaleKeys, shiftKeys, SNAP_PX, snapTime, timelineSnapPoints, type KeyRef, type ResolvedTrack } from '../../../shared/animation/edit';
import { compositionPath } from '../../../shared/animation/composition-time';
import { fracOf, panBy, revealTime, viewRange, zoomAt, type TimeView } from '../../../shared/animation/time-view';
import { shiftLayers, shiftTargets } from '../../../shared/animation/shift-layers';
import { tickFrames, tickText } from '../../../shared/animation/ticks';
import { layerTree, setLayerInterval } from '../../../shared/animation/layers';
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { TRACK_FILTERS, type TrackFilter } from '../../../shared/anim-layout';
import { ANIM_PROPS, MAX_ANIMATION_DURATION, type AnimationDoc, type AnimProp, type Layer } from '../../../shared/animation/schema';
import { sceneOf } from '../../../shared/animation/scene3d';
import { trigger } from '../../app/registry';
import { usePreviewStore } from '../../stores/previewStore';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { togglePlay } from '../commands/commands';
import { formatTimecode, usePlayback } from '../transport/TransportBar';
import { GraphEditor } from './GraphEditor';
import { HistoryList } from './HistoryList';
import { keyRefsOf, TimelineContextMenu, type MenuTarget } from './TimelineContextMenu';
import { layerIcon } from './LayersPanel';
import { currentAnimation, replaceDoc } from './source';
import { trackPointer } from './pointer';
import { useEditDoc, useEditTime, seekEditTime, timelineDoc, editTime } from './composition';
import { useAnimationUi, type TimelineView } from './uiState';
import { MaximizeButton } from '../../app/Area';
import { ClipLibrary, takesClips } from './ClipLibrary';
import { setAreas, useAnimArea } from './areas';
import { matchLayers } from './LayersPanel';
import { useRowWindow } from './rowWindow';
import { useTimeUnits } from './TimeField';
import { TimelineTools, tagInk } from './TimelineTools';
import { moveRemapKey } from '../../../shared/animation/remap';
import { timeShifts, type ResolvedLayer } from '../../../shared/animation/resolve';
import { markerLabel } from './commands-timeline';
import { moveMarker, setWorkArea } from '../../../shared/animation/markers';

export const NAME_W = 168;
const ROW_H = 24;
/** 播放条的高度：时间轴收起时只留它 */
export const TRANSPORT_H = 48;
const DEFAULT_SOUND = 'minecraft:ui.button.click';

/** 缩放按钮、Ctrl+滚轮每一下的倍数 */
const ZOOM_STEP = 1.25;

/** 拖动开始时的快照：每次移动都从它重新算（不累积取整误差），提交时一次撤销 */
interface DragState {
  doc: AnimationDoc;
  refs: KeyRef[];
  startX: number;
  started: boolean;
}

export function AnimTimeline() {
  usePlayback();
  const doc = useEditDoc();
  return doc ? <Timeline doc={doc} /> : null;
}

/** 跟着播放头变的部分各自订阅时刻：播放和拖播放头时，下面的图层行都不重画 */
function Timecode({ stamp, recording }: { stamp(t: number): string; recording: boolean }) {
  const outer = useTransportStore((s) => s.time);
  return <span data-testid="transport-time" className={cn('text-xl font-medium tracking-[.2px]', recording && 'text-danger')}>{stamp(outer)}</span>;
}

function InsideTime({ stamp }: { stamp(t: number): string }) {
  return <>{stamp(useEditTime())}</>;
}

/** 播放头；顺带让读屏拿到标尺的当前值，播放时跑出可见范围就翻页 */
function Playhead({ lane, zoom, duration, recording }: { lane: RefObject<HTMLDivElement | null>; zoom: TimeView | null; duration: number; recording: boolean }) {
  const time = useEditTime();
  useEffect(() => {
    if (!zoom) return;
    const next = revealTime(zoom, duration, time);
    if (next !== zoom) useAnimationUi.getState().setZoom(next);
  }, [time, zoom, duration]);
  useEffect(() => lane.current?.setAttribute('aria-valuenow', String(time)), [lane, time]);
  const x = fracOf(viewRange(zoom, duration), time);
  return (
    <div className={cn('pointer-events-none absolute top-0 bottom-0 z-[2]', (x < 0 || x > 1) && 'hidden')} style={{ left: `calc(12px + ${NAME_W}px + (100% - 24px - ${NAME_W}px) * ${x})` }}>
      <span className={cn('absolute top-0 bottom-0 w-px', recording ? 'bg-danger' : 'bg-primary')} data-testid="anim-playhead" />
    </div>
  );
}

function RemapPoint({ at, ...props }: ComponentProps<'button'> & { at: number }) {
  const time = useEditTime();
  return <button type="button" aria-pressed={Math.abs(at - time) < KEY_EPSILON} {...props} />;
}

/** 循环出来的部分：虚线加浅色的菱形，只看不能点。太密时只画虚线 */
function LoopGhosts({ track, start, span, duration }: { track: ResolvedTrack | undefined; start: number; span: number; duration: number }) {
  if (typeof track !== 'object' || !track.loop || track.keys.length < 2) return null;
  const from = Math.max(0, start);
  const to = Math.min(duration, start + span);
  const pct = (tt: number) => `${((tt - start) / span) * 100}%`;
  const first = track.keys[0]!.t;
  const last = track.keys.at(-1)!.t;
  const sides = [...(track.loop.before ? [[from, Math.min(to, first)] as const] : []), ...(track.loop.after ? [[Math.max(from, last), to] as const] : [])];
  return (
    <>
      {sides.map(([a, b]) => b > a && <span key={a} className="pointer-events-none absolute top-1/2 -translate-y-1/2 border-t border-dashed border-fg-subtle" style={{ left: pct(a), width: `${((b - a) / span) * 100}%` }} data-testid="anim-loop-range" />)}
      {(loopKeyTimes(track, from, to, MAX_GHOSTS) ?? []).map((tt) => (
        <span key={tt} className="pointer-events-none absolute top-1/2 size-[7px] -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1px] border border-fg-subtle bg-surface-1" style={{ left: pct(tt) }} data-testid="anim-loop-key" />
      ))}
    </>
  );
}

/** 这个图层在时间轴上有东西可调：关键帧，或时间重映射的点 */
const hasKeys = (l: Layer, r: ResolvedLayer) => (l.type === 'group' && !!l.remap) || Object.values(r.props).some((track) => keysOf(track).length > 0);

/** 时间轴列哪些图层；按工作区记住 */
function TrackFilterMenu() {
  const { t } = useTranslation();
  const filter = useAnimArea('rows');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className={cn('shrink-0', filter === 'all' ? 'text-fg-muted' : 'text-primary-text hover:text-primary-text')} title={t('anim.timeline.rows.title')} aria-label={`${t('anim.timeline.rows.title')} · ${t(`anim.timeline.rows.${filter}`)}`} data-testid="anim-rows" />}>
        <Funnel size={ICON.sm} weight={filter === 'all' ? 'regular' : 'fill'} />
        <span className="@max-[860px]/timeline:hidden">{t(`anim.timeline.rows.${filter}`)}</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <DropdownMenuRadioGroup value={filter} onValueChange={(v) => setAreas({ rows: v as TrackFilter })}>
          {TRACK_FILTERS.map((id) => <DropdownMenuRadioItem key={id} value={id} data-testid={`anim-rows-${id}`}>{t(`anim.timeline.rows.${id}`)}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        <p className="px-2 py-1 text-xs text-fg-subtle">{t('anim.timeline.rows.hint')}</p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 图层行要用的操作。对象本身一直是同一个，行才能只在自己的数据变了时重画 */
interface RowActions {
  dragBar(id: string, e: ReactPointerEvent): void;
  dragInterval(id: string, side: 'from' | 'to', at: number, e: ReactPointerEvent): void;
  dragKeys(refs: KeyRef[], e: ReactPointerEvent): void;
  dragRemap(id: string, i: number, e: ReactPointerEvent): void;
  nudge(e: ReactKeyboardEvent): void;
  nudgeRemap(id: string, i: number, e: ReactKeyboardEvent): void;
  order(): string[];
}

interface TrackRowProps {
  layer: Layer;
  r: ResolvedLayer;
  depth: number;
  open: boolean;
  selected: boolean;
  /** 这一层里选中的关键帧 */
  keys: readonly KeyRef[];
  start: number;
  span: number;
  duration: number;
  zoomed: boolean;
  act: RowActions;
}

/** 一条轨道最多画多少个循环出来的菱形 */
const MAX_GHOSTS = 120;
const NO_KEYS: readonly KeyRef[] = [];

function sameRow(a: TrackRowProps, b: TrackRowProps): boolean {
  return (Object.keys(b) as (keyof TrackRowProps)[]).every((k) => k === 'keys' || a[k] === b[k]) && a.keys.length === b.keys.length && a.keys.every((k, i) => sameKey(k, b.keys[i]!));
}

/** 一个图层：名字、可见区间条、合并的菱形，展开后每条属性一行 */
const TrackRow = memo(function TrackRow({ layer, r: rl, depth, open, selected, keys, start, span, duration, zoomed, act }: TrackRowProps) {
  const { t } = useTranslation();
  const { format } = useTimeUnits();
  const fx = (tt: number) => (tt - start) / span;
  const isSel = (k: KeyRef) => keys.some((s) => sameKey(s, k));
  const from = fx(rl.from ?? 0);
  const to = fx(Math.min(rl.to ?? duration, duration));
  const LayerIcon = layerIcon(layer);
  return (
    <div data-testid="anim-track" data-layer={layer.id} data-tag={layer.tagColor}>
      <div className={cn('flex items-center rounded-sm', selected && 'bg-control')} style={{ height: ROW_H }}>
        <button
          type="button"
          data-layer-row={layer.id}
          aria-label={layer.tagColor ? `${layer.name} · ${t(`anim.tag.${layer.tagColor}`)}` : layer.name}
          className={cn('flex min-w-0 shrink-0 items-center gap-1.5 pr-2 text-left text-xs text-fg-muted hover:text-foreground', layer.hidden && 'opacity-60')}
          style={{ width: NAME_W, paddingLeft: depth * 12 }}
          onClick={(e) => useAnimationUi.getState().selectLayers([layer.id], e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'replace', act.order())}
          onDoubleClick={() => {
            if (layer.type === 'group' && layer.composite) trigger('animEnterComposition');
          }}
          title={layer.type === 'group' && layer.composite ? t('anim.composition.enter') : undefined}
        >
          <span
            role="button"
            tabIndex={0}
            aria-label={t(open ? 'anim.timeline.collapse' : 'anim.timeline.expand', { name: layer.name })}
            aria-expanded={open}
            className="grid size-4 place-items-center rounded-sm hover:bg-control-hi"
            data-testid="anim-track-expand"
            onClick={(e) => {
              e.stopPropagation();
              useAnimationUi.getState().toggleExpanded(layer.id);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                e.stopPropagation();
                useAnimationUi.getState().toggleExpanded(layer.id);
              }
            }}
          >
            <CaretRight size={ICON.xs - 1} weight={ICON_WEIGHT.active} className={cn('transition-transform duration-(--dur-2)', open && 'rotate-90')} />
          </span>
          {layer.tagColor && <span className="size-3 shrink-0 rounded-sm" title={t(`anim.tag.${layer.tagColor}`)} style={{ backgroundColor: tagInk[layer.tagColor] }} />}
          <LayerIcon size={ICON.xs} className="shrink-0" />
          <span className={cn('truncate', selected && 'text-foreground')}>{layer.name}</span>
        </button>
        <div className={cn('relative h-full flex-1', zoomed && 'overflow-x-clip')}>
          <span className={cn('absolute top-1/2 h-4 -translate-y-1/2 rounded-[4px]', selected ? 'bg-fg-faint' : 'bg-control-hi', !layer.locked && 'cursor-grab active:cursor-grabbing')} style={{ backgroundColor: layer.tagColor && tagInk[layer.tagColor], left: `${from * 100}%`, width: `${Math.max(0, to - from) * 100}%` }} title={layer.locked ? undefined : t('anim.timeline.barHint')} onPointerDown={(e) => act.dragBar(layer.id, e)} data-testid="anim-interval" data-layer-row={layer.id} data-layer={layer.id}>
            {/* 可见区间两端可拖（锁定的图层不能） */}
            {!layer.locked && (
              <>
                <span role="slider" aria-label={t('anim.timeline.intervalStart', { name: layer.name })} aria-valuenow={rl.from ?? 0} tabIndex={-1} className="absolute top-0 -left-0.5 z-[1] h-full w-1.5 cursor-ew-resize rounded-l-[3px] hover:bg-fg-muted" onPointerDown={(e) => act.dragInterval(layer.id, 'from', rl.from ?? 0, e)} data-testid="anim-interval-from" />
                <span role="slider" aria-label={t('anim.timeline.intervalEnd', { name: layer.name })} aria-valuenow={Math.min(rl.to ?? duration, duration)} tabIndex={-1} className="absolute top-0 -right-0.5 z-[1] h-full w-1.5 cursor-ew-resize rounded-r-[3px] hover:bg-fg-muted" onPointerDown={(e) => act.dragInterval(layer.id, 'to', Math.min(rl.to ?? duration, duration), e)} data-testid="anim-interval-to" />
              </>
            )}
          </span>
          {layerKeyTimes(rl).map((kt) => {
            const refs = ANIM_PROPS.filter((p) => keysOf(rl.props[p]).some((k) => Math.abs(k.t - kt) < KEY_EPSILON)).map((p) => ({ layer: layer.id, prop: p, t: kt }));
            const all = refs.length > 0 && refs.every(isSel);
            return (
              <Diamond
                key={kt}
                x={fx(kt)}
                selected={all}
                label={t('anim.timeline.keyAt', { t: format(kt) })}
                dim
                onBar={selected}
                data={{ 'key-layer': layer.id, 'key-t': String(kt) }}
                onPointerDown={layer.locked ? undefined : (e) => act.dragKeys(refs, e)}
              />
            );
          })}
        </div>
      </div>
      {layer.type === 'group' && layer.remap && (
        <div className="flex items-center" style={{ height: ROW_H - 2 }} data-testid="anim-remap-track">
          <span className="shrink-0 truncate pl-9 text-[11px] text-fg-subtle" style={{ width: NAME_W }}>{t('anim.composition.remap')}</span>
          <div className="relative h-full flex-1 overflow-x-clip">
            <span className="absolute top-1/2 h-px w-full bg-divider" />
            {layer.remap.keys.map((k, i) => (
              <RemapPoint at={k.t} onPointerDown={(e) => act.dragRemap(layer.id, i, e)} onKeyDown={(e) => act.nudgeRemap(layer.id, i, e)} key={i} className={cn('absolute top-1/2 size-2 -translate-x-1/2 -translate-y-1/2 rotate-45 rounded-[1px] bg-fg-muted hover:bg-primary aria-pressed:bg-primary', !layer.locked && 'cursor-ew-resize')} style={{ left: `${fx(k.t) * 100}%` }}
                data-testid="anim-remap-point" aria-label={t('anim.composition.remapPoint', { time: format(k.t), value: format(k.v) })}
                onClick={() => {
                  useTransportStore.getState().setPlaying(false);
                  useAnimationUi.getState().selectLayers([layer.id]);
                  seekEditTime(k.t);
                }} />
            ))}
          </div>
        </div>
      )}
      {open &&
        ANIM_PROPS.filter((p) => keysOf(rl.props[p]).length > 0).map((prop) => (
          <div key={prop} className="flex items-center" style={{ height: ROW_H - 2 }} data-testid="anim-prop-track" data-prop={prop}>
            <span className="flex shrink-0 items-center gap-1 pl-9 text-[11px] text-fg-subtle" style={{ width: NAME_W }}>
              <span className="truncate">{propLabel(t, layer, prop)}</span>
              <ScriptMark target={layer.id} prop={prop} />
            </span>
            <div className={cn('relative h-full flex-1', zoomed && 'overflow-x-clip')}>
              <span className="absolute top-1/2 h-px w-full bg-divider" />
              <LoopGhosts track={rl.props[prop]} start={start} span={span} duration={duration} />
              {keysOf(rl.props[prop]).map((k) => {
                const ref = { layer: layer.id, prop, t: k.t };
                return (
                  <Diamond
                    key={k.t}
                    x={fx(k.t)}
                    selected={isSel(ref)}
                    label={t('anim.timeline.propKeyAt', { prop: propLabel(t, layer, prop), t: format(k.t) })}
                    testId="anim-key"
                    data={{ 'key-layer': layer.id, 'key-prop': prop, 'key-t': String(k.t) }}
                    onPointerDown={layer.locked ? undefined : (e) => act.dragKeys([ref], e)}
                    onKeyDown={act.nudge}
                  />
                );
              })}
            </div>
          </div>
        ))}
    </div>
  );
}, sameRow);

function Timeline({ doc }: { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const fps = useProjectStore((s) => s.output.fps);
  const { showFrames, format } = useTimeUnits();
  const recording = useAnimationUi((s) => s.recording);
  const stamp = (seconds: number) => showFrames ? t('anim.quick.frame', { n: Math.round(seconds * fps) }) : formatTimecode(seconds, fps);
  const playing = useTransportStore((s) => s.playing);
  const loop = useTransportStore((s) => s.loop);
  const ready = usePreviewStore((s) => s.status.kind === 'ready');
  const selectedLayers = useAnimationUi((s) => s.layers);
  const selKeys = useAnimationUi((s) => s.keys);
  const inside = useAnimationUi((s) => s.inside);
  const selSound = useAnimationUi((s) => s.sound);
  const expanded = useAnimationUi((s) => s.expanded);
  const view = useAnimationUi((s) => s.view);
  const filter = useAnimArea('rows');
  const graphMode = useAnimationUi((s) => s.graphMode);
  const snap = useAnimationUi((s) => s.snap);
  const zoom = useAnimationUi((s) => s.zoom);
  const laneRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const tracksRef = useRef<HTMLDivElement>(null);
  const open = useAnimArea('tracks');
  const actions = useRef<RowActions>(null);
  const [act] = useState<RowActions>(() => ({
    dragBar: (...a) => actions.current?.dragBar(...a),
    dragInterval: (...a) => actions.current?.dragInterval(...a),
    dragKeys: (...a) => actions.current?.dragKeys(...a),
    dragRemap: (...a) => actions.current?.dragRemap(...a),
    nudge: (e) => actions.current?.nudge(e),
    nudgeRemap: (...a) => actions.current?.nudgeRemap(...a),
    order: () => actions.current?.order() ?? [],
  }));
  const [box, setBox] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const resolved = useMemo(() => timelineDoc(doc, inside), [doc, inside]);
  const durationNow = resolved.duration;
  // Ctrl+滚轮在指针处缩放，Shift+滚轮（或横向滚轮）左右滚动；普通滚轮照常上下滚图层（监听要非被动的才能拦下滚轮）
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !durationNow) return undefined;
    const onWheel = (e: WheelEvent) => {
      const lane = laneRef.current?.getBoundingClientRect();
      if (!lane || lane.width <= 0) return;
      const ui = useAnimationUi.getState();
      const range = viewRange(ui.zoom, durationNow);
      const span = range.end - range.start;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const anchor = range.start + ((e.clientX - lane.left) / lane.width) * span;
        ui.setZoom(zoomAt(ui.zoom, durationNow, anchor, e.deltaY < 0 ? 1 / ZOOM_STEP : ZOOM_STEP));
      } else if (ui.zoom && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        e.preventDefault();
        const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
        ui.setZoom(panBy(ui.zoom, durationNow, (d / lane.width) * span));
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [durationNow, view, open]);
  // 工作区（第 11 项）：预览在这一段里循环播放；离开动画工作区时清掉
  const workArea = resolved.workArea;
  useEffect(() => {
    useTransportStore.getState().setRange(workArea ? { from: workArea.from, to: workArea.to } : null);
  }, [workArea]);
  useEffect(() => () => useTransportStore.getState().setRange(null), []);
  const duration = resolved.duration;
  const range = viewRange(zoom, duration);
  const markers = resolved.markers ?? [];
  const span = range.end - range.start;
  /** 时刻在轨道上的位置（可见范围里的比例） */
  const fx = (tt: number) => fracOf(range, tt);
  const total = frameCount(duration, fps);
  const frame = (x: number) => Math.min(duration, Math.max(0, Math.round(x * fps) / fps));
  const laneWidth = () => laneRef.current?.getBoundingClientRect().width ?? 1;
  const timeAt = (clientX: number): number => {
    const r = laneRef.current?.getBoundingClientRect();
    if (!r || r.width <= 0) return 0;
    return frame(range.start + ((clientX - r.left) / r.width) * span);
  };
  const zoomBy = (factor: number) => useAnimationUi.getState().setZoom(zoomAt(zoom, duration, editTime(), factor));
  const snapPoints = (exclude: readonly KeyRef[]) => timelineSnapPoints(resolved, editTime(), exclude);
  const snapTol = () => (SNAP_PX / laneWidth()) * span;

  // ---- 定位 ----
  const scrub = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    useTransportStore.getState().setPlaying(false);
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    seekEditTime(timeAt(e.clientX));
    const move = (ev: PointerEvent) => seekEditTime(timeAt(ev.clientX));
    const up = () => {
    };
    trackPointer(e, { move, up }, { live: true });
  };

  // ---- 框选（在轨道的空白处拖） ----
  const startBox = (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
    const body = bodyRef.current;
    if (!body) return;
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
      moved = true;
      setBox({ x0, y0, x1: ev.clientX, y1: ev.clientY });
    };
    const up = (ev: PointerEvent) => {
      setBox(null);
      if (!moved) {
        // 点在空白处：定位并清空选择
        if (!additive) useAnimationUi.getState().selectKeys([]);
        useTransportStore.getState().setPlaying(false);
        seekEditTime(timeAt(ev.clientX));
        return;
      }
      const [l, r] = [Math.min(x0, ev.clientX), Math.max(x0, ev.clientX)];
      const [tp, bt] = [Math.min(y0, ev.clientY), Math.max(y0, ev.clientY)];
      const hits: KeyRef[] = [];
      for (const el of body.querySelectorAll<HTMLElement>('[data-key-layer]')) {
        // 框碰到菱形就算选中（不要求中心在框里）：贴着轨道两端的关键帧也框得到
        const rect = el.getBoundingClientRect();
        if (rect.right < l || rect.left > r || rect.bottom < tp || rect.top > bt) continue;
        const layer = el.dataset.keyLayer!;
        const kt = Number(el.dataset.keyT);
        const prop = el.dataset.keyProp as AnimProp | undefined;
        if (prop) hits.push({ layer, prop, t: kt });
        else {
          // 图层那一行的菱形：这个时刻上这个图层所有属性的关键帧
          const rl = resolved.layers.find((x) => x.id === layer);
          for (const p of ANIM_PROPS) if (rl && keysOf(rl.props[p]).some((k) => Math.abs(k.t - kt) < KEY_EPSILON)) hits.push({ layer, prop: p, t: kt });
        }
      }
      useAnimationUi.getState().selectKeys(hits, additive ? 'add' : 'replace');
    };
    trackPointer(e, { move, up }, { live: true });
  };

  // ---- 拖动关键帧（整组） ----
  const dragKeys = (refs: KeyRef[], additive: boolean) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const ui = useAnimationUi.getState();
    const already = refs.every((r) => ui.keys.some((k) => sameKey(k, r)));
    if (additive) {
      ui.selectKeys(refs, 'toggle');
      return;
    }
    if (!already) ui.selectKeys(refs);
    const group = already ? ui.keys : refs;
    const cur = currentAnimation();
    if (!cur) return;
    useTransportStore.getState().setPlaying(false);
    const st: DragState = { doc: cur.doc, refs: group, startX: e.clientX, started: false };
    const lead = refs[0]!;
    const move = (ev: PointerEvent) => {
      const w = laneWidth();
      let dt = ((ev.clientX - st.startX) / w) * span;
      if (!st.started && Math.abs(ev.clientX - st.startX) < 3) return;
      if (!st.started) {
        beginGesture();
        st.started = true;
      }
      // 吸附：被拖的那个关键帧对齐到帧，再按吸附点修正（Alt 不吸附）
      let to = frame(lead.t + dt);
      if (useAnimationUi.getState().snap && !ev.altKey) to = snapTime(to, snapPoints(st.refs), snapTol());
      dt = to - lead.t;
      const r = shiftKeys(st.doc, st.refs, dt, duration);
      if (r && replaceDoc(r.doc)) useAnimationUi.getState().selectKeys(r.refs);
    };
    const up = () => {
      if (st.started) endGesture();
      else {
        // 点了一下（没拖）：只选它（之前选中的一大组里点一个，松开时只留下这一个，同 After Effects）
        if (already) useAnimationUi.getState().selectKeys(refs);
        seekEditTime(lead.t);
      }
    };
    trackPointer(e, { move, up });
  };

  /** 选择框两端的手柄：以另一端为中心缩放时间 */
  const dragScale = (side: 'start' | 'end', minT: number, maxT: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const cur = currentAnimation();
    if (!cur || maxT - minT < KEY_EPSILON) return;
    const base = cur.doc;
    const refs = useAnimationUi.getState().keys;
    const pivot = side === 'end' ? minT : maxT;
    let started = false;
    const move = (ev: PointerEvent) => {
      if (!started) {
        beginGesture();
        started = true;
      }
      let edge = timeAt(ev.clientX);
      if (useAnimationUi.getState().snap && !ev.altKey) edge = snapTime(edge, snapPoints(refs), snapTol());
      const span = side === 'end' ? edge - pivot : pivot - edge;
      const factor = span / (maxT - minT);
      if (!(factor > 0.01)) return;
      const r = scaleKeys(base, refs, pivot, factor, duration);
      if (r && replaceDoc(r.doc)) useAnimationUi.getState().selectKeys(r.refs);
    };
    const up = () => {
      if (started) endGesture();
    };
    trackPointer(e, { move, up });
  };

  /**
   * 按住图层条：选中这一层；拖动就整条平移，关键帧和组里的内容一起走，选中的几层一起动，吸附同关键帧。
   * 拖的时候按住 Ctrl（⌘）只移动出现区间，关键帧留在原处。Shift、Ctrl 点一下（没拖）是加选、取消，和点图层名一样。
   */
  const dragBar = (id: string) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    const cur = currentAnimation();
    const pressed = cur?.doc.layers.find((l) => l.id === id);
    if (!cur || !pressed) return;
    const ui = useAnimationUi.getState();
    const additive = e.shiftKey || e.ctrlKey || e.metaKey;
    const order = layers.map(({ l }) => l.id);
    const already = ui.layers.includes(id);
    if (!additive && !already) ui.selectLayers([id]);
    const base = cur.doc;
    const stored = cur.source.animation!.doc;
    const targets = shiftTargets(base, pressed.locked ? [] : already ? ui.layers : [id]);
    const moving = new Set(targets);
    // 吸附到不跟着动的东西上；自己的两端都能吸
    const still = { ...resolved, layers: resolved.layers.filter((l) => !moving.has(l.id)) };
    const from = pressed.from ?? 0;
    const to = pressed.to;
    const x0 = e.clientX;
    let started = false;
    trackPointer(e, {
      move: (ev) => {
        if (targets.length === 0 || (!started && Math.abs(ev.clientX - x0) < 3)) return;
        if (!started) {
          if (additive && !already) ui.selectLayers([id]);
          else useAnimationUi.setState({ keys: [], key: null, sound: null });
          useTransportStore.getState().setPlaying(false);
          beginGesture();
          started = true;
        }
        const raw = ((ev.clientX - x0) / laneWidth()) * span;
        let dt = Math.round((from + raw) * fps) / fps - from;
        if (useAnimationUi.getState().snap && !ev.altKey) {
          const points = timelineSnapPoints(still, editTime(), []);
          const near = (to === undefined ? [from] : [from, to])
            .map((edge) => ({ edge, at: snapTime(edge + raw, points, snapTol()) }))
            .filter(({ at }) => points.includes(at))
            .map(({ edge, at }) => at - edge);
          const best = near.sort((a, b) => Math.abs(a - raw) - Math.abs(b - raw))[0];
          if (best !== undefined) dt = best;
        }
        replaceDoc(shiftLayers(base, targets, dt, { inside, duration, frame: 1 / fps, contents: !(ev.ctrlKey || ev.metaKey) }) ?? base, stored);
      },
      up: (ev) => {
        if (started) endGesture();
        else if (ev.type === 'pointerup' && (additive || already)) useAnimationUi.getState().selectLayers([id], e.ctrlKey || e.metaKey ? 'toggle' : e.shiftKey ? 'range' : 'replace', order);
      },
    });
  };

  /** 拖可见区间的一端（吸附同关键帧；一次拖动一步撤销） */
  const dragInterval = (layerId: string, side: 'from' | 'to', at: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const cur = currentAnimation();
    if (!cur) return;
    const base = cur.doc;
    const x0 = e.clientX;
    const points = timelineSnapPoints(resolved, editTime(), [], { id: layerId, side });
    let started = false;
    trackPointer(e, {
      move: (ev) => {
        if (!started && Math.abs(ev.clientX - x0) < 2) return;
        if (!started) {
          beginGesture();
          started = true;
        }
        let to = frame(at + ((ev.clientX - x0) / laneWidth()) * span);
        if (useAnimationUi.getState().snap && !ev.altKey) to = snapTime(to, points, snapTol());
        const next = setLayerInterval(base, layerId, side === 'from' ? to : undefined, side === 'to' ? to : undefined, duration);
        if (next) replaceDoc(next);
      },
      up: () => {
        if (started) endGesture();
      },
    });
  };

  /** 选中的关键帧按一帧（Shift 十帧）挪 */
  const nudge = (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    const keys = useAnimationUi.getState().keys;
    if (keys.length === 0) return;
    e.preventDefault();
    const dt = ((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 10 : 1)) / fps;
    trigger('animMoveKeys', { keys, dt });
  };

  // ---- 标记点、工作区（第 11 项） ----
  /** 拖标记改时刻（吸附同关键帧），点一下跳过去 */
  const dragMarker = (id: string, at: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const cur = currentAnimation();
    if (!cur) return;
    const base = cur.doc;
    const x0 = e.clientX;
    let started = false;
    trackPointer(e, {
      move: (ev) => {
        if (!started && Math.abs(ev.clientX - x0) < 3) return;
        if (!started) {
          beginGesture();
          started = true;
        }
        let to = frame(at + ((ev.clientX - x0) / laneWidth()) * span);
        if (useAnimationUi.getState().snap && !ev.altKey) to = snapTime(to, snapPoints([]).filter((p) => Math.abs(p - at) > KEY_EPSILON), snapTol());
        const next = moveMarker(base, id, to);
        if (next) replaceDoc(next);
      },
      up: () => {
        if (started) endGesture();
        else {
          useTransportStore.getState().setPlaying(false);
          seekEditTime(at);
        }
      },
    });
  };
  const nudgeRemap = (id: string, i: number) => (e: ReactKeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    e.stopPropagation();
    const base = currentAnimation()?.doc;
    const layer = base?.layers.find((l) => l.id === id);
    if (!base || layer?.type !== 'group' || layer.locked || !layer.remap) return;
    const start = timeShifts(base, inside).get(id) ?? 0;
    const at = layer.remap.keys[i]!.t;
    const delta = (e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 10 : 1) / fps;
    const remap = moveRemapKey(layer.remap, i, at + delta, Math.max(0, start), Math.min(duration, start + MAX_ANIMATION_DURATION));
    if (!remap || remap.keys[i]!.t === at) return;
    useTransportStore.getState().setPlaying(false);
    if (replaceDoc({ ...base, layers: base.layers.map((l) => l === layer ? { ...layer, remap } : l) })) {
      useAnimationUi.getState().selectLayers([id]);
      seekEditTime(remap.keys[i]!.t);
    }
  };

  const dragRemap = (id: string, i: number) => (e: ReactPointerEvent) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const base = currentAnimation()?.doc;
    const layer = base?.layers.find((l) => l.id === id);
    if (!base || layer?.type !== 'group' || !layer.remap || layer.locked) return;
    const track = layer.remap;
    const key = track.keys[i];
    if (!key) return;
    const start = timeShifts(base, inside).get(id) ?? 0;
    const end = Math.min(duration, start + MAX_ANIMATION_DURATION);
    const x = e.clientX;
    let started = false;
    let at = key.t;
    trackPointer(e, {
      move: (ev) => {
        if (!started && Math.abs(ev.clientX - x) < 3) return;
        if (!started) {
          useTransportStore.getState().setPlaying(false);
          beginGesture();
          started = true;
        }
        const raw = key.t + ((ev.clientX - x) / laneWidth()) * span;
        // 吸附按原始像素距离计算，先取整到帧会漏掉两帧之间的标记。
        const targets = useAnimationUi.getState().snap && !ev.altKey ? [editTime(), ...markers.map((m) => m.t)] : [];
        const snapped = snapTime(raw, targets, snapTol());
        const to = targets.includes(snapped) ? snapped : frame(raw);
        const remap = moveRemapKey(track, i, to, Math.max(0, start), end);
        if (!remap || remap.keys[i]!.t === at) return;
        const layers = base.layers.map((l) => l === layer ? { ...layer, remap } : l);
        if (replaceDoc({ ...base, layers })) at = remap.keys[i]!.t;
      },
      up: (ev) => {
        if (!started) return;
        endGesture();
        if (ev.type === 'pointerup') {
          useAnimationUi.getState().selectLayers([id]);
          seekEditTime(at);
        }
      },
    });
  };
  /** 拖工作区的一端 */
  const dragWorkArea = (side: 'from' | 'to', at: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const cur = currentAnimation();
    if (!cur) return;
    const base = cur.doc;
    const x0 = e.clientX;
    let started = false;
    trackPointer(e, {
      move: (ev) => {
        if (!started && Math.abs(ev.clientX - x0) < 2) return;
        if (!started) {
          beginGesture();
          started = true;
        }
        let to = frame(at + ((ev.clientX - x0) / laneWidth()) * span);
        if (useAnimationUi.getState().snap && !ev.altKey) to = snapTime(to, snapPoints([]).filter((p) => Math.abs(p - at) > KEY_EPSILON), snapTol());
        const next = setWorkArea(base, duration, side === 'from' ? to : undefined, side === 'to' ? to : undefined);
        if (next) replaceDoc(next);
      },
      up: () => {
        if (started) endGesture();
      },
    });
  };

  // ---- 右键菜单：按点中的东西给目标 ----
  const menuTarget = (e: ReactMouseEvent): MenuTarget | null => {
    const el = e.target as HTMLElement;
    const mk = el.closest<HTMLElement>('[data-marker]');
    if (mk) {
      const i = markers.findIndex((m) => m.id === mk.dataset.marker);
      const m = markers[i];
      return m ? { kind: 'marker', id: m.id, t: m.t, label: m.label ?? '' } : null;
    }
    const key = el.closest<HTMLElement>('[data-key-layer]');
    if (key) {
      const locked = doc.layers.find((l) => l.id === key.dataset.keyLayer)?.locked;
      if (locked) return null;
      const refs = keyRefsOf(key, (layer, kt) => ANIM_PROPS.filter((p) => keysOf(resolved.layers.find((x) => x.id === layer)?.props[p]).some((k) => Math.abs(k.t - kt) < KEY_EPSILON)));
      return refs.length > 0 ? { kind: 'key', refs } : null;
    }
    const row = el.closest<HTMLElement>('[data-layer-row]');
    if (row) return { kind: 'layer', layer: row.dataset.layerRow! };
    const lane = laneRef.current?.getBoundingClientRect();
    if (lane && e.clientX >= lane.left && e.clientX <= lane.right) return { kind: 'time', t: timeAt(e.clientX) };
    return null;
  };

  // ---- 音效轨 ----
  const dragSound = (id: string, at: number) => (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    useAnimationUi.getState().selectSound(id);
    const cur = currentAnimation();
    if (!cur) return;
    const x0 = e.clientX;
    const base = cur.doc;
    let started = false;
    const move = (ev: PointerEvent) => {
      if (!started && Math.abs(ev.clientX - x0) < 3) return;
      if (!started) {
        beginGesture();
        started = true;
      }
      let to = frame(at + ((ev.clientX - x0) / laneWidth()) * span);
      if (useAnimationUi.getState().snap && !ev.altKey) to = snapTime(to, snapPoints([]).filter((p) => Math.abs(p - at) > KEY_EPSILON), snapTol());
      const i = base.sounds.findIndex((s) => s.id === id);
      if (i < 0) return;
      const next = structuredClone(base);
      next.sounds[i]!.at = to;
      next.sounds.sort((a, b) => a.at - b.at);
      replaceDoc(next);
    };
    const up = () => {
      if (started) endGesture();
      else seekEditTime(at);
    };
    trackPointer(e, { move, up });
  };

  const rulerWidth = laneRef.current?.getBoundingClientRect().width || 600;
  const step = tickFrames(span, rulerWidth, fps);
  const ticks: number[] = [];
  for (let n = Math.ceil((range.start * fps) / step - 1e-6) * step; n <= range.end * fps + 1e-6; n += step) ticks.push(n);
  // 显示顺序与图层面板相同：画在最前面的在最上面，子图层缩进排在父级下面
  const byId = new Map(resolved.layers.map((l) => [l.id, l]));
  const full = layerTree(doc, inside);
  const tree = full.map((e) => ({ l: e.layer, r: byId.get(e.layer.id)!, depth: e.depth }));
  // “动作片段”视图只列能用片段的图层
  // 关键帧视图按“列哪些图层”筛；选中的始终在，留下的连同上级一起列，缩进才看得懂
  const kept = view !== 'keys' || filter === 'all' ? null
    : new Set(matchLayers(full, (l) => selectedLayers.includes(l.id) || (filter === 'keyed' && hasKeys(l, byId.get(l.id)!))).map((e) => e.layer.id));
  const layers = view === 'clips' ? tree.filter(({ l }) => takesClips(l)) : kept ? tree.filter(({ l }) => kept.has(l.id)) : tree;
  const offsets = [0];
  for (const { l, r } of layers) {
    const extra = (l.type === 'group' && l.remap ? 1 : 0) + (expanded[l.id] ? ANIM_PROPS.filter((p) => keysOf(r.props[p]).length > 0).length : 0);
    offsets.push(offsets.at(-1)! + ROW_H + extra * (ROW_H - 2));
  }
  const rows = useRowWindow(tracksRef, offsets, zoom ? 32 : 24);
  const path = inside ? compositionPath(doc, inside) : [];
  const insideGroup = path.at(-1);
  // 选中的三维场景（或选中的东西所在的场景）有自己的镜头时，把它的镜头轨也列出来
  const primary = selectedLayers.at(-1);
  const lensId = primary && (sceneOf(doc, primary) ?? primary);
  const lensScene = layers.map(({ l }) => l).find((l): l is Extract<Layer, { type: 'group' }> => l.id === lensId && l.type === 'group' && !!l.scene3d);
  const selByLayer = new Map<string, KeyRef[]>();
  for (const k of selKeys) selByLayer.set(k.layer, [...(selByLayer.get(k.layer) ?? []), k]);
  useLayoutEffect(() => {
    actions.current = {
      dragBar: (id, e) => dragBar(id)(e),
      dragInterval: (id, side, at, e) => dragInterval(id, side, at)(e),
      dragKeys: (refs, e) => dragKeys(refs, e.shiftKey || e.ctrlKey || e.metaKey)(e),
      dragRemap: (id, i, e) => dragRemap(id, i)(e),
      nudge,
      nudgeRemap: (id, i, e) => nudgeRemap(id, i)(e),
      order: () => layers.map(({ l }) => l.id),
    };
  });
  const selTimes = selKeys.map((k) => k.t);
  const minT = selTimes.length > 1 ? Math.min(...selTimes) : 0;
  const maxT = selTimes.length > 1 ? Math.max(...selTimes) : 0;
  const showScale = selKeys.length > 1 && maxT - minT > KEY_EPSILON && view !== 'graph';

  // 窄了先藏有快捷键或别处也能做的：跳到头尾（Home / End）、总时长、放大缩小（Ctrl+滚轮）、历史（编辑菜单）
  const extra = view === 'graph' ? '@max-[860px]/timeline:hidden' : '@max-[640px]/timeline:hidden';

  return (
    <section aria-label={t('anim.timeline.region')} className="@container/timeline flex h-full shrink-0 flex-col rounded-xl bg-surface-1" data-testid="anim-timeline" data-view={view}>
      <div role="toolbar" aria-label={t('transport.region')} className="flex h-12 shrink-0 items-center gap-1 pr-2.5 pl-3" data-testid="transport">
        <Button variant="ghost" size="icon" className={extra} aria-label={t('transport.toStart')} disabled={!ready} onClick={() => seekEditTime(0)}>
          <SkipBack size={ICON.md} weight={ICON_WEIGHT.active} />
        </Button>
        <Button variant="secondary" className="mx-0.5 size-8 rounded-[9px] bg-control-hi px-0 hover:bg-control-hi hover:brightness-125" data-testid="transport-play" aria-label={playing ? t('transport.pause') : t('transport.play')} disabled={!ready} onClick={togglePlay}>
          {playing ? <Pause size={ICON.md - 1} weight={ICON_WEIGHT.active} /> : <Play size={ICON.md - 1} weight={ICON_WEIGHT.active} />}
        </Button>
        <Button variant="ghost" size="icon" className={extra} aria-label={t('timeline.toEnd')} disabled={!ready} onClick={() => seekEditTime(duration)}>
          <SkipForward size={ICON.md} weight={ICON_WEIGHT.active} />
        </Button>
        <Button variant="ghost" size="icon" aria-label={t('transport.loop')} aria-pressed={loop} className={cn('aria-pressed:bg-transparent', loop ? 'text-primary-text hover:text-primary-text' : 'text-fg-muted')} onClick={() => useTransportStore.getState().setLoop(!loop)}>
          <Repeat size={ICON.md} />
        </Button>
        <Button type="button" variant="ghost" className="ml-3 shrink-0 items-baseline gap-2 px-1 num"
          title={t('anim.quick.timeMode')} aria-pressed={showFrames} data-testid="anim-time-mode"
          onClick={() => trigger('animToggleFrames')}>
          <span className="sr-only">{t('anim.quick.timeMode')} </span>
          <Timecode stamp={stamp} recording={recording} />
          {!inside && <span className={cn('text-sm text-fg-subtle', view === 'graph' ? extra : '@max-[790px]/timeline:hidden')}>/ {stamp(Math.max(0, total - 1) / fps)}</span>}
        </Button>
        {insideGroup && (
          <div className="ml-3 flex min-w-0 items-center gap-1.5 text-xs text-fg-muted" data-testid="anim-comp-inside" data-layer={insideGroup.id}>
            <Button variant="ghost" size="sm" className="min-w-0 max-w-40" title={t('anim.composition.exit')} data-testid="anim-comp-exit" onClick={() => useAnimationUi.getState().setInside(null)}>
              <span className="truncate">{doc.name}</span> ›
            </Button>
            {path.slice(0, -1).map((g) => (
              <Button variant="ghost" size="sm" key={g.id} data-testid="anim-comp-parent" onClick={() => useAnimationUi.getState().setInside(g.id)}>
                {g.name} ›
              </Button>
            ))}
            <span className="truncate text-foreground">{insideGroup.name}</span>
            <span className={cn('num whitespace-nowrap', recording && 'text-danger')} title={t('anim.composition.local')} data-testid="anim-comp-time">
              {t('anim.composition.local')} <InsideTime stamp={stamp} /> / {stamp(Math.max(0, total - 1) / fps)}
            </span>
          </div>
        )}
        <span className="flex-1" />
        {selKeys.length > 1 && (
          <span className="mr-2 text-xs text-fg-subtle num" data-testid="anim-selection-count">
            {t('anim.keys.selected', { count: selKeys.length })}
          </span>
        )}
        {open && <>
        {view === 'graph' && (
          <ToggleGroup value={[graphMode]} onValueChange={(v: string[]) => v[0] && useAnimationUi.getState().setGraphMode(v[0] as 'value' | 'speed')} aria-label={t('anim.graph.mode')} className="mr-1">
            <ToggleGroupItem value="value" data-testid="anim-graph-value">
              {t('anim.graph.value')}
            </ToggleGroupItem>
            <ToggleGroupItem value="speed" data-testid="anim-graph-speed">
              {t('anim.graph.speed')}
            </ToggleGroupItem>
          </ToggleGroup>
        )}
        {view === 'keys' && <TrackFilterMenu />}
        <span className="flex shrink-0 @max-[640px]/timeline:hidden"><HistoryList /></span>
        <Button variant="ghost" size="icon" className={extra} aria-label={t('anim.timeline.zoomOut')} title={t('anim.timeline.zoomOut')} disabled={!zoom} data-testid="anim-zoom-out" onClick={() => zoomBy(ZOOM_STEP)}>
          <MagnifyingGlassMinus size={ICON.md} />
        </Button>
        <Button variant="ghost" size="icon" className={extra} aria-label={t('anim.timeline.zoomIn')} title={t('anim.timeline.zoomHint')} disabled={span <= Math.max(0.1, 2 / fps) + 1e-9} data-testid="anim-zoom-in" onClick={() => zoomBy(1 / ZOOM_STEP)}>
          <MagnifyingGlassPlus size={ICON.md} />
        </Button>
        <Button variant="ghost" size="icon" className={cn(!zoom && extra)} aria-label={t('anim.timeline.zoomFit')} title={t('anim.timeline.zoomFit')} disabled={!zoom} data-testid="anim-zoom-fit" onClick={() => useAnimationUi.getState().setZoom(null)}>
          <ArrowsOutLineHorizontal size={ICON.md} />
        </Button>
        <ToggleGroup value={[view]} onValueChange={(v: string[]) => v[0] && useAnimationUi.getState().setView(v[0] as TimelineView)} aria-label={t('anim.timeline.view')}>
          <ToggleGroupItem value="keys" data-testid="anim-view-keys">
            {t('anim.timeline.keys')}
          </ToggleGroupItem>
          <ToggleGroupItem value="graph" data-testid="anim-view-graph">
            {t('anim.timeline.graph')}
          </ToggleGroupItem>
          <ToggleGroupItem value="clips" title={t('anim.timeline.clipsHint')} data-testid="anim-view-clips">
            {t('anim.timeline.clips')}
          </ToggleGroupItem>
        </ToggleGroup>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('anim.commands.toggleSnap')}
          title={t('anim.timeline.snapHint')}
          aria-pressed={snap}
          className={cn('aria-pressed:bg-transparent', snap ? 'text-primary-text hover:text-primary-text' : 'text-fg-muted')}
          data-testid="anim-snap"
          onClick={() => trigger('animToggleSnap')}
        >
          <MagnetStraight size={ICON.md} />
        </Button>
        </>}
        <CoverCollapseButton />
        <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t(open ? 'anim.areas.collapseTracks' : 'anim.areas.expandTracks')} title={t(open ? 'anim.areas.collapseTracks' : 'anim.areas.expandTracks')} aria-expanded={open} data-testid="anim-toggle-tracks" onClick={() => trigger('animToggleTracks')}>
          {open ? <CaretDown size={ICON.sm} /> : <CaretUp size={ICON.sm} />}
        </Button>
        <MaximizeButton area="timeline" />
      </div>
      {!open ? null : view === 'graph' ? (
        <GraphEditor />
      ) : (
        <TimelineContextMenu resolve={menuTarget}>
        <div className="flex min-h-0 flex-1">
        {view === 'clips' && <ClipLibrary doc={doc} timeAt={timeAt} />}
        <div ref={bodyRef} className="relative min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-3 pb-2" onKeyDown={nudge} data-testid="anim-timeline-body">
          {/* 刻度行 */}
          <div className="sticky top-0 z-10 flex h-6 bg-surface-1">
            <div style={{ width: NAME_W }} className="shrink-0"><TimelineTools /></div>
            <div ref={laneRef} className="relative flex-1 cursor-ew-resize rounded-sm bg-well" onPointerDown={scrub} data-testid="anim-ruler" role="slider" aria-label={t('transport.scrub')} aria-valuemin={0} aria-valuemax={duration} tabIndex={-1}>
              {ticks.filter((n) => (1 - fx(n / fps)) * rulerWidth >= 44).map((n) => (
                <span key={n} className="absolute top-0 flex h-full items-end pb-0.5 pl-1 text-[10.5px] text-fg-subtle num" style={{ left: `${fx(n / fps) * 100}%` }} data-testid="anim-tick">
                  <span className="absolute top-0 left-0 h-1.5 w-px bg-fg-faint" />
                  {showFrames ? stamp(n / fps) : tickText(n, step, fps)}
                </span>
              ))}
              {!inside && doc.workArea && (
                <span
                  className="absolute top-0 h-1.5 rounded-sm bg-primary/45"
                  style={{ left: `${Math.max(0, fx(doc.workArea.from)) * 100}%`, width: `${Math.max(0, Math.min(1, fx(doc.workArea.to)) - Math.max(0, fx(doc.workArea.from))) * 100}%` }}
                  data-testid="anim-work-area"
                  title={t('anim.timeline.workArea')}
                >
                  <span role="slider" aria-label={t('anim.commands.workAreaStart')} aria-valuenow={doc.workArea.from} tabIndex={-1} className="absolute -top-0.5 -left-1 h-2.5 w-2 cursor-ew-resize rounded-[2px] bg-primary" onPointerDown={dragWorkArea('from', doc.workArea.from)} data-testid="anim-work-area-from" />
                  <span role="slider" aria-label={t('anim.commands.workAreaEnd')} aria-valuenow={doc.workArea.to} tabIndex={-1} className="absolute -top-0.5 -right-1 h-2.5 w-2 cursor-ew-resize rounded-[2px] bg-primary" onPointerDown={dragWorkArea('to', doc.workArea.to)} data-testid="anim-work-area-to" />
                </span>
              )}
              {markers.map((m, i) =>
                fx(m.t) < 0 || fx(m.t) > 1 ? null : (
                  <button
                    key={m.id}
                    type="button"
                    aria-label={[t('anim.markers.at', { name: markerLabel(m.label, i), t: format(m.t) }), m.tagColor && t(`anim.tag.${m.tagColor}`)].filter(Boolean).join(' · ')}
                    title={[markerLabel(m.label, i), m.tagColor && t(`anim.tag.${m.tagColor}`)].filter(Boolean).join(' · ')}
                    className="absolute top-0 z-[2] h-full w-2.5 -translate-x-1/2 cursor-ew-resize"
                    style={{ left: `${fx(m.t) * 100}%`, color: m.tagColor ? tagInk[m.tagColor] : 'var(--warning)' }}
                    data-tag={m.tagColor}
                    data-testid="anim-marker"
                    data-marker={m.id}
                    onPointerDown={dragMarker(m.id, m.t)}
                  >
                    <span className="absolute top-0 left-1/2 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[7px] border-x-transparent border-t-current" />
                    <span className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-current opacity-60" />
                  </button>
                ),
              )}
              {resolved.cutTime !== null && fx(resolved.cutTime) >= 0 && fx(resolved.cutTime) <= 1 && <span className="absolute top-0 h-full w-0.5 bg-mark" style={{ left: `${fx(resolved.cutTime) * 100}%` }} title={t('transport.cut')} />}
              {showScale && (
                <span className="absolute bottom-0 h-1.5 rounded-sm bg-primary-soft" style={{ left: `${fx(minT) * 100}%`, width: `${(fx(maxT) - fx(minT)) * 100}%` }} data-testid="anim-selection-span">
                  <span role="slider" aria-label={t('anim.keys.scaleStart')} aria-valuenow={minT} tabIndex={-1} className="absolute -top-1 -left-1 h-3 w-2 cursor-ew-resize rounded-[2px] bg-primary" onPointerDown={dragScale('start', minT, maxT)} data-testid="anim-scale-start" />
                  <span role="slider" aria-label={t('anim.keys.scaleEnd')} aria-valuenow={maxT} tabIndex={-1} className="absolute -top-1 -right-1 h-3 w-2 cursor-ew-resize rounded-[2px] bg-primary" onPointerDown={dragScale('end', minT, maxT)} data-testid="anim-scale-end" />
                </span>
              )}
            </div>
          </div>
          {/* 缩放后：整段的缩略条，亮的一段是可见范围，拖它左右滚动 */}
          {zoom && (
            <div className="sticky top-6 z-10 flex h-2 bg-surface-1 pt-0.5">
              <div style={{ width: NAME_W }} className="shrink-0" />
              <div className="relative flex-1 rounded-full bg-well" data-testid="anim-zoom-bar">
                <span
                  role="scrollbar"
                  aria-controls="anim-tracks"
                  aria-orientation="horizontal"
                  aria-valuenow={Math.round((range.start / duration) * 100)}
                  aria-label={t('anim.timeline.scroll')}
                  tabIndex={-1}
                  className="absolute inset-y-0 cursor-grab rounded-full bg-fg-faint hover:bg-fg-subtle"
                  style={{ left: `${(range.start / duration) * 100}%`, width: `${(span / duration) * 100}%` }}
                  data-testid="anim-zoom-thumb"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    const bar = e.currentTarget.parentElement!.getBoundingClientRect();
                    const x0 = e.clientX;
                    const v0 = zoom;
                    trackPointer(e, { move: (ev) => useAnimationUi.getState().setZoom(panBy(v0, duration, ((ev.clientX - x0) / bar.width) * duration)), up: () => undefined }, { live: true });
                  }}
                />
              </div>
            </div>
          )}
          {!inside && doc.camera.type === 'perspective' && doc.camera.motion && (
            <CameraTrack camera={doc.camera} motion={doc.camera.motion} nameWidth={NAME_W} duration={duration} fps={fps}
              fx={fx} span={span} targets={markers.map((m) => m.t)} />
          )}
          {lensScene?.camera?.motion && (
            <CameraTrack key={lensScene.id} scene={lensScene} camera={lensScene.camera} motion={lensScene.camera.motion} nameWidth={NAME_W} duration={duration} fps={fps}
              fx={fx} span={span} targets={markers.map((m) => m.t)} />
          )}
          <div id="anim-tracks" ref={tracksRef} onPointerDown={startBox} data-testid="anim-tracks">
            {layers.length === 0 && (
              <p className="py-3 text-xs text-fg-subtle" style={{ paddingLeft: NAME_W }}>
                {t(view === 'clips' ? 'anim.clips.noRoles' : kept && tree.length > 0 ? `anim.timeline.rows.none.${filter as 'keyed' | 'selected'}` : 'anim.layers.empty')}
                {kept && tree.length > 0 && <Button variant="ghost" size="sm" className="ml-1" data-testid="anim-rows-reset" onClick={() => setAreas({ rows: 'all' })}>{t('anim.timeline.rows.show')}</Button>}
              </p>
            )}
            {rows.before > 0 && <div style={{ height: rows.before }} />}
            {layers.slice(rows.start, rows.end).map(({ l, r, depth }) => (
              <TrackRow key={l.id} layer={l} r={r} depth={depth} open={!!expanded[l.id]} selected={selectedLayers.includes(l.id)}
                keys={selByLayer.get(l.id) ?? NO_KEYS} start={range.start} span={span} duration={duration} zoomed={!!zoom} act={act} />
            ))}
            {rows.after > 0 && <div style={{ height: rows.after }} />}
            {/* 音效轨 */}
            {!inside && <div className="mt-1 flex items-center border-t border-divider pt-1" style={{ height: ROW_H + 4 }} data-testid="anim-sound-track">
              <div className="flex shrink-0 items-center gap-1.5 pr-2 text-xs text-fg-muted" style={{ width: NAME_W }}>
                <SpeakerHigh size={ICON.xs} className="ml-[22px] shrink-0" />
                <span className="min-w-0 flex-1 truncate">{t('anim.sounds.track')}</span>
                <Button variant="ghost" size="icon-xs" aria-label={t('anim.sounds.add')} title={t('anim.sounds.add')} data-testid="anim-sound-add" onClick={() => trigger('animAddSound', { sound: DEFAULT_SOUND })}>
                  <Plus size={ICON.xs} />
                </Button>
              </div>
              <div className={cn('relative h-full flex-1', zoom && 'overflow-x-clip')}>
                <span className="absolute top-1/2 h-px w-full bg-divider" />
                {resolved.sounds.map((s, i) => {
                  const id = doc.sounds[i]?.id;
                  if (!id) return null;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-label={t('anim.sounds.atLabel', { t: format(s.at) })}
                      aria-pressed={selSound === id}
                      data-testid="anim-sound"
                      data-sound={id}
                      className={cn('absolute top-1/2 z-[1] h-4 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-[2px]', selSound === id ? 'bg-primary' : 'bg-cue hover:brightness-125')}
                      style={{ left: `${fx(s.at) * 100}%` }}
                      onPointerDown={dragSound(id, s.at)}
                    />
                  );
                })}
              </div>
            </div>}
          </div>
          {/* 框选的框 */}
          {box && bodyRef.current && (
            <span
              className="pointer-events-none fixed z-20 rounded-sm bg-primary-soft"
              style={{ left: Math.min(box.x0, box.x1), top: Math.min(box.y0, box.y1), width: Math.abs(box.x1 - box.x0), height: Math.abs(box.y1 - box.y0) }}
              data-testid="anim-box"
            />
          )}
          <Playhead lane={laneRef} zoom={zoom} duration={duration} recording={recording} />
        </div>
        </div>
        </TimelineContextMenu>
      )}
    </section>
  );
}
