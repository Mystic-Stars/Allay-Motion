import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 291，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 7, inEnd: 43, outStart: 199, outEnd: 228 };

export function exitScale(f:number) {
  return lerpKeys([[199,1],[205,.99],[211,.94],[217,.84],[220,.73],[223,.575],[226,.26],[227,.15],[228,0]],f);
}

// 第 8 帧首字已接近全宽，主要变化是向上靠拢和提亮。末字落后约 16 帧。
export function pose(f:number,i:number,count:number){
  const age=f-16*i/Math.max(1,count-1);
  return {
    y:lerpKeys([[7,-51],[8,-47],[9,-44],[12,-28],[17,-12],[22,-4],[27,-5],[34,-1.5],[41,0]],age),
    height:lerpKeys([[7,.61],[8,.7],[9,.83],[12,1]],age),
    size:lerpKeys([[7,.9],[12,.99],[17,1]],age),
    opacity:lerpKeys([[7,0],[8,.12],[11,.45],[16,.92],[21,1]],age),
    stretch:lerpKeys([[7,.76],[14,.86],[21,.945],[33,.99],[43,1]],f),
    depth:lerpKeys([[7,.22],[12,1],[199,1],[217,.86],[223,.67],[228,.32]],f>199?f:age),
  };
}

export function faceAngle(f:number,tilt:number){
  return -tilt*Math.PI/180*lerpKeys([[7,0],[17,.55],[31,1],[43,.31],[56,0]],f);
}
