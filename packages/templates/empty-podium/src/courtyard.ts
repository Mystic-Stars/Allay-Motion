// 背景以 640 × 360 的远景坐标绘制。颜色常量使用 8 位 sRGB，输出前统一转为线性。
export const MOTES = {
  near: { cell: 46, drift: 16, radius: 2.15, density: .35 },
  far: { cell: 23, drift: 7, radius: 1.25, density: .31 },
} as const;

export const fullscreen = `
varying vec2 screen;
void main() {
  screen = vec2(uv.x, 1. - uv.y);
  gl_Position = vec4(position.xy, .99999, 1.);
}`;

const color = `
vec3 linearRGB(vec3 c) {
  c = clamp(c, 0., 1.);
  return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(vec3(.04045), c));
}`;
export const background = `
varying vec2 screen;
uniform vec2 canvas, jitter;
uniform vec4 face, rivals;
uniform vec3 presence;
uniform vec4 nearDust, farDust;
uniform float frame, seedPhase, glow, daylight, lift, dolly;
${color}

float hash(vec2 p) {
  vec3 a = fract(p.xyx * vec3(.1031, .103, .0973));
  a += dot(a, a.yzx + 33.33);
  return fract((a.x + a.y) * a.z);
}
float hill(vec2 p, vec2 width) {
  vec2 q = p / width;
  return exp(-dot(q, q));
}
float band(float x, float l, float r, float feather) {
  return smoothstep(l-feather,l+feather,x) * (1.-smoothstep(r-feather,r+feather,x));
}
float box(vec2 p, vec2 halfSize) {
  vec2 q = abs(p) - halfSize;
  return 1.-smoothstep(-.8, .8, max(q.x, q.y));
}

// 左边的阶梯檐有两处屋脊。檐口的踏面、阴面、边线和下方纵向凹槽共用同一高度。
vec3 parapet(vec2 p, vec3 wall) {
  float peak = p.x < 232. ? 174. : 301.;
  float x = p.x - peak;
  float h = (peak < 200. ? 18. : 3.) + 5.3 * floor(max(0., abs(x) - 15.) / 9.8);
  float y = p.y - h + .15 * x;
  float cap = band(p.x, 70., 365., 3.);
  float stepSide = mod(max(0., abs(x) - 15.), 9.8);
  float light = (.53 + .47 * smoothstep(-2., 3., -x)) * (.75 + .25 * hash(floor(p / 5.)));
  float rim = band(y, -.8, 3., 1.3) + .48 * band(y, 5., 6., 1.1);
  float seam = 1.-smoothstep(0., 2.2, stepSide);
  float trim = band(y, -1., 27., 1.5) * cap;
  vec3 slate = vec3(42., 49., 47.) + vec3(63., 65., 64.) * light * rim;
  slate += 10. * band(y, 17., 18., 1.4) + 12. * band(y, 25., 26., 1.2) - 6. * seam;
  float relief = mod(p.x, 23.);
  wall -= 9. * band(relief, 2., 17., 1.) * cap * band(y, 26., 78., 2.);
  wall += 8. * band(relief, 18., 21., 1.) * cap * band(y, 26., 75., 2.);
  wall = mix(wall, slate, trim);
  vec2 slit = p - vec2(308., 51.);
  slit.y += abs(slit.x) * .7;
  wall += vec3(12., 16., 24.) * box(slit, vec2(5., 19.));
  wall += vec3(24., 27., 29.) * box(slit + vec2(6., 1.), vec2(1., 19.));
  wall -= 13. * box(slit - vec2(9., 0.), vec2(3., 18.));
  return wall;
}

// 右侧斜梯有两条独立的石扶手。每阶的垂直面遮住下一阶，楼梯尽头接两座火盆。
vec3 staircase(vec2 p, vec3 wall) {
  vec2 a = p - vec2(504., 49.);
  a.y -= a.x * .21;
  float row = floor(a.y / 5.8);
  float x = a.x + 5.2 * row;
  float v = mod(a.y, 5.8);
  float flight = band(a.y, 0., 71., 2.);
  vec3 shade = mix(vec3(25., 23., 33.), vec3(56., 44., 60.), band(v, .3, 2.4, .8));
  shade *= .87 + .17 * hash(vec2(row, 2.));
  float rail = band(abs(x), 17., 29., 1.4);
  shade = mix(shade, vec3(48., 48., 46.) + 31. * band(v, 0., 2.3, 1.), rail);
  shade -= 9. * band(abs(x), 14., 18., 1.);
  wall = mix(wall, shade, flight * band(x, -29., 29., 1.4));
  float edge = p.y - (p.x - 474.) * .18;
  wall += vec3(20., 20., 16.) * band(edge, 30., 34., 1.8);
  wall -= 9. * band(edge, 36., 39., 1.);
  return wall;
}
vec3 brazier(vec2 q, vec3 wall) {
  vec2 iso = vec2(q.x, q.y - .17 * q.x);
  float bowl = abs(iso.x) + 1.4 * max(0., iso.y);
  wall += vec3(35., 23., 5.) * hill(q, vec2(29., 16.));
  wall = mix(wall, vec3(65., 61., 53.), box(iso - vec2(0., 8.), vec2(19., 3.8)));
  wall = mix(wall, vec3(30., 23., 23.), band(bowl, -3., 16., 1.) * band(iso.y, -3., 8., .8));
  float embers = hash(floor(iso / vec2(2.5, 2.)));
  float flame = box(iso + vec2(0., 3.), vec2(12., 1.5 + 5. * embers));
  return wall + vec3(108., 68., 19.) * flame * (.21 + .79 * embers);
}
vec3 courtyard(vec2 p) {
  vec2 bricks = vec2(p.x + 10. * floor(p.y / 9.), p.y);
  float stone = hash(floor(bricks / vec2(21., 9.)));
  float post = band(mod(p.x, 64.), 1., 10., 1.3);
  vec3 wall = vec3(33., 31., 34.) + 5. * stone - 6. * post;
  wall += vec3(12., 15., 14.) * hill(p - vec2(298., 20.), vec2(94., 65.));
  wall += vec3(11., 12., 9.) * hill(p - vec2(522., 24.), vec2(104., 38.));
  wall += vec3(18., 24., 39.) * box(p - vec2(429., 3.), vec2(7., 31.));
  wall += vec3(44., 32., 11.) * box(p - vec2(537., 2.), vec2(3., 13.));
  wall = parapet(p, wall);
  if (p.x > 375.) {
    wall = staircase(p, wall);
    wall = brazier(p - vec2(478., 25.), wall);
    wall = brazier(p - vec2(550., 41.), wall);
  }
  // 斜射天光经过墙心，左侧有遮住部分檐口的暗树冠。
  float ray = p.x + .48 * p.y - 419.;
  wall += vec3(35., 33., 29.) * hill(vec2(ray, p.y - 11.), vec2(39., 88.));
  wall += vec3(9., 9., 7.) * band(ray, -19., 17., 4.);
  if (p.x < 135.) {
    float leaves = hash(floor(p / vec2(6., 7.)));
    float cluster = hash(floor((p + vec2(8., 19.)) / 21.));
    float canopy = hill(p - vec2(-10., 34.), vec2(99., 75.));
    vec3 leaf = vec3(6., 13., 10.) + vec3(11., 20., 14.) * leaves * cluster;
    wall = mix(wall, leaf, smoothstep(.19, .58, canopy + .26 * cluster + .07 * leaves));
  }
  return wall;
}

// 每个格子各有一个随相机漂移的光点，格内随机位置留出足够的边距，越界时亮度已衰减到零。
float dust(vec2 p, vec4 spec, float layer) {
  vec2 q = (p + vec2(-.18, 1.) * frame * spec.y / 60.) / spec.x + seedPhase + layer;
  vec2 id = floor(q);
  float density = hash(id + 12.5);
  vec2 offset = vec2(hash(id), hash(id + 4.8));
  vec2 d = (fract(q) - (.16 + .68 * offset)) * spec.x / spec.z;
  d.x += .28 * d.y;
  float r = dot(d, d * vec2(1.55, .69));
  float pulse = .61 + .33 * sin(frame * .047 + offset.x * 53.);
  return (exp(-1.2 * r) + .12 * exp(-.18 * r)) * step(density, spec.w) * pulse;
}

void main() {
  vec2 p = screen * canvas;
  vec2 extra = canvas - vec2(640., 360.);
  vec2 q = (p - .5 * extra - jitter - vec2(320., 180.)) / dolly + vec2(320., 180.);
  vec2 back = q + vec2(0., extra.y * .35 + lift);
  float edge = smoothstep(300., 685., length((p - canvas * .5) * vec2(1.4, .72)));
  vec3 c = vec3(5., 4., 5.) + vec3(9., 8., 8.) * daylight;
  float horizon = 1. - smoothstep(49., 158. + .16 * extra.y, back.y);
  if (horizon > 0. && daylight > 0.) {
    vec3 stones = courtyard(back);
    c = mix(c, stones, daylight * horizon);
  }
  c += vec3(10., 9., 8.) * daylight * hill(back - vec2(319., 109.), vec2(147., 114.));
  float clearSky = smoothstep(55., 111., frame);
  c += vec3(6., 8., 5.) * clearSky * hill(back - vec2(277., 32.), vec2(99., 49.));
  c += vec3(6., 7., 8.) * daylight * hill(back - vec2(455., 38.), vec2(107., 63.));
  c *= 1. - .35 * edge;

  vec2 head = (p - face.xy) / face.z;
  float blue = hill(head - vec2(0., .22), vec2(.67, .53));
  float green = hill(head - vec2(-.03, .79), vec2(.83, .72));
  float aura = 1. + .43 * (1. - smoothstep(5., 12., frame));
  float bloom = (1. - smoothstep(5., 12., frame)) * hill(head, vec2(.38, .27));
  c += glow * presence.x * (aura * (vec3(29., 46., 65.) * blue + vec3(14., 69., 27.) * green)
    + vec3(216., 255., 255.) * bloom);
  c += glow * presence.y * vec3(23., 4., 38.) * hill(p-rivals.xy, vec2(84., 135.));
  c += glow * presence.z * vec3(25., 10., 11.) * hill(p-rivals.zw, vec2(84., 126.));
  float field = dust(q, nearDust, 0.) + dust(q, farDust, 7.7);
  c += vec3(32., 71., 50.) * field * smoothstep(52., 162., back.y);
  gl_FragColor = vec4(linearRGB(c / 255.), 1.);
}`;

export const finish = `
uniform vec2 canvas;
uniform vec4 face;
uniform float frame, lighting, glow, flash, splitDepth, plateDepth, lineGain;
uniform vec3 grading;
${color}
vec3 displayRGB(vec3 c) {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.)), vec3(1./2.4)) - .055, step(vec3(.0031308), c));
}

// 仅在最后三帧从整个场景的颜色与深度梯度取亮线，包含真实皮肤、兵器、台阶和浮尘。
vec4 outlineSample(vec2 uv) {
  vec3 c = texture(sceneColor, uv).rgb;
  float d = texture(sceneDepth, uv).r;
  return vec4(sqrt(max(c, vec3(0.))), d * 85.);
}
float outline(vec2 uv) {
  vec2 r = max(.55 / canvas, vec2(.5) / resolution);
  vec4 dx = outlineSample(uv + vec2(r.x, 0.)) - outlineSample(uv - vec2(r.x, 0.));
  vec4 dy = outlineSample(uv + vec2(0., r.y)) - outlineSample(uv - vec2(0., r.y));
  float g = sqrt(dot(dx, dx) + dot(dy, dy));
  return clamp((g - .012) * lineGain, 0., 1.);
}
vec4 post(vec2 uv) {
  if (frame < 1.5) {
    // 首个白光帧还能透出剪辑底片。仅返回直通白色对应的线性预乘值。
    float alpha = .887 * flash;
    return vec4(vec3(.982 * alpha), alpha);
  }
  if (lineGain > 0.) {
    float light = outline(uv);
    // 最后一帧的明线里还能辨认墙体和散光。只让远景的灰阶随轮廓一起抬升。
    float sky = step(.99999, texture(sceneDepth, uv).r);
    float haze = dot(displayRGB(texture(sceneColor, uv).rgb), vec3(.24, .63, .13));
    // 远景只在墙体高度保留底灰，避免光晕把人物周围的黑底抬亮。
    float wall = smoothstep(.58, .93, uv.y);
    float pedestal = max(0., haze - .046) * wall * (lineGain > 1. ? .94 : .14);
    return vec4(linearRGB(vec3(light + sky * pedestal)), 1.);
  }
  vec3 src = texture(sceneColor, uv).rgb;
  vec2 p = vec2(uv.x, 1. - uv.y) * canvas;
  float depth = texture(sceneDepth, uv).r;
  vec3 c = displayRGB(src);
  if (depth < .99999 && depth > plateDepth) {
    vec2 q = (p - face.xy) / face.z;
    q.y = (p.y - face.y) / max(face.w - face.y, 1.);
    float lum = dot(c, vec3(.24, .63, .13));
    float energy = smoothstep(.055, .54, lum);
    vec3 light;
    float amount;
    if (depth < splitDepth) {
      vec3 wash = mix(vec3(.21, .74, 1.), vec3(.14, 1., .49), smoothstep(.04, .73, q.y));
      wash.b += .17 * clamp(-q.x, 0., 1.);
      // 下颌背光与衣领不再共用额头的满强度绿光。横向距离按头宽归一，兼顾竖幅。
      float settled = smoothstep(10., 35., frame);
      float collar = (1. - smoothstep(.31, .49, abs(q.x))) * smoothstep(.95, 1.06, q.y)
        * (1. - smoothstep(1.19, 1.36, q.y));
      float falloff = 1. - .48 * smoothstep(.78, 1.14, q.y);
      falloff *= 1. - .57 * collar * settled;
      float shade = mix(.56 + .86 * energy, .32 + 1.04 * energy, settled * smoothstep(.44, .66, q.y));
      light = wash * shade * falloff;
      light += vec3(.06, .15, .17) * (1. - energy) * (1. - smoothstep(.53, .77, q.y));
      // 浅色高光在开场迅速收窄，亮部保留轮廓和脸部明暗。
      float spread = .135 + .45 * (1. - smoothstep(5., 12., frame));
      float halo = exp(-pow(abs(q.y - .305) / spread, 2.));
      light += vec3(1., 1.1, 1.1) * halo * (.72 + .67 * energy + 1.12 * (1. - smoothstep(5., 10., frame))) * glow;
      light += vec3(.0, .67, .75) * (1. - smoothstep(5., 15., frame));
      amount = grading.x;
    } else {
      float left = 1. - step(canvas.x * .5, p.x);
      vec3 violet = mix(vec3(.42, .008, 1.), vec3(.99, .01, 1.), smoothstep(60., 109., frame));
      vec3 side = mix(vec3(1., .046, .135), violet, left);
      float key = smoothstep(0., 1., p.y / (canvas.y * .83));
      light = side * (.55 + .85 * energy) * (1. - .27 * key);
      light += vec3(.24, .26, .23) * smoothstep(.44, .77, lum);
      // 右方保留原皮肤暗发、面部和鞋部明暗，避免红色染光吞没头与腿的轮廓。
      float upper = 1. - smoothstep(.35, .46, p.y / canvas.y);
      float lower = smoothstep(.49, .64, p.y / canvas.y);
      vec3 redLight = mix(vec3(.055, .026, .039), vec3(1., .035, .16), smoothstep(.12, .55, lum));
      redLight = mix(redLight, vec3(.98, .92, .94), smoothstep(.52, .68, lum));
      light = mix(light, redLight, (1. - left) * max(upper, lower));
      amount = mix(grading.z, grading.y, left);
    }
    c = mix(c, light, lighting * amount);
  }
  float reveal = smoothstep(4.45, 4.55, frame);
  float veil = 1. - reveal + .32 * reveal * (1. - smoothstep(5., 7.15, frame));
  c = mix(c, vec3(.992), flash * veil);
  return vec4(linearRGB(c), 1.);
}`;
