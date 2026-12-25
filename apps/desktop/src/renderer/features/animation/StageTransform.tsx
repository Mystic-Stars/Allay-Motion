// 预览里正在进行的移动、旋转、缩放（docs/animation-editor.md 6.25）：鼠标走多少就变多少，X / Y / Z 锁方向，直接打数字是精确值，
// 左键或回车确定，右键或 Esc 取消。改的是当前时刻的属性（有关键帧的自动落关键帧），从开始到确定算一步撤销。
// 按键在捕获阶段接住：进行中时全局快捷键、画面自己的按键都不生效。
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toLocalTime } from '../../../shared/animation/composition-time';
import { propValue } from '../../../shared/animation/edit';
import { descendants } from '../../../shared/animation/layers';
import { selectedRoots } from '../../../shared/animation/layer-edit';
import { setLayersPropValues } from '../../../shared/animation/params';
import { resolveShared } from '../../../shared/animation/resolve';
import { cameraTargets, sceneOf } from '../../../shared/animation/scene3d';
import { isPartLayer, type AnimProp } from '../../../shared/animation/schema';
import { apply, layerFrames, parentPoint, stageSize, type LayerFrame } from '../../../shared/animation/stage-geometry';
import { transformValues, typeDigit, typedNumber, type Axis, type TransformInput, type TransformKind, type TransformStart, type Vec } from '../../../shared/animation/stage-transform';
import { notify } from '../../stores/noticeStore';
import { usePreviewStore } from '../../stores/previewStore';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { recordingContext } from './commands-edit';
import { editTime } from './composition';
import { easeEval } from './easeEval';
import { propLabel, shownProps } from './InspectorFields';
import { currentAnimation, replaceDoc } from './source';
import { useStage, viewed, type ActiveTransform } from './stageTools';
import { useAnimationUi } from './uiState';

const AXES: readonly Axis[] = ['x', 'y', 'z'];
const VALUES = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'scaleX', 'scaleY', 'scaleZ'] as const;
const KIND_KEYS: Readonly<Record<string, TransformKind>> = { KeyG: 'move', KeyR: 'rotate', KeyS: 'scale' };
const centerOf = (f: LayerFrame): Vec => apply(f.screen, 0, 0);

interface Target {
  start: TransformStart;
  frame: LayerFrame;
  props: ReadonlySet<AnimProp>;
}

/** 选中的图层开始时在哪、三个方向各往哪走。把每个方向挪 1，看图层中心在画面上走多远 */
function measure(kind: TransformKind): { targets: Target[]; error?: string } {
  const cur = currentAnimation();
  const stored = useProjectStore.getState().template?.animation?.doc;
  if (!cur || !stored) return { targets: [] };
  const { layers, inside } = useAnimationUi.getState();
  const roots = selectedRoots(cur.doc, layers).filter((l) => !l.locked && l.type !== 'adjust' && !isPartLayer(l.type));
  if (kind === 'move' && cameraTargets(cur.doc).some((aim) => roots.some((l) => l.id === aim || descendants(cur.doc, l.id).includes(aim)))) return { targets: [], error: 'anim.lens.dragTarget' };
  const at = editTime();
  const time = useTransportStore.getState().time;
  const stageH = stageSize(useProjectStore.getState().output).height;
  const measured = usePreviewStore.getState().contentBounds;
  const edited = resolveShared(cur.doc);
  const seen = resolveShared(viewed(toLocalTime(cur.doc, stored, inside)));
  const ids = new Set(roots.map((l) => l.id));
  const values = new Map(edited.layers.filter((l) => ids.has(l.id)).map((l) => [l.id, Object.fromEntries(VALUES.map((p) => [p, propValue(l, p, at, easeEval)])) as TransformStart['values']]));
  const framesOf = (axis?: Axis) =>
    layerFrames(axis ? { ...seen, layers: seen.layers.map((l) => (ids.has(l.id) ? { ...l, props: { ...l.props, [axis]: values.get(l.id)![axis] + 1 } } : l)) } : seen, time, easeEval, stageH, true, measured);
  const base = new Map(framesOf().map((f) => [f.id, f]));
  const moved = Object.fromEntries(AXES.map((a) => [a, new Map(framesOf(a).map((f) => [f.id, f]))])) as Record<Axis, Map<string, LayerFrame>>;
  const targets = roots.flatMap((l): Target[] => {
    const frame = base.get(l.id);
    if (!frame?.visible) return [];
    const c = centerOf(frame);
    const axes = Object.fromEntries(AXES.map((a) => {
      const to = moved[a].get(l.id);
      const p = to ? centerOf(to) : c;
      return [a, l.links?.[a] ? { x: 0, y: 0 } : { x: p.x - c.x, y: p.y - c.y }];
    })) as Record<Axis, Vec>;
    return [{ start: { id: l.id, values: values.get(l.id)!, axes }, frame, props: new Set(shownProps(l, sceneOf(cur.doc, l.id) !== null)) }];
  });
  return targets.length > 0 ? { targets } : { targets, error: 'anim.stage.nothing' };
}

/** 确定、取消的那一下按键松开后还会来 click 或 contextmenu：吃掉，免得点到指针下面的按钮、弹出菜单 */
function swallowRelease(): void {
  const o = { capture: true } as const;
  const names = ['mousedown', 'mouseup', 'click', 'contextmenu'];
  const eat = (e: Event) => {
    e.preventDefault();
    e.stopPropagation();
  };
  for (const n of names) window.addEventListener(n, eat, o);
  window.addEventListener('pointerup', () => setTimeout(() => { for (const n of names) window.removeEventListener(n, eat, o); }, 50), { capture: true, once: true });
}

/** 一次变换：装上监听，直到确定或取消 */
function Running({ active, host }: { active: ActiveTransform; host: React.RefObject<HTMLDivElement | null> }) {
  // 数值栏开着时只写数值，提示太长会压住它的标题
  const numbers = useStage((s) => s.numbers);
  const { t } = useTranslation();
  const [shown, setShown] = useState<{ kind: TransformKind; axis: Axis | null; text: string; values: Partial<Record<AnimProp, number>>; id: string; count: number } | null>(null);
  const translate = useRef(t);
  useEffect(() => {
    translate.current = t;
  });
  useEffect(() => {
    const finish = () => useStage.setState((s) => (s.active === active ? { active: null } : s));
    const rect = host.current?.getBoundingClientRect();
    const base = currentAnimation()?.doc;
    const stored = useProjectStore.getState().template?.animation?.doc;
    if (!rect || !base || rect.width === 0) return finish();
    let kind = active.kind;
    const first = measure(kind);
    let targets = first.targets;
    if (first.error || targets.length === 0) {
      notify('info', translate.current(first.error ?? 'anim.stage.nothing'));
      return finish();
    }
    useTransportStore.getState().setPlaying(false);
    const at = editTime();
    const stage = stageSize(useProjectStore.getState().output);
    const k = rect.width / stage.width;
    const center = centerOf(targets[0]!.frame);
    const toStage = (x: number, y: number): Vec => ({ x: (x - rect.left) / k - stage.width / 2, y: stage.height / 2 - (y - rect.top) / k });
    let origin = toStage(active.x, active.y);
    let last = origin;
    /** 累计的位移和转角：按住 Shift 的那几段只算十分之一 */
    let delta: Vec = { x: 0, y: 0 };
    let turn = 0;
    let reach = 0;
    let axis: Axis | null = null;
    let text = '';
    let snap = false;
    let began = false;
    let moved = !active.drag;
    let frame = 0;
    const undoTo = useProjectStore.getState();

    const update = () => {
      frame = 0;
      const typed = typedNumber(text);
      const d0 = Math.max(1, Math.hypot(origin.x - center.x, origin.y - center.y));
      const input: TransformInput = { kind, axis, delta, turn, ratio: Math.max(0, d0 + reach) / d0, typed, snap };
      const edits = targets.flatMap(({ start, frame: f, props }): [string, Partial<Record<AnimProp, number>>][] => {
        let values = transformValues(start, input);
        // 从镜头看、没锁方向：在图层自己的平面里准确跟着指针（透视、父级的变换都算进去）
        if (kind === 'move' && !axis && typed === null && !snap && useStage.getState().view === null) {
          const c = centerOf(f);
          const p = parentPoint(f, c.x + delta.x, c.y + delta.y);
          if (p) values = { x: Number((p.x - f.onPath.x).toFixed(2)), y: Number((p.y - f.onPath.y).toFixed(2)) };
        }
        const usable = Object.entries(values).filter(([p]) => props.has(p as AnimProp));
        return usable.length > 0 ? [[start.id, Object.fromEntries(usable)]] : [];
      });
      setShown({ kind, axis, text, values: edits[0]?.[1] ?? {}, id: targets[0]!.start.id, count: targets.length });
      if (!moved && typed === null) return;
      const next = edits.length > 0 ? setLayersPropValues(base, edits, at, recordingContext()) : base;
      if (!next) return;
      if (!began) {
        beginGesture();
        began = true;
      }
      replaceDoc(next, stored);
    };
    const queue = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    const restore = () => {
      if (!began) return;
      // 换回开始时的那一份（同一个对象）：撤销历史里不留下这一步
      useProjectStore.setState((s) => ({ template: undoTo.template, params: undoTo.params, revision: s.revision + 1 }));
    };
    const stop = (commit: boolean) => {
      if (frame) {
        cancelAnimationFrame(frame);
        if (commit) update();
      }
      if (!commit) restore();
      if (began) endGesture();
      began = false;
      finish();
    };
    const onMove = (e: PointerEvent) => {
      if (!moved && Math.hypot(e.clientX - active.x, e.clientY - active.y) < 3) return;
      moved = true;
      snap = e.ctrlKey || e.metaKey;
      const p = toStage(e.clientX, e.clientY);
      const fine = e.shiftKey ? 0.1 : 1;
      delta = { x: delta.x + (p.x - last.x) * fine, y: delta.y + (p.y - last.y) * fine };
      const angle = Math.atan2(p.y - center.y, p.x - center.x) - Math.atan2(last.y - center.y, last.x - center.x);
      turn += ((Math.atan2(Math.sin(angle), Math.cos(angle)) * 180) / Math.PI) * fine;
      reach += (Math.hypot(p.x - center.x, p.y - center.y) - Math.hypot(last.x - center.x, last.y - center.y)) * fine;
      last = p;
      queue();
    };
    const onDown = (e: PointerEvent) => {
      if (active.drag) return;
      e.preventDefault();
      e.stopPropagation();
      swallowRelease();
      stop(e.button === 0);
    };
    const onUp = (e: PointerEvent) => {
      if (!active.drag || e.button !== 0) return;
      if (!moved && typedNumber(text) === null) {
        finish();
        if (active.empty) useAnimationUi.getState().selectLayers([]);
        return;
      }
      stop(true);
    };
    const swallow = (e: Event) => {
      e.preventDefault();
      e.stopPropagation();
    };
    const onMenu = (e: Event) => swallow(e);
    const onKey = (e: KeyboardEvent) => {
      if (['ShiftLeft', 'ShiftRight', 'ControlLeft', 'ControlRight', 'MetaLeft', 'MetaRight'].includes(e.code)) return;
      swallow(e);
      if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') return stop(true);
      if (e.code === 'Escape') return stop(false);
      const next = KIND_KEYS[e.code];
      if (next && next !== kind) {
        // 半路换成另一种：退回开始时再来，从指针现在的位置算起
        const m = measure(next);
        if (m.error) return notify('info', translate.current(m.error));
        restore();
        kind = next;
        targets = m.targets;
        origin = last;
        delta = { x: 0, y: 0 };
        turn = reach = 0;
        axis = null;
        text = '';
        return queue();
      }
      if (e.code === 'KeyX' || e.code === 'KeyY' || e.code === 'KeyZ') {
        const a = e.code.slice(3).toLowerCase() as Axis;
        axis = axis === a ? null : a;
        return queue();
      }
      const digit = /^(?:Digit|Numpad)(\d)$/.exec(e.code)?.[1];
      const key = digit ?? ({ Period: '.', NumpadDecimal: '.', Minus: '-', NumpadSubtract: '-', Backspace: 'Backspace' } as Record<string, string>)[e.code];
      if (!key) return;
      text = typeDigit(text, key);
      queue();
    };
    // 半路换到别的地方（切窗口、换工程）：按现在的样子收下
    const onBlur = () => stop(true);
    const o = { capture: true } as const;
    window.addEventListener('pointermove', onMove, o);
    window.addEventListener('pointerdown', onDown, o);
    window.addEventListener('pointerup', onUp, o);
    window.addEventListener('contextmenu', onMenu, o);
    window.addEventListener('keydown', onKey, o);
    window.addEventListener('blur', onBlur);
    queue();
    return () => {
      window.removeEventListener('pointermove', onMove, o);
      window.removeEventListener('pointerdown', onDown, o);
      window.removeEventListener('pointerup', onUp, o);
      window.removeEventListener('contextmenu', onMenu, o);
      window.removeEventListener('keydown', onKey, o);
      window.removeEventListener('blur', onBlur);
      if (frame) cancelAnimationFrame(frame);
      if (began) endGesture();
    };
  }, [active, host]);
  if (!shown) return null;
  const layer = currentAnimation()?.doc.layers.find((l) => l.id === shown.id);
  return (
    <div className="pointer-events-none absolute top-2 left-1/2 z-30 max-w-[calc(100%-16px)] -translate-x-1/2 rounded-lg bg-surface-2 px-3 py-1.5 text-sm whitespace-nowrap shadow-float" role="status" data-testid="stage-transform" data-kind={shown.kind} data-axis={shown.axis ?? ''}>
      <span className="font-semibold">{t(`anim.stage.tools.${shown.kind}`)}</span>
      {shown.count > 1 && <span className="ml-1.5 text-fg-muted">{t('anim.layers.selected', { count: shown.count })}</span>}
      {shown.text && <span className="num ml-2 rounded-sm bg-control-hi px-1.5" data-testid="stage-transform-typed">{shown.text}</span>}
      {layer && Object.entries(shown.values).map(([p, v]) => <span key={p} className="num ml-2 text-primary-text">{propLabel(t, layer, p as AnimProp)} {v}</span>)}
      {!active.drag && !numbers && <span className="ml-3 text-xs text-fg-subtle">{t('anim.stage.transformHint')}</span>}
    </div>
  );
}

export function StageTransform({ host }: { host: React.RefObject<HTMLDivElement | null> }) {
  const active = useStage((s) => s.active);
  return active ? <Running key={`${active.kind}${active.x},${active.y}`} active={active} host={host} /> : null;
}
