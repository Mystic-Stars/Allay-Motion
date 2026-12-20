import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 墨迹在人物和文字下面，沿长轴散开。画幅变化时仍以 640 × 360 为内容坐标。
export const splash = `
varying vec2 screen;
uniform vec2 canvas;
uniform float frame, open, radius, edgeX;
uniform bool solid, exiting;
${GLSL_NOISE}
void main() {
  vec2 p=(screen-.5)*canvas+vec2(320.,180.);
  // 墨滴随背景遮罩入场，避免圆弧尚在画面左侧时，右侧透明区已经露墨。
  if (!solid && !exiting && length(screen*vec2(640.,360.)-vec2(edgeX-radius,181.))>radius) discard;
  vec2 q=(p-vec2(414.,160.))/vec2(169.,91.);
  if (abs(q.x)>1.34||abs(q.y)>1.55) discard;
  float rough=fbm(p*.065,271u)-.5;
  float ink=length(q)+rough*.8+.14*sin(atan(q.y,q.x)*27.)*smoothstep(.65,1.,length(q));
  float a=1.-smoothstep(.93,1.01,ink);
  a=max(a,1.-smoothstep(7.,9.,length(p-vec2(242.,203.))));
  if (a<.001) discard;
  float value=.0017+.004*smoothstep(40.,255.,p.y);
  gl_FragColor=vec4(vec3(value),a*open);
}`;

// 圆弧先从左向右刷入林地，人物独立入场。退场圆弧一次裁掉全部图层。
export const composite = `
uniform vec2 canvas;
uniform vec3 accent;
uniform float frame, radius, edgeX;
uniform bool exiting, painted, solid;
${GLSL_NOISE}
float glow(vec2 q,vec2 extent) {
  vec2 v=q/extent;
  return exp(-dot(v,v));
}
vec3 forest(vec2 p){
  float n=fbm(p/35.+vec2(.0009*frame,0.),17u);
  vec2 q=p+vec2(11.,19.)*(n-.5);
  float light=.037+.095*n;
  light+=.22*glow(q-vec2(205.,117.),vec2(98.,130.));
  light+=.76*glow(q-vec2(228.,119.),vec2(34.,56.));
  light+=.75*glow(q-vec2(261.,71.),vec2(19.,56.));
  light+=.61*glow(q-vec2(465.,259.),vec2(39.,36.));
  light+=.38*glow(q-vec2(0.,275.),vec2(69.,40.));
  float d=q.y-290.-.046*q.x;
  light*=1.-.43*smoothstep(268.,349.,p.y);
  light+=.28*exp(-d*d/135.)+.066*exp(-d*d/865.);
  float grain=step(length(mod(p+vec2(2.,5.),12.)-6.),1.4);
  light*=.78+.42*n-.31*grain;
  light*=.64+.36*smoothstep(0.,53.,min(p.y,360.-p.y));
  vec3 rgb=clamp(vec3(.009,.002,.012)+light*sqrt(accent)*vec3(1.,.34,1.15),0.,1.);
  return pow((rgb+.055)/1.055,vec3(2.4));
}
vec4 post(vec2 uv) {
  vec2 p=(uv-.5)*canvas*vec2(1.,-1.)+vec2(320.,180.);
  vec2 point=p;
  if (canvas.y>360.) point.y=(p.y-180.)*360./canvas.y+180.;
  if (canvas.x>640.) point.x=(p.x-320.)*640./canvas.x+320.;
  float dir=exiting ? -1. : 1.;
  float dist=length(point-vec2(edgeX-dir*radius,exiting ? 187. : 181.));
  float coverage=1.-smoothstep(radius-2.,radius+2.,dist);
  vec4 fg=texture(sceneColor,uv);
  float bgAlpha=(solid||exiting) ? 1. : (painted ? coverage : 0.);
  vec3 bg=forest(point);
  if (p.x<242.) {
    // 用实时模型的透明度向外描边；更换皮肤仍随关节运动。
    vec2 dx=vec2(1.8/canvas.x,0.),dy=vec2(0.,1.8/canvas.y);
    float border=max(max(texture(sceneColor,uv+dx).a,texture(sceneColor,uv-dx).a),
      max(texture(sceneColor,uv+dy).a,texture(sceneColor,uv-dy).a));
    fg.rgb=fg.rgb*1.2+.003*fg.a;
    fg.a=max(fg.a,.94*border);
  } else if(p.y>89.&&p.y<191.) {
    float t=smoothstep(297.,548.,p.x);
    fg.rgb*=mix(vec3(1.),accent,t);
  }
  float a=fg.a+bgAlpha*(1.-fg.a);
  vec4 result=vec4(fg.rgb+bg*bgAlpha*(1.-fg.a),a);
  return exiting ? mix(solid ? vec4(bg,1.) : vec4(0.),result,coverage) : result;
}`;
