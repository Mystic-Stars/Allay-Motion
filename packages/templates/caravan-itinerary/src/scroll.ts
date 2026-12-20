import { GLSL_COMMON } from '../../_lib/src/shader-kit';

// 所有头像与地形在同一纸窗内合成。收卷只裁剪，卷口宽度不参与纹素定位。
const common = /* glsl */ `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D uImage;
uniform vec2 uPan;
uniform float uUnit,uHalf,uSpan,uInk,uPaperY;
uniform int uCount;
uniform vec3 uPose[5];
uniform int uEntity[5];
float inkAt(vec2 p){
  // 第 28 帧从右下角起墨，左上的第二团沿对角线展开。两团共用卷口的裁切。
  vec2 source=mix(vec2(6.,119.),vec2(83.,139.),smoothstep(0.,.33,uInk));
  float stain=min(length((p-source)/vec2(347.,311.)),
                  length((p-vec2(-183.,-145.))/vec2(318.,359.))+.085);
  float front=1.21*uInk+.135*(fbm(p*.034,37u)-.5);
  return smoothstep(stain-.018,stain+.018,front);
}
float chipAt(vec2 p){return floor(rand2(ivec2(floor(p/13.)),91u)*3.)*3.;}
float corner(vec2 q){return length(max(abs(q)-19.,0.))-5.;}
`;

// 和纸面共用显影、毛边和圆角。遮挡层不读取实体的材质或贴图。
export const headWindow = /* glsl */ `
${common}
void main(){
  vec2 p=vec2(vPos.x,-vPos.y)/uUnit-vec2(0.,uPaperY);
  float chip=chipAt(p);
  if(abs(p.x)+chip<uHalf && abs(p.y)+chip<123. && inkAt(p)>.5){
    for(int i=0;i<5;++i){
      if(i>=uCount)break;
      if(uEntity[i]==1 && corner(rot2(-uPose[i].z)*(p-uPose[i].xy))<=0.)discard;
    }
  }
  gl_FragColor=vec4(0.);
}`;

export const scrollPaper = /* glsl */ `
${common}
uniform sampler2D uFace0,uFace1,uFace2,uFace3,uFace4;
vec3 portrait(vec3 base, vec2 p, vec3 pose, sampler2D face, int entity){
  vec2 q=rot2(-pose.z)*(p-pose.xy);
  float d=corner(q);
  if(d>6.)return base;
  // 头像下方是随圆角轮廓偏移的窄投影。左上方露出的纸面保持原色。
  vec2 sh=abs(q-vec2(2.,4.));
  float shadow=length(max(sh-19.,0.))-5.;
  base*=.32+.68*smoothstep(-1.,1.5,shadow);
  if(d>0. || entity==1)return base;
  vec4 tex=texture2D(face,.5+vec2(q.x,-q.y)/48.);
  return mix(base,tex.rgb,tex.a);
}
void main(){
  vec2 p=vec2(vPos.x,-vPos.y)/uUnit-vec2(0.,uPaperY);
  float edge=abs(p.x)-uHalf;
  float paper=max(edge,abs(p.y)-130.);
  float curl=edge-32.5;
  float tube=max(abs(curl)-32.5,abs(p.y)-145.);
  float d=min(paper,tube);
  if(d>24.)discard;
  float shadow=1.-smoothstep(-4.,10.,d-p.y*.032);
  vec4 result=vec4(.014,.009,.003,shadow*.77);
  float chip=chipAt(p);
  float grain=fbm(floor(p*.4)*.14,4u);
  if(paper+chip<0. && uHalf>0.){
    vec3 base=vec3(.377,.254,.115)*(.96+.08*grain);
    if(paper+chip> -5.)base*=.38;
    if(abs(p.y)+chip<123.){
      vec2 size=vec2(textureSize(uImage,0));
      vec2 uv=.5+vec2(p.x-uPan.x,uPan.y-p.y)*size.x/(size*uSpan);
      vec4 image=texture2D(uImage,clamp(uv,0.,1.));
      vec3 map=mix(base,image.rgb,image.a);
      if(uCount>0)map=portrait(map,p,uPose[0],uFace0,uEntity[0]);
      if(uCount>1)map=portrait(map,p,uPose[1],uFace1,uEntity[1]);
      if(uCount>2)map=portrait(map,p,uPose[2],uFace2,uEntity[2]);
      if(uCount>3)map=portrait(map,p,uPose[3],uFace3,uEntity[3]);
      if(uCount>4)map=portrait(map,p,uPose[4],uFace4,uEntity[4]);
      float ink=inkAt(p);
      base=mix(base,map,ink);
    }
    result=vec4(base,1.);
  }
  if(tube+chip*.65<0.){
    float light=1.-.78*pow(abs(curl/32.5),1.75);
    float wear=smoothstep(-40.,130.,p.y);
    vec3 color=vec3(.282,.172,.084)*light*mix(.78+.42*grain,.25+1.03*grain,wear);
    // 卷筒随卷口一起平移，磨损纹理保持在筒面局部坐标内。
    float flecks=fbm(vec2(curl,p.y)*vec2(.11,.18),31u);
    color*=mix(.88+.24*flecks,.39+1.08*flecks,wear);
    if(tube+chip*.5> -4.||abs(p.y)>134.)color*=.27;
    result=vec4(color,1.);
  }
  gl_FragColor=result;
}`;
