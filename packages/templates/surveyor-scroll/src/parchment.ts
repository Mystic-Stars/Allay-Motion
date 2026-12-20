import { GLSL_COMMON } from '../../_lib/src/shader-kit';

// 地名、旗帜、题签和地图共用固定纸面坐标，卷轴在最上层遮挡它们。
export const parchment = /* glsl */ `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D uMap,uLetters;
uniform float uUnit,uY,uHalf,uRoll,uSpan,uInk,uTitle;
uniform vec4 uSigns[8];
uniform float uAlpha[8];
float inkAt(vec2 d, float row){
  return texture2D(uLetters,vec2(.5+d.x/144.,1.-(row+d.y*3.)/256.)).r;
}
vec3 flag(vec3 base, vec2 p, int i){
  vec4 signData=uSigns[i];
  vec2 q=p-signData.xy;
  if(abs(q.x)>47.||q.y< -4.||q.y>20.||uAlpha[i]<=0.)return base;
  vec3 outColor=base;
  if(abs(q.x)<signData.z*.5&&abs(q.y)<3.8){
    float text=inkAt(q,64.+float(i)*24.);
    outColor=mix(base*.017,vec3(.93),text);
  }else if(q.y>4.){
    vec2 a=q-vec2(0.,12.);
    float d=max(abs(a.x)-4.,max(-a.y-7.,a.y+abs(a.x)*.83-7.5));
    if(abs(a.x)<5.4&&a.y< -6.6)outColor=vec3(.005);
    if(d<0.){
      float c=signData.w;
      vec3 rgb=vec3(floor(c/65536.),mod(floor(c/256.),256.),mod(c,256.))/255.;
      outColor=pow((rgb+.055)/1.055,vec3(2.4));
      vec2 v=a+vec2(.25,1.8);
      float t=length(v);
      if(d>-.68)outColor*=.08;
      if(abs(t-1.65)<.56||length(v-vec2(.5,-.3))<.58||(v.y>0.&&v.y<3.&&abs(v.x+.9-.4*v.y)<.5))outColor*=.23;
    }
  }
  return mix(base,outColor,uAlpha[i]);
}
void main(){
  vec2 p=vec2(vPos.x,-vPos.y)/uUnit-vec2(-1.,uY);
  float dx=abs(p.x)-uHalf;
  float paper=max(dx,abs(p.y)-133.);
  float rounded=abs(dx-uRoll*.5)-uRoll*.5;
  float tube=max(rounded,abs(p.y-2.)-146.);
  float dist=min(tube,paper);
  if(dist>28.)discard;
  float shade=1.-smoothstep(-6.,22.,dist-p.y*.033);
  vec4 result=vec4(.014,.009,.003,shade*.84);
  vec2 cell=floor(p/3.);
  float noise=fbm(cell*.31,4u);
  float grit=rand2(ivec2(cell),21u);
  float chip=floor(rand2(ivec2(floor(p/12.)),91u)*3.)*3.;
  if(paper+chip<0. && uHalf>0.){
    float grain=.58+.68*noise+.17*grit;
    vec3 base=vec3(.51,.359,.19)*grain;
    if(paper+chip> -5.)base*=.4;
    if(abs(p.y)+chip<123.){
      vec2 size=max(vec2(textureSize(uMap,0)),vec2(1.));
      vec2 uv=.5+vec2(p.x,-p.y)*size.x/(size*uSpan);
      vec4 color=texture2D(uMap,clamp(uv,0.,1.));
      float north=length((p-vec2(-86.,-80.))*vec2(.76,.91));
      float south=length((p-vec2(39.,77.))*vec2(.94,1.08));
      float east=length(p-vec2(128.,-131.))+46.;
      float edge=min(min(north,south),east)+(noise-.5)*53.+(grit-.5)*5.;
      float ink=1.-smoothstep(uInk-5.,uInk+4.,edge);
      base=mix(base,color.rgb,ink*color.a);
      for(int i=0;i<8;i++)base=flag(base,p,i);
    }
    result=vec4(base,1.);
  }
  vec2 tab=p-vec2(0.,-130.);
  float titleEdge=max(abs(tab.x)-min(uHalf-3.,75.),abs(tab.y)-15.);
  if(uTitle>0.&&titleEdge<0.){
    vec3 plate=titleEdge> -3.?vec3(.091,.059,.033):vec3(.355,.229,.112)*(.92+.13*noise);
    float glyph=abs(tab.x)<70.&&abs(tab.y)<8.?inkAt(tab,24.):0.;
    plate=mix(plate,vec3(.102,.080,.065),glyph*uTitle);
    result=mix(result,vec4(plate,1.),min(1.,uTitle*4.));
  }
  // 下段受潮，色深且有颗粒。卷口和端头的颜色独立于地图贴图。
  if(tube+chip*.44<0.){
    float damp=smoothstep(-62.,48.,p.y+(noise-.5)*95.);
    float light=1.-.82*pow(abs(2.*dx/uRoll-1.),1.55);
    float blot=fbm(cell*.12,28u);
    light*=mix(.79+.34*noise+.06*grit,.10+.68*noise+.64*blot+.1*grit,damp);
    light*=1.-.54*damp*smoothstep(.45,.73,blot);
    if(tube+chip*.44> -3.||abs(p.y)>137.)light*=.22;
    result=vec4(vec3(.432,.263,.115)*light,1.);
  }
  gl_FragColor=result;
}`;
