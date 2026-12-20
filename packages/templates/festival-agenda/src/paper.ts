import { GLSL_NOISE } from '../../_lib/src/shader-kit';
import { PAGE } from './layout';

// 符文由笔画构成。点和折角用相同粗细，图标出现后仍能透过空隙看到纸面上的墨迹。
export const fragment = `
${GLSL_NOISE}
varying vec2 vPos;
uniform float frame,fit;
uniform vec3 silk,paper,slot;
uniform float size,x,y;
uniform vec2 ends[6],widths[6];
uniform float hidden[6];
const float pitch=${PAGE.pitch};
const float upper=${PAGE.upper}.0, lower=${PAGE.lower}.0;
const float pageWidth=${PAGE.halfWidth}.0, pageHeight=${PAGE.height}.0;
float stroke(vec2 p, float x0,float y0,float x1,float y1){
  vec2 a=vec2(x0,y0),d=vec2(x1,y1)-a;
  vec2 r=abs(p-a-d*clamp(dot(p-a,d)/max(dot(d,d),.001),0.,1.));
  return 1.-smoothstep(1.24,1.96,max(r.x,r.y));
}
float ell(vec2 p){return max(stroke(p,-6.,-8.,-6.,8.),stroke(p,-6.,8.,5.,8.));}
float hook(vec2 p){return max(stroke(p,-5.,-8.,5.,-8.),stroke(p,5.,-8.,5.,2.));}
float stair(vec2 p){return max(stroke(p,-3.,-7.,-3.,1.),max(stroke(p,-3.,1.,3.,1.),stroke(p,3.,1.,3.,8.)));}
float dotAt(vec2 p,float a,float b){return stroke(p,a,b,a,b);}
float rune(vec2 p,int id){
  if(id==0){p.x=abs(p.x)-6.;return max(dotAt(p,-2.,-8.),stair((p-vec2(0.,5.))*vec2(1.6,1.4)));}
  if(id==1)return max(max(ell(p-vec2(8.,0.)),dotAt(p,13.,-10.)),
    max(stroke(p,-14.,-6.,-14.,8.),dotAt(vec2(p.x,abs(p.y-1.)),-6.,4.)));
  if(id==2)return max(stroke(p,0.,-10.,0.,9.),max(stroke(p,-4.,9.,0.,9.),max(stroke(p,0.,-10.,6.,-10.),stroke(p,6.,-10.,6.,-6.))));
  if(id==3)return max(stroke(p,-12.,-1.,12.,-1.),dotAt(vec2(mod(p.x+4.,8.)-4.,p.y),0.,7.)*step(abs(p.x),10.));
  if(id==4)return max(stair(p-vec2(5.,0.)),stroke(vec2(p.x,abs(p.y)),-6.,3.,-6.,9.));
  if(id==5)return max(max(hook(p+vec2(10.,0.)),dotAt(p,-5.,9.)),max(stroke(p,1.,-8.,15.,-8.),max(stroke(p,1.,-2.,15.,-2.),stroke(p,8.,-2.,8.,8.))));
  if(id==6)return max(max(ell(p+vec2(8.,0.)),dotAt(p,-5.,-8.)),max(stroke(p,1.,8.,20.,8.),max(stroke(p,7.,-8.,7.,-2.),stroke(p,7.,-2.,18.,8.))));
  if(id==7)return max(stair(p-vec2(5.,0.)),max(ell(p+vec2(8.,0.)),dotAt(p,-5.,-8.)));
  if(id==8)return max(max(hook(p+vec2(11.,0.)),dotAt(p,-6.,9.)),max(stair(p-vec2(3.,0.)),stroke(vec2(p.x,abs(p.y)),13.,3.,13.,8.)));
  return max(max(hook(p+vec2(11.,0.)),dotAt(p,-6.,9.)),max(ell(p-vec2(8.,0.)),dotAt(p,14.,-8.)));
}
void main(){
 if(size<.001)discard;
 vec2 p=(vPos/fit*vec2(1.,-1.)-vec2(x-320.,y-180.))/size+vec2(0.,181.);
 float alpha=0.;vec3 c=vec3(0.);
 for(int i=5;i>=0;i--){
   float height=ends[i].y-ends[i].x;
   if(height<.25)continue;
   float dy=p.y-ends[i].x;
   float k=clamp(dy/height,0.,1.);
   float halfWidth=mix(widths[i].x,widths[i].y,k);
   float u=p.x/halfWidth;
   float room=min(dy,height-dy);
   float edge=min(i==0?204.-abs(u):halfWidth-abs(p.x),room);
   if(i==0){
     float knob=19.-abs(abs(u)-214.)-abs(dy-height*.5);
     edge=max(edge,min(knob,frame<24.?room:min(dy+12.,height-dy+12.)));
   }
   if(edge<0.){
     if(edge< -32.)continue;
     float shadow=.23*min(1.,height/20.)*exp(-edge*edge/136.);
     if(alpha<1.)alpha=max(alpha,shadow);
     else c*=1.-shadow;
     continue;
   }
   // 用透视除法还原纸面坐标。后页上沿已被裁掉，所以先补回遮住的部分。
   float v=(dy+hidden[i])/(height+hidden[i]);
   v*=widths[i].y/mix(widths[i].x,widths[i].y,v);
   vec2 uv=i==0?vec2(u,dy*81./height):vec2(u*pageWidth,v*pageHeight);
   float grain=rand2(ivec2(floor(uv/3.)),300u);
   float worn=rand2(ivec2(floor(uv/7.)),78u);
   float tooth=rand1(int(floor(uv.x/9.)),78u);
   float torn=step(.65,tooth)*4.5+step(.86,rand1(int(floor(uv.x/3.)),13u))*2.;
   float mottled=fbm(uv*.065,13u)+.16*(rand2(ivec2(floor(uv*vec2(.26,1.2))),42u)-.5);
   if(i==0){
     float hem=40.5-abs(uv.y-40.5);
     float bar=min(204.-abs(u)-4.*step(.64,worn),hem-torn*.78);
     if(bar<0.){
       if(abs(abs(u)-214.)+abs(dy-height*.5)>19.)continue;
       c=vec3(.032,.017,.007)*(.69+.39*grain)*mix(.68,1.38,step(0.,abs(u)-214.+dy-height*.5));
     }else{
       float weave=mod(floor((uv.x+uv.y)*.65),2.);
       float light=.37+.76*sin(3.14159*clamp(uv.y/81.,0.,1.));
       c=silk*(.935+.032*grain+.016*weave+.069*mottled)*light;
       c*=.78+.22*smoothstep(0.,5.,bar);
     }
   }else{
     float side=pageWidth-abs(uv.x),foot=pageHeight-uv.y;
     float wear=rand1(int(floor(uv.y/8.)),93u);
     float margin=min(side-4.*step(.64,wear)-grain,foot-torn);
     if(margin<0.)continue;
     float fiber=vnoise(uv*vec2(.13,.94),18u);
     float stain=fbm(uv*.15,64u);
     float weathered=1.-smoothstep(5.,23.,min(side,foot));
     c=paper*vec3(.92,.955,1.025)*(.51+.62*mottled+.12*grain+.16*fiber);
     c*=1.-weathered*(.12+.4*smoothstep(.54,.77,stain));
     c*=1.-.58*step(.79,worn)*step(margin,11.)*step(.37,grain);
     c*=.29+.71*smoothstep(0.,4.,margin);
     c*=1.-.26*smoothstep(123.,161.,uv.y);
     float column=floor(uv.x/pitch+2.5);
     bool second=uv.y>(upper+lower)*.5;
     vec2 cell=uv-vec2((column-2.)*pitch,second?lower:upper);
     float e=max(abs(cell.x),abs(cell.y));
     if(column>=0.&&column<5.&&e<28.5){
       float bevel=smoothstep(-26.,26.,cell.y+.16*cell.x);
       c=slot*(.49+.69*mottled+.14*grain+.18*fiber);
       if(!second)c*=.31+.94*bevel;
       int id=int(column)+(second?5:0);
       float glow=i==1?smoothstep(second?34.:29.,second?42.:38.,frame):0.;
       if(glow>0.&&e<22.)c=mix(c,vec3(.76,.57,.34),glow*rune(cell,id)*(.68+.2*bevel));
       if(e>21.6)c=mix(vec3(.58,.41,.45),vec3(.83,.68,.60),bevel)*(.89+.2*grain);
       if(e>24.9)c=slot*(.49+.34*grain+.5*bevel);
       if(e>26.8)c=mix(vec3(.056,.031,.034),vec3(.37,.26,.20),bevel);
     }
     float front=i==1?smoothstep(20.,36.,frame):0.;
     float exposure=mix(.57,.99,front);
     float shade=mix(.82,.46,front)*exp(-dy*.12);
     c*=exposure*(1.-shade);
   }
   alpha=1.;
 }
 gl_FragColor=vec4(c,alpha);
 #include <colorspace_fragment>
}`;
