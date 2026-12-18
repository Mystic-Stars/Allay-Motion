// C119 薄刃翻面的纯函数（docs/templates/edge-on-token.md）。
// 全部按参考片的帧号逐帧量（60 fps，281 帧；和第 0 帧做差，按像素的二阶矩求主轴角度和长短轴）：
// 第 2 帧冒出来、竖着；长大时顺时针转，第 12 帧正竖、第 40 帧前后偏右约 21°，第 44 帧冲到 1.15 倍、第 72 帧回到原大；
// 停留时角度在 19–21° 之间慢慢摆（第 60–84 帧一道白光从下端扫到上端）；第 216–236 帧胀到 1.07 倍，之后一边缩小一边转成侧面（宽比长缩得快），第 261 帧不见。
import type { Windows } from '../../_lib/src/timing';

/** 参考片三段的分界（帧号） */
const REF_IN_START = 1;
const REF_IN_END = 72;
const REF_OUT_START = 216;
const REF_OUT_END = 262;

/** 稳住时剑的主轴长占画高的比例（参考片 657 / 1080） */
export const LENGTH_RATIO = 657 / 1080;
/** 物体中心相对画面中心的偏移（设计单位，+y 向上；参考片质心在 (966, 580)） */
export const CENTER_OFFSET: readonly [number, number] = [6, -40];

type Keys = readonly (readonly [number, number])[];

/** 缩放（帧号，倍数；按主轴长 / 657） */
const SCALE_KEYS: Keys = [
  [1.5, 0], [2, 0.033], [4, 0.215], [6, 0.4], [8, 0.537], [10, 0.62], [12, 0.69], [14, 0.76], [16, 0.82], [18, 0.87],
  [20, 0.92], [22, 0.96], [24, 1], [26, 1.03], [28, 1.05], [30, 1.08], [32, 1.1], [34, 1.11], [36, 1.125], [38, 1.134],
  [40, 1.14], [44, 1.149], [46, 1.148], [48, 1.138], [50, 1.12], [52, 1.1], [54, 1.087], [56, 1.07], [58, 1.055], [60, 1.04],
  [62, 1.03], [64, 1.02], [66, 1.012], [68, 1.008], [72, 1], [216, 1], [220, 1.009], [224, 1.018], [228, 1.034], [232, 1.053],
  [236, 1.07], [240, 1.064], [244, 1.036], [246, 1.01], [248, 0.976], [250, 0.925], [252, 0.865], [254, 0.796], [256, 0.709],
  [258, 0.539], [260, 0.175], [261, 0],
];
/** 剑身偏离竖直的角度（帧号，度，顺时针为正） */
const TILT_KEYS: Keys = [
  [2, -30], [4, -23], [6, -17], [8, -10.6], [10, -4.4], [12, 0], [14, 5.6], [16, 7.6], [18, 10.2], [20, 12.5], [22, 14.6],
  [24, 16], [26, 17.5], [28, 18.6], [30, 19.5], [32, 20.1], [36, 20.7], [40, 21.2], [50, 21.6], [60, 20.9], [80, 20.2],
  [100, 19.8], [120, 19.2], [140, 18.7], [160, 18.8], [180, 19.1], [200, 19.3], [220, 19.4], [240, 20.3], [250, 22.9],
  [256, 25.5], [258, 26.1], [261, 26.5],
];
/** 退出时转成侧面：宽度倍数（帧号，倍数；按短轴 / 长轴相对停留时的 0.464） */
const TURN_KEYS: Keys = [
  [244, 1], [246, 0.955], [248, 0.94], [250, 0.9], [252, 0.84], [254, 0.71], [256, 0.5], [258, 0.31], [261, 0.25],
];

function lerpKeys(keys: Keys, x: number): number {
  if (x <= keys[0]![0]) return keys[0]![1];
  for (let i = 1; i < keys.length; i++) {
    const [x1, y1] = keys[i]!;
    if (x <= x1) {
      const [x0, y0] = keys[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return keys[keys.length - 1]![1];
}

/** 这一刻对应参考片的帧号（三段各自线性换算） */
export function refFrame(t: number, win: Windows): number {
  if (t <= win.in.end) return REF_IN_START + ((t - win.in.start) / (win.in.end - win.in.start)) * (REF_IN_END - REF_IN_START);
  if (t <= win.out.start) {
    const hl = win.out.start - win.in.end;
    return hl > 0 ? REF_IN_END + ((t - win.in.end) / hl) * (REF_OUT_START - REF_IN_END) : REF_IN_END;
  }
  return REF_OUT_START + ((t - win.out.start) / (win.out.end - win.out.start)) * (REF_OUT_END - REF_OUT_START);
}

/** 参考片的帧号换成这一次的时刻 */
export function fromRef(f: number, win: Windows): number {
  if (f <= REF_IN_END) return win.in.start + ((f - REF_IN_START) / (REF_IN_END - REF_IN_START)) * (win.in.end - win.in.start);
  if (f <= REF_OUT_START) return win.in.end + ((f - REF_IN_END) / (REF_OUT_START - REF_IN_END)) * (win.out.start - win.in.end);
  return win.out.start + ((f - REF_OUT_START) / (REF_OUT_END - REF_OUT_START)) * (win.out.end - win.out.start);
}

export interface Pose {
  /** 整体缩放（0 = 不见） */
  scale: number;
  /** 偏离竖直的角度（度，顺时针为正） */
  tilt: number;
  /** 侧向的宽度倍数（1 = 正面，越小越接近侧面） */
  width: number;
  /** 高光带沿长轴的位置（第 60–84 帧从下端扫到上端；其余时候没有） */
  sheen?: number | undefined;
}

/** t 时刻的姿态；overshoot 按参考片的 0.149 为 1 倍伸缩冲过头的部分 */
export function poseAt(t: number, win: Windows, overshoot: number): Pose {
  if (t <= win.in.start || t >= win.out.end) return { scale: 0, tilt: 0, width: 1 };
  const f = refFrame(t, win);
  const s = lerpKeys(SCALE_KEYS, f);
  return {
    scale: s > 1 ? 1 + (s - 1) * (overshoot / 0.149) : s,
    tilt: lerpKeys(TILT_KEYS, f),
    width: lerpKeys(TURN_KEYS, f),
    sheen: f >= 60 && f <= 84 ? -1.3 + (2.6 * (f - 60)) / 24 : undefined,
  };
}

/** 冒出来的时刻（音效挂在这里） */
export const popStart = (win: Windows): number => fromRef(1.5, win);
