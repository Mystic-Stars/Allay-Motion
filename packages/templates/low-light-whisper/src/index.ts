// C195 暗处低语。底带、残影、发光和字面在同一个透明层内合成。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { laneHeight, lettering } from './brush';
import { CUES, glyphPose, LANES, SEG, sample } from './layout';
import { sampleEdges, SPANS } from './strip';

const template: TemplateModule = {
  setup(ctx) {
    const { params } = ctx;
    const clock = recipeClock(ctx, SEG);
    for (const frame of CUES) clock.cue(frame);
    const font = fontOf(params.font);
    const letters = lettering(ctx, str(params.line, '').trim(), font);
    if (!letters) return { duration: clock.duration, cutTime: null, update: () => undefined };
    const rise = { value: 0 };
    const tear = { value: 0 };
    const scale = { value: 1 };
    const fade = { value: 1 };
    const drift = { value: 0 };
    const front = { value: 0 };
    const feather = { value: 1 };
    const strip = bool(params.strip, true);
    const edges = new Float32Array(2 * (SPANS + 1));
    const poses = new Float32Array(4 * LANES);
    const sheet = shaderQuad(ctx, {
      fragment,
      uniforms: {
        letters: { value: letters.texture },
        brush: { value: letters.brush },
        lineWidth: { value: letters.width },
        fit: { value: letters.fit },
        slant: { value: letters.brush ? 0 : font.italic ? .28 : .14 },
        fray: { value: num(params.fray, 3) },
        tone: { value: linearColor(ctx, params.tone, '#FF4947') },
        strip: { value: strip },
        shadow: { value: font.shadow !== false },
        edges: { value: edges }, poses: { value: poses },
        rise, tear, scale, fade, drift, front, feather,
      },
    });
    sheet.mesh.visible = false;
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const state = sample(f, letters.width);
        sheet.mesh.visible = visible && state.rise > 0 && state.fade > 0;
        rise.value = state.rise;
        tear.value = state.tear;
        scale.value = state.scale;
        fade.value = state.fade;
        drift.value = state.drift;
        front.value = state.front;
        feather.value = state.feather;
        if (strip) sampleEdges(state.f, state.shift * .76, edges);
        for (let i = 0; i < letters.centers.length; i++) {
          const { dx, dy, zoom, alpha } = glyphPose(state, i, letters.fit);
          const center = letters.centers[i]!;
          // 逆变换：从画面坐标回到字格。整行字体仍保留字距，限制其放大幅度。
          const size = letters.brush ? zoom : Math.min(zoom, state.scale);
          poses[4 * i] = dx + center * (1 - size);
          poses[4 * i + 1] = dy;
          poses[4 * i + 2] = size;
          poses[4 * i + 3] = alpha;
        }
      },
      dispose() {
        ctx.scene.remove(sheet.mesh);
        sheet.dispose();
        letters.texture.dispose();
      },
    };
  },
};
export default template;

const fragment = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
uniform sampler2D letters;
uniform bool strip, brush, shadow;
uniform float fray, lineWidth, fit, slant, tear, fade, drift, front, feather;
uniform vec3 tone;
uniform vec2 edges[${SPANS + 1}];
uniform vec4 poses[${LANES}];
vec4 layer = vec4(0.);
void paint(vec3 c, float a) { layer = over(pm(c, clamp(a, 0., 1.)), layer); }

// 样条决定毛边的大轮廓，碎屑随时间在原地起落。超宽画面向两侧镜像延伸。
vec2 edgeAt(float x) {
  float u = 1. - abs(mod(x / 640., 2.) - 1.);
  float k = u * ${SPANS}.;
  int i = min(int(k), ${SPANS - 1});
  float t = k - float(i);
  vec2 a = edges[max(0, i - 1)], b = edges[i];
  vec2 c = edges[i + 1], d = edges[min(${SPANS}, i + 2)];
  vec2 m = .5 * (c - a), n = .5 * (d - b);
  return b + t * (m + t * (3. * (c - b) - 2. * m - n + t * (2. * (b - c) + m + n)));
}

void backdrop(vec2 p, float width) {
  float x = p.x + 320.;
  float y = p.y + 180.;
  float leading = p.x + width * (.5 - front / 640.);
  if (y < 36. || y > 310. || leading < -feather - 15.) return;
  vec2 edge = edgeAt(x);
  float depth = min(y - edge.x, edge.y - y);
  if (depth < -15.) return;
  float cover = 1.;
  if (depth < 14.) {
    vec2 q = p + vec2(1.4, -2.2) * drift;
    float flecks = fbm(q / vec2(6.4, 5.6), 31u) - .5;
    float dust = rand2(ivec2(floor(p * 1.4)), 7u) - .5;
    float broken = depth + 14. * flecks + 2.8 * dust;
    cover = smoothstep(-.6, .6, broken);
  }
  if (leading < feather + 15.) {
    float dry = 26. * (fbm(p / 13., 71u) - .5) + 6. * (vnoise(p / 2., 91u) - .5);
    cover *= smoothstep(-feather, feather, leading + dry);
  }
  paint(vec3(7. / 255.), .88 * cover);
}

// 纹理行分开裁切，避免上一字的收笔、投影或暗光进入下一行。
vec4 stamp(vec2 p, int i, float lod) {
  vec2 box = vec2(float(textureSize(letters, 0).x), ${laneHeight}.);
  if (any(greaterThanEqual(abs(p), .5 * box - 1.))) return vec4(0.);
  vec2 uv = p + .5 * box + vec2(0., float(i) * box.y);
  return textureLod(letters, uv / vec2(textureSize(letters, 0)), lod);
}

void lettering(vec2 p) {
  p.y += 12.;
  if (abs(p.y) > 164. || abs(p.x) > .5 * lineWidth + 112.) return;
  float glow = 0., silhouette = 0., body = 0., depth = -5.;
  float amount = min(fray / 3., 1.8) * fit;
  for (int i = 0; i < ${LANES}; i++) {
    vec4 pose = poses[i];
    if (pose.w <= 0.) continue;
    vec2 q = (p - pose.xy) / pose.z;
    q.x += slant * q.y;
    float lod = max(brush ? 0. : .85 * fit, -log2(pose.z));
    vec4 mark = stamp(q, i, lod);
    if (shadow) {
      glow += .5 * mark.b * pose.w;
      vec2 offset = vec2(2.2, 8.4) * fit / pose.z;
      silhouette = max(silhouette, stamp(q - offset, i, max(.5, lod)).g * pose.w);
    }
    if (mark.r <= 0.) continue;
    // 毛边跟着笔走，错位仅作用于干笔，不撕开整行。
    float d = (mark.r - .5) * (brush ? 8. : 5.);
    // 远处细笔小于一个纹素时，距离场会被空白平均掉，转用本级实墨覆盖率。
    if (brush) d = mix(d, (mark.g - .5) * 1.65, smoothstep(.35, 2., lod));
    if (amount > 0. && abs(d) < 3.95) {
      float grain = rand2(ivec2(floor(q * 1.6)), 19u) - .5;
      float tooth = vnoise(q * vec2(.83, .53), 29u) - .5;
      float dry = brush ? 1. - mark.a : 0.;
      float split = rand1(int(floor(q.y / 2.)), 47u) - .5;
      d += amount * (1.8 * grain + 1.35 * tooth + dry * (2.6 * grain + 1.4 * split * tear));
    }
    depth = max(depth, d);
    body = max(body, smoothstep(-.75, .75, d) * pose.w);
  }
  vec3 rgb = sRGBTransferOETF(vec4(tone, 1.)).rgb;
  if (shadow) {
    paint(vec3(0.), .68 * silhouette);
    paint(rgb * rgb * rgb, .98 * glow);
  }
  // 实色笔心与浅色飞白的亮度分开，细笔锋保持可见。
  float light = max(rgb.r, max(rgb.g, rgb.b));
  float rim = .52 * exp(-.61 * max(0., depth));
  vec3 ink = pow(rgb, vec3(1.16));
  paint(mix(ink, vec3(light), rim), body);
}
void main() {
  vec2 view = uStage / min(uStage.x / 640., uStage.y / 360.);
  vec2 p = (vUv - .5) * view * vec2(1., -1.);
  if (strip) backdrop(p, view.x);
  lettering(p);
  // 先在显示色域内完成笔触叠色，再一次性淡出整层。交给引擎的是线性直通颜色。
  gl_FragColor = sRGBTransferEOTF(straight(layer));
  gl_FragColor.a *= fade;
  #include <colorspace_fragment>
}`;
