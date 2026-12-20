// 三人片头的舞台光、矩形回纹和镜头后处理。所有长度以 640 × 360 为基准。
export const FIELD = `
varying vec2 screen;
uniform vec2 head;
uniform float rise, expandBy, shine, zoom;
uniform vec3 rim, base;

float frameDistance(vec2 p) {
  vec2 d=vec2(320.,180.)-abs(p-vec2(320.,180.))+vec2(expandBy,expandBy*.58);
  // 两个共用拐点的阶梯，内侧保留 13 × 13 的方孔。
  float line=min(max(abs(d.y-8.5),36.-d.x),max(abs(d.x-11.35),33.-d.y));
  float corner=abs(max(abs(d.x-17.7),abs(d.y-15.05))-6.45);
  float elbow=min(max(abs(d.x-37.35),abs(d.y-15.)-7.9),max(abs(d.y-21.5),abs(d.x-30.7)-8.1));
  float lower=min(max(abs(d.y-34.65),abs(d.x-17.65)-8.),max(abs(d.x-24.25),abs(d.y-28.)-8.1));
  return min(min(line,corner),min(elbow,lower));
}
float haze(vec2 p,vec2 radius) {
  vec2 d=p/radius;
  return exp(-dot(d,d));
}
void main() {
  vec2 p=screen*vec2(640.,360.);
  float dist=frameDistance(p);
  float stroke=1.-smoothstep(1.02,1.83,dist);
  float pink=.5+.5*cos(p.x*.0125+p.y*.021);
  vec3 border=rim*mix(vec3(.79,.44,.94),vec3(1.,1.04,1.),pink);
  vec2 q=p-vec2(320.,180.-rise);
  float nearFace=haze(p-head,vec2(5.3,5.9)*zoom);
  vec3 color=base*(.7+.4*haze(q,vec2(380.,230.)));
  color+=vec3(.006,.06,.068)*nearFace;
  color+=shine*(vec3(.055,.006,.063)*haze(q+vec2(0.,49.),vec2(204.,54.))
              +vec3(.038,.034,.042)*haze(q-vec2(0.,44.),vec2(205.,73.)));
  color+=.003*border*exp(-max(0.,dist)*.25);
  gl_FragColor=vec4(mix(color,border,stroke),1.);
}`;

// 利用整场深度找不透明前景。灯光在屏幕空间移动，保留原模型面明暗和透明外套。
export const FINISH = `
uniform vec2 span, head, flankL, flankR;
uniform vec3 costume, solidColor;
uniform float zoom, visor, wipe, bottom, streak, solid, lit, leftUnit, rightUnit;
vec3 grade(vec3 c,vec2 p) {
  float value=sqrt(max(0.,dot(c,vec3(.32,.55,.13))));
  vec2 d=(p-head)/zoom;
  vec2 dl=(p-flankL)/leftUnit;
  vec2 dr=(p-flankR)/rightUnit;
  // 青色剑锋和三叉戟保留物品本色，侧灯集中在躯干上。
  bool blade=c.g>c.r*1.55 && c.b>c.r*1.35 && c.g>.32;
  if(dl.y>-5. && abs(dl.x+.25*dl.y)<10. && dl.y<27. && p.x<head.x-5.*zoom){
    vec3 side=mix(vec3(.21,.003,.56),vec3(1.,.004,1.3),lit);
    if(!blade) c=mix(c,side*(.23+2.7*value*value)*(.75+.25*cos(dl.y*.22)),costume.y);
  } else if(dr.y>-5. && abs(dr.x-.24*dr.y)<10. && dr.y<27. && p.x>head.x+5.*zoom) {
    vec3 side=dr.y<1.?vec3(.36,.12,.17):vec3(1.9,.015,.028);
    if(dr.y>13.) side=vec3(.19,.074,.098);
    if(!blade && value<.82) c=mix(c,side*(.12+2.8*value*value),costume.z);
  } else if(abs(d.x)<14. && d.y>-9. && d.y<32.) {
    float y=d.y+.12*d.x;
    vec3 key=mix(vec3(.038,.75,1.27),vec3(.042,.81,.40),smoothstep(-3.,1.2,y));
    key=mix(key,vec3(.028,.108,.089),smoothstep(1.,6.3,y));
    key=mix(key,vec3(.005,.071,.11),smoothstep(10.,17.,y));
    key=mix(key,vec3(.42,.24,.056),smoothstep(22.,26.,y));
    // 保留皮肤的明暗级，头部下半段提前进入阴影。亮带随近景和水平转动一起偏移。
    float jaw=smoothstep(.65,2.3,y)*(1.-smoothstep(3.6,4.4,y));
    vec3 litColor=key*min(1.95,.15+2.75*value*value+.55*value);
    litColor*=1.-.16*jaw;
    litColor+=vec3(.022,.016,.013)*jaw;
    float band=(1.-smoothstep(1.06,1.5,abs(y-visor)))*(1.-smoothstep(3.5,4.24,abs(d.x+.55)));
    litColor+=band*vec3(1.4,1.64,1.7);
    c=mix(c,litColor,costume.x);
  }
  return c;
}
vec4 sampleStage(vec2 uv){
  vec2 p=(uv-.5)*vec2(span.x,-span.y)+vec2(320.,180.);
  if(any(greaterThan(abs(p-vec2(320.,180.)),vec2(320.,180.)))) return vec4(0.);
  vec4 s=texture(sceneColor,uv);
  if(texture(sceneDepth,uv).r<.9999 && s.a>.01) s.rgb=grade(s.rgb,p);
  return s;
}
vec4 post(vec2 uv){
  vec2 p=(uv-.5)*vec2(span.x,-span.y)+vec2(320.,180.);
  vec4 scene=sampleStage(uv);
  // 退出时沿镜头运动方向积分。保留快门子帧，再补原片长条状纵向虚影。
  if(streak>.2){
    vec4 sum=scene;
    for(int i=1;i<=6;i++){
      vec2 stepUv=vec2(0.,float(i)*streak/(6.*span.y));
      sum+=sampleStage(clamp(uv+stepUv,vec2(0.),vec2(1.)))+sampleStage(clamp(uv-stepUv,vec2(0.),vec2(1.)));
    }
    scene=sum/13.;
  }
  if(scene.a>0.){
    vec3 bloom=vec3(0.);
    for(int i=0;i<8;i++){
      float a=float(i)*2.399963;
      vec2 offset=vec2(cos(a),sin(a))*(1.5+float(i)*1.42)/span;
      bloom+=max(vec3(0.),texture(sceneColor,uv+offset).rgb-.15);
    }
    scene.rgb+=scene.a*bloom*.009;
  }
  float cover=(1.-smoothstep(wipe-165.,wipe+165.,p.x))*(1.-smoothstep(bottom-142.,bottom+142.,p.y));
  if(wipe<325. && scene.a>.0 && texture(sceneDepth,uv).r<.9999) {
    cover=max(cover,smoothstep(-170.,90.,wipe+130.));
  }
  scene*=cover;
  return scene+vec4(solidColor,1.)*(1.-scene.a)*solid;
}`;
