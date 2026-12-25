// 动作的小预览：一个长方体拼的小人（或四足动物）循环做这个动作（docs/animation-editor.md 6.22.1）。
// 镜头跟着角色走，走动时地上的格线往后退。playing 是 false 时停在动作的中段。
import { useEffect, useRef } from 'react';
import type { ClipContent } from '../../../shared/animation/clips';
import { figureAt, flatten, project, type FigureKind } from '../../../shared/animation/motion-figure';
import { easeEval } from './easeEval';

/** 做完停一下再从头来 */
const REST = 0.5;
const BODY: Record<string, [number, number, number]> = {
  head: [214, 178, 150], body: [104, 150, 168], tail: [104, 150, 168],
  rightArm: [204, 122, 92], rightLeg: [150, 96, 84], leftArm: [104, 150, 168], leftLeg: [84, 98, 142],
};

export function MotionPreview({ clip, kind, playing, size }: { clip: ClipContent; kind: FigureKind; playing: boolean; size: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.height = Math.round(size * ratio);
    const line = getComputedStyle(canvas).color;
    const scale = (canvas.width / 2.9) * (kind === 'human' ? 1 : 1.35);
    const draw = (t: number) => {
      const { faces, at } = figureAt(clip, kind, t, easeEval);
      const centre = [at[0], kind === 'human' ? Math.max(0.95, at[1] + 0.95) : Math.max(0.6, at[1] + 0.6), at[2]] as const;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.clearRect(0, 0, canvas.width, canvas.height);
      g.setTransform(scale, 0, 0, scale, canvas.width / 2, canvas.height / 2);
      const path = (pts: readonly (readonly [number, number])[]) => {
        g.beginPath();
        pts.forEach(([x, y], i) => (i === 0 ? g.moveTo(x, y) : g.lineTo(x, y)));
      };
      // 地上的格线，一格一条
      g.strokeStyle = line;
      g.globalAlpha = 0.3;
      g.lineWidth = 1 / scale;
      for (let i = -2; i <= 2; i++) {
        const [x, z] = [Math.round(at[0]) + i, Math.round(at[2]) + i];
        for (const [a, b] of [[[x, 0, at[2] - 2], [x, 0, at[2] + 2]], [[at[0] - 2, 0, z], [at[0] + 2, 0, z]]] as const) {
          const [p, q] = [project(a, centre), project(b, centre)];
          path([p, q]);
          g.stroke();
        }
      }
      g.globalAlpha = 1;
      g.lineJoin = 'round';
      for (const f of flatten(faces, centre)) {
        const [r, gr, b] = BODY[f.part] ?? BODY.body!;
        g.fillStyle = g.strokeStyle = `rgb(${Math.round(r * f.light)} ${Math.round(gr * f.light)} ${Math.round(b * f.light)})`;
        path(f.points);
        g.closePath();
        g.fill();
        g.stroke();
      }
    };
    if (!playing) {
      draw(clip.length * 0.45);
      return;
    }
    let frame = 0;
    const start = performance.now();
    const tick = (now: number) => {
      draw(Math.min(clip.length, ((now - start) / 1000) % (clip.length + REST)));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clip, kind, playing, size]);
  return <canvas ref={ref} aria-hidden="true" className="block text-fg-subtle" style={{ width: size, height: size }} data-testid="motion-preview" data-playing={playing} />;
}
