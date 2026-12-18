import type { SetupContext } from '@allay/template-sdk';
import { num } from './gui-kit';
import { refDurations, refFrameAt, timeAtRef, type RefSegments } from './ref-track';
import { transitionWindows } from './timing';

export function transitionClock(ctx: SetupContext, seg: RefSegments, cutFrame: number) {
  const { stage, params } = ctx;
  const d = refDurations(seg);
  const span = seg.outStart - seg.inEnd;
  const win = transitionWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration), span > 0 ? (cutFrame - seg.inEnd) / span : .5);
  // 输出按整数帧取剪辑点，两侧各一帧还要容纳半帧的快门采样。
  const cutIndex = Math.round(win.cutTime * stage.fps);
  return {
    duration: win.duration, cutTime: win.cutTime,
    sample(t: number) {
      const visible = t > win.in.start && t < win.out.end;
      const held = t >= win.in.end && t <= win.out.start;
      const full = visible && (held || Math.abs(t * stage.fps - cutIndex) <= 1.5);
      return { f: refFrameAt(t, win, seg), visible, full };
    },
    cue(f: number, key = 'sound', volume = 'volume') {
      const id = params[key];
      if (typeof id === 'string') ctx.audio.cue(id, timeAtRef(f, win, seg), { gain: num(params[volume], 0.3) });
    },
  };
}
