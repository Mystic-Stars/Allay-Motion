// 界面布局的命令（docs/animation-editor.md 6.24）：换工作区、最大化一个区域、收起时间轴、恢复默认布局。只动界面，不碰动画。
import { ArrowCounterClockwise, CornersOut, Rows, SquaresFour } from '@phosphor-icons/react';
import { ANIM_WORKSPACES } from '../../../shared/anim-layout';
import { defineCommand, type AnyCommand } from '../../app/registry';
import { useWorkspaceMode } from '../../app/workspaceMode';
import { currentAreas, resetAnimLayout, setAreas, switchWorkspace, toggleMaximize, useAreas } from './areas';

const active = () => useWorkspaceMode.getState().shown === 'animation';

export const AREA_COMMANDS: AnyCommand[] = [
  ...ANIM_WORKSPACES.map((id) =>
    defineCommand({
      id: `animWorkspace${id[0]!.toUpperCase()}${id.slice(1)}`,
      titleKey: `anim.workspaces.go.${id}`,
      category: 'view',
      icon: SquaresFour,
      effect: 'read',
      enabled: active,
      run: () => switchWorkspace(id),
    }),
  ),
  defineCommand({
    id: 'animMaximizeArea',
    titleKey: 'anim.commands.maximizeArea',
    shortcut: '`',
    category: 'view',
    icon: CornersOut,
    effect: 'read',
    enabled: active,
    run: () => toggleMaximize(useAreas.getState().hovered ?? 'preview'),
  }),
  defineCommand({
    id: 'animToggleTracks',
    titleKey: 'anim.commands.toggleTracks',
    category: 'view',
    icon: Rows,
    effect: 'read',
    enabled: active,
    run: () => setAreas({ tracks: !currentAreas().tracks }),
  }),
  defineCommand({
    id: 'animResetLayout',
    titleKey: 'anim.commands.resetLayout',
    category: 'view',
    icon: ArrowCounterClockwise,
    effect: 'read',
    enabled: active,
    run: resetAnimLayout,
  }),
];
