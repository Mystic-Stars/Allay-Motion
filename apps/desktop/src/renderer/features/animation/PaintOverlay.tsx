// 画皮肤、纹理时盖在预览上的一层（docs/model-editor.md 1）：在对象上按下就画，在空的地方按住拖是转动它。
// 指针的位置交给引擎换算成贴图的像素，两次移动之间补上中间的点，画快了也不断线。
import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { PaintHits } from '@allay/template-sdk';
import { boxAt } from '../../../shared/animation/box-model';
import { chooseHit, chooseTextureHit, type Pixel, type SkinTool } from '../../../shared/animation/skin-paint';
import { useTransportStore } from '../../stores/transportStore';
import { previewEngine } from '../preview/previewEngine';
import { trackPointer } from './pointer';
import { addToModel, beginStroke, endStroke, paintPixels, patchPaint, redoStroke, removeSelected, selectBox, undoStroke, usePaintSession, type PaintState } from './paintSession';
import { useFrameBox } from './StageOverlay';

/** 补点的间隔（屏幕像素）和一次最多补多少个 */
const STEP = 2;
const MAX_POINTS = 128;

/** 这一点画在第几张图的哪个像素上 */
function targetOf(s: PaintState, hits: PaintHits[number], tool: SkinTool): { index: number; pixel: Pixel } | null {
  if (s.skin) {
    const pixel = chooseHit(s.images[0]!.pixels, hits.map(([, x, y]) => [x, y] as const), s.outer, tool);
    return pixel && { index: 0, pixel };
  }
  const hit = chooseTextureHit(s.images, hits, tool);
  return hit && { index: s.images.indexOf(hit.image), pixel: hit.pixel };
}

/** 改形状的工具点在哪个长方体上：选中它，或贴着点到的那一面加一个 */
function shapeClick(s: PaintState, hits: PaintHits[number]): void {
  const image = s.images[0]!;
  const at = hits.find(([id]) => id === image.id);
  const box = at && boxAt(s.model?.shape?.boxes ?? [], [at[1], at[2]]);
  if (!box) return;
  if (s.tool === 'add') addToModel(box.index, box.face);
  else selectBox(box.index);
}

export function PaintOverlay() {
  const { t } = useTranslation();
  const hostRef = useRef<HTMLDivElement>(null);
  const box = useFrameBox(hostRef);
  const region = usePaintSession((s) => (s.session?.skin ? 'skinPaint' : s.session?.model ? 'modelEdit' : 'texturePaint'));

  // 编辑中 Ctrl+Z 撤销的是一笔，不是动画；文本框里照常
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.isComposing) return;
      const el = document.activeElement;
      if (el instanceof HTMLTextAreaElement || (el instanceof HTMLInputElement && el.type === 'text')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        // 删的是选中的长方体；画像素时什么都不删，免得把整个图层删掉
        e.preventDefault();
        e.stopPropagation();
        if (usePaintSession.getState().session?.tool === 'select') removeSelected();
        return;
      }
      if (!(e.ctrlKey || e.metaKey)) return;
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
    const session = usePaintSession.getState().session;
    if (e.button !== 0 || !session || session.saving) return;
    const rect = hostRef.current!.getBoundingClientRect();
    const t0 = useTransportStore.getState().time;
    const { layer, yaw, pitch } = session;
    const norm = (x: number, y: number): [number, number] => [(x - rect.left) / rect.width, (y - rect.top) / rect.height];
    let last = { x: e.clientX, y: e.clientY };
    const start = { x: e.clientX, y: e.clientY };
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
        const now = usePaintSession.getState().session;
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
        const { tool } = now;
        if (tool === 'select' || tool === 'add') {
          endStroke();
          mode = 'done';
          queued = [];
          shapeClick(now, found[0]!);
          break;
        }
        const once = tool === 'fill' || tool === 'pick';
        const strokes = new Map<number, Pixel[]>();
        for (const hits of once ? found.slice(0, 1) : found) {
          const at = targetOf(now, hits, tool);
          if (at) strokes.set(at.index, [...(strokes.get(at.index) ?? []), at.pixel]);
        }
        for (const [index, pixels] of strokes) paintPixels(index, pixels);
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
            const turned = yaw + (ev.clientX - start.x) * 0.6;
            // 玩家只左右转，方块和物品还能翻过来看上下
            const tilt = session.skin ? 0 : Math.min(90, Math.max(-90, pitch + (ev.clientY - start.y) * 0.6));
            patchPaint({ yaw: ((((turned + 180) % 360) + 360) % 360) - 180, pitch: tilt });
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
      aria-label={t(`anim.${region}.region`)}
      data-testid="skin-paint-overlay"
    />
  );
}
