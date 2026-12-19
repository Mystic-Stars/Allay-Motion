import { lerpKeys, type Keys } from '../../_lib/src/ref-track';
import type { Shard } from './fracture';
import { END } from './layout';

// 每格 6 像素，速度由第 84 帧反求。落片失速慢于翻面，翻转的最快一批在中心。
export const FLIGHT = {
  start: 75.65, measured: 84, gravity: 0.18, drag: 0.004,
  spin: 0.155, tilt: 0.6, coast: 0.014, ambient: 0.26, highlight: 0.14,
};

// 轮廓上可单独追踪的棱片。按可见部分的中心确定枢轴，记录翻转后位置。
const PATHS: Record<string, { x: Keys; y: Keys; last: number }> = {
  leftWing: {
    x: [[76, 270], [84, 247], [96, 207], [112, 157], [120, 79], [128, 35], [132, 14]],
    y: [[76, 159], [84, 158], [96, 170], [112, 233], [120, 272], [128, 339], [133, 377]],
    last: 133,
  },
  leftGill: {
    x: [[76, 269], [84, 251], [96, 223], [112, 174], [128, 110], [136, 75], [139, 58]],
    y: [[76, 124], [84, 112], [96, 124], [112, 171], [128, 261], [136, 335], [140, 370]],
    last: 140,
  },
  rightWing: {
    x: [[76, 369], [84, 392], [96, 437], [112, 486], [120, 508], [126, 529]],
    y: [[76, 157], [84, 165], [96, 186], [112, 260], [120, 322], [126, 369]],
    last: 127,
  },
  rightGill: {
    x: [[76, 363], [84, 379], [96, 407], [112, 438], [128, 467], [136, 492], [140, 505], [142, 511]],
    y: [[76, 118], [84, 106], [96, 116], [112, 154], [128, 247], [136, 321], [140, 357], [142, 376]],
    last: 142,
  },
  crest: {
    x: [[76, 320], [84, 324], [92, 327], [96, 330], [104, 325], [112, 323], [120, 317], [128, 308], [133, 304], [140, 311], [145, 314]],
    y: [[76, 121], [80, 113], [84, 105], [88, 99], [92, 89], [96, 87], [100, 89], [104, 92], [108, 101], [112, 111], [116, 128], [120, 145], [124, 169], [128, 198], [132, 230], [136, 265], [140, 304], [144, 347], [146, 370]],
    last: 146,
  },
  leftTip: {
    x: [[76, 269], [80, 237], [84, 207], [88, 174], [92, 141], [96, 110], [100, 85], [104, 60], [108, 40], [112, 19], [116, -5]],
    y: [[76, 172], [80, 185], [84, 190], [88, 198], [92, 210], [96, 225], [100, 240], [104, 258], [108, 279], [112, 301], [116, 332]],
    last: 117,
  },
  rightTip: {
    x: [[76, 366], [80, 389], [84, 408], [88, 429], [92, 454], [96, 476], [100, 494], [104, 510]],
    y: [[76, 214], [80, 226], [84, 245], [88, 269], [92, 298], [96, 315], [100, 336], [104, 365]],
    last: 105,
  },
  rightEdge: {
    x: [[76, 369], [84, 410], [96, 472], [104, 508], [112, 539], [119, 562]],
    y: [[76, 185], [84, 192], [96, 236], [104, 275], [112, 321], [119, 368]],
    last: 120,
  },
  base: {
    x: [[76, 321], [84, 322], [88, 323], [92, 321], [97, 320]],
    y: [[76, 241], [80, 259], [84, 283], [88, 307], [92, 336], [97, 374]],
    last: 98,
  },
};

export function flightAt(s: Shard, index: number, frame: number, seed: number, spread: number) {
  const path = s.path ? PATHS[s.path] : undefined;
  const t = Math.max(0, frame - FLIGHT.start);
  const interval = FLIGHT.measured - FLIGHT.start;
  const travel = t * (1 + FLIGHT.drag * interval) / (1 + FLIGHT.drag * t);
  const [x, y] = s.center;
  const ox = 320 + x * 6;
  const oy = 180 + y * 6;
  const drift = path ? lerpKeys(path.x, frame) - ox : (s.aim[0] - ox) * travel / interval;
  const fall = path ? lerpKeys(path.y, frame) - oy : (s.aim[1] - oy) * t / interval + FLIGHT.gravity * t * (t - interval) / 2;
  const phase = index * 2.399963 + (seed - 27) * 0.137;
  const speed = index < 13 ? 1.07 : 0.69 + 0.34 * Math.sin(phase);
  const offset = Math.sin((seed - 27) * 0.3) * 0.26;
  const twist = FLIGHT.spin * speed * t / (1 + FLIGHT.coast * t);
  return {
    x: ox + spread * (drift + offset * Math.cos(phase) * t),
    y: oy + fall + (spread - 1) * (fall - FLIGHT.gravity * t * t / 2) + offset * Math.sin(phase) * t,
    spin: twist,
    axis: phase,
    visible: frame < (path?.last ?? END) - 0.5,
  };
}
