// 画皮肤时盖在预览上的一层（docs/model-editor.md 1）：在玩家身上按下就画，在空的地方按住拖是转身。
// 指针的位置交给引擎换算成皮肤的像素，两次移动之间补上中间的点，画快了也不断线。
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { chooseHit, type Pixel } from '../../../shared/animation/skin-paint';
import { useTransportStore } from '../../stores/transportStore';
import { previewEngine } from '../preview/previewEngine';
import { trackPointer } from './pointer';
import { beginStroke, endStroke, paintPixels, patchSkinPaint, redoStroke, undoStroke, useSkinPaint } from './skinPaint';
import { useFrameBox } from './StageOverlay';

/** 补点的间隔（屏幕像素）和一次最多补多少个 */
const STEP = 2;
const MAX_POINTS = 128;

export function SkinPaintOverlay() {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const box = useFrameBox(hostRef);

  // 编辑中 Ctrl+Z 撤销的是一笔，不是动画；文本框里照常
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.isComposing) return;
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text')) return;
      const key = e.key.toLowerCase();
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      e.stopPropagation();
      if (key === 'y' || e.shiftKey) redoStroke();
      else undoStroke();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const onDown = (e: ReactPointerEvent) => {
    const session = useSkinPaint.getState().session;
    if (e.button !== 0 || !session || session.saving) return;
    const rect = hostRef.current!.getBoundingClientRect();
    const t0 = useTransportStore.getState().time;
    const { layer, yaw } = session;
    const norm = (x: number, y: number): [number, number] => [(x - rect.left) / rect.width, (y - rect.top) / rect.height];
    let last = { x: e.clientX, y: e.clientY };
    const startX = e.clientX;
    let mode: 'wait' | 'paint' | 'turn' | 'done' = 'wait';
    let queued: [number, number][] = [norm(last.x, last.y)];
    let running = false;
    let released = false;
    const drain = async () => {
      if (running) return;
      running = true;
      while (queued.length > 0) {
        const points = queued.splice(0, MAX_POINTS);
        const found = await previewEngine.pickPaint({ layer, t: t0, points }).catch(() => null);
        const now = useSkinPaint.getState().session;
        if (!found || now?.layer !== layer) {
          queued = [];
          break;
        }
        if (mode === 'wait') {
          mode = found[0]!.length > 0 ? 'paint' : 'turn';
          if (mode === 'paint') beginStroke();
          else {
            queued = [];
            break;
          }
        }
        const flat = found.map((hits) => chooseHit(now.pixels, hits, now.outer, now.tool)).filter((p): p is Pixel => p !== null);
        const once = now.tool === 'fill' || now.tool === 'pick';
        paintPixels(once ? flat.slice(0, 1) : flat);
        if (once) {
          // 填充、取色按一下算一次；取色之后换回画笔，这次按着不接着画
          endStroke();
          mode = 'done';
          queued = [];
          break;
        }
      }
      running = false;
      if (released && mode === 'paint') endStroke();
    };
    void drain();
    trackPointer(
      e,
      {
        move: (ev) => {
          if (mode === 'turn') {
            const turned = yaw + (ev.clientX - startX) * 0.6;
            patchSkinPaint({ yaw: ((((turned + 180) % 360) + 360) % 360) - 180 });
            return;
          }
          if (mode === 'done') return;
          const n = Math.min(MAX_POINTS, Math.max(1, Math.ceil(Math.hypot(ev.clientX - last.x, ev.clientY - last.y) / STEP)));
          for (let i = 1; i <= n; i++) queued.push(norm(last.x + ((ev.clientX - last.x) * i) / n, last.y + ((ev.clientY - last.y) * i) / n));
          last = { x: ev.clientX, y: ev.clientY };
          void drain();
        },
        up: () => {
          released = true;
          if (!running && mode === 'paint') endStroke();
        },
      },
      { live: true },
    );
  };

  if (!box) return <div ref={hostRef} className="hidden" />;
  return (
    <div
      ref={hostRef}
      className="absolute z-[15] cursor-crosshair touch-none ring-1 ring-primary/60"
      style={{ left: box.left, top: box.top, width: box.width, height: box.height }}
      onPointerDown={onDown}
      onContextMenu={(e) => e.preventDefault()}
      role="application"
      aria-label={t('anim.skinPaint.region')}
      data-testid="skin-paint-overlay"
    />
  );
}
