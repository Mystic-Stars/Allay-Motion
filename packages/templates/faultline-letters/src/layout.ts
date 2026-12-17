import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 169，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 0, inEnd: 27, outStart: 315, outEnd: 346 };

export function exitScale(f:number) {return lerpKeys([[315, 1], [321, 0.97], [327, 0.91], [333, 0.81], [336, 0.71], [339, 0.57], [342, 0.31], [345, 0.07], [346, 0]],f);}

export function pose(f:number,i:number,count:number) {
  const age=f-14*i/Math.max(1,count-1);
  return {rise:lerpKeys([[0,-96],[1,-82],[4,-48],[7,-20],[9,-9],[13,1],[17,0]],age),
    scale:lerpKeys([[0,0],[1,.31],[3,.78],[8,1.05],[13,1]],age),
    roll:lerpKeys([[0,.26],[8,-.04],[16,0]],age),
    jolt:lerpKeys([[32,0],[40,1],[45,0],[50,.62],[53,0],[58,.29],[63,0]],f)};
}
