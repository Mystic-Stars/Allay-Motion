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
export function smoke(f: number) {
  return {
    enter:lerpKeys([[0,-26],[1,24],[2,40],[16,98],[22,207],[32,284],[47,533]],f),
    leave:lerpKeys([[230,-35],[236,27],[252,123],[268,203],[283,301],[295,536]],f),
  };
}
