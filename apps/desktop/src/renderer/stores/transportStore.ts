import { create } from 'zustand';

// transportStore（1.7）：当前时间、是否播放、是否循环、时长、剪辑点。不可撤销。

interface TransportState {
  /** 秒 */
  time: number;
  playing: boolean;
  loop: boolean;
  /** 模板装载后才知道；0 表示还没有 */
  duration: number;
  cutTime: number | null;
  /** 预览循环播放的范围（动画的工作区，第三轮）；null 是整段 */
  range: { from: number; to: number } | null;
  /** playOnce（点选模板后自动播）播完停在哪里；用户自己按的播放是 null（停在末帧） */
  restAt: number | null;
  setRange(range: { from: number; to: number } | null): void;
  setTime(time: number): void;
  setPlaying(playing: boolean): void;
  /** 从现在的位置播起；没开循环时播到头后停在 restAt，不停在末帧 */
  playOnce(restAt: number): void;
  setLoop(loop: boolean): void;
  setTimeline(duration: number, cutTime: number | null): void;
}

export const useTransportStore = create<TransportState>((set, get) => ({
  time: 0,
  playing: false,
  loop: true,
  duration: 0,
  cutTime: null,
  range: null,
  restAt: null,
  setRange: (range) => set({ range }),
  setTime: (time) => set({ time: Math.min(get().duration, Math.max(0, Number.isFinite(time) ? time : 0)) }),
  setPlaying: (playing) => set({ playing, restAt: null }),
  playOnce: (restAt) => set({ playing: true, restAt }),
  setLoop: (loop) => set({ loop }),
  setTimeline: (duration, cutTime) => set((s) => ({ duration, cutTime, time: Math.min(s.time, duration) })),
}));
