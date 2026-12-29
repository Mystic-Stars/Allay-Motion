import { AllayHead } from '@allay/mascot';
import { SupporterMark } from '@allay/ui/brand';
import { Button } from '@allay/ui/components/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuItemIcon,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@allay/ui/components/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@allay/ui/components/tooltip';
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import { ArrowUUpLeft, ArrowUUpRight, CaretDown, Export, FrameCorners, GearSix, Plus } from '@phosphor-icons/react';
import { Fragment } from 'react';
import { useStore } from 'zustand';
import { useTranslation } from 'react-i18next';
import { EXPORT_PRESETS } from '../../shared/export';
import { projectKind } from '../../shared/project';
import { KIND_ICONS } from '../features/project/kinds';
import { ExportFormatItems } from '../features/export/ExportFormatMenu';
import { shortcutLabel, useShortcutFor } from '../features/commands/shortcutState';
import { ResourceButton } from '../features/resources/ResourceButton';
import { badgeLabel, supporterBadges } from '../features/settings/supporterBadges';
import { useCoverActive } from '../features/cover/commands';
import { ShaderButton } from '../features/shaders/ShaderButton';
import { usePreviewStore } from '../stores/previewStore';
import { hasUnsavedWork } from '../features/project/unsaved';
import { redo, undo, useProjectStore } from '../stores/projectStore';
import { useSupporterStore } from '../stores/supporterStore';
import { startPageVisible, useUiStore } from '../stores/uiStore';
import { RegistryMenuItem } from './MenuItem';
import { trigger, useMenuGroups, type MenuId } from './registry';

// 顶栏（6.4）：一条 44 px，直接坐在底色上（不是面板）。
// 左：悦灵头像和字标；菜单“文件 / 编辑 / 视图 / 帮助”（条目来自界面注册表，见 registry.ts、core.tsx）。
// 菜单后面的“+”打开“新建”页（6.17）；那一页开着时只留菜单、素材和设置，不显示盖在下面的工程的名字和操作。
// 正中：工程种类的图标、工程名和“已修改”。右：素材状态（点开是资源栈弹层）、撤销、重做、设置、“导出”分体按钮
// （主体打开导出对话框，右侧小段列出导出格式，选中后带着这个格式打开对话框）。
// 空白处是窗口拖动区；所有可交互元素标 no-drag。最右留出系统窗口按钮的位置。

const MENUS: { id: MenuId; titleKey: string; testId?: string }[] = [
  { id: 'file', titleKey: 'menu.file', testId: 'project-menu' },
  { id: 'edit', titleKey: 'menu.edit' },
  { id: 'view', titleKey: 'menu.view' },
  { id: 'help', titleKey: 'menu.help' },
];

/** 顶栏的一个菜单：条目全部来自注册表（核心功能和可选模块一样经 registerMenuItem 挂上来） */
function RegistryMenu({ id, titleKey, testId }: { id: MenuId; titleKey: string; testId?: string }) {
  const { t } = useTranslation();
  const groups = useMenuGroups(id);
  if (groups.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" className="app-no-drag h-7 px-2.5" data-testid={testId} />}>{t(titleKey)}</DropdownMenuTrigger>
      <DropdownMenuContent className="w-60">
        {groups.map((group, i) => (
          <Fragment key={group[0]!.id}>
            {i > 0 && <DropdownMenuSeparator />}
            {group.map((item) => (
              <RegistryMenuItem key={item.id} item={item} />
            ))}
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** 带工具提示的图标按钮；提示里的快捷键取自命令生效的快捷键（6.11） */
function IconButton({ label, command, ...props }: { label: string; command: string } & Parameters<typeof Button>[0]) {
  const shortcut = useShortcutFor(command);
  return (
    <Tooltip>
      <TooltipTrigger render={<Button variant="ghost" size="icon" className="app-no-drag" aria-label={label} {...props} />} />
      <TooltipContent side="bottom">
        {label} {shortcut && <span className="num text-fg-subtle">{shortcutLabel(shortcut)}</span>}
      </TooltipContent>
    </Tooltip>
  );
}

/** “导出”分体按钮：全窗口唯一的实心强调色按钮 */
function ExportButton() {
  const { t } = useTranslation();
  const ready = usePreviewStore((s) => s.status.kind === 'ready');
  const open = useUiStore.getState().openExport;
  // 封面（docs/cover-maker.md 2）：主按钮直接打开“导出封面”
  const cover = useCoverActive();
  const openCover = () => useUiStore.getState().openDialog('coverExport');
  return (
    <div className="app-no-drag ml-2 flex h-[30px] overflow-hidden rounded-lg" data-agent-target="export">
      <Button className="h-full gap-[7px] rounded-none pr-3.5 pl-3" data-testid="topbar-export" disabled={!ready} onClick={() => (cover ? openCover() : open())}>
        <Export size={ICON.sm} weight="bold" />
        {t('topbar.export')}
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger
          render={<Button className="h-full w-7 rounded-none bg-primary-press px-0 hover:bg-primary-hover" aria-label={t('topbar.exportFormat')} disabled={!ready} data-testid="topbar-export-format" />}
        >
          <CaretDown size={ICON.xs - 1} weight="bold" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-72">
          {/* GroupLabel 必须在 Group 里（Base UI 错误 #31） */}
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t('topbar.exportAs')}</DropdownMenuLabel>
            <ExportFormatItems presets={EXPORT_PRESETS} onPick={(p) => open(p)} />
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuItem data-testid="topbar-export-cover" onClick={openCover}>
            <DropdownMenuItemIcon icon={FrameCorners} />
            {t('cover.commands.export')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function TopBar() {
  const { t } = useTranslation();
  const name = useProjectStore((s) => s.name);
  const dirty = useProjectStore(hasUnsavedWork);
  const kind = useProjectStore((s) => projectKind({ animation: s.template?.animation?.doc }));
  const KindIcon = KIND_ICONS[kind];
  const start = useUiStore(startPageVisible);
  const grants = useSupporterStore((s) => s.grants);
  const badge = useUiStore((s) => s.settings.supporterBadge);
  const style = useUiStore((s) => s.settings.supporterBadgeStyle);
  const { selected } = supporterBadges(grants, style);
  const icon = useUiStore((s) => s.settings.supporterIcon);
  const canUndo = useStore(useProjectStore.temporal, (s) => s.pastStates.length > 0);
  const canRedo = useStore(useProjectStore.temporal, (s) => s.futureStates.length > 0);
  return (
    <header data-testid="topbar" className="app-drag relative grid h-topbar shrink-0 grid-cols-[minmax(max-content,1fr)_minmax(0,auto)_minmax(max-content,1fr)] items-center bg-background">
      {/*
       * 左右两组平分剩余宽度，工程名因此落在窗口正中；窗口变窄时两组不小于自己的内容，工程名让到空出来的地方并截断，不会叠在按钮上。
       * 系统窗口按钮（title bar overlay）占用的宽度算在组里：Windows 在右边；macOS 的红绿灯在左边（titlebar-area-x），
       * Windows 上 titlebar-area-x 是 0，左边距就是原来的 8px
       */}
      <div className="flex h-full items-center gap-1" style={{ paddingLeft: 'calc(env(titlebar-area-x, 0px) + 8px)' }}>
        <div className="relative flex items-center gap-2 pr-3">
          {grants.length > 0 && icon !== 'default' ? (
            <button type="button" className="app-no-drag" onClick={() => useUiStore.getState().openDialog('settings', 'about')} aria-label={t('settings.pages.about')}>
              <SupporterMark icon={icon} />
            </button>
          ) : <AllayHead size={22} className="app-no-drag" onClick={() => useUiStore.getState().openDialog('settings', 'about')} label={t('settings.pages.about')} />}
          <span className="text-[13px] font-semibold whitespace-nowrap">{t('brand.wordmark')}</span>
          {badge && selected !== undefined && (
            <Button
              variant="ghost"
              size="xs"
              className="app-no-drag h-5 bg-primary-soft px-1.5 text-2xs font-semibold text-primary-text"
              title={t('support.customize')}
              onClick={() => useUiStore.getState().openDialog('settings', 'appearance')}
              data-testid="support-badge"
            >
              <span className={typeof selected === 'number' ? 'num' : undefined}>{badgeLabel(t, selected)}</span>
            </Button>
          )}
        </div>
        <nav className="relative flex items-center" aria-label={t('menu.bar')}>
          {MENUS.map((m) => (
            <RegistryMenu key={m.id} id={m.id} titleKey={m.titleKey} testId={m.testId} />
          ))}
        </nav>
        {!start && (
          <IconButton label={t('project.newPage')} command="newPage" onClick={() => trigger('newPage')} data-testid="topbar-new">
            <Plus size={ICON.md} />
          </IconButton>
        )}
        <div data-testid="drag-region" className="h-full min-w-4 flex-1" />
      </div>

      {/* 正中：工程名与“已修改”（不接收指针，不挡拖动区） */}
      <div className="pointer-events-none flex h-full min-w-0 items-center justify-center gap-2 px-2" data-agent-target="project">
        {!start && (
          <>
            <KindIcon size={ICON.sm} className="shrink-0 text-fg-subtle" role="img" aria-label={t(`project.kinds.${kind}`)} data-testid="project-kind" data-kind={kind} />
            <span className="max-w-[30vw] min-w-0 truncate font-medium" data-testid="project-name">
              {name ?? t('project.untitled')}
            </span>
          </>
        )}
        {dirty && !start && (
          <span className="shrink-0 whitespace-nowrap text-fg-subtle" data-testid="project-dirty" title={t('project.unsavedMark')}>
            {t('project.modified')}
          </span>
        )}
      </div>

      <div
        className="flex h-full items-center justify-end gap-1"
        style={{ paddingRight: 'calc(100vw - env(titlebar-area-x, 0px) - env(titlebar-area-width, 100vw) + 6px)' }}
      >
        <ResourceButton />
        {!start && (
          <>
            <ShaderButton />
            <IconButton label={t('topbar.undo')} command="undo" disabled={!canUndo} onClick={undo} data-testid="topbar-undo">
              <ArrowUUpLeft size={ICON.md} />
            </IconButton>
            <IconButton label={t('topbar.redo')} command="redo" disabled={!canRedo} onClick={redo} data-testid="topbar-redo">
              <ArrowUUpRight size={ICON.md} />
            </IconButton>
          </>
        )}
        <IconButton label={t('topbar.settings')} command="settings" onClick={() => useUiStore.getState().openDialog('settings', 'general')} data-testid="topbar-settings">
          <GearSix size={ICON.md} weight={ICON_WEIGHT.normal} />
        </IconButton>
        {!start && <ExportButton />}
      </div>
    </header>
  );
}
