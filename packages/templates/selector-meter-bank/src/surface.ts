// 画布单位与卡片共用，揭开时保留物品的原始比例。
const CARD = /* glsl */ `
varying vec2 screen;
uniform vec3 size;
float distanceToCard(vec2 p) {
  vec2 extent=vec2(size.x,min(size.y,size.z))*.5;
  vec2 corner=min(extent,vec2(24.+.012*(size.x-140.),24.+.011*(size.x-140.)));
  vec2 d=abs(p)-extent+corner;
  return (length(max(d,vec2(0.))/max(corner,vec2(.001)))-1.)*min(corner.x,corner.y);
}
`;

export const WINDOW = /* glsl */ `${CARD}
void main(){
  vec2 p=(screen-.5)*vec2(416.,326.);
  if(abs(p.x)>size.x*.5||distanceToCard(p)<0.)discard;
  gl_FragColor=vec4(0.);
}`;

export const PANEL = /* glsl */ `${CARD}
uniform vec3 a,b,c;
uniform bool orange;
void main(){
  vec2 p=(screen-.5)*vec2(416.,326.);
  float edge=distanceToCard(p);
  if(edge>0.)discard;
  vec2 uv=p/size.xy+.5;
  float grid=mod(floor((p.x+1.)/13.33)+floor((p.y+6.)/13.33),2.);
  float light=1.-smoothstep(.0,.67,length((uv-vec2(.82,.12))*vec2(1.,.91)));
  vec3 col=mix(a,b,light);
  if(orange){
    float top=exp(-pow(abs(uv.y-.1)*2.66,2.));
    float glow=top*(.42*smoothstep(.0,.52,uv.x)+.58*exp(-pow(abs(uv.x-.43)*3.32,2.)));
    float warm=smoothstep(.27,.75,uv.y)*abs(uv.x-.5)*1.78;
    glow*=smoothstep(.07,.32,uv.x);
    // 左上角保留橙色，展开后再把亮区移到中轴，左下补一层反射光。
    float open=clamp((size.x-158.)/250.,0.,1.);
    glow*=mix(smoothstep(.16,.54,uv.x),1.,open);
    col=mix(a,b+vec3(0.,0.,.008),glow)+vec3(0.,.14,0.)*warm;
    col.g+=.073*exp(-dot((uv-vec2(.13,.54))*5.,(uv-vec2(.13,.54))*5.));
    col.g+=.056*exp(-dot((uv-vec2(.79,.4))*7.,(uv-vec2(.79,.4))*7.));
  }
  // 展开时首阶在 x150，后续约每 52 单位下移一阶，末阶从 x470 延伸至右边。
  float spread=clamp((size.x-158.)/250.,0.,1.);
  vec4 first=mix(vec4(1.,2.,3.,4.)/8.8,vec4(34.,86.,146.,192.)/408.,spread);
  vec3 last=mix(vec3(5.,6.,7.)/8.8,vec3(250.,296.,354.)/408.,spread);
  float band=dot(step(first,vec4(uv.x)),vec4(1.))+dot(step(last,vec3(uv.x)),vec3(1.));
  float stepY=.764+.0205*band;
  if(uv.y>stepY){
    col=mix(c,b,smoothstep(.14,.78,uv.x));
    if(orange){
      float slope=uv.x<.65?1.63:1.31;
      col=vec3(.98,.079+.69*pow(clamp(1.-abs(uv.x-.65)*slope,0.,1.),1.29),0.);
    }
  }else col*=.885+.115*grid;
  if(distanceToCard(p+vec2(4.,4.))>0.)col*=.44;
  gl_FragColor=vec4(col,1.);
  #include <colorspace_fragment>
}`;

// 菱形金章。中央剑形亮纹和两侧的折线共用镜像坐标。
export const CREST = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 p=floor(screen*32.)-vec2(15.5,15.5);
  p.x=abs(p.x);
  float d=p.x+abs(p.y);
  if(d>15.)discard;
  vec3 bronze=vec3(.42,.067,.003),gold=vec3(1.,.53,.012),glint=vec3(1.,.94,.54);
  vec3 c=mix(bronze,gold,.45+.3*cos(p.x*2.1+p.y*.46));
  if(d>=13.)c=p.y>0.?bronze:glint;
  if(d<12.&&d>10.)c=glint;
  if(p.y<0.&&p.x>4.&&mod(p.x+p.y,4.)<2.)c=gold;
  if(p.x<4.)c=p.x<2.?glint:gold;
  if(abs(p.y-2.)<=2.)c=p.y>2.?bronze:p.y>1.?gold:glint;
  if(p.y>5.&&p.x<2.)c=gold;
  if(p.y>11.)c=glint;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;

export const POINTER = /* glsl */ `
varying vec2 screen;
uniform float inset;
void main(){
  float x=abs(screen.x-.5)*416.,y=screen.y*38.+inset;
  if(y>max(17.-max(x-199.,0.)*.72,35.-x*1.33))discard;
  float grid=mod(floor(screen.x*31.2)+floor(y/13.33),2.);
  gl_FragColor=vec4(mix(vec3(.65,.16,.9),vec3(.735,.19,.98),grid),1.);
  #include <colorspace_fragment>
}`;

export const ARROW = /* glsl */ `
varying vec2 screen;
void main(){
  vec2 p=screen*vec2(14.,18.);
  if(p.x<=10.&&abs(p.y-7.)<7.-p.x*.68)gl_FragColor=vec4(1.,1.,.02,1.);
  else if(p.x>=1.&&p.x<=12.&&abs(p.y-10.)<7.-(p.x-1.)*.66)gl_FragColor=vec4(.19,.075,.0,1.);
  else discard;
  #include <colorspace_fragment>
}`;
