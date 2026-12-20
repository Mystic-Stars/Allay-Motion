import { lerpKeys } from '../../_lib/src/ref-track';

// 60 fps 共 303 帧。首末的 F0、F302 留给透明余量，三段在 F120、F230 交界。
export const SEG = { inStart: 1, inEnd: 120, outStart: 230, outEnd: 301 };
export const CUES = [7, 42, 61, 257, 284] as const;
// 从各栏头盔的顶边回推。第二、四列的延迟不同。
const delays = [0, 11, 16, 24, 30, 36];
const drop = [
  [50,194],[52,158],[56,100],[60,66],[64,46],[68,30],[72,20],
  [76,14],[80,8],[84,4],[88,2],[92,0],
] as const;
export function formation(count: number, leader: number) {
  const active = Math.max(2,Math.min(6,Math.round(count)));
  const chief = Math.min(active,Math.max(1,Math.round(leader)))-1;
  const pitch = Math.min(114,570/active);
  return Array.from({length:active},(_,i)=>({
    index:i, leader:i===chief, x:320+(i-(active-1)*.5)*pitch,
    width:pitch-10, z:i===chief?32:0, delay:delays[i]!,
  }));
}
export function arrival(f: number, delay: number) {
  // 分段换算可能把 F61 算成 60.99999999999999。只消除整帧附近的舍入误差，保留快门子帧。
  const nearest = Math.round(f);
  const age = (Math.abs(f - nearest) < 1e-9 ? nearest : f) - delay;
  const dy = lerpKeys(drop,age);
  return {
    dy, show:age>=50,
    name:lerpKeys([[50,0],[58,.2],[72,.8],[91,1]],age),
    icon:lerpKeys([[49,1],[57,.4],[63,0]],age),
    role:lerpKeys([[75,0],[82,.45],[95,1]],age),
  };
}
// 三团烟沿同一条轨迹进出，但退出慢得多。F252 的底部边界对应入场 F12。
const returnPhase = [
  [230, -1], [232, 0], [235, 1], [236, 2.45], [238, 3.75], [240, 4.5],
  [244, 7], [248, 9.5], [252, 12], [254, 13.55], [256, 15], [258, 16.3],
  [262, 19], [265, 21], [269, 23.6], [274, 26.6], [278, 29], [282, 30.7],
  [286, 32.5], [290, 34], [295, 35.7], [302, 38],
] as const;

const radius = [
  [-1, -35], [0, -26], [1, 52], [2, 67], [3, 86], [5, 107], [7, 116],
  [9, 121], [12, 123], [16, 149], [20, 161], [24, 170], [29, 181],
  [34, 188], [38, 193], [50, 533],
] as const;

export function smoke(f: number) {
  return { enter: lerpKeys(radius, f), leave: lerpKeys(radius, lerpKeys(returnPhase, f)) };
}

export function plumes(f: number) {
  const closing = f >= 230;
  const phase = closing ? lerpKeys(returnPhase, f) : f;
  // 单独量三处前沿，不让左、右两个缺口跟着底部同一时刻出现。
  const bottom = lerpKeys([[-1, 0], [0, 18], [1, 27], [2, 51], [3, 73], [5, 103],
    [7, 120], [9, 141], [12, 164], [16, 192], [20, 224], [24, 244], [29, 267], [35, 285], [38, 297]], phase);
  const left = lerpKeys([[11, 0], [12, 10], [13, 16], [14, 31], [15, 69], [16, 85],
    [18, 113], [20, 137], [24, 174], [26, 194], [32, 230], [38, 258]], phase);
  const right = lerpKeys([[13, 0], [14, 16], [16, 31], [18, 47], [20, 58], [24, 82],
    [29, 105], [32, 127], [38, 151]], phase);
  // 顶部的棋盘从烟隙中渐隐，末段反向渐显。它比左右两团烟更迟结束。
  const fill = lerpKeys([[24, 0], [28, .07], [32, .21], [36, .31], [39, .42], [42, .59],
    [46, .82], [50, 1], [248, 1], [270, .98], [275, .93], [280, .84], [286, .74],
    [291, .64], [295, .53], [296, .4], [298, .24], [300, .105], [302, 0]], f);
  return { bottom, left, right, fill, closing };
}

// 以真实青蓝盔缘为锚点。肩甲和头盔厚度计入，从各栏独立偏航带来的顶边差中扣除。
export function helmetY(index: number) {
  return [108, 108, 107, 105, 108, 108][index] ?? 108;
}
