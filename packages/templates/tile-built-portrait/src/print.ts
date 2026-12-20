export const finish = /* glsl */ `
uniform vec2 canvas;
uniform vec3 accent, holes;
uniform float ring, iris, letterY, wordWidth, lift;
uniform sampler2D letters;
uniform bool solid, heavy;
uniform vec4 pitch;

float coverage(vec2 p) {
  // 对角线网格的两个相邻中心相距 45.5 px，洞径随离心距离改变。
  vec2 q = p - vec2(320., 180.);
  vec2 cell = abs(mod(q + 45.5, 91.) - 45.5);
  float diamond = 45.5 - abs(cell.x - cell.y);
  float r = length(q) * .01;
  float opening = dot(holes, vec3(1., r, r * r));
  if (holes.x < -15.) opening = -1.;
  float openAlpha = smoothstep(-.59, .59, diamond - opening);
  float cut = iris + max(0., length(canvas * .5) - 367.15) * smoothstep(280., 379., iris);
  return openAlpha * (1. - smoothstep(cut - .52, cut + .52, length(p - vec2(323.2, 172.1))));
}

float edge(float index) {
  // 31 格的圆，最外侧的竖边跨 11 格。斜角按格宽逐次退一格。
  if (index <= 5.) return 15.5;
  if (index <= 7.) return 14.5;
  if (index <= 9.) return 13.5;
  if (index <= 10.) return 12.5;
  if (index <= 11.) return 11.5;
  if (index <= 12.) return 10.5;
  if (index <= 13.) return 9.5;
  if (index <= 14.) return 7.5;
  if (index <= 15.) return 5.5;
  return -1.;
}

vec3 badge(vec2 p) {
  float sn = sin(ring), cs = cos(ring);
  vec2 q = mat2(cs, -sn, sn, cs) * (p - vec2(320., 180.));
  vec2 cell = abs(floor(q / 8.75 + .5));
  float inset = min(edge(cell.x) - cell.y, edge(cell.y) - cell.x);
  float d = length(q);
  float luminance = 1. - smoothstep(-160., 235., q.y + .87 * q.x);
  float top = 1. - smoothstep(-200., -87., q.y + .69 * q.x);
  float halo = exp(-abs(d - 109.) * .049);
  vec3 red = sqrt(accent);
  vec3 color = vec3(.004) + red * halo * .29;
  if (inset > 0. && inset != 1.5 && d > 66.) {
    float width = smoothstep(64., 102., d);
    float light = (.15 + .85 * luminance) * (.23 + .77 * width);
    color = mix(vec3(.19, .015, .05), red, min(1., light * 1.35));
    color = mix(color, vec3(1., .73, .83), top * .93);
    color *= .3 + .7 * smoothstep(-146., -29., -q.y - .28 * q.x);
  }
  return color;
}

vec3 dots(vec2 p) {
  // 两个角沿相同方向抬升。行中心距与斜率来自黄块的连通域质心。
  bool top = p.x > 320.;
  vec2 origin = top ? pitch.xy : pitch.zw;
  vec2 q = p - origin - vec2(0., lift);
  vec2 pixel = floor(q / 2.25) * 2.25 + 1.125;
  mat2 axes = mat2(31.8, 17.67, 17.67, -31.8);
  vec2 cell = round(axes * pixel / 1323.47);
  float rank = top ? cell.y : -cell.y;
  float width = clamp(6.84 + 6.68 * rank - .308 * lift, 0., 36.4);
  vec2 delta = pixel - axes * cell;
  vec2 local = axes * delta / 36.38;
  float extent = max(abs(local.x), abs(local.y));
  if (width < .8) return vec3(0.);
  float mask = 1. - smoothstep(width * .5 - .34, width * .5 + .34, extent);
  float gloss = 1. - smoothstep(-.46, .46, (delta.x * .36 + delta.y) / max(1., width));
  vec3 hue = mix(vec3(.54, .54, .045), vec3(1., 1., .72), gloss);
  float shine = exp(-max(0., extent - width * .5) * .132) * clamp(width * .005, 0., .18);
  return hue * (mask + shine);
}

vec3 nameplate(vec2 p) {
  if (wordWidth < 1.) return vec3(0.);
  vec2 uv = (p - vec2(16.5, letterY)) / vec2(wordWidth, 58.);
  vec2 outside = max(vec2(0.), abs(uv - .5) - .5);
  vec3 tint = sqrt(accent);
  vec3 aura = tint * .075 * exp(-length(outside * vec2(15., 7.)));
  if (any(greaterThan(outside, vec2(0.)))) return aura;
  // 从字体自身的笔画扩展一条窄高光，保留小写 y 的下伸。
  float a = texture(letters, uv).r;
  if (heavy) {
    vec2 d = vec2(1.2 / wordWidth, .024);
    a = max(a, texture(letters, clamp(uv - vec2(d.x, 0.), 0., 1.)).r);
    a = max(a, texture(letters, clamp(uv - vec2(0., d.y), 0., 1.)).r);
  }
  vec2 inset = vec2(.009, .029);
  float edgeLight = a - texture(letters, clamp(uv - inset, 0., 1.)).r;
  float shade = .5 + .5 * cos(uv.x * 25. - uv.y * 7.);
  vec3 fill = mix(vec3(1., .72, .84), tint, smoothstep(.04, .53, uv.y + shade * .16));
  fill *= 1. - .60 * smoothstep(.63, 1.13, uv.y + shade * .14);
  return mix(aura, fill + max(edgeLight, 0.) * .1, a);
}

vec4 post(vec2 uv) {
  vec2 p = (uv - .5) * vec2(1., -1.) * canvas + vec2(320., 180.);
  float alpha = coverage(p);
  if (alpha == 0. && !solid) return vec4(0.);
  vec3 bg = max(badge(p), dots(p));
  bg = max(bg, nameplate(p));
  vec4 person = texture(sceneColor, uv);
  vec2 stepUV = 1. / canvas;
  float bloom = 0.;
  if (p.x > 195. && p.x < 475.) {
    for (int i = 0; i < 8; ++i) {
      float angle = float(i) * .785398;
      vec2 d = vec2(cos(angle), sin(angle)) * stepUV;
      bloom += texture(sceneColor, uv + 10. * d).a * .033 + texture(sceneColor, uv + 23. * d).a * .016;
    }
  }
  bg += bloom * smoothstep(27., 135., p.y) * 1.55;
  vec3 light = person.rgb * 1.42 + vec3(.042) * person.a;
  vec3 rgb = pow(clamp(bg, 0., 1.), vec3(2.2)) * (1. - person.a) + light;
  return vec4(rgb * alpha, solid ? 1. : alpha);
}
`;
