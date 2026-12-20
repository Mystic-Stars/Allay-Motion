export const MASK = /* glsl */ `
varying vec2 screen;
uniform float aspect;
uniform vec3 holes,lattice;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.+vec2(320.,180.);
  float pitch=lattice.z;
  vec2 cell=abs(mod(p-lattice.xy+.5*pitch,pitch)-.5*pitch);
  float r=cell.x+cell.y;
  vec2 v=(p-vec2(lattice.x,holes.z))*.01;
  float radius=holes.x+dot(v,v)*holes.y;
  if(min(r,pitch-r)>radius)discard;
  gl_FragColor=vec4(0.);
}`;
export const GRID = /* glsl */ `
varying vec2 screen;
uniform float pitch,aspect;
void main(){
  vec2 p=(screen-.5)*vec2(aspect,1.)*360.;
  vec2 q=abs(fract(p/pitch+.5)-.5)*pitch;
  float line=1.-smoothstep(.3,1.,min(q.x,q.y));
  float light=exp(-pow(abs(p.x*.0054),1.8))*pow(screen.y,2.14);
  float beam=smoothstep(.55,1.8,(p.y-.53*p.x)*.024);
  float pool=exp(-dot(p/vec2(155.,90.)-vec2(0.,1.62),p/vec2(155.,90.)-vec2(0.,1.62)));
  vec3 c=vec3(0.,8.,18.)+vec3(1.,18.,37.)*screen.y+light*vec3(1.,20.,49.);
  c+=vec3(0.,10.,21.)*beam*light+vec3(0.,5.,9.)*pool;
  c+=line*vec3(17.,34.,66.)*(.07+.76*sqrt(light));
  c+=exp(-min(q.x,q.y)*.47)*vec3(4.,9.,19.)*pool;
  c*=1.-smoothstep(.32,.62,length((screen-.5)*vec2(1.02,.66-.31*screen.y)));
  c*=mix(.93,1.09,smoothstep(.66,.95,screen.y));
  c+=vec3(0.,2.,4.)*exp(-abs(p.x)*.009)*(1.-screen.y);
  gl_FragColor=sRGBTransferEOTF(vec4(c/255.,1.));
  #include <colorspace_fragment>
}`;
export const BORDER = /* glsl */ `
varying vec2 screen;
uniform float f,reach;
void main(){
  vec2 p=(screen-.5)*240.;
  vec2 a=abs(p);
  float r=max(a.x,a.y);
  // 左下角和右上角各有两支等长的笔画，分别沿两条边走。
  float k=2.*r+p.x-p.y;
  vec3 c=vec3(.86,.93,1.);
  // 两片弧光沿左右边缘相向运动，经过同一高度后逐渐收尖。
  float side=sign(p.x);
  float travel=clamp((f-15.)/47.,0.,1.);
  float height=mix(60.,2.,smoothstep(38.,82.,f))*mix(.15,1.,smoothstep(10.,22.,f));
  float center=46.+side*(65.-130.*travel);
  float t=(p.y-center)/height;
  float bow=abs(p.x)-52.+5.8*t*t-side*.085*height*t;
  if(f>10.&&f<78.&&abs(t)<1.&&abs(bow)<6.4*(1.-pow(abs(t),1.3))){
    gl_FragColor=vec4(.006,.174,.57,smoothstep(10.,12.,f)*(1.-smoothstep(70.,78.,f)));
    #include <colorspace_fragment>
    return;
  }
  if(abs(r-114.)<.65&&min(a.x,a.y)>94.){}
  else if(abs(r-104.5)<.58&&k<=reach+.4){}
  else if(abs(r-78.)<.55&&4.*r-k<=reach*.745+1.)c=vec3(.048,.36,.87);
  else if(r<104.){gl_FragColor=vec4(0.,0.,.001,.43);return;}
  else discard;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
