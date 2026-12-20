import { GLSL_COMMON } from '../../_lib/src/shader-kit';

export const surface = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
uniform float uAngle,uEdge,uDx,uScale,uOpacity,uRim,uSeam,uPlank,uBlur;
uniform bool uFull,uWood;
uniform sampler2D uImage,uPlanks;
uniform vec3 uPaper;
uniform vec2 uPageCenter;

// 在各个枝条自己的格子里画主脉和叶背。偏移半格的叶片在交叉点盖住枝干。
vec3 leaf(vec3 c,vec2 g,vec2 center,float side,float warm){
  vec2 p=(g-center)*vec2(side,1.);
  float d=p.x+.83*p.y;
  if(abs(d)>1.9 || abs(p.x-p.y)>3.1 || max(abs(p.x),abs(p.y))>2.)return c;
  float light=.49+.25*warm-.09*p.y+.09*p.x+.12*rand2(ivec2(g),65u);
  if(abs(d)<.48)light-=.23;
  return mix(vec3(.017,.078,.012),vec3(.364,.605,.036),clamp(light,0.,1.));
}
vec3 berry(vec3 c,vec2 g,vec2 center,vec3 color){
  vec2 p=g-center;
  if(dot(p,p)>3.6)return c;
  float light=clamp(.84-.17*p.x-.23*p.y,.28,1.);
  if(abs(p.x)>1. || abs(p.y)>1.)light*=.62;
  if(all(equal(p,vec2(-.5))))return mix(color,vec3(1.),.41);
  return color*light;
}
vec3 sprigs(vec3 c,vec2 p){
  // 下缘两簇紫果沿右下斜枝排布，和上缘的垂藤分开定位。
  if(p.y>187. && p.x>318. && p.x<550.)p-=vec2(6.,5.+.052*(p.x-370.));
  vec2 g=floor((p-vec2(320.,0.))/13.5);
  vec3 stem=vec3(.159,.057,.004);
  if(g.y<12.){
    if((g.x==-11. && g.y<5.) || (g.x==-7. && g.y<8.) || (g.x==-1. && g.y<10.))c=stem;
    c=leaf(c,g,vec2(-12.,1.),1.,-.53);
    c=leaf(c,g,vec2(-9.,4.),1.,.67);
    c=leaf(c,g,vec2(-7.,7.),1.,-.31);
    c=leaf(c,g,vec2(-4.,.5),-1.,.32);
    c=leaf(c,g,vec2(-4.,4.),1.,-.46);
    c=leaf(c,g,vec2(-2.,9.),-1.,.74);
  }
  if(g.y>14. && g.x>0.){
    if((g.x==7. && g.y<20.) || (g.x==9. && g.y>=19.) || (g.y==20. && g.x>7. && g.x<14.) ||
      (g.x==13. && g.y>=17. && g.y<24.) || (g.x==5. && g.y>=20. && g.y<=24.))c=stem;
    c=leaf(c,g,vec2(2.,17.),1.,-.37);
    c=leaf(c,g,vec2(6.,19.),1.,.72);
    c=leaf(c,g,vec2(7.,22.),1.,-.72);
    c=leaf(c,g,vec2(12.,20.),1.,-.67);
    c=leaf(c,g,vec2(12.,25.),-1.,.36);
    c=berry(c,g,vec2(3.5,17.5),vec3(.16,.047,.53));
    c=berry(c,g,vec2(13.5,21.5),vec3(.14,.038,.41));
    c=berry(c,g,vec2(7.5,26.5),vec3(.35,.018,.113));
  }
  if(abs(g.x)>15.){
    float side=sign(g.x);
    g.x=side*g.x;
    if(g.x==20. && (g.y<8. || g.y>=21.))c=stem;
    c=leaf(c,g,vec2(22.,1.),side,-.84);
    c=leaf(c,g,vec2(22.,4.),1.,-.64);
    if(side<0.){
      c=berry(c,g,vec2(18.5,5.5),vec3(.59,.187,.041));
      c=leaf(c,g,vec2(22.,23.),1.,-.68);
      c=leaf(c,g,vec2(19.,25.),-1.,.16);
    }else{
      if(g.x==22. && g.y<16.)c=stem;
      c=leaf(c,g,vec2(22.,6.),1.,-.32);
      c=leaf(c,g,vec2(20.,12.),1.,-.73);
      c=leaf(c,g,vec2(22.,14.),1.,-.33);
    }
  }
  return c;
}
vec3 woodAt(vec2 board){
  vec2 uv=vec2(board.x,-board.y)/uPlank+vec2(.375,-.21875);
  vec4 wood=textureGrad(uPlanks,fract(uv),dFdx(uv),dFdy(uv));
  vec3 rgb=mix(vec3(.57,.398,.167),wood.rgb*vec3(1.33,1.395,1.53),uWood ? wood.a : 0.);
  // 压低板面高光，暗缝处保留木材的横向色差。
  rgb=mix(rgb,vec3(.46,.308,.124),.12);
  return sprigs(rgb,board*(243./uPlank)+vec2(320.,210.));
}
vec4 pageAt(vec2 q){
  vec2 outside=abs(q)-vec2(216.,122.);
  bool horizontal=outside.y>outside.x;
  vec2 key=horizontal ? vec2(floor(q.x/10.),sign(q.y)) : vec2(sign(q.x),floor(q.y/10.));
  float d=max(outside.x,outside.y);
  float chip=floor(rand2(ivec2(key),8u)*3.)*2.4;
  float border=d+chip-uRim;
  if(border>=8.)return vec4(0.);
  vec3 page=uPaper*(border>2.?.57:1.28);
  if(d+max(0.,chip-2.4)<.5){
    vec2 size=max(vec2(textureSize(uImage,0)),vec2(1.));
    vec2 st=.5+vec2(q.x,-q.y)/(size*max(432./size.x,244./size.y));
    vec4 image=textureLod(uImage,clamp(st,vec2(0.),vec2(1.)),0.);
    page=mix(uPaper,image.rgb,image.a);
  }
  return vec4(page,1.);
}
void main(){
  vec2 p=vec2(vUv.x,1.-vUv.y)*vec2(640.,360.)-vec2(320.+uDx,180.);
  float edge=uEdge-180.+uAngle*p.x;
  if(!uFull && (abs(p.x)>320. || p.y>edge))discard;
  vec2 board=rot2(-uAngle)*(p-vec2(0.,uSeam));
  vec2 a=vec2(.84,.43)*uBlur, b=vec2(-a.y,a.x);
  vec3 c=(woodAt(board)*4.+woodAt(board+a)+woodAt(board-a)+woodAt(board+b)+woodAt(board-b))*.125;
  c*=1.-.67*smoothstep(.49,1.41,length(p/vec2(320.,180.)));
  if(uOpacity>0.){
    vec2 q=(p-uPageCenter)*vec2(uStage.x/uStage.y*9./16.,1.)/uScale;
    q/=min(1.,uStage.x/uStage.y*.5625*1.26);
    float shadow=max(abs(q.x)-216.,abs(q.y-5.)-122.)-uRim;
    c*=1.-.69*uOpacity*(1.-smoothstep(1.,19.,shadow));
    vec4 page=pageAt(q);
    if(uBlur>.5)page=(page*4.+pageAt(q+a)+pageAt(q-a)+pageAt(q+b)+pageAt(q-b))*.125;
    c=c*(1.-page.a*uOpacity)+page.rgb*uOpacity;
  }
  gl_FragColor=vec4(c,1.);
}`;
