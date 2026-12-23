import { useEffect, useRef } from 'react';
import { COVER_H, COVER_W, type HoverSheet } from './covers';

/**
 * 悬停预览：按 30 fps 把网格图里的帧画到一块小画布上（一个 rAF 循环）。渲染中的网格图（partial）只有前 ready 帧画好了，
 * 播到还没画好的地方就停在最后一张画好的上；画完换成位图时接着播，不从头开始
 */
export function HoverPlayer({ source, frames, ready, cols }: Pick<HoverSheet, 'frames' | 'ready' | 'cols'> & { source: ImageBitmap | OffscreenCanvas }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const t0 = useRef(performance.now());
  const readyRef = useRef(ready);
  readyRef.current = ready;
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas || frames === 0) return;
    const g = canvas.getContext('2d');
    if (!g) return;
    let raf = 0;
    let last = -1;
    const tick = (now: number) => {
      const i = Math.min(Math.floor(((now - t0.current) / 1000) * 30) % frames, Math.max(0, readyRef.current - 1));
      if (i !== last) {
        last = i;
        g.clearRect(0, 0, COVER_W, COVER_H);
        try {
          g.drawImage(source, (i % cols) * COVER_W, Math.floor(i / cols) * COVER_H, COVER_W, COVER_H, 0, 0, COVER_W, COVER_H);
        } catch {
          // 位图已经释放（换了一张卡片）：这一帧不画，组件马上就卸载
          return;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [source, frames, cols]);
  return <canvas ref={ref} width={COVER_W} height={COVER_H} className="preview-checker-sm size-full" aria-hidden="true" />;
}
