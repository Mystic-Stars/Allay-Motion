import { lerpKeys } from '../../_lib/src/ref-track';

// 第三颗下方先有一小截独立的底边，稍后第四颗和第五颗下方也各长出一段。
// 位置以星条中心为原点，取原尺寸 y=1024 附近的横截面。
export function lowerEdgeAt(f: number) {
  return lerpKeys([
    [68, -12], [69, 3], [70, 13], [71, 44], [72, 48], [73, 51], [74, 84],
    [75, 86], [76, 89], [77, 111], [78, 113], [80, 116], [82, 119], [84, 123],
  ], f);
}

export const revealFragment = /* glsl */ `
uniform float lowerEdge, phase;
float revealAt(vec2 v){
  float wave=3.*sin(v.y*.19+front*.08)+2.*sin(v.y*.34-front*.06);
  float slope=smoothstep(-50.,-14.,front)*(1.-smoothstep(5.,28.,front));
  float reach=front+wave-v.y*slope*.85;
  reach+=max(abs(v.y)-14.,0.)*.9*(1.-smoothstep(-145.,-75.,front));
  float d=reach-v.x;
  if(opening>0.)d=max(d,opening-length(v-vec2(-111.,2.)));
  float upperEdge=upper+.014*pow(max(0.,v.y+38.),2.);
  float fold=smoothstep(29.,54.,front);
  float bottom=front+.75*max(0.,v.y-21.)-clamp(v.y*.75,-7.,11.);
  d=mix(d,min(bottom,upperEdge)-v.x,fold);
  float underThird=length(v-vec2(-10.,24.))-clamp((56.-front)*1.5,0.,16.);
  if(front<56.)d=min(d,underThird);
  vec2 q=v-vec2(75.,8.5);
  float gap=length(vec2(q.x+.5*q.y,q.y*1.02))-notch;
  if(notch>0.)d=min(d,gap);
  float bridge=min(upperEdge-v.x,-v.y-13.+tip*.7);
  d=max(d,min(bridge,(front-54.)*3.));
  // 上框中间的一处浅凹向左下收窄，上沿到第 79 帧才连续。
  float dip=length((v-vec2(53.,-40.))*vec2(.85,1.55));
  float dipRadius=13.*smoothstep(74.,75.6,phase)*(1.-smoothstep(76.,79.,phase));
  if(dipRadius>0.)d=min(d,dip-dipRadius);
  float foot=min(upper+7.+tip*.95-v.x,v.y-34.+tip*.83);
  d=max(d,min(foot,front-55.));
  if(phase>68. && phase<84.){
    float lower=lowerEdge-.6*max(36.-v.y,0.);
    float islands=14.*smoothstep(68.,70.,phase)-length((v-vec2(32.,40.))*vec2(1.,1.2));
    islands=max(islands,12.*smoothstep(70.,74.,phase)-length(v-vec2(73.,39.)));
    islands=max(islands,10.*smoothstep(74.,76.5,phase)-length(v-vec2(105.,40.)));
    float edge=max(min(d,lower-v.x),min(lower-v.x,v.y-32.+tip*.78));
    float k=smoothstep(68.,70.,phase)*(1.-smoothstep(82.,84.,phase));
    if(front<56.)edge=min(edge,underThird);
    d=max(islands,mix(d,edge,k*smoothstep(24.,31.,v.y)));
  }
  if(tip>0.){
    float edge=99.+tip-.84*max(-v.y-1.,0.)-.28*max(v.y-7.,0.);
    float left=75.-.5*q.y+sqrt(max(0.,notch*notch-q.y*q.y));
    float point=min(edge-v.x,v.x-left);
    d=max(d,min(point,tip*1.35-abs(v.y)));
  }
  // 上角在边框内拖出偏左的尾巴。右框从下向上接入，最后才封住右下的小孔。
  float spread=smoothstep(81.,97.,phase);
  float corner=length(vec2(v.x-134.-4.*spread,(v.y+40.)*2.));
  float cap=clamp((front+182.)*.2,0.,20.);
  float tail=length((v-vec2(126.+spread*12.,-35.))*vec2(.68,1.));
  d=max(d,max(cap+4.*spread-corner,.46*cap+9.*spread-tail));
  float right=length(vec2(v.x-163.,(v.y-22.)*.78));
  float rightReach=min((tip-15.)*2.5,37.)-right;
  // 中线先接通，上方仍有一处从右侧向内凹入的小口。
  float bridgeEnd=154.+8.*smoothstep(94.,100.,phase);
  float bridgeStart=112.+.35*max(0.,-v.y-20.);
  float join=min(bridgeEnd-v.x,v.x-bridgeStart);
  join=min(join,min(v.y+21.,-v.y+1.));
  d=max(d,min(join,(phase-92.5)*8.));
  float bite=length((v-vec2(165.,-12.))*vec2(1.,1.3))-11.*(1.-smoothstep(94.,100.,phase));
  d=max(d,rightReach);
  if(phase>88.)d=min(d,bite);
  float hole=length(v-vec2(129.,22.))-lastHole;
  d=min(d,hole+1.6*(1.-smoothstep(.45,1.8,lastHole)));
  return smoothstep(-1.6,1.6,d);
}`;
