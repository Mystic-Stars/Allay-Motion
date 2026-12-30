// 动作的小预览：一个长方体拼的小人（或四足动物）循环做这个动作（docs/animation-editor.md 6.22.1）。
// 镜头跟着角色走，走动时地上的格线往后退。playing 是 false 时停在动作的中段。
import { useEffect, useRef } from 'react';
import type { ClipContent } from '../../../shared/animation/clips';
import { sampleTrack } from '../../../shared/animation/edit';
import { isFace, type FaceProp } from '../../../shared/animation/roles';
import { figureAt, flatten, project, type FigureKind } from '../../../shared/animation/motion-figure';
import { easeEval } from './easeEval';

/** 做完停一下再从头来 */
const REST = 0.5;
const BODY: Record<string, [number, number, number]> = {
  head: [214, 178, 150], body: [104, 150, 168], tail: [104, 150, 168],
  rightArm: [204, 122, 92], rightLeg: [150, 96, 84], leftArm: [104, 150, 168], leftLeg: [84, 98, 142],
};

/** 纯表情动作没有身体姿态。库里用正面特写辨认，实际画面由角色自己的皮肤和五官位置决定。 */
function drawMotionFace(g: CanvasRenderingContext2D, clip: ClipContent, time: number) {
  const v = (p: FaceProp) => {
    const keys = clip.tracks[p];
    return keys ? Math.max(-1, Math.min(1, sampleTrack({ keys }, 0, time, easeEval))) : 0;
  };
  const unit = g.canvas.width / 10;
  g.setTransform(unit, 0, 0, unit, unit, unit);
  g.clearRect(-1, -1, 10, 10);
  const box = (color: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = color;
    g.fillRect(x, y, w, h);
  };
  const dark = 'rgb(70,51,50)';
  box(`rgb(${BODY.head!.join(',')})`, 0, 0, 8, 8);
  box(dark, 0, 0, 8, 1.6);
  box(dark, 0, 1.5, 0.6, 1);
  box(dark, 7.4, 1.5, 0.6, 1.4);
  for (const [side, x] of [['Right', 1], ['Left', 5]] as const) {
    const lid = Math.max(0, v(`lid${side}`));
    const brow = 2.7 - 0.48 * v(`brow${side}`);
    const tilt = (side === 'Right' ? 1 : -1) * v('browTilt') * 0.3;
    box(dark, x, brow - tilt, 1, 0.35);
    box(dark, x + 1, brow + tilt, 1, 0.35);
    box('rgb(244,240,235)', x, 3.8 + lid, 2, 1 - lid);
    const iris = Math.max(0, Math.min(1, (side === 'Right' ? 1 : 0) + v('eyeX')));
    const y = Math.max(lid, -v('eyeY') * 0.4);
    box('rgb(42,76,100)', x + iris, 3.8 + y, 1, Math.max(0, Math.min(1, 1 - v('eyeY') * 0.4) - y));
    if (lid > 0) box(dark, x, 3.8 + lid - 0.15, 2, 0.15);
  }
  const w = 2.4 + v('mouthWide') * 1.2;
  for (let i = -2; i <= 2; i++) {
    const top = 6.05 - Math.abs(i) * v('smile') * 0.25;
    box('rgb(89,39,41)', 4 + (i - 0.5) * w / 5, top, w / 5 + 0.02, 0.24 + Math.max(0, v('mouthOpen')) * (1.4 - Math.abs(i) * 0.23));
  }
}

export function MotionPreview({ clip, kind, playing, size, at, onTick }: { clip: ClipContent; kind: FigureKind; playing: boolean; size: number; at?: number; onTick?(time: number): void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = canvas.height = Math.round(size * ratio);
    const line = getComputedStyle(canvas).color;
    const scale = (canvas.width / 2.9) * (kind === 'human' ? 1 : 1.35);
    const tracks = Object.keys(clip.tracks);
    const closeUp = kind === 'human' && tracks.length > 0 && tracks.every(isFace);
    const draw = (t: number) => {
      if (closeUp) return drawMotionFace(g, clip, t);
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
      draw(at ?? clip.length * 0.45);
      return;
    }
    let frame = 0;
    const start = performance.now() - (at ?? 0) * 1000;
    const tick = (now: number) => {
      const time = Math.min(clip.length, Math.max(0, (now - start) / 1000) % (clip.length + REST));
      draw(time);
      onTick?.(time);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [clip, kind, playing, size, at, onTick]);
  return <canvas ref={ref} aria-hidden="true" className="block text-fg-subtle" style={{ width: size, height: size }} data-testid="motion-preview" data-playing={playing} />;
}
