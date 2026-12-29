// 预览区的工具、正在进行的变换、看三维场景的角度（docs/animation-editor.md 6.25）。都是界面状态：不进动画、不进撤销历史、不影响导出。
import { create } from 'zustand';
import i18next from 'i18next';
import { resolveShared } from '../../../shared/animation/resolve';
import { isScene } from '../../../shared/animation/scene3d';
import { previewCamera, shotCamera } from '../../../shared/animation/shots';
import { compositionLimit, DOC_PARAM, type AnimationDoc, type CameraPose } from '../../../shared/animation/schema';
import type { TransformKind } from '../../../shared/animation/stage-transform';
import { canGhost, withOnion, type OnionOptions } from '../../../shared/animation/onion';
import { applyView, viewPose, viewScene, type ViewSide } from '../../../shared/animation/view-from';
import { usePreviewStore } from '../../stores/previewStore';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { previewEngine } from '../preview/previewEngine';
import { easeEval } from './easeEval';
import { proxyDoc, type LayerProxy } from './layerProxy';
import { proxyPreviewDoc, validateProxy } from './proxyModels';
import { useAnimationUi } from './uiState';

export type StageTool = 'select' | TransformKind;

export interface ActiveTransform {
  kind: TransformKind;
  /** 按着指针拖（松手确定）；false 是按键开始的（点一下或回车确定） */
  drag: boolean;
  /** 指针的起点（视口坐标） */
  x: number;
  y: number;
  /** 按在空白处、没拖动就松手：取消选择 */
  empty?: boolean;
}

interface SceneView {
  scene: string;
  side: ViewSide;
  pose: CameraPose;
  /** 换了工程就作废 */
  project: string;
}

interface SoloCamera {
  side: null;
  scene: string;
  camera: string;
  project: string;
}

interface StageState {
  tool: StageTool;
  active: ActiveTransform | null;
  view: SceneView | SoloCamera | null;
  /** 分层预览。只改交给预览和选框的临时文档 */
  proxy: LayerProxy | null;
  /** 选框、手柄、空对象的标记画不画 */
  overlays: boolean;
  /** 洋葱皮：选中角色前后几个关键姿势的残影 */
  onion: boolean;
  onionRange: OnionOptions;
  /** 右边的数值栏 */
  numbers: boolean;
  /** 在这一点打开“添加”菜单（视口坐标） */
  addAt: { x: number; y: number } | null;
  /** 缓动面板 */
  easeMenu: boolean;
}
export const useStage = create<StageState>(() => ({ tool: 'select', active: null, view: null, proxy: null, overlays: true, onion: false, onionRange: { before: 2, after: 2 }, numbers: false, addAt: null, easeMenu: false }));

/** 指针最后在哪：按键开始的变换、添加菜单从这里起 */
export const pointer = { x: 0, y: 0 };
if (typeof window !== 'undefined') window.addEventListener('pointermove', (e) => Object.assign(pointer, { x: e.clientX, y: e.clientY }), { capture: true, passive: true });

export function startTransform(kind: TransformKind, from: Omit<ActiveTransform, 'kind'> = { drag: false, ...pointer }): void {
  useStage.setState({ active: { kind, ...from } });
}

const projectId = () => useProjectStore.getState().template?.ref.id ?? '';

/** 贴图、骨骼和单格拾取需要真实网格。先切回原件，避免读到过渡中的代理。 */
export function revealForDetail(): void {
  if (!useStage.getState().proxy) return;
  useStage.setState({ proxy: null });
  notify('info', i18next.t('perfFlow.revealed'));
}

/** 现在看的那份文档：换了角度时是一份临时的，图层的次序和原来一样 */
export function viewed(doc: AnimationDoc, view = useStage.getState().view, proxy = useStage.getState().proxy): AnimationDoc {
  const edited = proxyDoc(doc, proxy);
  if (!view || view.project !== projectId() || !isScene(edited.layers.find((l) => l.id === view.scene))) return edited;
  if (view.side === null) return previewCamera(edited, view.scene, view.camera);
  return applyView(edited, view.scene, view.pose);
}

/** 只看一个机位，不改导出时用的切镜顺序。 */
export function soloCamera(scene: string, camera: string): void {
  const l = useProjectStore.getState().template?.animation?.doc.layers.find((item) => item.id === scene);
  if (l?.type === 'group' && l.shots && shotCamera(l, camera)) useStage.setState({ view: { side: null, scene, camera, project: projectId() } });
}

/** 能换角度看的场景：选中的那个场景（或它里面的图层），或唯一的那个 */
export function sceneToView(): string | null {
  const doc = useProjectStore.getState().template?.animation?.doc;
  if (!doc) return null;
  const { layer } = useAnimationUi.getState();
  return (layer ? viewScene(doc, layer) : null) ?? viewScene(doc);
}

/** 从一面看场景；null 回到镜头。focus 时只对准选中的图层 */
export function setView(side: ViewSide | null, focus = false): boolean {
  const { template, output } = useProjectStore.getState();
  const doc = template?.animation?.doc;
  const scene = sceneToView();
  if (side === null) useStage.setState({ view: null });
  else {
    if (!doc || !scene) return false;
    const { layer } = useAnimationUi.getState();
    const target = focus && layer && layer !== scene && viewScene(doc, layer) === scene ? layer : undefined;
    const pose = viewPose(doc, resolveShared(doc), scene, { from: side, target }, [useTransportStore.getState().time], output, easeEval, usePreviewStore.getState().contentBounds);
    useStage.setState({ view: { scene, side, pose, project: projectId() } });
  }
  return true;
}

/** 残影画的是谁：开着洋葱皮、选中的是角色时是它 */
function onionLayer(): string | null {
  if (!useStage.getState().onion) return null;
  const { layer } = useAnimationUi.getState();
  return canGhost(useProjectStore.getState().template?.animation?.doc.layers.find((l) => l.id === layer)) ? layer : null;
}

let started = false;
/** 启动时调用一次：预览画的是换过角度的那份文档 */
export function startStageView(): void {
  if (started) return;
  started = true;
  previewEngine.setView((params) => {
    const doc = useProjectStore.getState().template?.animation?.doc;
    const { proxy, onionRange } = useStage.getState();
    const seen = doc && withOnion(proxyPreviewDoc(viewed(doc), proxy), onionLayer(), onionRange, { limit: compositionLimit(useProjectStore.getState().output) });
    return seen && seen !== doc ? { ...params, [DOC_PARAM]: JSON.stringify(seen) } : params;
  });
  useStage.subscribe((s, prev) => {
    if (s.view !== prev.view || s.proxy !== prev.proxy || s.onion !== prev.onion || (s.onion && s.onionRange !== prev.onionRange)) previewEngine.viewChanged();
  });
  // 换了选中的角色，残影跟着换
  let ghosts: string | null = null;
  useAnimationUi.subscribe((s, prev) => {
    if (useStage.getState().proxy) {
      const primary = s.layer && s.layer !== prev.layer ? useProjectStore.getState().template?.animation?.doc.layers.find((l) => l.id === s.layer) : null;
      if ((s.picking && s.picking !== prev.picking) || (s.pose && s.pose !== prev.pose) || primary?.type === 'bone' || primary?.type === 'cell') revealForDetail();
    }
    const next = onionLayer();
    if (next !== ghosts) previewEngine.viewChanged();
    ghosts = next;
  });
  // 换了工程、场景没了：回到镜头
  useProjectStore.subscribe((s, prev) => {
    const { view, proxy } = useStage.getState();
    const doc = s.template?.animation?.doc;
    if (proxy) {
      const changed = !doc || s.epoch !== prev.epoch || s.template?.ref.id !== prev.template?.ref.id;
      const next = changed ? null : doc !== prev.template?.animation?.doc ? validateProxy(doc, proxy) : proxy;
      if (next !== proxy) useStage.setState({ proxy: next });
    }
    if (!view) return;
    const layer = s.template?.animation?.doc.layers.find((l) => l.id === view.scene);
    if (s.epoch !== prev.epoch || view.project !== (s.template?.ref.id ?? '') || !isScene(layer) || (view.side === null && (layer?.type !== 'group' || !layer.shots || !shotCamera(layer, view.camera)))) useStage.setState({ view: null });
  });
}
