import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 以雾中的树梢、檐口、斜阶和前排灌木分层，先算显示亮度，再按底色转入线性空间。
export const woodland = `
${GLSL_NOISE}
varying vec2 vUv;
uniform vec3 wash;
uniform float frame, exposure;
float windowAt(float x,float a,float b,float blur){
  return smoothstep(a-blur,a+blur,x)*(1.-smoothstep(b-blur,b+blur,x));
}
float pane(vec2 p,vec2 centre,vec2 size,float blur){
  vec2 a=abs(p-centre)-size*.5;
  return 1.-smoothstep(-blur,blur,max(a.x,a.y));
}
float sceneLight(float s){
  return s<.04045?s/12.92:pow((s+.055)/1.055,2.4);
}
void main(){
  vec2 r=vec2(vUv.x,1.-vUv.y)*vec2(640.,360.);
  float drift=smoothstep(0.,300.,frame);
  vec2 p=r+vec2(13.,4.)*drift;
  vec2 q=vec2(p.x,p.y+1.4*sin(p.x*.031));
  float crowns=fbm(q*vec2(.05,.078),19u)-.5;
  float leaf=fbm(q*.119,18u)-.5;
  float block=vnoise(q*vec2(.035,.076),24u)-.5;
  float light=smoothstep(3.,225.,p.x)*(1.-.16*smoothstep(480.,660.,p.x));
  float height=118.+22.*block+11.*crowns+127.*light;
  float upper=mix(height,232.+7.*crowns+4.*block,light);
  upper+=16.*(1.-smoothstep(0.,35.,p.y))*(1.-light);
  float skyline=max(pane(q,vec2(207.,-3.),vec2(41.,40.),6.),pane(q,vec2(262.,-2.),vec2(23.,51.),4.));
  skyline=max(skyline,pane(q,vec2(297.,-1.),vec2(11.,49.),5.));
  skyline=max(skyline,pane(q,vec2(392.,-5.),vec2(145.,51.),7.));
  skyline=max(skyline,pane(q,vec2(426.,10.),vec2(16.,65.),6.));
  skyline=max(skyline,pane(q,vec2(358.,-2.),vec2(13.,72.),5.));
  // 中景林窗的光落在石阶右侧，两边保留树木暗影。
  float gap=windowAt(p.x,282.,362.,35.);
  float roof=windowAt(p.x,131.,256.,40.);
  float grove=116.+37.*roof+91.*gap-39.*smoothstep(480.,631.,p.x);
  grove+=51.*crowns+35.*block+18.*leaf;
  float ridge=72.+27.*gap+18.*crowns+9.*block;
  float tone=mix(upper,grove,smoothstep(ridge-24.,ridge+44.,p.y));
  float stairs=windowAt(p.x,190.,294.,30.);
  float middle=44.+74.*gap+36.*stairs+31.*crowns+30.*leaf+13.*block;
  float stepY=152.+9.*stairs+18.*block+13.*crowns;
  tone=mix(tone,middle,smoothstep(stepY-18.,stepY+23.,p.y));
  // 画面里能分辨的两段屋檐和斜向阶梯，踏面受光，侧墙在檐下。
  vec2 rel=p-vec2(176.,124.);
  vec2 lane=vec2(.78*rel.x+.625*rel.y,.78*rel.y-.625*rel.x);
  float longitudinal=windowAt(lane.x,-14.,114.,13.);
  float ramp=windowAt(lane.y,-27.,19.,6.)*longitudinal;
  float beam=windowAt(lane.y,12.,19.,4.)+windowAt(lane.y,-11.,-3.,4.);
  float steps=windowAt(mod(lane.x+1.,13.),3.,8.,2.);
  tone=mix(tone,38.+beam*53.+steps*17.+44.*leaf+30.*crowns+53.*(1.-smoothstep(4.,84.,lane.x)),ramp);
  float eaves=windowAt(lane.x,47.,125.,8.)*windowAt(lane.y,-46.,-19.,5.);
  tone=mix(tone,45.+91.*windowAt(lane.y,-46.,-40.,4.)+48.*crowns+32.*leaf,eaves);
  float near=22.+21.*windowAt(p.x,98.,265.,45.)+30.*gap+28.*crowns+17.*block+24.*leaf;
  float bushes=206.+17.*crowns+13.*block+12.*stairs;
  tone=mix(tone,near,smoothstep(bushes-18.,bushes+19.,p.y));
  float bush=pane(p,vec2(148.,218.),vec2(38.,19.),6.);
  tone+=bush*(42.+87.*leaf+53.*crowns);
  tone*=1.-.96*smoothstep(234.,311.,r.y+16.*crowns+7.*block);
  tone+=3.5*(1.-smoothstep(310.,355.,r.y));
  tone+=mix(23.,-9.,drift)*exp(-p.y/33.)*(1.-light);
  tone+=10.*drift*windowAt(p.x,-10.,69.,32.)*windowAt(p.y,95.,150.,24.);
  tone-=11.*light*smoothstep(140.,212.,tone);
  float g=clamp(tone*exposure/248.,0.,1.6);
  vec3 color=wash*sceneLight(g);
  float haze=smoothstep(146.,233.,tone);
  color+=vec3(.003,.0,.004)*haze+vec3(.011,0.,.014)*haze*light;
  color+=vec3(.004,0.,.005)*gap*windowAt(p.y,50.,168.,49.);
  color+=vec3(.004,0.,.005)*(1.-light)*smoothstep(0.,104.,tone);
  color+=skyline*(.76+crowns*.34)*vec3(.51,.16,.48);
  gl_FragColor=vec4(color,1.);
  #include <colorspace_fragment>
}`;
