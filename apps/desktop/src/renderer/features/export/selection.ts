import { frameCount, frameTime } from '@allay/engine/frames';
import type { z } from 'zod';
import { ExportRangeSchema } from '../../../shared/export-queue';
export { ExportRangeSchema };

/** 范围始终指原工程的零起点帧号，两端都包含。单帧允许 first === last。 */
export type ExportRange = z.infer<typeof ExportRangeSchema>;

/** 工作区端点与播放头按最近帧落位；恰在终点时保留引擎另画的最后一帧。 */
export function nearestFrame(t: number, duration: number, fps: number): number {
  const last = frameCount(duration, fps) - 1;
  return t >= duration ? last : Math.min(last, Math.max(0, Math.round(t * fps)));
}

export function workAreaFrames(area: { from: number; to: number }, duration: number, fps: number): ExportRange {
  return { first: nearestFrame(area.from, duration, fps), last: nearestFrame(area.to, duration, fps) };
}

/** 镜头以秒标注且右端开区间，相邻镜头不重复首尾帧。整片的终点仍由最后一个镜头收下。 */
export function shotFrames(shots: readonly { name: string; from: number; to: number }[], duration: number, fps: number) {
  const count = frameCount(duration, fps);
  // 跟引擎用同一个时间函数比较，不让浮点容差把恰好晚于某帧的切点提前一帧。
  const boundary = (t: number) => {
    let low = 0;
    let high = count;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (frameTime(middle, fps, duration) < t) low = middle + 1;
      else high = middle;
    }
    return low;
  };
  return shots.flatMap(({ name, from, to }) => {
    const first = boundary(from);
    const last = to >= duration ? count - 1 : boundary(to) - 1;
    return first <= last && from < duration ? [{ name, range: { first, last } }] : [];
  });
}

/** 引擎始终按原帧号取样。仅文件里的剪辑点、音轨起点与进度从选区首帧重新计数。 */
export function selectFrames(duration: number, fps: number, cutTime: number | null, range?: ExportRange) {
  const count = frameCount(duration, fps);
  const { first, last } = range ?? { first: 0, last: count - 1 };
  if (last >= count || (range && !ExportRangeSchema.safeParse(range).success)) return null;
  const cut = cutTime === null ? null : Math.round(cutTime * fps);
  return {
    first, last, total: last - first + 1,
    from: first / fps, to: Math.min(duration, last / fps),
    cutFrame: cut === null || cut < first || cut > last ? null : cut - first,
  };
}
