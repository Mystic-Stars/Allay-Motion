// 工作区标签条（docs/animation-editor.md 6.24）：左边按要做的事换布局，中间是这件事最常用的几个按钮，右边是素材库开关和恢复默认布局。
// 按钮都是现有命令，和菜单、快捷键、命令面板走同一条路；要先选中东西才能用的，没选时是灰的，提示里说要选什么。
import { Button } from '@allay/ui/components/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuItemIcon, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { ICON } from '@allay/ui/lib/icons';
import { ListChecks, StackPlus } from '@phosphor-icons/react';
import { cn } from '@allay/ui/lib/utils';
import { CoverTypeButton } from '../cover/CoverLettering';
import { CoverElementsButton } from '../cover/CoverElements';
import { CoverReferenceButton } from '../cover/CoverReference';
import { Aperture, AppWindow, ArrowCounterClockwise, ArrowSquareOut, ArrowsClockwise, ArrowsOutCardinal, Buildings, CaretDown, CloudFog, Cube, Lightbulb, MagnifyingGlass, MapPin, Mountains, PaintBrush, PencilSimple, PersonArmsSpread, Plus, Record, Resize, SidebarSimple, User, type Icon } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { ANIM_WORKSPACES, type AnimWorkspaceId } from '../../../shared/anim-layout';
import { sceneForNew } from '../../../shared/animation/scene3d';
import { LIGHT_KINDS } from '../../../shared/animation/schema';
import { commandEnabled, trigger, useRegistry } from '../../app/registry';
import { fadeClass, useWorkspaceMode } from '../../app/workspaceMode';
import { useProjectStore } from '../../stores/projectStore';
import { useUiStore } from '../../stores/uiStore';
import { browseLayerTemplates } from './templateLayers';
import { layout } from '../commands/commands';
import { shortcutLabel, useShortcutFor } from '../commands/shortcutState';
import { switchWorkspace, useAnimArea, useAreas, useWorkspaceId } from './areas';
import { ClientEditNote } from './ClientEditNote';
import { lookScene } from './commands';
import { useEditDoc } from './composition';
import { EASE_PRESETS, EaseGlyph } from './easePresets';
import { useStage } from './stageTools';
import { useAnimationUi } from './uiState';

interface ActionDef {
  command: string;
  icon: Icon;
  need?: string;
  /** 开关：亮着表示开 */
  on?(s: ReturnType<typeof useAnimationUi.getState>): boolean;
}

/** 每个工作区摆出来的命令（“布局”是添加和变换工具，“灯光与渲染”另有菜单和开关，“动画”另有缓动预设，单独写）；need 是灰着时的提示 */
const ACTIONS: Record<Exclude<AnimWorkspaceId, 'light' | 'layout'>, ActionDef[]> = {
  animate: [
    { command: 'animToggleRecord', icon: Record, on: (s) => s.recording },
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

/** 添加图层，和预览左边同一组变换工具（带名字和按键） */
function LayoutTools() {
  const { t } = useTranslation();
  const now = useStage((s) => s.tool);
  const keys = { move: useShortcutFor('animMove'), rotate: useShortcutFor('animRotate') ?? 'R', scale: useShortcutFor('animScale'), add: useShortcutFor('animAddMenu') };
  const hint = (key: string | null | undefined) => key && <kbd className="text-[11px] font-normal text-fg-subtle">{shortcutLabel(key)}</kbd>;
  return (
    <>
      <Button variant="ghost" size="sm" className="shrink-0 text-fg-muted" title={t('anim.layers.add')} data-testid="ws-add"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          useStage.setState({ addAt: { x: r.left, y: r.bottom + 4 } });
        }}>
        <Plus size={ICON.sm} />
        {t('anim.workspaces.add')}
        {hint(keys.add)}
      </Button>
      {([['move', ArrowsOutCardinal], ['rotate', ArrowsClockwise], ['scale', Resize]] as const).map(([tool, ToolIcon]) => (
        <Button key={tool} variant="ghost" size="sm" aria-pressed={now === tool} className={cn('shrink-0', now === tool ? 'text-primary-text' : 'text-fg-muted')} title={t(`anim.stage.toolHints.${tool}`)} data-testid={`ws-tool-${tool}`}
          onClick={() => useStage.setState({ tool: now === tool ? 'select' : tool })}>
          <ToolIcon size={ICON.sm} />
          {t(`anim.stage.tools.${tool}`)}
          {hint(keys[tool])}
        </Button>
      ))}
    </>
  );
}

/** 场景的一项画面设置：亮着表示开着。细调在属性的“画面”页 */
function LookPart({ parts, ...action }: ActionDef & { parts: readonly ('sky' | 'fog' | 'focus')[] }) {
  const doc = useEditDoc();
  useAnimationUi((s) => s.inside);
  const look = doc && lookScene(doc)?.look;
  const on = parts.every((p) => look?.[p]);
  return <Action {...action} need="scene" on={() => on} />;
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

/** 缓动预设：选中关键帧就能点。曲线视图上面有同样的一条，切过去时这里不重复 */
function EasePresets() {
  const { t } = useTranslation();
  const keys = useAnimationUi((s) => s.keys);
  const graph = useAnimationUi((s) => s.view === 'graph');
  if (graph) return null;
  return (
    <span role="group" aria-label={t('anim.ease.title')} title={keys.length > 0 ? undefined : t('anim.workspaces.need.keys')} className="flex shrink-0 items-center gap-0.5">
      <span className="mx-1 h-4 w-px bg-divider" aria-hidden="true" />
      {EASE_PRESETS.map(([ease, name]) => (
        <Button key={ease} variant="ghost" size="sm" className="gap-1 px-1.5 text-fg-muted" disabled={keys.length === 0} data-testid={`ws-ease-${ease}`} onClick={() => trigger('animSetKeysEase', { keys, ease })}>
          <span className="max-[1500px]:hidden"><EaseGlyph ease={ease} /></span>
          {t(`anim.ease.names.${name}`)}
        </Button>
      ))}
    </span>
  );
}

export function WorkspaceBar({ coverOpen }: { coverOpen?: boolean | undefined }) {
  const { t } = useTranslation();
  const current = useWorkspaceId();
  const animLeft = useAnimArea('left');
  const left = coverOpen ?? animLeft;
  const templates = useUiStore((s) => s.leftTab === 'templates');
  const maximized = useAreas((s) => s.max !== null);
  const adding = coverOpen === undefined;
  const open = adding ? left && templates && !maximized : left;
  const library = t(adding ? 'layersFlow.add' : 'cover.library.title');
  const fade = fadeClass(useWorkspaceMode((s) => s.phase), 0);
  // 按钮能不能用跟着选择和文档变
  useAnimationUi((s) => s.layer);
  useAnimationUi((s) => s.keys.length > 0);
  useProjectStore((s) => s.template);
  const key = useShortcutFor('toggleLeft');
  const search = useShortcutFor('animSearchCommands');
  return (
    <div className={cn('flex h-[34px] shrink-0 items-center gap-1 px-gap pb-gap', fade.className)} style={fade.style} data-testid="workspace-bar">
      <Button variant={adding ? 'secondary' : 'ghost'} size={adding ? 'sm' : 'icon-sm'} aria-pressed={open} aria-label={library}
        title={`${adding && open ? t('layersFlow.collapse') : library}${key ? ` (${shortcutLabel(key)})` : ''}`}
        className={cn('shrink-0', adding ? 'gap-1.5' : 'aria-pressed:bg-transparent', open ? 'text-primary-text' : !adding && 'text-fg-subtle')}
        data-testid="toggle-library" onClick={() => adding && !open ? browseLayerTemplates() : layout.toggleLeft()}>
        {adding ? <><StackPlus size={ICON.sm} />{library}</> : <SidebarSimple size={ICON.md} />}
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
      <div role="toolbar" aria-label={t('anim.workspaces.actions')}
        className="flex min-w-0 flex-1 items-center gap-0.5 overflow-x-auto [scrollbar-width:none] max-xl:[&_kbd]:hidden max-xl:[&_button]:px-1.5"
        data-testid="workspace-actions">
        {current === 'light' && <><Action command="animAddScene" icon={Mountains} /><AddLight /><LookPart command="animToggleSkyFog" icon={CloudFog} parts={['sky', 'fog']} /><LookPart command="animToggleFocus" icon={Aperture} parts={['focus']} /></>}
        {coverOpen !== undefined && <><CoverTypeButton /><CoverElementsButton /><CoverReferenceButton /></>}
        {current === 'layout' && <LayoutTools />}
        {current !== 'light' && current !== 'layout' && ACTIONS[current].map((a) => <Action key={a.command} {...a} />)}
        {current === 'animate' && coverOpen === undefined && (
          <Button variant="ghost" size="sm" className="shrink-0 text-fg-muted" data-testid="ws-quality" onClick={() => trigger('animQualityCheck')}>
            <ListChecks size={ICON.sm} />
            {t('qaFlow.title')}
          </Button>
        )}
        {current === 'animate' && <EasePresets />}
      </div>
      <ClientEditNote />
      <Button variant="ghost" size="sm" className="text-fg-muted" title={`${t('anim.commands.searchCommands')}${search ? ` (${shortcutLabel(search)})` : ''}`} data-testid="search-commands" onClick={() => trigger('animSearchCommands')}>
        <MagnifyingGlass size={ICON.sm} />
        {t('anim.workspaces.search')}
      </Button>
      <Button variant="ghost" size="icon-sm" className="text-fg-subtle" aria-label={t('anim.commands.resetLayout')} title={t('anim.commands.resetLayout')} data-testid="reset-layout" onClick={() => trigger('animResetLayout')}>
        <ArrowCounterClockwise size={ICON.sm} />
      </Button>
    </div>
  );
}
