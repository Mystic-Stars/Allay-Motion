export const header = /* glsl */ `
varying vec2 screen;
uniform vec2 size;
uniform vec3 ink;
uniform float checkSize,low;
void main(){
  vec2 p=(screen-.5)*size;
  vec2 q=abs(p)-size*.5+vec2(18.);
  float d=length(max(vec2(0),q))+min(0.,max(q.x,q.y))-11.;
  if(d>6.)discard;
  vec2 cell=floor((p+vec2(1.,0.))/checkSize);
  float value=1.-mod(cell.x+cell.y,2.);
  float inside=1.-smoothstep(-.86,.86,d);
  gl_FragColor=vec4(ink*mix(low,1.,value)*inside,max(inside,.39*exp(-max(0.,d)*.55)));
}`;
export const column = /* glsl */ `
varying vec2 screen;
uniform float bottom;
void main(){
  if(screen.y*238.-119.>bottom)discard;
  vec2 p=screen*vec2(114,238)-vec2(13,13);
  vec2 q=abs(p-vec2(44,106))-vec2(38,100);
  float d=max(max(q.x,q.y)-6.,min(q.x,q.y)-2.);
  if(d>0.){
    gl_FragColor=vec4(0.,0.,0.,.37*exp(-.072*d*d));return;
  }
  float g=.0;
  if(d< -2.)g=(p.x<7.||p.y<7.)?1.:p.x>=82.||p.y>204.?.09:.59;
  vec2 t=p-vec2(23,20);
  if(t.x>=0.&&t.x<42.&&t.y>=0.&&t.y<168.){
    float y=mod(t.y,42.);
    g=t.x<2.1||y<2.1?.051:t.x>39.8||y>39.9?1.:.245;
  }
  gl_FragColor=vec4(vec3(g),1.);
}`;
export const cutout = /* glsl */ `
varying vec2 screen;
uniform float cut,width,frame;
uniform vec2 size;
void main(){
  vec2 p=(screen-.5)*size+vec2(320,180);
  float seam=cut+3.6+2.4*sin(p.x*.077+frame*.1)+1.8*sin(p.x*.126);
  bool covered=frame<12.5&&abs(p.x-319.)>width*.5;
  if(frame>230.){
    float dx=abs(p.x-321.);
    float tip=smoothstep(236.,237.,frame);
    seam=mix(seam,cut+.11*dx*dx,tip);
    covered=dx>.74*(239.-frame)*(239.-frame)+2.+2.*tip;
  }
  if(!covered&&p.y>=seam)discard;
  gl_FragColor=vec4(0.);
}`;
