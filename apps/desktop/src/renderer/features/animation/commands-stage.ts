// 预览区的命令（docs/animation-editor.md 6.25）：移动、旋转、缩放、换角度看、打关键帧、显隐、添加菜单。
import { ArrowUUpLeft, ArrowsClockwise, ArrowsOutCardinal, BezierCurve, Eye, Key, MagnifyingGlass, Plus, Resize, Ghost, SelectionAll, Sliders, VideoCamera } from '@phosphor-icons/react';
import { z } from 'zod';
import { keyIndexAt, propValue, toggleKeyAt } from '../../../shared/animation/edit';
import { selectedRoots } from '../../../shared/animation/layer-edit';
import { resolveShared } from '../../../shared/animation/resolve';
import { sceneOf } from '../../../shared/animation/scene3d';
import type { AnimProp } from '../../../shared/animation/schema';
import type { ViewSide } from '../../../shared/animation/view-from';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { useWorkspaceMode } from '../../app/workspaceMode';
import { useUiStore } from '../../stores/uiStore';
import { descendants } from '../../../shared/animation/layers';
import { currentAreas } from './areas';
import { flashLayers, lastClientStep, undoClientStep } from './clientEdits';
import { editTime } from './composition';
import { easeEval } from './easeEval';
import { shownProps } from './InspectorFields';
import { currentAnimation, editDoc, isAnimationActive } from './source';
import { openAddMenu } from './StageControls';
import { sceneToView, setView, startTransform, useStage } from './stageTools';
import { usePaintSession } from './paintSession';
import { useAnimationUi } from './uiState';

const shown = () => isAnimationActive() && useWorkspaceMode.getState().shown === 'animation' && usePaintSession.getState().session === null;
const picked = () => shown() && useAnimationUi.getState().layers.length > 0;

const transform = (id: string, kind: 'move' | 'rotate' | 'scale', icon: typeof Eye, shortcut?: string) =>
  defineCommand({ id, titleKey: `anim.commands.${kind}`, ...(shortcut && { shortcut }), category: 'edit', icon, effect: 'read', enabled: picked, run: () => startTransform(kind) });

const view = (id: string, side: ViewSide | null, shortcut: string) =>
  defineCommand({ id, titleKey: `anim.stage.viewHints.${side ?? 'camera'}`, shortcut, category: 'view', icon: VideoCamera, effect: 'read', enabled: () => shown() && (side === null ? useStage.getState().view !== null : sceneToView() !== null), run: () => void setView(side) });

/** 打关键帧时写哪些属性：位置、旋转、缩放、不透明度里这个图层有的 */
const KEYED: readonly AnimProp[] = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'opacity'];

export const STAGE_COMMANDS: AnyCommand[] = [
  transform('animMove', 'move', ArrowsOutCardinal, 'G'),
  // R 平时给它；模板有随机种子时 R 仍是“换随机”（useShortcuts 的后备键）
  transform('animRotate', 'rotate', ArrowsClockwise),
  transform('animScale', 'scale', Resize, 'S'),
  view('animViewCamera', null, '0'),
  view('animViewFront', 'front', '1'),
  view('animViewBack', 'back', 'Ctrl+1'),
  view('animViewRight', 'right', '3'),
  view('animViewLeft', 'left', 'Ctrl+3'),
  view('animViewTop', 'top', '7'),
  view('animViewBottom', 'bottom', 'Ctrl+7'),
  defineCommand({ id: 'animViewSelected', titleKey: 'anim.commands.viewSelected', shortcut: '.', category: 'view', icon: VideoCamera, effect: 'read', enabled: () => picked() && sceneToView() !== null, run: () => void setView(useStage.getState().view?.side ?? 'front', true) }),
  defineCommand({ id: 'animToggleOverlays', titleKey: 'anim.stage.overlays', category: 'view', icon: SelectionAll, effect: 'read', enabled: shown, run: () => useStage.setState((s) => ({ overlays: !s.overlays })) }),
  defineCommand({ id: 'animToggleOnion', titleKey: 'anim.stage.onion', shortcut: 'Shift+O', category: 'view', icon: Ghost, effect: 'read', enabled: shown, run: () => useStage.setState((s) => ({ onion: !s.onion })) }),
  defineCommand({ id: 'animToggleNumbers', titleKey: 'anim.stage.numbers', shortcut: 'Shift+N', category: 'view', icon: Sliders, effect: 'read', enabled: shown, run: () => useStage.setState((s) => ({ numbers: !s.numbers })) }),
  defineCommand({ id: 'animAddMenu', titleKey: 'anim.layers.add', shortcut: 'Shift+A', category: 'edit', icon: Plus, effect: 'read', enabled: shown, run: openAddMenu }),
  defineCommand({ id: 'animSearchCommands', titleKey: 'anim.commands.searchCommands', shortcut: 'F3', category: 'view', icon: MagnifyingGlass, effect: 'read', hideInPalette: true, enabled: shown, run: () => useUiStore.getState().openDialog('palette') }),
  defineCommand({ id: 'animEaseMenu', titleKey: 'anim.ease.title', shortcut: 'T', category: 'edit', icon: BezierCurve, effect: 'read', enabled: () => shown() && useAnimationUi.getState().keys.length > 0 && currentAreas().tracks && useAnimationUi.getState().view !== 'clips', run: () => useStage.setState({ easeMenu: true }) }),
  defineCommand({ id: 'animUndoClientEdit', titleKey: 'anim.client.undoCommand', category: 'edit', icon: ArrowUUpLeft, effect: 'read', enabled: () => shown() && lastClientStep() !== null, output: z.boolean(), run: () => undoClientStep() }),
  defineCommand({
    id: 'animShowClientEdit', titleKey: 'anim.client.show', category: 'edit', icon: Eye, effect: 'read', enabled: () => clientLayers().length > 0,
    run: () => {
      const doc = currentAnimation()?.doc;
      const ids = clientLayers().filter((id) => doc?.layers.some((l) => l.id === id));
      const { inside, setInside } = useAnimationUi.getState();
      if (doc && inside && ids.some((id) => !descendants(doc, inside).includes(id))) setInside(null);
      useAnimationUi.getState().selectLayers(ids);
      flashLayers(ids);
    },
  }),
  defineCommand({
    id: 'animInsertKeys',
    titleKey: 'anim.commands.insertKeys',
    shortcut: 'I',
    category: 'edit',
    icon: Key,
    effect: 'write',
    undoLabelKey: 'anim.history.keyframe',
    enabled: picked,
    output: z.boolean(),
    // 选中的图层在当前时刻打一组关键帧，值就是现在的样子
    run: () => {
      const cur = currentAnimation();
      if (!cur) return false;
      const at = editTime();
      const resolved = new Map(resolveShared(cur.doc).layers.map((l) => [l.id, l]));
      const ids = new Set(selectedRoots(cur.doc, useAnimationUi.getState().layers).filter((l) => !l.locked).map((l) => l.id));
      return editDoc((doc) => {
        for (const l of doc.layers) {
          if (!ids.has(l.id)) continue;
          const props = shownProps(l, sceneOf(doc, l.id) !== null);
          for (const p of KEYED) {
            const track = l.props[p];
            // 已经有关键帧的不动，免得改掉它的缓动
            if (!props.includes(p) || l.links?.[p] || isBound(track) || keyIndexAt(track, at) >= 0) continue;
            const keyed = toggleKeyAt(track, at, propValue(resolved.get(l.id)!, p, at, easeEval));
            if (keyed !== undefined) l.props[p] = keyed;
          }
        }
      });
    },
  }),
  defineCommand({
    id: 'animToggleHidden',
    titleKey: 'anim.commands.toggleHidden',
    shortcut: 'H',
    category: 'edit',
    icon: Eye,
    effect: 'write',
    undoLabelKey: 'anim.history.layer',
    enabled: picked,
    output: z.boolean(),
    run: () => {
      const ids = new Set(useAnimationUi.getState().layers);
      const hide = !!currentAnimation()?.doc.layers.some((l) => ids.has(l.id) && !l.hidden);
      return editDoc((doc) => {
        for (const l of doc.layers) {
          if (!ids.has(l.id)) continue;
          if (hide) l.hidden = true;
          else delete l.hidden;
        }
      });
    },
  }),
];

/** 客户端最后那一步改过、现在还在的图层 */
const clientLayers = () => (shown() ? lastClientStep()?.changed ?? [] : []);

/** 绑定到参数的常量不打关键帧：写进去会改掉参数 */
function isBound(track: unknown): boolean {
  return typeof track === 'object' && track !== null && '$param' in track;
}
