// 照参考片逐帧量出的轨迹（ccleaf-234 的卡，docs/ccleaf-234-plan.md）：参考片的帧号和这一次的时刻互换，按帧号的关键帧折线插值。
// 参考片分三段（进入、停留、退出），三段各自线性换算，停留拉长时只伸缩停留段。纯函数。
import type { Windows } from './timing';

/** 参考片三段的分界（帧号）：进入从 inStart 到 inEnd，停留到 outStart，退出到 outEnd */
export interface RefSegments {
  inStart: number;
  inEnd: number;
  outStart: number;
  outEnd: number;
}

/** 按帧号递增的关键帧 [帧号, 值] */
export type Keys = readonly (readonly [number, number])[];

/** 折线插值；两端之外取端点值 */
export function lerpKeys(keys: Keys, x: number): number {
  if (keys.length === 0) return 0;
  if (x <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i]!;
    if (x <= x1) {
      const [x0, y0] = keys[i - 1]!;
      return x1 === x0 ? y1 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return keys[keys.length - 1]![1];
}

/** 这一刻对应参考片的帧号 */
export function refFrameAt(t: number, win: Windows, seg: RefSegments): number {
  if (t <= win.in.end) return seg.inStart + ((t - win.in.start) / (win.in.end - win.in.start)) * (seg.inEnd - seg.inStart);
  if (t <= win.out.start) {
    const hl = win.out.start - win.in.end;
    return hl > 0 ? seg.inEnd + ((t - win.in.end) / hl) * (seg.outStart - seg.inEnd) : seg.inEnd;
  }
  return seg.outStart + ((t - win.out.start) / (win.out.end - win.out.start)) * (seg.outEnd - seg.outStart);
}

/** 参考片的帧号换成这一次的时刻（refFrameAt 的反函数） */
export function timeAtRef(f: number, win: Windows, seg: RefSegments): number {
  if (f <= seg.inEnd) return win.in.start + ((f - seg.inStart) / (seg.inEnd - seg.inStart)) * (win.in.end - win.in.start);
  if (f <= seg.outStart) return win.in.end + ((f - seg.inEnd) / (seg.outStart - seg.inEnd)) * (win.out.start - win.in.end);
  return win.out.start + ((f - seg.outStart) / (seg.outEnd - seg.outStart)) * (win.out.end - win.out.start);
}

/** 默认时长（秒）：三段按参考片的帧数，首末各留一帧（overlayWindows 的余量） */
export function refDurations(seg: RefSegments, fps = 60): { inDuration: number; hold: number; outDuration: number } {
  return { inDuration: (seg.inEnd - seg.inStart + 1) / fps, hold: (seg.outStart - seg.inEnd) / fps, outDuration: (seg.outEnd - seg.outStart + 1) / fps };
}
