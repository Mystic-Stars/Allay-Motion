import { cn } from '@allay/ui/lib/utils';
import type { KeyboardEvent, MouseEvent, PointerEvent } from 'react';

interface DiamondProps {
  x: number;
  selected?: boolean;
  current?: boolean;
  label: string;
  testId?: string;
  dim?: boolean;
  /** 底下是选中图层的深色条：用前景色，才看得清 */
  onBar?: boolean;
  data?: Record<string, string>;
  onPointerDown?: (e: PointerEvent<HTMLButtonElement>) => void;
  onKeyDown?: (e: KeyboardEvent<HTMLButtonElement>) => void;
  onClick?: (e: MouseEvent<HTMLButtonElement>) => void;
}

/** 选中的图层键用实心强调色，播放头所在的镜头键只加描边。 */
export function Diamond({ x, selected, current, onPointerDown, onKeyDown, onClick, label, testId, dim, onBar, data = {} }: DiamondProps) {
  return (
    <button
      type="button"
      tabIndex={onKeyDown ? 0 : -1}
      aria-label={label}
      aria-pressed={selected}
      aria-current={current ? 'time' : undefined}
      data-testid={testId}
      {...Object.fromEntries(Object.entries(data).map(([k, v]) => [`data-${k}`, v]))}
      className={cn('group absolute top-1/2 z-[1] grid -translate-x-1/2 -translate-y-1/2 place-items-center focus-visible:outline-2 focus-visible:outline-ring',
        current !== undefined ? 'size-4 cursor-ew-resize' : 'size-[13px]')}
      style={{ left: `${x * 100}%` }}
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onClick={onClick}
    >
      <span className={cn('pointer-events-none size-[9px] rotate-45 rounded-[1.5px]',
        selected ? 'bg-primary' : onBar ? 'bg-foreground' : dim ? 'bg-fg-subtle group-hover:bg-fg-muted' : 'bg-fg-muted group-hover:bg-foreground',
        current && 'outline-2 outline-foreground')} />
    </button>
  );
}
