import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 226，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 0, inEnd: 46, outStart: 108, outEnd: 127 };

export function exitScale(f:number) {return lerpKeys([[108, 1], [111, 0.99], [114, 0.96], [117, 0.9], [120, 0.79], [123, 0.57], [124, 0.44], [125, 0.26], [126, 0.12], [127, 0]],f);}

export function pose(f:number,i:number,count:number){
  const age=f-24*i/Math.max(1,count-1);
  return {y:lerpKeys([[0,-55],[5,-15],[11,12],[16,6],[21,0]],age),
    size:lerpKeys([[0,0],[1,.52],[8,1.02],[13,1.07],[21,1]],age),
    width:lerpKeys([[0,.58],[15,.85],[31,1.01],[46,1]],f)};
}

// 斜视时前后两面共同占用字孔的高度，深度大于 15 后逐步压缩投影。
export function sideDepth(depth:number, slant:number) {
  const angle=slant*Math.PI/180;
  const height=depth<=15 ? depth*1.8 : 27+(depth-15)*.23;
  return height*Math.cos(angle)/(.79*Math.cos(angle)+Math.sin(angle));
}
