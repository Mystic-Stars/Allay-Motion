import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 388，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 0, inEnd: 49, outStart: 108, outEnd: 127 };

export function exitScale(f:number) {return lerpKeys([[108, 1], [111, 0.99], [114, 0.96], [117, 0.9], [120, 0.79], [123, 0.57], [124, 0.44], [125, 0.26], [126, 0.12], [127, 0]],f);}

export const foot=29+17*.79+2;
export function pose(f:number,index:number,count:number,stagger:number,bounce:number){
  const age=f-Math.min(26/Math.max(1,count-1),stagger*60)*index;
  const spring=lerpKeys([[0,0],[1,.46],[3,.69],[6,1],[11,1+bounce/89],[15,1+bounce/111],[22,1],[25,1]],age);
  // 正面半高、后壁落差和外描边都要绕同一个落脚点缩放。
  return {spring,y:foot*(spring-1)};
}
