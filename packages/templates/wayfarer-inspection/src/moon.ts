import { GLSL_NOISE } from '../../_lib/src/shader-kit';

// 月边被两侧树影遮住，整片夜色随暗部一起显影。
export const moon = /* glsl */ `
varying vec2 screen;
uniform vec2 extent;
uniform vec3 accent;
uniform float zoom,frame;
${GLSL_NOISE}
void main() {
  vec2 q=(screen-.5)*extent/zoom+vec2(16.,6.);
  float h=fbm(q*.024+vec2(frame*.0007,0.),17u);
  float t=smoothstep(-101.,-38.,q.y);
  float crown=smoothstep(-9.,88.,q.y)*smoothstep(70.,146.,abs(q.x));
  float d=length(q)-175.+t*(h-.5)*24.+crown*(17.+16.*sin(q.y*.074));
  float rim=exp(-abs(d)*.064);
  float glow=exp(-abs(d)*.018);
  vec3 night=vec3(.006,.003,.004)+vec3(.013,.003,.005)*h+
    accent*(.045*glow+.68*rim);
  night*=1.-.55*smoothstep(216.,382.,length(q));
  vec3 light=vec3(.986,.841,.862)+accent*.06;
  gl_FragColor=vec4(mix(night,light,1.-smoothstep(-5.,3.,d)),1.);
}
`;

// 只给深度缓冲里的运行时模型打逆光。后处理输入输出均为线性预乘色。
export const exposure = /* glsl */ `
uniform vec2 extent;
uniform vec3 accent, levels;
uniform float deckY, bladeY, zoom;
uniform bool solid;
vec4 post(vec2 uv) {
  vec2 p=(vec2(uv.x,1.-uv.y)-.5)*extent+vec2(320.,180.);
  vec4 source=texture(sceneColor,uv);
  if(source.a<=0.) return vec4(0.);
  vec3 c=source.rgb/source.a;
  if(texture(sceneDepth,uv).r<.99999) {
    float l=dot(c,vec3(.2126,.7152,.0722));
    float metal=1.-smoothstep(11.,24.,abs(p.y-bladeY)/zoom);
    float shoulder=1.-smoothstep(15.,52.,abs((p.x-320.)/zoom+74.));
    float table=step(deckY-.5,p.y);
    float polish=exp(-abs((p.y-deckY)/zoom-12.)*.064);
    vec3 tint=vec3(.007,.002,.004)+c*.047+accent*(l*.18+.33*shoulder*smoothstep(110.,167.,p.y));
    tint=mix(tint,mix(c,vec3(l),.45)*.59+accent*.035,metal*smoothstep(.21,.51,l));
    tint=mix(tint,vec3(.009,.005,.006)+c*.091+accent*(.017+1.96*l)*polish,table);
    c=tint;
  }
  float value=max(c.r,max(c.g,c.b));
  float a=mix(levels.z,levels.y,smoothstep(.018,.25,value));
  a=mix(a,levels.x,smoothstep(.23,.8,value))*source.a;
  vec4 col=vec4(c*a,a);
  return solid ? col+vec4(.007,.003,.004,1.)*(1.-a) : col;
}
`;
