// 局部调光与径向拖影。取样的是本帧的真实实体、色带及字形，输入输出均为线性预乘颜色。
export const FINISH = /* glsl */ `
uniform vec2 boxView;
uniform vec3 topGain, leftGain, rightGain;
uniform float lidEdge, spread, wrapped;

vec4 sampleBox(vec2 uv) {
  vec4 s = texture(sceneColor, uv);
  if (wrapped == 0. || s.a < 0.001) return s;
  vec3 c = s.rgb / s.a;
  // 白字、金扣和红色带不受紫色表面的补光影响。
  float shell = smoothstep(0.006, 0.024, c.b - c.r) * smoothstep(0.01, 0.035, c.b - c.g);
  if (shell == 0.) return s;
  vec2 p = (uv - .5) * boxView;
  float depth = lidEdge + abs(p.x) * .5 - p.y;
  vec3 gain = depth < 0. ? topGain : (p.x < 0. ? leftGain : rightGain);
  vec3 ambient = depth < 0. ? vec3(.119,.013,.30) :
                 (p.x < 0. ? vec3(.030,.005,.074) : vec3(.022,.004,.05));
  // 压低盒身斑点的反差。盖沿向下约四分之一处的窄面背光。
  float shade = depth < 0. ? 1. : 1. - .24 * smoothstep(26., 30., depth) * (1. - smoothstep(49., 54., depth))
                                      - .18 * smoothstep(138., 195., depth);
  vec3 lit = mix(c, ambient, .47) * gain * shade;
  return vec4(mix(c, min(vec3(1.), lit), shell) * s.a, s.a);
}
vec4 post(vec2 uv) {
  if (spread < .001) return sampleBox(uv);
  vec2 ray = (uv - .5) * spread;
  vec4 sum = vec4(0.);
  for (int i = -5; i <= 5; ++i) {
    vec2 q = uv + ray * (float(i) / 10.);
    if (all(greaterThanEqual(q, vec2(0.))) && all(lessThanEqual(q, vec2(1.)))) sum += sampleBox(q);
  }
  return sum / 11.;
}
`;
