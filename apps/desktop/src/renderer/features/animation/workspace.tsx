// 动画工作区（docs/animation-editor.md 第 6 节）：当前模板是自建动画时，主界面换成编辑动画的布局——
// 上面多一条工作区标签（WorkspaceBar）、右栏换成大纲和属性（AnimSide）、时间轴换成图层与关键帧的时间轴（AnimTimeline），
// 由 app/Workspace.tsx 摆放；可选的“动画代码”停靠面板经界面注册表挂上。退出动画（选了别的模板）就换回模板的布局。
import { useProjectStore } from '../../stores/projectStore';
import { useWorkspaceMode } from '../../app/workspaceMode';
import { useUiStore } from '../../stores/uiStore';
import { registerPanel, type MenuItemDef } from '../../app/registry';
import { AnimCodePanel } from './AnimCodePanel';
import { useAnimationUi } from './uiState';
import { startCodeWindowBridge } from './codeWindow';

import { ANIMATION_COMMANDS as BASE_COMMANDS } from './commands';
import { LAYER_COMMANDS } from './commands-layers';
import { ANIMATION_R3_COMMANDS } from './commands-r3';
import { TIMELINE_COMMANDS } from './commands-timeline';
import { EDIT_COMMANDS } from './commands-edit';
import { AREA_COMMANDS } from './commands-areas';
import { STAGE_COMMANDS } from './commands-stage';
import { startStageView } from './stageTools';
import { currentAreas, startAreas } from './areas';
import { watchScripts } from './scriptTrust';

export const ANIMATION_COMMANDS = [...BASE_COMMANDS, ...ANIMATION_R3_COMMANDS, ...LAYER_COMMANDS, ...TIMELINE_COMMANDS, ...EDIT_COMMANDS, ...AREA_COMMANDS, ...STAGE_COMMANDS];

export const ANIMATION_MENU_ITEMS: MenuItemDef[] = [
  { id: 'file.newAnimation', menu: 'file', group: 0, order: 1, command: 'animNewComposition', testId: 'menu-anim-new' },
  { id: 'view.animCodeWindow', menu: 'view', group: 3, order: 1, command: 'animOpenCodeWindow', testId: 'menu-anim-code-window' },
  { id: 'view.animExternal', menu: 'view', group: 3, order: 2, command: 'animOpenExternal', testId: 'menu-anim-external' },
  { id: 'view.animCode', menu: 'view', group: 3, order: 3, command: 'animToggleCode', testId: 'menu-anim-code' },
  { id: 'view.animMaximize', menu: 'view', group: 4, order: 1, command: 'animMaximizeArea', testId: 'menu-anim-maximize' },
  { id: 'view.animResetLayout', menu: 'view', group: 4, order: 2, command: 'animResetLayout', testId: 'menu-anim-reset-layout' },
];

export function useAnimationActive(): boolean {
  return useProjectStore((s) => !!s.template?.animation);
}

let codePanel: (() => void) | null = null;

function applyCodePanel(active: boolean, codeOpen: boolean): void {
  const wantCode = active && codeOpen;
  if (wantCode && !codePanel) codePanel = registerPanel({ id: 'animCode', titleKey: 'anim.code.title', region: 'dock', order: 0, component: AnimCodePanel, testId: 'dock-anim-code' });
  else if (!wantCode && codePanel) {
    codePanel();
    codePanel = null;
  }
}

/** 启动时调用一次（core.tsx）：之后跟着工作区模式和“动画代码”面板的开关变 */
export function startAnimationWorkspace(): void {
  startCodeWindowBridge();
  startAreas();
  startStageView();
  watchScripts();
  useProjectStore.subscribe((s, prev) => {
    const ui = useAnimationUi.getState();
    if (s.template === prev.template) return;
    if (ui.recording && s.template?.ref.id !== prev.template?.ref.id) useAnimationUi.setState({ recording: false });
    if (ui.shapePoint && (s.template?.ref.id !== prev.template?.ref.id || !s.template?.animation?.doc.layers.some((l) => l.id === ui.shapePoint?.layer && l.type === 'shape'))) {
      useAnimationUi.setState({ shapePoint: null });
    }
    if (!ui.inside) return;
    const group = s.template?.animation?.doc.layers.find((l) => l.id === ui.inside);
    if (s.template?.ref.id !== prev.template?.ref.id || group?.type !== 'group' || !group.composite) ui.setInside(null);
  });
  // 代码面板开没开按工作区记住
  if (currentAreas().code) useAnimationUi.setState({ codeOpen: true });
  const sync = () => applyCodePanel(useWorkspaceMode.getState().shown === 'animation', useAnimationUi.getState().codeOpen);
  sync();
  // 界面换模式的那一刻（淡出结束、淡入开始前）两侧停在各自的第一页
  useWorkspaceMode.subscribe((s, prev) => {
    if (s.shown === prev.shown) return;
    if (s.shown === 'animation') useUiStore.setState({ leftTab: useProjectStore.getState().template?.animation?.doc.cover ? 'covers' : 'templates' });
    else useUiStore.setState({ leftTab: 'templates', rightTab: 'props' });
    sync();
  });
  useAnimationUi.subscribe((s, prev) => {
    if (s.codeOpen !== prev.codeOpen) sync();
  });
}
