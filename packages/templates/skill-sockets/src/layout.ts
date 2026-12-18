import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG={inStart:1,inEnd:90,outStart:365,outEnd:388};
export const CUES=[6,27,48,84,374];
export function pose(f:number){
  const scale=lerpKeys([[6,1.34],[27,1.15],[50,1.11],[110,1.067],[230,1],[300,.945],[360,.91],[365,.91],[370,.945],[374,1],[378,1.13],[380,1.18]],f);
  const height=lerpKeys([[5,0],[6,8],[9,48],[13,99],[16,130],[21,208],[27,273],[35,307],[48,325],[60,316],[90,308],[150,299],[230,284],[300,272],[360,264],[380,310]],f);
  const roll=lerpKeys([[6,177],[9,138],[13,91],[16,68],[21,34],[27,19],[35,10],[48,3],[60,.5],[78,0],[200,.6],[320,0]],f);
  const yaw=lerpKeys([[6,121],[13,74],[21,39],[27,27],[35,20],[55,12],[84,4],[110,0],[178,-2],[240,3],[300,7],[365,10]],f);
  const tilt=lerpKeys([[6,0],[72,4],[115,0],[139,-4],[172,-9],[226,-7],[286,-4],[350,3]],f);
  const cave=lerpKeys([[9,0],[12,.05],[15,.27],[18,.56],[21,.8],[24,1],[369,1],[370,.9],[372,.53],[374,.12],[376,0]],f);
  const fade=lerpKeys([[5,0],[6,1],[371,1],[374,.56],[376,.25],[378,.07],[379,0]],f);
  const x=lerpKeys([[6,335],[13,304],[21,312],[27,317],[48,324],[90,323],[230,322],[365,322]],f);
  const y=lerpKeys([[6,185],[13,166],[21,172],[27,177],[48,178],[90,178],[230,177],[365,176]],f);
  const spread=lerpKeys([[6,8],[13,44],[21,57],[27,39],[35,25],[48,10],[84,5],[230,4],[365,6]],f);
  return {scale,height,roll,yaw,tilt,cave,fade,x,y,spread};
}
export function meter(f:number,side:number,active:number,charge:number,secondary:number){
  const right=side===1;
  const start=right?85:70;
  const cap=active===side+1?charge:secondary;
  // 有效亮段扣去槽边两侧的空隙，回拉阶段保持百分比而非固定像素长度。
  const end=right?293:280;
  const amount=cap*.01*Math.max(0,Math.min(1,(f-start)/(end-start)));
  const line=lerpKeys([[0,0],[5,.47],[12,.86],[17,1]],f-(right?55:33));
  const panel=lerpKeys([[0,0],[10,1]],f-(right?78:58));
  const label=lerpKeys([[0,0],[14,1]],f-(right?80:46));
  return {amount,line,panel,label};
}
export function bounce(f:number,i:number){
  return lerpKeys([[0,97],[3,24],[6,-6],[11,3],[18,0]],f-23-i*2.65);
}
