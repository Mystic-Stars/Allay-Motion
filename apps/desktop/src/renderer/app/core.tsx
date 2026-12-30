import {
  DropdownMenuEmpty,
  DropdownMenuItem,
  DropdownMenuItemIcon,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
} from '@allay/ui/components/dropdown-menu';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { RecentProject } from '../../shared/project';
import { CORE_COMMANDS } from '../features/commands/commands';
import { PROJECT_COMMANDS } from '../features/commands/projectCommands';
import { OPEN_FILE_COMMANDS } from '../features/commands/openFileCommands';
import { CLOSE_COMMANDS } from '../features/project/closeCommands';
import { hotReloader } from '../features/preview/hotReload';
import { DEV_COMMANDS } from '../features/templates/devCommands';
import { EXPORT_TASK_COMMANDS } from '../features/export/exportTasks';
import { localAnimationCommand } from './localAnimation';
import { PresetsTab, TemplatesActions, TemplatesTab } from '../features/gallery/GalleryPanel';
import { OutputTab, PropsActions, PropsTab } from '../features/params/ParamsPanel';
import { openRecent } from '../features/project/actions';
import { installViaDialog } from '../features/templates/actions';
import { useUiStore } from '../stores/uiStore';
import { createEditorHost, loadSdkApi } from './editorHost';
import { SdkMetadataSchema } from '../../shared/local-services';
import { startWorkspaceMode } from './workspaceMode';
import { installHostCommands } from './mainCommands';
import { discoveredModules, OptionalModuleManager } from './optionalModules';
import { AboutPage, AppearancePage, AssetsPage, ExportPage, FoldersPage, GeneralPage } from '../features/settings/pages';
import { ShortcutsPage } from '../features/settings/ShortcutsPage';
import { UpdatesPage } from '../features/updates/UpdatesPage';
import { ConnectionsPage } from '../features/dev/ConnectionsPage';
import { ModelToolPage } from '../features/models/ModelToolPanel';
import { startModelTool } from '../features/models/modelTool';
import { DEV_MODE_COMMANDS, DevModeMenuItem, effectiveModuleSwitches, startDevMode } from '../features/dev/devMode';
import { DevSettingsPage, setAvailableModules } from '../features/dev/DevSettingsPage';
import { ANIMATION_COMMANDS, ANIMATION_MENU_ITEMS, startAnimationWorkspace } from '../features/animation/workspace';
import { COVER_COMMANDS, COVER_MENU_ITEMS } from '../features/cover/commands';
import { CoverTemplates } from '../features/cover/CoverTemplates';
import { CoverEdit } from '../features/cover/CoverEdit';
import {
  ArrowSquareIn,
  Checkerboard,
  Cube,
  Code,
  CircleHalf,
  ClockCounterClockwise,
  CloudArrowDown,
  Export,
  FolderSimple,
  GearSix,
  Info,
  Keyboard,
  PaintBrush,
  PlugsConnected,
  SquaresFour,
  Stack,
  Translate,
} from '@phosphor-icons/react';
import { RegistryMenuItem } from './MenuItem';
import { kindIcon } from '../features/project/kinds';
import { defineCommand, registerCommand, registerMenuItem, registerPanel, registerSettingsPage, type MenuItemComponentProps, type MenuItemDef, type SettingsPageDef } from './registry';

// 核心功能经注册表接入（和可选模块走同一组接口）：命令、左右面板的标签页、顶栏菜单。
// 主界面只从注册表读，不直接列出这些东西。

function RecentsMenu({ icon }: MenuItemComponentProps) {
  const { t } = useTranslation();
  const [recents, setRecents] = useState<RecentProject[]>([]);
  return (
    <DropdownMenuSub onOpenChange={(open) => open && void window.allay.project.recents().then(setRecents)}>
      <DropdownMenuSubTrigger data-testid="project-recents">
        <DropdownMenuItemIcon icon={icon} />
        {t('project.recents')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-72">
        {recents.length === 0 ? (
          <DropdownMenuEmpty className="pl-8" data-testid="project-no-recents">{t('project.noRecents')}</DropdownMenuEmpty>
        ) : (
          recents.map((r) => (
            <DropdownMenuItem key={r.id} onClick={() => void openRecent(r.id)} title={r.folder} className="h-auto py-1.5" data-kind={r.kind}>
              <DropdownMenuItemIcon icon={kindIcon(r.kind)} />
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{r.name}</span>
                <span className="truncate text-xs text-fg-subtle">{r.folder}</span>
              </span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function ImportTemplateItem({ icon }: MenuItemComponentProps) {
  const { t, i18n } = useTranslation();
  return (
    <DropdownMenuItem onClick={() => void installViaDialog(t, i18n.language)}>
      <DropdownMenuItemIcon icon={icon} />
      {t('gallery.import')}
    </DropdownMenuItem>
  );
}

/** 写模板用的几项收进一个子菜单，“文件”菜单里留给新建、打开、保存、导出 */
const TEMPLATE_ITEMS: MenuItemDef[] = [
  { id: 'template.import', menu: 'file', group: 0, order: 0, icon: ArrowSquareIn, component: ImportTemplateItem },
  // 模板开发模式（MD）：复制内置模板来改、打开用户模板的文件夹
  { id: 'template.copyBuiltin', menu: 'file', group: 0, order: 1, command: 'copyBuiltinTemplate', testId: 'menu-copy-builtin' },
  { id: 'template.openFolder', menu: 'file', group: 0, order: 2, command: 'openTemplateFolder', testId: 'menu-open-template-folder' },
  { id: 'template.convert', menu: 'file', group: 0, order: 3, command: 'animConvertToTemplate', testId: 'menu-anim-convert' },
];

function TemplatesMenu({ icon }: MenuItemComponentProps) {
  const { t } = useTranslation();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger data-testid="menu-templates">
        <DropdownMenuItemIcon icon={icon} />
        {t('menu.templates')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="w-64">
        {TEMPLATE_ITEMS.map((item) => (
          <RegistryMenuItem key={item.id} item={item} />
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function ThemeMenu({ icon }: MenuItemComponentProps) {
  const { t } = useTranslation();
  const theme = useUiStore((s) => s.settings.theme);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <DropdownMenuItemIcon icon={icon} />
        {t('menu.theme')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => useUiStore.getState().setTheme(v as 'dark' | 'light')}>
          <DropdownMenuRadioItem value="dark">{t('settings.themes.dark')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light">{t('settings.themes.light')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function LanguageMenu({ icon }: MenuItemComponentProps) {
  const { t } = useTranslation();
  const language = useUiStore((s) => s.settings.language);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <DropdownMenuItemIcon icon={icon} />
        {t('menu.language')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={language} onValueChange={(v) => useUiStore.getState().update({ language: v as typeof language })}>
          <DropdownMenuRadioItem value="system">{t('settings.languages.system')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="zh-CN">{t('settings.languages.zh-CN')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="en">{t('settings.languages.en')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

function BackgroundMenu({ icon }: MenuItemComponentProps) {
  const { t } = useTranslation();
  const background = useUiStore((s) => s.settings.editor.background);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <DropdownMenuItemIcon icon={icon} />
        {t('menu.background')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuRadioGroup value={background === 'sample' ? 'checker' : background} onValueChange={(v) => useUiStore.getState().setEditor({ background: v as 'checker' | 'solid' })}>
          <DropdownMenuRadioItem value="checker">{t('preview.backgrounds.checker')}</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="solid">{t('preview.backgrounds.solid')}</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

const MENU_ITEMS: MenuItemDef[] = [
  // 文件
  { id: 'file.newPage', menu: 'file', group: 0, order: 0, command: 'newPage', testId: 'menu-new-page' },
  { id: 'file.new', menu: 'file', group: 0, order: 0.5, command: 'newProject', testId: 'project-new' },
  { id: 'file.itemIntro', menu: 'file', group: 0, order: 0.75, command: 'itemIntro', testId: 'menu-item-intro' },
  { id: 'file.open', menu: 'file', group: 1, order: 1, command: 'openProject', titleKey: 'project.open', testId: 'project-open' },
  { id: 'file.recents', menu: 'file', group: 1, order: 2, icon: ClockCounterClockwise, component: RecentsMenu },
  { id: 'file.save', menu: 'file', group: 2, order: 0, command: 'saveProject', titleKey: 'project.save', testId: 'project-save' },
  { id: 'file.saveAs', menu: 'file', group: 2, order: 1, command: 'saveProjectAs', titleKey: 'project.saveAs', testId: 'project-save-as' },
  { id: 'file.history', menu: 'file', group: 2, order: 1.2, command: 'saveHistory', testId: 'project-save-history' },
  { id: 'file.drafts', menu: 'file', group: 2, order: 1.3, command: 'editorDrafts', testId: 'menu-editor-drafts' },
  { id: 'file.media', menu: 'file', group: 2, order: 1.4, command: 'projectMedia', testId: 'menu-project-media' },
  { id: 'file.archive', menu: 'file', group: 2, order: 1.5, command: 'projectArchive', testId: 'menu-project-archive' },
  { id: 'file.export', menu: 'file', group: 2, order: 2, command: 'export', testId: 'menu-export' },
  { id: 'file.templates', menu: 'file', group: 3, order: 0, icon: SquaresFour, component: TemplatesMenu },
  { id: 'file.style', menu: 'file', group: 3, order: 1, command: 'channelStyle', testId: 'menu-channel-style' },
  // 编辑
  { id: 'edit.undo', menu: 'edit', group: 0, order: 0, command: 'undo', titleKey: 'topbar.undo' },
  { id: 'edit.redo', menu: 'edit', group: 0, order: 1, command: 'redo', titleKey: 'topbar.redo' },
  { id: 'edit.reroll', menu: 'edit', group: 1, order: 0, command: 'reroll' },
  // 视图
  { id: 'view.theme', menu: 'view', group: 0, order: 0, icon: CircleHalf, component: ThemeMenu },
  { id: 'view.language', menu: 'view', group: 0, order: 1, icon: Translate, component: LanguageMenu },
  { id: 'view.background', menu: 'view', group: 1, order: 0, icon: Checkerboard, component: BackgroundMenu },
  { id: 'view.guides', menu: 'view', group: 1, order: 1, command: 'guides', titleKey: 'preview.guides' },
  { id: 'view.toggleLeft', menu: 'view', group: 1, order: 2, command: 'toggleLeft' },
  { id: 'view.palette', menu: 'view', group: 2, order: 0, command: 'palette', titleKey: 'menu.commandPalette' },
  // 开发模式的固定位置（6.15）：视图菜单最后一组
  { id: 'view.devMode', menu: 'view', group: 3, order: 0, component: DevModeMenuItem },
  // 帮助
  { id: 'help.settings', menu: 'help', group: 0, order: 0, command: 'settings', titleKey: 'topbar.settings' },
  { id: 'help.shortcuts', menu: 'help', group: 0, order: 1, command: 'settings', titleKey: 'settings.pages.shortcuts', input: { page: 'shortcuts' }, icon: Keyboard },
  { id: 'help.about', menu: 'help', group: 0, order: 2, command: 'settings', titleKey: 'settings.pages.about', input: { page: 'about' }, icon: Info },
  { id: 'help.onboarding', menu: 'help', group: 1, order: 0, command: 'onboarding', titleKey: 'settings.onboarding.button', testId: 'menu-onboarding' },
  { id: 'help.tour', menu: 'help', group: 1, order: 1, command: 'tour', titleKey: 'settings.tour.button', testId: 'menu-tour' },
];

/** 设置对话框的分类（6.11）：顺序即侧栏顺序。可选模块可以经 registerSettingsPage 加自己的一类 */
const SETTINGS_PAGES: SettingsPageDef[] = [
  { id: 'general', titleKey: 'settings.pages.general', icon: GearSix, order: 0, component: GeneralPage },
  { id: 'appearance', titleKey: 'settings.pages.appearance', icon: PaintBrush, order: 10, component: AppearancePage },
  { id: 'assets', titleKey: 'settings.pages.assets', icon: Stack, order: 20, component: AssetsPage },
  { id: 'folders', titleKey: 'settings.pages.folders', icon: FolderSimple, order: 30, component: FoldersPage },
  { id: 'export', titleKey: 'settings.pages.export', icon: Export, order: 40, component: ExportPage },
  { id: 'shortcuts', titleKey: 'settings.pages.shortcuts', icon: Keyboard, order: 50, component: ShortcutsPage },
  { id: 'updates', titleKey: 'settings.pages.updates', icon: CloudArrowDown, order: 55, component: UpdatesPage },
  { id: 'developer', titleKey: 'devMode.settings.title', icon: Code, order: 58, component: DevSettingsPage },
  { id: 'about', titleKey: 'settings.pages.about', icon: Info, order: 60, component: AboutPage },
];

let registered = false;

/** 可选模块（docs/code-editing-and-mcp-plan.md 3.2）：按设置里的开关表启停；没有模块时什么都不做 */
export const optionalModules = new OptionalModuleManager(discoveredModules(), createEditorHost);

/** 启动时调用一次（main.tsx） */
export function registerCore(): void {
  if (registered) return;
  registered = true;
  for (const c of [...CORE_COMMANDS, ...DEV_COMMANDS, ...PROJECT_COMMANDS, ...OPEN_FILE_COMMANDS, ...CLOSE_COMMANDS]) {
    if (c.id !== 'editorDrafts' || window.allay?.editorDrafts) registerCommand(c);
  }
  registerCommand(defineCommand({
    id: 'sdk.metadata', titleKey: 'command.items.sdkMetadata', effect: 'read', hideInPalette: true,
    output: SdkMetadataSchema,
    run: async () => {
      const { formatVersion, ctx, easings } = await loadSdkApi();
      return { formatVersion, members: ctx.map((member) => member.name), easings };
    },
  }));
  registerCommand(localAnimationCommand);
  for (const c of EXPORT_TASK_COMMANDS) registerCommand(c);
  for (const c of [...DEV_MODE_COMMANDS, ...ANIMATION_COMMANDS, ...COVER_COMMANDS]) registerCommand(c);
  // 预设、模板参数只服务模板：进入动画编辑器时淡出收起（app/workspaceMode.ts）。
  // 模板库在动画里也留着：点一个模板是用它新建工程（features/templates/pick.ts）
  registerPanel({ id: 'templates', titleKey: 'gallery.title', region: 'left', order: 0, component: TemplatesTab, actions: TemplatesActions, modes: ['template', 'animation'] });
  registerPanel({ id: 'covers', titleKey: 'cover.library.title', region: 'left', order: 0, component: CoverTemplates, modes: ['cover'] });
  registerPanel({ id: 'coverEdit', titleKey: 'cover.quick.title', region: 'left', order: 10, component: CoverEdit, modes: ['cover'] });
  registerPanel({ id: 'presets', titleKey: 'params.presets.title', region: 'left', order: 10, component: PresetsTab, modes: ['template'] });
  registerPanel({ id: 'props', titleKey: 'params.tabs.props', region: 'right', order: 0, component: PropsTab, actions: PropsActions, modes: ['template'] });
  registerPanel({ id: 'output', titleKey: 'params.tabs.output', region: 'right', order: 10, component: OutputTab });
  for (const m of [...MENU_ITEMS, ...ANIMATION_MENU_ITEMS, ...COVER_MENU_ITEMS]) {
    if (m.command !== 'editorDrafts' || window.allay?.editorDrafts) registerMenuItem(m);
  }
  for (const p of SETTINGS_PAGES) registerSettingsPage(p);
  // “AI 与外部连接”：不需要开发模式；这次构建没有带本地服务（或在网页里）就没有这一页
  void window.allay?.host.services().then((services) => {
    if (services.length > 0) registerSettingsPage({ id: 'connections', titleKey: 'connections.title', icon: PlugsConnected, order: 57, component: ConnectionsPage });
  }).catch(() => undefined);
  // 内嵌的建模组件（docs/model-editor.md 第 6 节）：这次构建没有带就没有这一页，也没有右键里的那一项
  void startModelTool().then((found) => found && registerSettingsPage({ id: 'modelTool', titleKey: 'anim.modelTool.title', icon: Cube, order: 25, component: ModelToolPage })).catch(() => undefined);
  // 模板开发模式的热重载（H9）与主进程到界面的命令通道（H11）
  hotReloader.start();
  installHostCommands();
  // 开发模式（6.15）与动画工作区
  startWorkspaceMode();
  startDevMode();
  startAnimationWorkspace();
  // 可选模块：随开发模式启用（开发模式关着时全关，关着的模块不加载代码块）；设置里可以单独关掉某一个
  setAvailableModules(optionalModules.available);
  if (optionalModules.available.length > 0) {
    const switches = () => {
      const st = useUiStore.getState().settings;
      return effectiveModuleSwitches(optionalModules.available, st.devMode, st.optionalModules);
    };
    void optionalModules.sync(switches());
    useUiStore.subscribe((s, prev) => {
      if (s.settings.optionalModules !== prev.settings.optionalModules || s.settings.devMode !== prev.settings.devMode) void optionalModules.sync(switches());
    });
  }
}
