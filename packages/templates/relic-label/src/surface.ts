const UV = /* glsl */ `
varying vec2 screen;
uniform float f,aspect;
vec3 lin(vec3 c){return pow((max(c,vec3(0.))/255.+.055)/1.055,vec3(2.4));}
`;
export const ROOM = /* glsl */ `${UV}
uniform float shift,radius;
void main(){
  vec2 p=(screen-.5)*max(vec2(640.,360.),vec2(360.*aspect,640./aspect))+vec2(320.,180.);
  vec2 pos=p-vec2(shift,0.);
  vec2 d=(p-vec2(158.+.38*shift,181.))/vec2(104.,78.);
  float a=exp(-dot(d,d));
  vec3 c=vec3(24.)+vec3(19.,102.,41.)*a;
  vec2 cloud=(p-vec2(161.,175.))/vec2(94.,116.);
  c+=vec3(3.,14.,6.)*exp(-dot(cloud,cloud));
  float u=pos.x+.69*pos.y-291.;
  float shaft=exp(-abs(u)*.04);
  float roof=clamp(.56*p.x-49.,15.,49.);
  float facet=step(roof,p.y)*step(p.y,76.+.12*(p.x-170.))*step(p.x-.82*p.y,203.)*smoothstep(34.,118.,p.x);
  float beam=exp(-abs(p.y-.087*p.x-71.)*.18)*(1.-smoothstep(0.,324.,p.x));
  c+=a*vec3(46.,78.,66.)*shaft;
  c+=vec3(8.,40.,25.)*facet*exp(-abs(p.x-184.)*.012)+vec3(12.,34.,30.)*beam;
  vec2 grain=floor(p*.64);
  vec3 n=fract(grain.xyx*vec3(.1031,.11369,.13787));
  n+=dot(n,n.yzx+19.19);
  c+=(fract((n.x+n.y)*n.z)-.5)*a*8.;
  vec2 shadow=max(abs(pos-vec2(484.,185.))-vec2(120.,137.),vec2(0.));
  c*=1.-.33*exp(-length(shadow)*.064);
  vec2 center=f<100.?vec2(780.,180.):vec2(320.,600.);
  vec2 maskPos=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  float alpha=1.-smoothstep(-7.,7.,length(maskPos-center)-radius);
  gl_FragColor=vec4(lin(c),alpha);
  #include <colorspace_fragment>
}`;
// 左上外沿高光，右下外沿暗面，内凹处的光向相反。宽度变化时保留各边厚度。
export const PANEL = /* glsl */ `${UV}
uniform float width;
void main(){
  vec2 p=screen*vec2(width+4.,278.)-2.;
  vec2 farEdge=vec2(width,274.)-p;
  vec2 edge=min(p,farEdge);
  if(min(edge.x,edge.y)<-1.85||edge.x+edge.y<.4)discard;
  float nearSide=min(p.x-.33,p.y-.5);
  float farSide=min(farEdge.x+1.55,farEdge.y+.94);
  float d=min(nearSide,farSide);
  float v=197.;
  if(d<0.||edge.x+edge.y<2.4)v=0.;
  else if(d<3.33||edge.x+edge.y<8.)v=nearSide<farSide?255.:82.;
  else if(nearSide>=10.15&&farSide>=9.12){
    if(nearSide<12.06&&nearSide-1.<farSide)v=0.;
    else if(farSide<11.26)v=255.;
    else v=54.;
  }
  vec3 fill=v==54.?vec3(54.,52.,55.):vec3(v);
  gl_FragColor=vec4(lin(fill),1.);
  #include <colorspace_fragment>
}`;

// 两像素一阶，箭尾回折，沿外侧留黑边和下侧暗面。
export const ARROW = /* glsl */ `${UV}
uniform bool flip;
float shape(vec2 q){
  float head=max(max(-q.x,-q.y),max(q.x+q.y-8.,max(q.x,q.y)-6.));
  float shaft=max(abs(q.x-8.)-4.,abs(q.y-7.)-1.);
  float elbow=max(abs(q.x-5.)+abs(q.y-5.)-2.,q.x-6.);
  float tip=max(abs(q.x-13.)+abs(q.y-5.)-3.,q.y-8.);
  return min(min(head,elbow),min(shaft,tip));
}
void main(){
  vec2 q=floor(vec2(flip?1.-screen.x:screen.x,screen.y)*vec2(19.,11.5))-1.;
  float d=shape(q);
  float sides=min(shape(q+vec2(1.,0.)),shape(q-vec2(1.,0.)));
  float top=shape(q-vec2(0.,1.));
  float bottom=shape(q+vec2(0.,1.));
  if(min(min(d,sides),min(top,bottom))>0.)discard;
  float v=d>0.?0.:bottom>0.?86.:top>0.||sides>0.?114.:153.;
  gl_FragColor=vec4(lin(vec3(v)),1.);
  #include <colorspace_fragment>
}`;
// 像素放大镜。镜片的内反光、外框与斜柄分别着色。
export const LENS = /* glsl */ `
  varying vec2 screen;
  void main(){
    vec2 p=floor(screen*16.)-vec2(10.,5.);
    float r=max(max(abs(p.x),abs(p.y)),(abs(p.x)+abs(p.y))*.67);
    vec3 c=vec3(.005);
    if(r<=3.1){
      float glint=exp(-.29*dot(p+1.,p+1.));
      c=mix(vec3(.006,.19,.31),vec3(.015,.66,.85),clamp(.42-.15*p.y,0.,1.));
      c+=vec3(.95,.58,.39)*glint;
    }else if(r<=4.1)c=p.y<1.?vec3(.52,.68,.72):vec3(.17,.22,.23);
    else if(r>5.1){
      if(abs(p.x+p.y)>2.||p.x>0.||p.x< -9.||p.y>9.)discard;
      if(abs(p.x+p.y)<2.)c=p.x+p.y<0.?vec3(.56,.31,.16):vec3(.26,.11,.06);
    }
    gl_FragColor=vec4(c,1.);
    #include <colorspace_fragment>
  }`;
// 展品的柔光只取自运行时透明通道。平面外扩 32 单位，避免裁断光晕。
export const LIGHT = /* glsl */ `
varying vec2 screen;
uniform sampler2D tex;
float sampleAlpha(vec2 p){
  if(min(p.x,p.y)<0.||max(p.x,p.y)>1.)return 0.;
  // 在运行时纹理的相邻透明度间插值，光晕不会重复十几道像素轮廓。
  vec2 size=vec2(textureSize(tex,0));
  vec2 q=p*size-.5;
  vec2 lo=(floor(q)+.5)/size;
  vec2 hi=lo+1./size;
  vec2 t=fract(q);
  return mix(mix(texture2D(tex,lo).a,texture2D(tex,vec2(hi.x,lo.y)).a,t.x),
             mix(texture2D(tex,vec2(lo.x,hi.y)).a,texture2D(tex,hi).a,t.x),t.y);
}
void main(){
  vec2 uv=(vec2(screen.x,1.-screen.y)-.5)*(210./146.)+.5;
  float rim=0.,aura=0.;
  for(int i=0;i<8;i++){
    float a=float(i)*2.399963;
    vec2 v=vec2(cos(a),sin(a))/146.;
    rim+=sampleAlpha(uv+v*3.);
    aura+=sampleAlpha(uv+v*(5.+float(i)*1.5));
  }
  float alpha=min(.56,(rim*.48+aura*.52)/8.);
  vec3 c=vec3(.22,1.,.60);
  if(all(greaterThanEqual(uv,vec2(0.))) && all(lessThanEqual(uv,vec2(1.))) && texture2D(tex,uv).a>.5){
    vec3 base=texture2D(tex,uv).rgb;
    float l=dot(base,vec3(.27,.57,.16));
    float edge=1.-sampleAlpha(uv+vec2(-.018,.018));
    c=mix(vec3(.014,.038,.043),vec3(.71,1.,.81),pow(l,.73));
    c+=vec3(.20,.38,.31)*edge;
    alpha=.78;
  }
  gl_FragColor=vec4(c,alpha);
  #include <colorspace_fragment>
}`;

export const TITLE = /* glsl */ `
varying vec2 screen;
uniform sampler2D tex;
uniform float opacity;
void main(){
  vec2 uv=vec2(screen.x,1.-screen.y);
  float a=texture2D(tex,uv).a;
  float k=smoothstep(.22,.91,screen.y);
  vec3 c=mix(vec3(1.),vec3(.02,.046,.031),k);
  gl_FragColor=vec4(c,opacity*a*(1.-smoothstep(.48,.91,screen.y)));
  #include <colorspace_fragment>
}`;
export const MASK = /* glsl */ `${UV}
uniform float radius;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  vec2 center=f<100.?vec2(780.,180.):vec2(320.,600.);
  if(length(p-center)<radius+7.)discard;
  gl_FragColor=vec4(0.);
}`;
