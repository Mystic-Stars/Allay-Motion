// 预览画面上的选择与变换（docs/animation-editor.md 6.10）：动画工作区里盖在预览上的一层。
// - 点画面选中图层（画在最前面的、可见、没锁定的），Shift / Ctrl 加选；点空白处取消选择。
// - 选中的图层画出外框；最后点中的那个有四角的缩放手柄和上方的旋转手柄。拖框内移动，拖角缩放（等比），拖上方手柄旋转（Shift 按 15° 吸附）。
// - 左边的工具换成移动、旋转、缩放时，在画面上按住拖就是那种变换；G / R / S 不用按住（StageTransform.tsx，6.25）。
// - 从侧面、上面看三维场景时（stageTools.ts）选框跟着换过的镜头走，拖动改的是那个角度看得见的两个方向。
// - 焦点在画面上（点过画面，或用 Tab 走到）时，方向键挪选中的图层：1 像素，按住 Shift 10 像素；按住不放算一步撤销。
// - 右键图层：和图层面板同一份菜单。
// - 移动时图层中心吸附到舞台中线、四边和别的图层的中心（6 像素内），吸住时画参考线；按住 Alt 不吸附。
// - 改的是当前时刻的 x、y、scale、rotZ：有关键帧的自动落关键帧，绑定到参数的改参数的默认值（同检查器）。一次拖动一步撤销。
// - 图层有路径时画出路径（父级坐标里、加上 x、y 的偏移）：拖点移动，拖手柄改弯度，按住 Alt 从点上拖出一对对称的手柄。
// - 自由形状（shape 图层）的点和手柄画在图层自己的坐标里，拖法同路径；双击点在角点和平滑点之间切换。
// 文字和结构的大小由引擎量（usePreviewStore 的 contentBounds），量出来之前先估；其余几何是平面近似（stage-geometry.ts）。
import { notify } from '../../stores/noticeStore';
import { CameraPath } from './CameraPath';
import { cn } from '@allay/ui/lib/utils';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { recordingContext } from './commands-edit';
import { setPropValues } from '../../../shared/animation/params';
import { resolveShared } from '../../../shared/animation/resolve';
import { projectLocal, projectParent, parentPoint, localPoint, apply, corners, hitTest, layerBoxes, layerFrames, snapPoint, stageSize, type LayerFrame } from '../../../shared/animation/stage-geometry';
import { trigger } from '../../app/registry';
import { useClientEdits } from './clientEdits';
import { startTransform, useStage, viewed } from './stageTools';
import { projectBox } from '../../../shared/animation/view-from';
import { StageTransform } from './StageTransform';
import { cameraTargets } from '../../../shared/animation/scene3d';
import { cameraName } from '../../../shared/animation/shots';
import { round } from '../../../shared/animation/edit';
import { moveHandle, pathPolyline, toggleSmooth, type PathPoint } from '../../../shared/animation/path';
import { beginGesture, endGesture, useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { descendants } from '../../../shared/animation/layers';
import { selectedRoots } from '../../../shared/animation/layer-edit';
import { isPartLayer, placedLight } from '../../../shared/animation/schema';
import { easeEval } from './easeEval';
import { trackPointer } from './pointer';
import { currentAnimation, editDoc, replaceDoc } from './source';
import { editTime } from './composition';
import { inspectTemplateLayer } from './templateInspector';
import { TimelineContextMenu, type MenuTarget } from './TimelineContextMenu';
import { useMeasured } from './sockets';
import { useAnimationUi } from './uiState';
import { CellOverlay, pickCell } from './CellOverlay';
import { boneAt, BoneOverlay, selectBone, usePose } from './BoneOverlay';
import { PaintOverlay } from './PaintOverlay';
import { usePaintSession } from './paintSession';

const SNAP_PX = 6;
const HANDLE = 8;
const ARROWS: Readonly<Record<string, readonly [number, number]>> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 预览画框（preview-frame）在这一层里的位置：跟着窗口大小、缩放、滚动变 */
export function useFrameBox(host: React.RefObject<HTMLDivElement | null>): Box | null {
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => {
    const el = host.current;
    const section = el?.parentElement;
    const frame = section?.querySelector<HTMLElement>('[data-testid="preview-frame"]');
    if (!el || !section || !frame) return undefined;
    const measure = () => {
      const s = section.getBoundingClientRect();
      const f = frame.getBoundingClientRect();
      setBox((b) => {
        const next = { left: f.left - s.left, top: f.top - s.top, width: f.width, height: f.height };
        return b && Math.abs(b.left - next.left) < 0.5 && Math.abs(b.top - next.top) < 0.5 && Math.abs(b.width - next.width) < 0.5 && Math.abs(b.height - next.height) < 0.5 ? b : next;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(section);
    ro.observe(frame);
    // 画面大小不变、只是左边的留白变了时，画面自己不触发，靠外面这层（内容区变窄）
    const scroller = frame.parentElement;
    if (scroller) ro.observe(scroller);
    scroller?.addEventListener('scroll', measure);
    return () => {
      ro.disconnect();
      scroller?.removeEventListener('scroll', measure);
    };
  }, [host]);
  return box;
}

/** 画皮肤时换成画笔那一层，选框和手柄都收起来 */
export function StageOverlay() {
  const painting = usePaintSession((s) => s.session !== null);
  return painting ? <PaintOverlay /> : <SelectOverlay />;
}

function SelectOverlay() {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const box = useFrameBox(hostRef);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  const inside = useAnimationUi((s) => s.inside);
  const cameraPath = useAnimationUi((s) => s.cameraPath);
  const scope = useMemo(() => (doc && inside ? new Set(descendants(doc, inside)) : null), [doc, inside]);
  const output = useProjectStore((s) => s.output);
  const time = useTransportStore((s) => s.time);
  const selected = useAnimationUi((s) => s.layers);
  const primary = useAnimationUi((s) => s.layer);
  const shapePoint = useAnimationUi((s) => s.shapePoint);
  const [guides, setGuides] = useState<{ x: number | null; y: number | null }>({ x: null, y: null });
  const tool = useStage((s) => s.tool);
  const viewing = useStage((s) => s.view);
  const proxy = useStage((s) => s.proxy);
  const view = viewing?.side === null ? null : viewing;
  const overlays = useStage((s) => s.overlays);
  const touched = useClientEdits((s) => s.flash);
  const original = useMemo(() => (doc ? resolveShared(doc) : null), [doc]);
  const resolved = useMemo(() => (doc && (viewing || proxy) ? resolveShared(viewed(doc, viewing, proxy)) : original), [doc, viewing, proxy, original]);
  const stageH = stageSize(output).height;
  const measured = useMeasured(doc);
  const frames = useMemo(() => {
    if (!resolved) return [];
    const flat = layerFrames(resolved, time, easeEval, stageH, true, measured);
    if (!view || resolved === original) return flat;
    // 换了角度：图层自己的平面可能正好侧着（一条线），改用立体外框点选和画框
    const boxes = layerBoxes(resolved, time, easeEval, new Set(resolved.layers.map((l) => l.id)), measured);
    // 场景组摆在外层的位置：组的 screen 里含着它自己的镜头，换成不动的镜头就只剩摆放
    const plain = { ...resolved, layers: resolved.layers.map((l) => (l.id === view.scene && l.type === 'group' ? { ...l, camera: { type: 'perspective' as const, fov: 30 } } : l)) };
    const scene = layerFrames(plain, time, easeEval, stageH, true, measured).find((f) => f.id === view.scene);
    return flat.map((f) => {
      const box = projectBox(boxes.get(f.id) ?? [], view.pose, stageH);
      if (!box || !scene) return f;
      const a = apply(scene.screen, box.x0, box.y0);
      const b = apply(scene.screen, box.x1, box.y1);
      return { ...f, outline: { x0: Math.min(a.x, b.x), y0: Math.min(a.y, b.y), x1: Math.max(a.x, b.x), y1: Math.max(a.y, b.y) } };
    });
  }, [resolved, original, view, time, stageH, measured]);
  const pose = usePose(doc);
  const picking = useAnimationUi((s) => s.picking);
  const nudging = useRef(false);
  const endNudge = () => {
    if (!nudging.current) return;
    nudging.current = false;
    endGesture();
  };
  useEffect(() => endNudge, []);
  if (!doc || !resolved || !original || !box) return <div ref={hostRef} className="hidden" />;
  const solo = viewing?.side === null ? doc.layers.find((l) => l.id === viewing.scene) : undefined;
  const stage = stageSize(output);
  const k = box.width / stage.width;
  const toScreen = (p: { x: number; y: number }) => ({ x: (p.x + stage.width / 2) * k, y: (stage.height / 2 - p.y) * k });
  const toStageIn = (r: DOMRect, clientX: number, clientY: number) => ({ x: (clientX - r.left) / k - stage.width / 2, y: stage.height / 2 - (clientY - r.top) / k });
  const toStage = (clientX: number, clientY: number) => toStageIn(hostRef.current!.getBoundingClientRect(), clientX, clientY);
  const frameOf = (id: string) => frames.find((f) => f.id === id && (!scope || scope.has(id)) && (!proxy || f.visible));
  /** 图层中心在画面上的位置（透视时已按深度缩放） */
  const centerOf = (f: LayerFrame) => apply(f.screen, 0, 0);

  /** 拖动：从按下时的那份文档重新算（一次手势、一步撤销） */
  const startDrag = (e: ReactPointerEvent, kind: 'move' | 'scale' | 'rotate', id: string) => {
    const cur = currentAnimation();
    const f = frameOf(id);
    if (!cur || !f || ['adjust', 'bone', 'cell'].includes(cur.doc.layers[f.index]?.type ?? '')) return;
    const base = cur.doc;
    const tracked = cameraTargets(resolved, time, resolved.duration).some((aim) => aim === id || descendants(base, id).includes(aim));
    const at = editTime();
    useTransportStore.getState().setPlaying(false);
    // 起点都取当前时刻（frames 按当前时刻算）：中心、自己的缩放（世界缩放 ÷ 父级缩放）、自己的旋转。
    // 画框的位置在按下时记下：拖动中界面重画（预览重新装载），不再去读元素
    const rect0 = hostRef.current!.getBoundingClientRect();
    const start = toStageIn(rect0, e.clientX, e.clientY);
    const center = centerOf(f);
    const startLocal = localPoint(f, start.x, start.y);
    const scale0 = Math.hypot(f.world.a, f.world.b) / Math.max(1e-9, Math.hypot(f.parent.a, f.parent.b));
    // 有路径时自动朝向的角度不是 rotZ 的一部分，要减掉
    const rot0 = ((Math.atan2(f.world.b, f.world.a) - Math.atan2(f.parent.b, f.parent.a)) * 180) / Math.PI - f.onPath.angle;
    const others = frames.filter((o) => o.id !== id && o.visible && (!scope || scope.has(o.id))).map(centerOf);
    const edges = [
      { x: -stage.width / 2, y: -stage.height / 2 },
      { x: stage.width / 2, y: stage.height / 2 },
    ];
    let started = false;
    const cancel = trackPointer(e, {
      move: (ev) => {
        const p = toStageIn(rect0, ev.clientX, ev.clientY);
        if (!started && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
        if (!started) {
          if (tracked) {
            cancel();
            notify('info', t('anim.lens.dragTarget'));
            return;
          }
          beginGesture();
          started = true;
        }
        let values: Record<string, number>;
        if (kind === 'move') {
          let target = { x: center.x + p.x - start.x, y: center.y + p.y - start.y };
          if (useAnimationUi.getState().snap && !ev.altKey) {
            const s = snapPoint(target, [...others, ...edges], SNAP_PX / k);
            target = { x: s.x, y: s.y };
            setGuides({ x: s.guideX, y: s.guideY });
          } else setGuides({ x: null, y: null });
          const local = parentPoint(f, target.x, target.y);
          if (!local) return;
          // 有路径时 x、y 是相对路径的偏移
          values = { x: round(local.x - f.onPath.x, 2), y: round(local.y - f.onPath.y, 2) };
        } else {
          const point = localPoint(f, p.x, p.y);
          if (!point || !startLocal) return;
          if (kind === 'scale') {
            const ratio = Math.hypot(point.x, point.y) / (Math.hypot(startLocal.x, startLocal.y) || 1);
            values = { scale: round(Math.max(0.01, scale0 * ratio), 3) };
          } else {
            const a0 = Math.atan2(startLocal.y * f.aspect, startLocal.x);
            const a1 = Math.atan2(point.y * f.aspect, point.x);
            let r = rot0 + ((a1 - a0) * 180) / Math.PI;
            if (ev.shiftKey) r = Math.round(r / 15) * 15;
            values = { rotZ: round(r, 2) };
          }
        }
        const next = setPropValues(base, id, values, at, recordingContext());
        if (next) replaceDoc(next);
      },
      up: () => {
        setGuides({ x: null, y: null });
        if (started) endGesture();
      },
    });
  };

  /**
   * 拖路径（kind = 'path'）或自由形状（'shape'）上的点或手柄：which 是 'pt'、'in'、'out'；Alt 拖点时拉出一对对称手柄。
   * 路径在父级坐标里（减去 x、y 偏移），形状在图层自己的坐标里
   */
  const startPathDrag = (e: ReactPointerEvent, id: string, index: number, which: 'pt' | 'in' | 'out', kind: 'path' | 'shape' = 'path') => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const cur = currentAnimation();
    const f = frameOf(id);
    const li = cur?.doc.layers.findIndex((l) => l.id === id) ?? -1;
    const layer0 = li >= 0 ? cur!.doc.layers[li]! : undefined;
    const points0: readonly PathPoint[] | undefined = kind === 'shape' ? (layer0?.type === 'shape' ? layer0.points : undefined) : layer0?.path?.points;
    if (!cur || !f || !layer0 || !points0 || layer0.locked) return;
    if (kind === 'shape') useAnimationUi.setState({ shapePoint: { layer: id, index } });
    useTransportStore.getState().setPlaying(false);
    const base = cur.doc;
    const rect0 = hostRef.current!.getBoundingClientRect();
    const toPath = (cx: number, cy: number) => {
      const s = toStageIn(rect0, cx, cy);
      if (kind === 'shape') return localPoint(f, s.x, s.y);
      if (layer0.path?.flat) {
        // 铺在地上的路径在地面上拖；正交镜头里看不出前后，拖不了
        const on = f.floor?.local(s.x, s.y);
        return on ? { x: on.x - f.offset.x, y: on.y } : null;
      }
      const l = parentPoint(f, s.x, s.y);
      if (!l) return null;
      return { x: l.x - f.offset.x, y: l.y - f.offset.y };
    };
    const start = toPath(e.clientX, e.clientY);
    if (!start) return;
    const mode = which === 'pt' && e.altKey ? 'pull' : which;
    let started = false;
    trackPointer(e, {
      move: (ev) => {
        const p = toPath(ev.clientX, ev.clientY);
        if (!p) return;
        if (!started && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 3) return;
        if (!started) {
          beginGesture();
          started = true;
        }
        const points = points0.map((q) => ({ ...q }));
        const q = points[index]!;
        const o = points0[index]!;
        if (mode === 'pt') {
          q.x = round(o.x + p.x - start.x, 2);
          q.y = round(o.y + p.y - start.y, 2);
        } else {
          const h = { x: round(p.x - o.x, 2), y: round(p.y - o.y, 2) };
          if (mode === 'pull') {
            q.out = h;
            q.in = { x: -h.x, y: -h.y };
          } else points[index] = moveHandle(o, mode, h, e.altKey || ev.altKey);
        }
        const next = structuredClone(base);
        const target = next.layers[li]!;
        if (target.type === 'shape' && kind === 'shape') target.points = points;
        else if (target.path) target.path = { ...target.path, points };
        replaceDoc(next);
      },
      up: () => {
        if (started) endGesture();
      },
    });
  };

  const onDown = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    if (picking) {
      void pickCell(picking, stagePoint(e));
      return;
    }
    const p = toStage(e.clientX, e.clientY);
    const hit = hitTest(frames, resolved, p.x, p.y, primary, inside);
    const ui = useAnimationUi.getState();
    if (pose && !e.shiftKey && !e.ctrlKey && !e.metaKey && (!hit || hit === pose.model)) {
      // 摆姿势时点模型是选那块骨骼；点在模型外面就退出
      const from = ui.layer;
      void boneAt(pose.model, stagePoint(e)).then((r) => {
        if (useAnimationUi.getState().layer !== from) return;
        if (r.hit !== null) selectBone(pose.model, r.hit);
        else ui.selectLayers(hit ? [hit] : []);
      });
      return;
    }
    const plain = !e.shiftKey && !e.ctrlKey && !e.metaKey;
    // 换了工具，或从侧面看：按住拖交给 StageTransform。换了工具时按在空白处拖，动的是已经选中的
    if (plain && (tool !== 'select' ? hit || ui.layers.length > 0 : hit && view)) {
      if (hit && !ui.layers.includes(hit)) ui.selectLayers([hit]);
      startTransform(tool === 'select' ? 'move' : tool, { drag: true, x: e.clientX, y: e.clientY, empty: !hit });
      return;
    }
    if (!hit) {
      if (plain) ui.selectLayers([]);
      return;
    }
    if (e.shiftKey || e.ctrlKey || e.metaKey) {
      ui.selectLayers([hit], 'toggle');
      return;
    }
    if (!ui.layers.includes(hit)) ui.selectLayers([hit]);
    else useAnimationUi.setState({ layer: hit });
    startDrag(e, 'move', hit);
  };

  const stagePoint = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = hostRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  /** 双击有骨骼的模型：开始摆姿势，选中点到的那块 */
  const onDouble = (e: ReactMouseEvent) => {
    const p = toStage(e.clientX, e.clientY);
    const hit = hitTest(frames, resolved, p.x, p.y, primary, inside);
    const layer = doc.layers.find((l) => l.id === hit);
    if (layer?.type === 'template' && !pose && !picking && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
      if (e.target === e.currentTarget) inspectTemplateLayer(layer.id);
      return;
    }
    if (layer?.type === 'structure' && !layer.locked && !layer.repeat) {
      void pickCell(layer.id, stagePoint(e));
      return;
    }
    if (pose || layer?.type !== 'model' || layer.locked) return;
    void boneAt(layer.id, stagePoint(e)).then((r) => {
      if (useAnimationUi.getState().layer !== layer.id || r.bones === 0) return;
      if (r.hit !== null) selectBone(layer.id, r.hit);
      else useAnimationUi.setState({ pose: { layer: layer.id, bone: null } });
    });
  };

  /** 焦点在画面上时方向键挪选中的图层：画面上 1 像素，按住 Shift 10 像素。按住不放算一步撤销 */
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'Escape' && picking) {
      e.preventDefault();
      useAnimationUi.setState({ picking: null });
      return;
    }
    if (e.key === 'Escape' && pose) {
      e.preventDefault();
      useAnimationUi.getState().selectLayers([pose.model]);
      return;
    }
    const dir = ARROWS[e.key];
    if (!dir || e.ctrlKey || e.metaKey || e.altKey) return;
    const cur = currentAnimation();
    const roots = cur && selectedRoots(cur.doc, selected).filter((l) => l.type !== 'adjust' && !isPartLayer(l.type) && frameOf(l.id));
    // 什么都没选：交给全局快捷键（左右是逐帧走）
    if (!cur || !roots?.length) return;
    e.preventDefault();
    if (cameraTargets(resolved, time, resolved.duration).some((aim) => roots.some((l) => l.id === aim || descendants(cur.doc, l.id).includes(aim)))) {
      if (!e.repeat) notify('info', t('anim.lens.dragTarget'));
      return;
    }
    const step = e.shiftKey ? 10 : 1;
    const at = editTime();
    let next = cur.doc;
    for (const l of roots) {
      const f = frameOf(l.id)!;
      const c = centerOf(f);
      const from = parentPoint(f, c.x, c.y);
      const to = parentPoint(f, c.x + dir[0] * step, c.y + dir[1] * step);
      if (!from || !to) continue;
      const values: Partial<Record<'x' | 'y', number>> = {};
      // 只写真的变了的那个轴，免得给另一个轴平白落关键帧
      if (Math.abs(to.x - from.x) > 1e-4) values.x = round(to.x - f.onPath.x, 2);
      if (Math.abs(to.y - from.y) > 1e-4) values.y = round(to.y - f.onPath.y, 2);
      next = setPropValues(next, l.id, values, at, recordingContext()) ?? next;
    }
    if (next === cur.doc) return;
    useTransportStore.getState().setPlaying(false);
    if (!nudging.current) {
      nudging.current = true;
      beginGesture();
    }
    replaceDoc(next);
  };

  const primaryFrame = primary ? frameOf(primary) : undefined;
  const handles = overlays && !view && !pose && primaryFrame && primaryFrame.visible && !primaryFrame.locked && doc.layers[primaryFrame.index]?.type !== 'group' && doc.layers[primaryFrame.index]?.type !== 'adjust' ? corners(primaryFrame).map(toScreen) : null;
  const top = handles ? { x: (handles[0]!.x + handles[1]!.x) / 2, y: (handles[0]!.y + handles[1]!.y) / 2 } : null;
  const c = primaryFrame ? toScreen(centerOf(primaryFrame)) : null;
  const rotHandle = top && c ? { x: top.x + ((top.x - c.x) / (Math.hypot(top.x - c.x, top.y - c.y) || 1)) * 24, y: top.y + ((top.y - c.y) / (Math.hypot(top.x - c.x, top.y - c.y) || 1)) * 24 } : null;

  // 主选中图层的路径（没锁定、可见时）
  const activeLayer = primaryFrame && !primaryFrame.locked ? doc.layers[primaryFrame.index] : undefined;
  const path = overlays && !view ? activeLayer?.path : undefined;

  // 遮罩外框按图层局部坐标画，拖动边线改中心，拖动两个圆点以中心为基准改宽高。
  // 只有边线和圆点接收指针，框内仍可正常选图层、穿透透明区域。
  const mask = overlays && !view && activeLayer && 'mask' in activeLayer ? activeLayer.mask : undefined;
  const maskOverlay = (f: LayerFrame) => {
    if (!mask || !f.visible || Math.hypot(f.screen.a, f.screen.b) < 1e-9) return null;
    const point = (x: number, y: number) => toScreen(projectLocal(f, f.halfW * (2 * mask.x + mask.width * x) / 100, f.halfH * (2 * mask.y + mask.height * y) / 100));
    const outline = (mask.shape === 'ellipse' ? Array.from({ length: 64 }, (_, i) => point(Math.cos(i * Math.PI / 32), Math.sin(i * Math.PI / 32)))
      : [point(-1, -1), point(1, -1), point(1, 1), point(-1, 1)]).map((p) => `${p.x},${p.y}`).join(' ');
    const drag = (kind: 'move' | 'width' | 'height') => (e: ReactPointerEvent) => {
      if (e.button !== 0) return;
      e.stopPropagation();
      useTransportStore.getState().setPlaying(false);
      const local = (cx: number, cy: number) => {
        const p = toStage(cx, cy);
        return localPoint(f, p.x, p.y);
      };
      const start = local(e.clientX, e.clientY);
      if (!start) return;
      const clamp = (v: number, min: number, max: number) => round(Math.max(min, Math.min(max, v)), 2);
      let started = false;
      trackPointer(e, {
        move(ev) {
          const dx = ev.clientX - e.clientX;
          const dy = e.clientY - ev.clientY;
          if (!started && Math.hypot(dx, dy) < 3) return;
          if (!started) beginGesture();
          started = true;
          const p = local(ev.clientX, ev.clientY);
          if (!p) return;
          const x = (p.x - start.x) * 50 / f.halfW;
          const y = (p.y - start.y) * 50 / f.halfH;
          editDoc((draft) => {
            const layer = draft.layers.find((l) => l.id === f.id);
            if (!layer || layer.locked || !('mask' in layer) || !layer.mask) return;
            if (kind === 'width') layer.mask.width = clamp(mask.width + 2 * x, 1, 400);
            else if (kind === 'height') layer.mask.height = clamp(mask.height + 2 * y, 1, 400);
            else {
              layer.mask.x = clamp(mask.x + x, -200, 200);
              layer.mask.y = clamp(mask.y + y, -200, 200);
            }
          });
        },
        up() { if (started) endGesture(); },
      });
    };
    return (
      <g fill="none" stroke="var(--mark)">
        <polygon points={outline} strokeDasharray="4 3" strokeWidth={1.5} />
        <polygon points={outline} stroke="transparent" strokeWidth={8} pointerEvents="stroke" className="cursor-move" onPointerDown={drag('move')} data-testid="anim-stage-mask">
          <title>{t('anim.mask.move')}</title>
        </polygon>
        {(['width', 'height'] as const).map((field) => (
          <circle key={field} cx={(field === 'width' ? point(1, 0) : point(0, 1)).x} cy={(field === 'width' ? point(1, 0) : point(0, 1)).y} r={4} fill="var(--surface-1)" strokeWidth={2} pointerEvents="all" className="cursor-grab" onPointerDown={drag(field)} data-testid={`anim-stage-mask-${field}`}>
            <title>{t(`anim.props.${field}`)}</title>
          </circle>
        ))}
      </g>
    );
  };
  const shape = overlays && !view && activeLayer?.type === 'shape' && primaryFrame?.visible ? activeLayer : undefined;
  const shapeToScreen = (x: number, y: number) => toScreen(projectLocal(primaryFrame!, x, y));
  /** 双击形状的点：角点 ↔ 平滑点（一步撤销） */
  const toggleShapePoint = (index: number) => {
    if (!shape) return;
    editDoc((draft) => {
      const layer = draft.layers.find((l) => l.id === shape.id);
      if (layer?.type === 'shape' && !layer.locked) layer.points = toggleSmooth(layer, index);
    });
  };
  const pathToScreen = (x: number, y: number) => {
    const { floor, offset } = primaryFrame!;
    if (floor) return toScreen(floor.project(x + offset.x, y));
    if (path?.flat) return toScreen(projectParent(primaryFrame!, x + offset.x, offset.y));
    return toScreen(projectParent(primaryFrame!, x + primaryFrame!.offset.x, y + primaryFrame!.offset.y));
  };

  const overlay = (
    <div
      ref={hostRef}
      className="absolute z-[15] outline-none focus-visible:ring-1 focus-visible:ring-ring"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onPointerDown={onDown}
      onDoubleClick={onDouble}
      onKeyDown={onKeyDown}
      onKeyUp={endNudge}
      onBlur={endNudge}
      tabIndex={0}
      data-testid="anim-stage-overlay"
      role="application"
      aria-label={t('anim.stage.region')}
    >
      <svg width={box.width} height={box.height} className="pointer-events-none absolute inset-0 overflow-visible">
        {overlays && frames.map((f) => {
          // 看不见实体的东西画个十字框标出位置：空对象、有位置的灯、特效
          const mark = doc.layers[f.index]!;
          if (!(mark.type === 'null' || mark.type === 'fx' || (mark.type === 'light' && placedLight(mark.kind))) || !f.visible || (scope && !scope.has(f.id))) return null;
          const point = toScreen(centerOf(f));
          return (
            <g key={f.id} stroke="var(--primary)" strokeWidth={1} opacity={primary === f.id ? 1 : 0.7} data-testid="anim-stage-null" data-layer={f.id}>
              <polygon points={corners(f).map(toScreen).map((p) => `${p.x},${p.y}`).join(' ')} fill="none" strokeDasharray="3 2" />
              <path d={`M${point.x - 5} ${point.y}h10 M${point.x} ${point.y - 5}v10`} />
              {primary === f.id && frames.filter((child) => child.visible && doc.layers[child.index]?.parent === f.id).map((child) => {
                const end = toScreen(centerOf(child));
                return <line key={child.id} x1={point.x} y1={point.y} x2={end.x} y2={end.y} strokeDasharray="3 3" data-testid="anim-null-child" />;
              })}
            </g>
          );
        })}
        {touched.size > 0 && frames.map((f) => (touched.has(f.id) && f.visible && doc.layers[f.index]?.type !== 'group' ? (
          <polygon key={`touched-${f.id}`} points={corners(f).map(toScreen).map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--mark)" strokeWidth={2} data-testid="anim-stage-touched" data-layer={f.id} />
        ) : null))}
        {overlays && selected.map((id) => {
          const f = frameOf(id);
          if (!f || !f.visible) return null;
          if (doc.layers[f.index]?.type === 'adjust') return (
            <rect key={id} x={1} y={1} width={Math.max(0, box.width - 2)} height={Math.max(0, box.height - 2)} fill="none" stroke="var(--primary)" strokeDasharray="5 3" pointerEvents="none" data-testid="anim-stage-adjust" />
          );
          const pts = corners(f).map(toScreen);
          return <polygon key={id} points={pts.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="var(--primary)" strokeWidth={id === primary ? 1.5 : 1} strokeDasharray={id === primary ? undefined : '4 3'} data-testid="anim-stage-outline" data-layer={id} />;
        })}
        {guides.x !== null && <line x1={toScreen({ x: guides.x, y: 0 }).x} x2={toScreen({ x: guides.x, y: 0 }).x} y1={0} y2={box.height} stroke="var(--mark)" strokeWidth={1} data-testid="anim-stage-guide" />}
        {guides.y !== null && <line y1={toScreen({ x: 0, y: guides.y }).y} y2={toScreen({ x: 0, y: guides.y }).y} x1={0} x2={box.width} stroke="var(--mark)" strokeWidth={1} data-testid="anim-stage-guide" />}
        {path && (
          <polyline
            points={pathPolyline(path)
              .map((q) => pathToScreen(q.x, q.y))
              .map((q) => `${q.x},${q.y}`)
              .join(' ')}
            fill="none"
            stroke="var(--primary)" strokeOpacity={0.7}
            strokeWidth={1.5}
            data-testid="anim-stage-path"
          />
        )}
        {path &&
          path.points.flatMap((q, i) =>
            (['in', 'out'] as const).flatMap((w) => {
              const h = q[w];
              if (!h) return [];
              const a = pathToScreen(q.x, q.y);
              const b = pathToScreen(q.x + h.x, q.y + h.y);
              return [<line key={`${i}${w}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--primary)" strokeOpacity={0.6} strokeWidth={1} strokeDasharray="3 2" />];
            }),
          )}
        {shape && (
          <polyline
            points={pathPolyline(shape)
              .map((q) => shapeToScreen(q.x, q.y))
              .map((q) => `${q.x},${q.y}`)
              .join(' ')}
            fill="none"
            stroke="var(--mark)"
            strokeWidth={1}
            strokeDasharray="4 3"
            data-testid="anim-stage-shape"
          />
        )}
        {shape &&
          shape.points.flatMap((q, i) =>
            (['in', 'out'] as const).flatMap((w) => {
              const h = q[w];
              if (!h) return [];
              const a = shapeToScreen(q.x, q.y);
              const b = shapeToScreen(q.x + h.x, q.y + h.y);
              return [<line key={`s${i}${w}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--mark)" strokeOpacity={0.7} strokeWidth={1} />];
            }),
          )}
        {primaryFrame && maskOverlay(primaryFrame)}
        {top && rotHandle && <line x1={top.x} y1={top.y} x2={rotHandle.x} y2={rotHandle.y} stroke="var(--primary)" strokeWidth={1} />}
      </svg>
      <CellOverlay doc={doc} width={box.width} height={box.height} />
      {pose && frameOf(pose.model)?.visible && <BoneOverlay pose={pose} width={box.width} height={box.height} />}
      {handles &&
        primary &&
        handles.map((p, i) => (
          <span
            key={i}
            role="slider"
            aria-label={t('anim.stage.scale')}
            aria-valuenow={0}
            tabIndex={-1}
            className="absolute cursor-nwse-resize rounded-[2px] border border-primary bg-surface-1"
            style={{ left: p.x - HANDLE / 2, top: p.y - HANDLE / 2, width: HANDLE, height: HANDLE }}
            onPointerDown={(e) => {
              e.stopPropagation();
              startDrag(e, 'scale', primary);
            }}
            data-testid="anim-stage-scale"
          />
        ))}
      {path &&
        primary &&
        path.points.map((q, i) => {
          const s = pathToScreen(q.x, q.y);
          return (
            <span key={`p${i}`}>
              {(['in', 'out'] as const).map((w) => {
                const h = q[w];
                if (!h) return null;
                const b = pathToScreen(q.x + h.x, q.y + h.y);
                return (
                  <span
                    key={w}
                    role="slider"
                    aria-label={t('anim.stage.pathHandle')}
                    aria-valuenow={i}
                    tabIndex={-1}
                    className="absolute cursor-move rounded-full border border-primary bg-surface-1"
                    style={{ left: b.x - 3.5, top: b.y - 3.5, width: 7, height: 7 }}
                    onPointerDown={(e) => startPathDrag(e, primary, i, w)}
                    data-testid={`anim-stage-path-${w}`}
                  />
                );
              })}
              <span
                role="slider"
                aria-label={t('anim.stage.pathPoint')}
                aria-valuenow={i}
                tabIndex={-1}
                className="absolute cursor-move rounded-[1px] border border-primary bg-surface-1"
                style={{ left: s.x - HANDLE / 2, top: s.y - HANDLE / 2, width: HANDLE, height: HANDLE }}
                onPointerDown={(e) => startPathDrag(e, primary, i, 'pt')}
                data-testid="anim-stage-path-point"
              />
            </span>
          );
        })}
      {shape &&
        shape.points.map((q, i) => {
          const s = shapeToScreen(q.x, q.y);
          return (
            <span key={`s${i}`}>
              {(['in', 'out'] as const).map((w) => {
                const h = q[w];
                if (!h) return null;
                const b = shapeToScreen(q.x + h.x, q.y + h.y);
                return (
                  <span
                    key={w}
                    role="slider"
                    aria-label={t('anim.stage.shapeHandle')}
                    aria-valuenow={i}
                    tabIndex={-1}
                    className="absolute cursor-move rounded-full border border-mark bg-surface-1"
                    style={{ left: b.x - 3.5, top: b.y - 3.5, width: 7, height: 7 }}
                    onPointerDown={(e) => startPathDrag(e, shape.id, i, w, 'shape')}
                    data-testid={`anim-stage-shape-${w}`}
                  />
                );
              })}
              <span
                role="slider"
                aria-label={t('anim.stage.shapePoint')}
                aria-valuenow={i}
                tabIndex={-1}
                className={cn('absolute cursor-move rounded-full border border-mark data-[selected=true]:ring-2 data-[selected=true]:ring-primary', q.in || q.out ? 'bg-mark' : 'bg-surface-1')}
                style={{ left: s.x - HANDLE / 2, top: s.y - HANDLE / 2, width: HANDLE, height: HANDLE }}
                onPointerDown={(e) => startPathDrag(e, shape.id, i, 'pt', 'shape')}
                onDoubleClick={(e) => {
                  e.stopPropagation();
                  toggleShapePoint(i);
                }}
                data-selected={shapePoint?.layer === shape.id && shapePoint.index === i}
                data-testid="anim-stage-shape-point"
              />
            </span>
          );
        })}
      {rotHandle && primary && (
        <span
          role="slider"
          aria-label={t('anim.stage.rotate')}
          aria-valuenow={0}
          tabIndex={-1}
          className={cn('absolute cursor-grab rounded-full border border-primary bg-surface-1')}
          style={{ left: rotHandle.x - HANDLE / 2, top: rotHandle.y - HANDLE / 2, width: HANDLE, height: HANDLE }}
          onPointerDown={(e) => {
            e.stopPropagation();
            startDrag(e, 'rotate', primary);
          }}
          data-testid="anim-stage-rotate"
        />
      )}
    </div>
  );
  const menuTarget = (e: ReactMouseEvent): MenuTarget | null => {
    const p = toStage(e.clientX, e.clientY);
    const hit = hitTest(frames, resolved, p.x, p.y, primary, inside);
    return hit ? { kind: 'layer', layer: hit, point: stagePoint(e) } : { kind: 'stage' };
  };
  return <><TimelineContextMenu resolve={menuTarget}>{overlay}</TimelineContextMenu>
    <div className="pointer-events-none absolute z-30" style={{ left: box.left, top: box.top, width: box.width }}>
      {viewing && (
        <p className="pointer-events-auto absolute top-2 left-2 flex max-w-[calc(100%-1rem)] items-center gap-2 rounded-lg bg-surface-2 py-1 pr-1 pl-2.5 text-xs text-fg-muted shadow-float" role="status" data-testid="stage-view-note">
          <span className="truncate">{viewing.side === null ? t('shotsFlow.previewing', { name: solo?.type === 'group' && solo.shots ? cameraName(solo.shots, viewing.camera) : viewing.camera }) : t('anim.stage.viewNote', { side: t(`anim.stage.views.${viewing.side}`) })}</span>
          <button type="button" className="shrink-0 rounded-md bg-control px-2 py-0.5 text-foreground hover:bg-control-hi" onClick={() => trigger('animViewCamera')}>{t(viewing.side === null ? 'shotsFlow.back' : 'anim.stage.backToCamera')}</button>
        </p>
      )}
      <StageTransform host={hostRef} />
    </div>
    {cameraPath && <CameraPath doc={original} time={time} height={stageH} />}</>;
}
