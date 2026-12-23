import { DropdownMenuItem, DropdownMenuItemIcon, DropdownMenuShortcut } from '@allay/ui/components/dropdown-menu';
import { useStore } from 'zustand';
import { useTranslation } from 'react-i18next';
import { shortcutLabel, useShortcutFor } from '../features/commands/shortcutState';
import { useProjectStore } from '../stores/projectStore';
import { commandEnabled, trigger, useRegistry, type MenuItemDef } from './registry';

/** 一个菜单项：指向命令的（标题、快捷键、可用条件取自命令，执行经 dispatch），或者自带组件的 */
export function RegistryMenuItem({ item }: { item: MenuItemDef }) {
  const { t } = useTranslation();
  const command = useRegistry((s) => (item.command ? s.commands[item.command] : undefined));
  // 可用条件依赖撤销历史等状态：订阅一下，让菜单打开时是最新的
  useStore(useProjectStore.temporal, (s) => s.pastStates.length + s.futureStates.length);
  const shortcut = useShortcutFor(item.command ?? '');
  if (item.component) return <item.component icon={item.icon} />;
  if (!command) return null;
  return (
    <DropdownMenuItem onClick={() => trigger(command.id, item.input)} data-testid={item.testId} disabled={!commandEnabled(command)}>
      <DropdownMenuItemIcon icon={item.icon ?? command.icon} />
      <span className="min-w-0 flex-1 truncate">{t(item.titleKey ?? command.titleKey)}</span>
      {shortcut && item.input === undefined && <DropdownMenuShortcut>{shortcutLabel(shortcut)}</DropdownMenuShortcut>}
    </DropdownMenuItem>
  );
}
