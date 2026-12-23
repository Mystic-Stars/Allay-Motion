// 拾取连线（pick whip，docs/animation-editor.md 6.18）：从按钮拖出一根线，松开在图层面板的一行或时间轴的一条轨道上，
// 就选中那一层（设父级、选链接来源）。拖动中高亮指着的那一行：能选是强调色，不能选（自己、子孙、会成环）是危险色，
// 松开在不能选的行或空白处什么都不改。只改界面状态，结果仍经原有的命令和 schema 校验。
import { Button } from '@allay/ui/components/button';
import { ICON } from '@allay/ui/lib/icons';
import { Spiral } from '@phosphor-icons/react';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { trackPointer } from './pointer';

interface Drag {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  target: { id: string; box: DOMRect; ok: boolean } | null;
}

/** 指针下的图层：图层面板的行、时间轴的轨道 */
export function layerAtPoint(x: number, y: number): { id: string; el: HTMLElement } | null {
  for (const node of document.elementsFromPoint(x, y)) {
    const el = node instanceof HTMLElement ? node.closest<HTMLElement>('[data-testid="anim-layer"][data-layer], [data-testid="anim-track"][data-layer]') : null;
    if (el?.dataset.layer) return { id: el.dataset.layer, el };
  }
  return null;
}

export function PickWhip({ label, testId, canPick, onPick, disabled, tabIndex }: { label: string; testId: string; canPick(id: string): boolean; onPick(id: string): void; disabled?: boolean; tabIndex?: number }) {
  const [drag, setDrag] = useState<Drag | null>(null);
  const cleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanup.current?.(), []);
  const start = (e: ReactPointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    const x1 = r.left + r.width / 2;
    const y1 = r.top + r.height / 2;
    const at = (ev: PointerEvent): Drag => {
      const hit = layerAtPoint(ev.clientX, ev.clientY);
      return { x1, y1, x2: ev.clientX, y2: ev.clientY, target: hit ? { id: hit.id, box: hit.el.getBoundingClientRect(), ok: canPick(hit.id) } : null };
    };
    setDrag({ x1, y1, x2: x1, y2: y1, target: null });
    cleanup.current?.();
    const cancel = () => {
      cleanup.current?.();
      setDrag(null);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      event.preventDefault();
      cancel();
    };
    const stop = trackPointer(e, {
      move: (ev) => setDrag(at(ev)),
      up: (ev) => {
        cancel();
        const hit = at(ev).target;
        if (ev.type === 'pointerup' && hit?.ok) onPick(hit.id);
      },
    }, { live: true });
    window.addEventListener('keydown', escape, true);
    window.addEventListener('blur', cancel);
    cleanup.current = () => {
      stop();
      window.removeEventListener('keydown', escape, true);
      window.removeEventListener('blur', cancel);
      cleanup.current = null;
    };
  };
  const color = drag?.target ? (drag.target.ok ? 'var(--primary)' : 'var(--danger)') : 'var(--primary)';
  return (
    <>
      <Button
        variant="ghost"
        size="icon-xs"
        className="shrink-0 cursor-crosshair text-fg-subtle hover:text-foreground"
        aria-label={label}
        title={label}
        disabled={disabled}
        tabIndex={tabIndex}
        data-testid={testId}
        onPointerDown={start}
        onClick={(e) => e.stopPropagation()}
      >
        <Spiral size={ICON.xs} />
      </Button>
      {drag &&
        createPortal(
          <svg className="pointer-events-none fixed inset-0 z-[100] h-full w-full" data-testid="anim-pick-whip-line" data-target={drag.target?.id} data-ok={drag.target?.ok}>
            {drag.target && <rect x={drag.target.box.left} y={drag.target.box.top} width={drag.target.box.width} height={drag.target.box.height} rx={4} fill="none" stroke={color} strokeWidth={1.5} />}
            <line x1={drag.x1} y1={drag.y1} x2={drag.x2} y2={drag.y2} stroke={color} strokeWidth={1.5} strokeDasharray="5 3" />
            <circle cx={drag.x2} cy={drag.y2} r={3.5} fill={color} />
          </svg>,
          document.body,
        )}
    </>
  );
}
