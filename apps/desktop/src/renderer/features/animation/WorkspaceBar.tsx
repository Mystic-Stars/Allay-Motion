// 工作区标签条（docs/animation-editor.md 6.24）：左边按要做的事换布局，中间是这件事最常用的几个按钮，右边是素材库开关和恢复默认布局。
// 按钮都是现有命令，和菜单、快捷键、命令面板走同一条路；要先选中东西才能用的，没选时是灰的，提示里说要选什么。
import { Button } from '@allay/ui/components/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIcon, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { AppWindow, ArrowCounterClockwise, ArrowSquareOut, BezierCurve, Buildings, CaretDown, ChartLine, Copy, Cube, Export, FolderPlus, Lightbulb, MapPin, Mountains, PaintBrush, PencilSimple, PersonArmsSpread, Record, SidebarSimple, Sparkle, User, type Icon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { ANIM_WORKSPACES, type AnimWorkspaceId } from '../../../shared/anim-layout';
import { sceneForNew } from '../../../shared/animation/scene3d';
import { LIGHT_KINDS } from '../../../shared/animation/schema';
import { commandEnabled, trigger, useRegistry } from '../../app/registry';
import { fadeClass, useWorkspaceMode } from '../../app/workspaceMode';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { layout } from '../commands/commands';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { switchWorkspace, useAnimArea, useWorkspaceId } from './areas';
import { useEditDoc } from './composition';
import { useAnimationUi } from './uiState';

interface ActionDef {
  command: string;
  icon: Icon;
  need?: string;
  /** 开关：亮着表示开 */
  on?(s: ReturnType<typeof useAnimationUi.getState>): boolean;
}

/** 每个工作区摆出来的命令（“灯光与渲染”另有菜单和开关，单独写）；need 是灰着时的提示 */
const ACTIONS: Record<Exclude<AnimWorkspaceId, 'light'>, ActionDef[]> = {
  layout: [{ command: 'animNewModel', icon: Cube }, { command: 'animDuplicateSelection', icon: Copy, need: 'layer' }, { command: 'animGroupSelection', icon: FolderPlus, need: 'layer' }],
  animate: [
    { command: 'animToggleRecord', icon: Record, on: (s) => s.recording },
    { command: 'animSmoothKeys', icon: BezierCurve, need: 'keys' },
    { command: 'animToggleGraph', icon: ChartLine, on: (s) => s.view === 'graph' },
    { command: 'animAddMarker', icon: MapPin },
  ],
  model: [
    { command: 'animNewModel', icon: Cube },
    { command: 'animEditModel', icon: PencilSimple, need: 'model' },
    { command: 'animPoseModel', icon: PersonArmsSpread, need: 'model' },
    { command: 'animEditSkin', icon: User, need: 'player' },
    { command: 'animEditTextures', icon: PaintBrush, need: 'textured' },
    { command: 'structureEditor', icon: Buildings },
  ],
  code: [{ command: 'animOpenCodeWindow', icon: AppWindow }, { command: 'animOpenExternal', icon: ArrowSquareOut }],
};

function Action({ command, icon: ActionIcon, need, on: pressed }: ActionDef) {
  const { t } = useTranslation();
  const cmd = useRegistry((s) => s.commands[command]);
  const key = useShortcutFor(command);
  const lit = useAnimationUi((s) => pressed?.(s));
  if (!cmd) return null;
  const on = commandEnabled(cmd);
  const label = t(cmd.titleKey);
  const hint = !on && need ? t(`anim.workspaces.need.${need}`) : key ? `${label} (${shortcutLabel(key)})` : label;
  return (
    <span title={hint} className="shrink-0">
      <Button variant="ghost" size="sm" aria-pressed={lit} className={lit ? 'text-primary-text' : 'text-fg-muted'} disabled={!on} data-testid={`ws-action-${command}`} onClick={() => trigger(command)}>
        <ActionIcon size={ICON.sm} />
        {t(`anim.workspaces.act.${command}`)}
      </Button>
    </span>
  );
}

function AddLight() {
  const { t } = useTranslation();
  const doc = useEditDoc();
  const inside = useAnimationUi((s) => s.inside);
  const selected = useAnimationUi((s) => s.layer);
  const can = !!doc && sceneForNew(doc, 'light', inside, selected) !== null;
  return (
    <DropdownMenu>
      <span title={can ? undefined : t('anim.scene3d.lightNeedsScene')} className="shrink-0">
        <DropdownMenuTrigger disabled={!can} render={<Button variant="ghost" size="sm" className="text-fg-muted" data-testid="ws-add-light" />}>
          <Lightbulb size={ICON.sm} />
          {t('anim.workspaces.addLight')}
          <CaretDown size={ICON.xs - 1} />
        </DropdownMenuTrigger>
      </span>
      <DropdownMenuContent className="w-44">
        {LIGHT_KINDS.map((light) => (
          <DropdownMenuItem key={light} onClick={() => trigger('animAddLayer', { type: 'light', light })}>
            <DropdownMenuItemIcon icon={Lightbulb} />
            {t(`anim.scene3d.kinds.${light}`)}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function HighQuality() {
  const { t } = useTranslation();
  const on = useUiStore((s) => s.settings.editor.hqPreview);
  return (
    <Button variant="ghost" size="sm" aria-pressed={on} className={cn('shrink-0', on ? 'text-primary-text' : 'text-fg-muted')} title={t('transport.hqHint')} data-testid="ws-hq" onClick={() => useUiStore.getState().setEditor({ hqPreview: !on })}>
      <Sparkle size={ICON.sm} />
      {t('transport.hq')}
    </Button>
  );
}

export function WorkspaceBar() {
  const { t } = useTranslation();
  const current = useWorkspaceId();
  const left = useAnimArea('left');
  const fade = fadeClass(useWorkspaceMode((s) => s.phase), 0);
  // 按钮能不能用跟着选择和文档变
  useAnimationUi((s) => s.layer);
  useAnimationUi((s) => s.keys.length > 0);
  useProjectStore((s) => s.template);
  const key = useShortcutFor('toggleLeft');
  return (
    <div className={cn('flex h-[34px] shrink-0 items-center gap-1 px-gap pb-gap', fade.className)} style={fade.style} data-testid="workspace-bar">
      <Button variant="ghost" size="icon-sm" aria-pressed={left} aria-label={t('anim.areas.library')} title={`${t('anim.areas.library')}${key ? ` (${shortcutLabel(key)})` : ''}`} className={cn('aria-pressed:bg-transparent', left ? 'text-primary-text' : 'text-fg-subtle')} data-testid="toggle-library" onClick={() => layout.toggleLeft()}>
        <SidebarSimple size={ICON.md} />
      </Button>
      <div role="tablist" aria-label={t('anim.workspaces.title')} className="flex shrink-0 items-center gap-0.5"
        onKeyDown={(e) => {
          if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
          e.preventDefault();
          e.stopPropagation();
          const tabs = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')];
          const next = tabs[(tabs.indexOf(e.target as HTMLButtonElement) + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length];
          next?.focus();
          next?.click();
        }}>
        {ANIM_WORKSPACES.map((id) => (
          <button key={id} type="button" role="tab" aria-selected={id === current} tabIndex={id === current ? 0 : -1} title={t(`anim.workspaces.hints.${id}`)} data-testid={`anim-ws-${id}`}
            className={cn('h-7 rounded-md px-3 text-sm whitespace-nowrap transition-colors duration-(--dur-1)', id === current ? 'bg-control-hi font-semibold text-foreground' : 'text-fg-muted hover:bg-control hover:text-foreground')}
            onClick={() => switchWorkspace(id)}>
            {t(`anim.workspaces.${id}`)}
          </button>
        ))}
      </div>
      <span className="mx-1.5 h-4 w-px shrink-0 bg-divider" aria-hidden="true" />
      <div role="toolbar" aria-label={t('anim.workspaces.actions')} className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none]" data-testid="workspace-actions">
        {current === 'light' && <><Action command="animAddScene" icon={Mountains} /><AddLight /><HighQuality /><Action command="export" icon={Export} /></>}
        {current !== 'light' && ACTIONS[current].map((a) => <Action key={a.command} {...a} />)}
      </div>
      <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.commands.resetLayout')} title={t('anim.commands.resetLayout')} data-testid="reset-layout" onClick={() => trigger('animResetLayout')}>
        <ArrowCounterClockwise size={ICON.sm} />
      </Button>
    </div>
  );
}
