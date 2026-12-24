import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { cn } from '@allay/ui/lib/utils';
import { CornersIn, CornersOut } from '@phosphor-icons/react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { toggleMaximize, useAreas, type AreaId } from '../features/animation/areas';
import { shortcutLabel, useShortcutFor } from '../features/commands/shortcutState';

// 动画编辑器的一个区域（docs/animation-editor.md 6.24）。临时最大化只改它自己的定位：铺满主区、压在别的区域上面。
// 不换父节点、不卸载，预览的画布、代码编辑器、滚动位置都留着；被盖住的区域不接收键盘焦点。

export function Area({ id, active = true, className, children }: { id: AreaId; /** 模板模式里只是个普通容器 */ active?: boolean; className?: string; children: ReactNode }) {
  const max = useAreas((s) => (active ? s.max : null));
  const rect = useAreas((s) => (s.max === id ? s.rect : null));
  const on = max === id;
  return (
    <div
      className={cn('min-h-0 min-w-0', className)}
      style={on && rect ? { position: 'fixed', zIndex: 30, ...rect } : undefined}
      data-area={id}
      data-maximized={on || undefined}
      inert={(max !== null && !on) || undefined}
      onPointerEnter={() => useAreas.setState({ hovered: id })}
    >
      {children}
    </div>
  );
}

/** 区域标题行里的“最大化 / 还原” */
export function MaximizeButton({ area, className }: { area: AreaId; className?: string }) {
  const { t } = useTranslation();
  const on = useAreas((s) => s.max === area);
  const key = useShortcutFor('animMaximizeArea');
  const label = t(on ? 'anim.areas.restore' : 'anim.areas.maximize');
  const Icon = on ? CornersIn : CornersOut;
  return (
    <Button variant="ghost" size="icon-sm" className={cn('text-fg-subtle', className)} aria-label={label} aria-pressed={on} title={key ? `${label} (${shortcutLabel(key)})` : label} data-testid={`area-max-${area}`} onClick={() => toggleMaximize(area)}>
      <Icon size={ICON.sm} />
    </Button>
  );
}
