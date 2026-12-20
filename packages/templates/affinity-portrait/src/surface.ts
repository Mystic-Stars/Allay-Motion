// 参考片的远景只有离焦块面、透光口和地面光带。用解析距离、分形噪声和弧线计算，随强调色变色。
import { GLSL_NOISE } from '../../_lib/src/shader-kit';

export const mask = /* glsl */ `
varying vec2 screen;
uniform float open;
uniform vec2 size;
void main() {
  vec2 cell = size / 55.;
  vec2 p = floor((screen - .5) * 55. + .5) * cell;
  if (open >= 1. || length(p) < length(size * .5) * open) discard;
  gl_FragColor = vec4(0.);
}`;

export const landscape = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform vec2 size;
uniform vec3 accent;
uniform float frame, density, floorY, scale;
uniform bool solid;
float pool(vec2 p, vec2 center, vec2 spread) {
  vec2 q = (p - center) / spread;
  return exp(-dot(q,q));
}
float arch(vec2 p, vec2 center, vec2 extent, float blur) {
  vec2 d = abs(p - center) - extent;
  return 1. - smoothstep(-blur, blur, max(d.x,d.y));
}
void main() {
  vec2 p = (screen - .5) * size + vec2(320.,180.);
  vec2 q = p + vec2(0., (frame - 110.) * .004);
  float n = fbm(q * .038, 13u) - .5;
  float haze = fbm(q * .015 + vec2(0., frame * .0009), 301u) - .5;
  vec2 rough = q + vec2(18. * haze, 13. * n);
  float horizon = 277. + .048 * (p.x - 197.);
  float floorDist = p.y - horizon;
  float ambient = pool(p, vec2(344.,204.), vec2(273.,182.));
  float intensity = .032 + .232 * ambient + .046 * p.x / 640.;
  intensity += .08 * haze + n * .108;
  // 两处开口分别在左肩后和卷轴后，前景遮断下方。
  intensity += .23 * pool(rough,vec2(226.,135.),vec2(89.,161.));
  intensity += .16 * pool(rough,vec2(175.,90.),vec2(32.,34.));
  intensity += .12 * pool(rough,vec2(379.,107.),vec2(31.,26.));
  intensity += .23 * pool(rough,vec2(245.,21.),vec2(9.,29.));
  float beam = .94 * pool(rough,vec2(248.,130.),vec2(36.,39.))
             + .78 * pool(rough,vec2(270.,86.),vec2(21.,51.))
             + .22 * pool(rough,vec2(229.,117.),vec2(16.,21.));
  intensity += beam;
  intensity += .27 * arch(rough,vec2(447.,234.),vec2(17.,30.),6.)
             + .37 * arch(rough,vec2(440.,250.),vec2(24.,21.),8.)
             + .21 * arch(rough,vec2(436.,265.),vec2(29.,17.),8.);
  intensity += .19 * arch(rough, vec2(27.,262.), vec2(42.,19.),9.)
             + .18 * arch(rough, vec2(2.,244.), vec2(15.,23.),8.);
  float stone = max(arch(rough,vec2(535.,208.),vec2(58.,70.),7.),
                    arch(rough,vec2(63.,153.),vec2(85.,30.),7.));
  float grain = vnoise(floor(rough / vec2(43.,36.)),71u);
  intensity = mix(intensity, .08 + grain * .16 + .10 * n, stone * .8);
  float ground = .093 + .15 * ambient + .048 * n + .06 * haze;
  intensity = mix(intensity,ground,smoothstep(-7.,9.,floorDist));
  float stripe = exp(-pow(abs(floorDist - 3. + n*12.) / 15.,2.));
  intensity += stripe * (.27 + .5 * n) * pool(p,vec2(340.,280.),vec2(184.,98.));
  intensity += .15 * pool(rough,vec2(213.,246.),vec2(61.,69.));
  float vignette = smoothstep(.66,1.17,length((screen-.5)*1.58));
  intensity *= 1. - .4 * vignette;
  // 斜上和左下两道游丝，位置由时间和噪声唯一确定。
  float arc = 62. - .001 * (p.x - 390.) * (p.x - 390.) + haze * 22. + n * 6.;
  float wire = 315. + haze * 15. + n * 6.;
  intensity += .09 * (1. - smoothstep(.3, 1.8, abs(p.y-arc))) * smoothstep(310.,530.,p.x);
  intensity += .15 * (1. - smoothstep(.4, 1.9, abs(p.y-wire))) * (1. - smoothstep(95.,256.,p.x));
  vec3 tint = pow(accent,vec3(.45455)) * vec3(.80,.62,1.);
  vec3 rgb = tint * clamp(intensity,0.,1.) + vec3(.12,.07,.0) * beam;
  rgb += vec3(.3,.29,.0) * smoothstep(.94,1.48,intensity);
  float shadow = 1. - smoothstep(.955,1.02,length((p-vec2(322.,floorY))/(vec2(60.,12.)*scale)));
  rgb = mix(rgb, vec3(.039,.023,.095),shadow*.95);
  rgb = clamp(rgb,0.,1.);
  vec3 linear = mix(rgb / 12.92, pow((rgb+.055)/1.055,vec3(2.4)),step(.04045,rgb));
  gl_FragColor = vec4(linear, solid ? 1. : max(density,shadow*.84));
}`;

// 牌心固定，边缘按对侧深度收缩。符号由不等长短划生成，随底板裁切。
export const plaque = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform float height, skew, frame;
uniform vec3 accent;
void main(){
  vec2 p = (screen-.5) * vec2(162.,226.);
  p.y /= 1. - skew * p.x / 78.;
  vec2 t = abs(p);
  float d = min(78. - t.x, height * .5 - t.y);
  if (d < 0.) discard;
  float edge = 1. - smoothstep(.2,1.4,d);
  float inner = step(t.x,67.) * step(t.y, min(89.,height*.5-10.));
  float core = step(t.x,57.) * step(t.y, min(79.,height*.5-20.));
  vec3 c = vec3(.004,.0024,.008) * (1. - .65 * inner + .4 * core);
  c += accent * edge * mix(.09,.018,screen.x);
  vec2 u = vec2(t.x-43.,p.y+71.);
  float row = floor(u.y/14.);
  float bits = rand1(int(row) + (p.x<0.?13:0),51u);
  vec2 k = vec2(u.x,mod(u.y,14.)-7.);
  float bar = step(abs(k.x+1.5),5.) * step(abs(k.y+1.5),.9);
  float endCap = step(abs(k.x-sign(bits-.5)*4.),.9)*step(abs(k.y-1.),3.);
  float mark = step(abs(k.x+3.),2.5)*step(abs(k.y-3.),.8)*step(.6,bits);
  float runes = max(bar,max(endCap,mark)) * step(t.y,min(73.,height*.5-1.));
  c += accent * runes * (.095+.23*bits+.04*sin(row+frame*.02));
  gl_FragColor = vec4(c, .965);
}`;

export const scroll = /* glsl */ `
${GLSL_NOISE}
varying vec2 screen;
uniform float height;
void main(){
  vec2 p = (screen-.5) * vec2(188.,256.);
  float x = p.x / 86.;
  float y = p.y / (1. + .069*x);
  float a = height*.5 - abs(y);
  float rough = rand1(int(floor(y / 5.)), 12u);
  float edge = 84.7 + rough * 2.6;
  if (a < 0. || abs(p.x) > (a < 20. ? 90. : edge)) discard;
  float light = 1. - smoothstep(-.83,.9,x);
  vec3 c = vec3(.0005,.00028,.00094) + vec3(.003,.0022,.0042) * light;
  if (a < 19.) {
    float tooth = rand1(int(floor(p.x / 5.)),12u);
    float band = step(11. + 4.*tooth,a) * step(a,18.);
    c = vec3(.0008,.00055,.0015) + vec3(.025,.023,.03)*band*light;
  }
  gl_FragColor = vec4(c, .989);
}`;
