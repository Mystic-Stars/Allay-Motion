// 纸窗的局部坐标，边卷覆盖在地图上面。所有贴图都由宿主按用户参数装载。
import type { SetupContext } from '@allay/template-sdk';
import { str } from './gui-kit';
import { GLSL_COMMON, shaderQuad } from './shader-kit';

const paper = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
uniform sampler2D uImage,uWood;
uniform bool uPhoto,uGrain;
uniform vec2 uPage,uPan;
uniform float uUnit,uRoll,uOpen,uFold,uCount,uZoom,uKind,uWoodY,uTilt,uInk;
// 程序地貌分层生成山林、冰雪、河流、海岛与中心集市。
vec3 terrain(vec2 p){
  vec2 v=floor(p*1.5)/1.5;
  float a=fbm(v*.017,8u);
  float b=rand2(ivec2(v),53u);
  float c=fbm(v*.07,51u);
  float r=length(v-vec2(-3.,6.));
  vec3 forest=mix(vec3(.016,.042,.024),vec3(.18,.286,.065),c);
  vec3 sea=mix(vec3(.015,.029,.089),vec3(.048,.113,.214),c);
  vec3 ground=a<.375?sea:forest;
  if(a>.625||abs(v.y)>.91*uPage.y*.5)ground=mix(forest,vec3(.86,.87,.89),smoothstep(.57,.72,a));
  if(uKind<.5){
    ground=r<211.-165.*(a-.45)?sea:ground;
    if(r<114.){
      ground=mix(vec3(.052,.105,.074),vec3(.32,.146,.041),a);
      vec2 tile=mod(v+11.,22.)-11.;
      float d=length(tile);
      if(d<6.&&rand2(ivec2(floor((v+11.)/22.)),13u)>.65)ground=vec3(.57,.42,.19)*(1.-d*.09);
      if(abs(r-105.)<1.7&&cos(atan(v.y,v.x)*62.)>.13)ground=vec3(.72,.65,.39);
      if(max(abs(v.x),abs(v.y))<14.)ground=vec3(.85,.64,.25)*(abs(abs(v.x)-abs(v.y))<2.?1.:.61);
    }
  }else if(uKind<1.5){
    ground*=vec3(.94,1.72,.82);
    if(a>.67) ground=vec3(.86,.75,.39);
  }else{
    if(a>.585||v.y>72.+a*62.)ground=vec3(.81,.84,.91);
    if(abs(a-.438)<.021)ground=sea;
    if(c<.37)ground*=.21;
  }
  return ground*(.68+.62*b)*(.45+.92*c);
}
void main(){
  vec2 p=(vUv-.5)*uStage/uUnit;
  p.y=-p.y;
  vec2 q=rot2(uTilt)*vec2(p.x,p.y-uPan.y);
  vec2 b=uPage*.5;
  float roll=uRoll;
  float w=b.x*uOpen;
  float d=max(abs(q.x)-w,abs(q.y)-b.y);
  float chip=floor(rand2(ivec2(floor(q/13.)),91u)*3.)*3.;
  vec4 result=vec4(0.);
  if(uWoodY>-1000.&&p.y<uWoodY+.042*p.x){
    vec2 tile=vec2(p.x,-p.y+uWoodY)/263.;
    vec4 wood=textureGrad(uWood,fract(tile),dFdx(tile),dFdy(tile));
    vec3 plank=mix(vec3(.25,.124,.048),wood.rgb*1.45,uGrain?wood.a:0.);
    result=vec4(plank*(1.-.6*smoothstep(.37,1.36,length(p/vec2(320.,180.)))),1.);
  }
  vec2 curl=vec2(abs(q.x)-w-roll*.5,q.y);
  float tube=max(abs(curl.x)-roll*.5,abs(q.y)-b.y-15.);
  float shadow=1.-smoothstep(-4.,15.,min(d,roll>0.?tube:d)-q.y*.045);
  result=over(pm(vec3(.014,.009,.003),shadow*.77),result);
  if(d+chip<0.&&w>0.){
    vec3 rgb=d+chip< -5.?vec3(.65,.50,.30):vec3(.30,.225,.142);
    float inner=max(abs(q.x)-w+(roll>0.?0.:13.),abs(q.y)-b.y+13.);
    if(inner+chip<0.){
      // 卷轴只改变露出的纸窗宽度。折页展开时才拉伸图面。
      vec2 a=roll>0.?q:vec2(q.x/max(.01,uOpen),q.y);
      float f=fract((a.x/uPage.x+.5)*uCount);
      vec2 v=a/uZoom+vec2(uPan.x,0.);
      vec2 size=max(vec2(textureSize(uImage,0)),vec2(1.));
      vec2 uv=.5+vec2(v.x,-v.y)/(size*max(uPage.x/size.x,uPage.y/size.y));
      vec4 image=texture2D(uImage,clamp(uv,0.,1.));
      vec3 base=uPhoto?mix(rgb,image.rgb,image.a):terrain(v);
      float ink=clamp((uInk*1.3-.6*fbm(a*.03,37u))*6.,0.,1.);
      rgb=mix(rgb,base,ink);
      if(q.x>w-uFold*(b.y-abs(q.y))*2.)rgb=vec3(.69,.52,.32);
      rgb*=1.-uFold*.47*abs(2.*f-1.);
    }
    result=vec4(rgb,1.);
  }
  if(roll>0.&&tube+chip*.65<0.){
    float light=1.-.74*pow(abs(curl.x*2./roll),1.7);
    float grit=fbm(floor(q*.4)*.14,4u);
    vec3 color=vec3(.43,.27,.127)*light*(.62+.61*grit);
    if(tube+chip*.5>-4.||abs(q.y)>b.y+4.)color*=.27;
    result=vec4(color,1.);
  }
  gl_FragColor=straight(result);
}`;

export async function mapPaper(ctx:SetupContext,width:number,height:number,kind:number,wood:boolean){
  const id=str(ctx.params.map,'').trim();
  const image=id?await ctx.resources.texture(id,{optional:true}):null;
  const woodId = wood ? str(ctx.params.wood, '').trim() : '';
  const plank = woodId ? await ctx.resources.texture(woodId, { optional: true }) : null;
  const {stage,THREE}=ctx;
  const unit=Math.min(stage.width/640,stage.height/360);
  const u={uUnit:{value:unit},uPage:{value:new THREE.Vector2(width,height)},uKind:{value:kind},
    uPan:{value:new THREE.Vector2()},uRoll:{value:0},uOpen:{value:1},uInk:{value:1},uFold:{value:0},uCount:{value:1},
    uZoom:{value:1},uTilt:{value:0},uWoodY:{value:-1200},uImage:{value:image},uPhoto:{value:!!image},uWood:{value:plank},uGrain:{value:!!plank}};
  const sheet=shaderQuad(ctx,{fragment:paper,uniforms:u,renderOrder:-600});
  return {sheet,u,unit};
}
