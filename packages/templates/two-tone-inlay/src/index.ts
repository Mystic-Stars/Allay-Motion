// C161 双色嵌字。字面、向消失点收缩的背面和软影分层绘制，重叠时投影始终在后。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { GLSL_COMPOSITE, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { bounds, inkField } from './ink';
import { CELL, CUES, SEG, layout, sample } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    const font = fontOf(params.font);
    const line = str(params.line, '').trim();
    const segments = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(line);
    const glyphs = Array.from(segments, ({ segment: text }) => {
      const bitmap = ctx.text.rasterize({ text, size: 2, cells: 2, font });
      return { bitmap, box: bounds(bitmap) };
    });
    const { centers, scale } = layout(glyphs.map(({ box }) => box.width / 2));
    const unit = scale * Math.min(stage.width / 640, stage.height / 360);
    const top = Math.min(32, ...glyphs.filter(g => g.box.height).map(g => g.box.top));
    const bottom = Math.max(...glyphs.map(g => g.box.top + g.box.height));
    const colors = [linearColor(ctx, params.upper, '#60FF39'), linearColor(ctx, params.lower, '#F68422')];
    const outline = linearColor(ctx, font.outline, '#080804');
    const letters = glyphs.flatMap(({ bitmap, box }, index) => {
      if (!box.height) return [];
      const field = inkField(bitmap, box);
      const map = new THREE.DataTexture(field.rgba, field.width, field.height, THREE.RGBAFormat);
      map.magFilter = THREE.LinearFilter;
      map.minFilter = THREE.LinearFilter;
      map.needsUpdate = true;
      const center = centers[index]!;
      const baseY = (2 * box.top + box.height - top - bottom) / 4;
      const panel = new THREE.Vector2(field.spanX * 10 + 24, field.spanY * 10 + 24);
      const size = { value: CELL };
      const opacity = { value: 0 };
      const depth = new THREE.Vector2();
      const uniforms = {
        ink: { value: map },
        span: { value: new THREE.Vector2(field.spanX, field.spanY) },
        panel: { value: panel },
        depth: { value: depth },
        size, opacity,
        tint: { value: colors[sample(0, index, glyphs.length).pair]! },
        outline: { value: outline },
        split: { value: num(params.split, .48) },
        slant: { value: font.italic ? .23 : 0 },
        glyph: { value: index },
      };
      const passes = (font.shadow === false ? [2] : [0, 1, 2]).map(pass => shaderQuad(ctx, {
        width: panel.x * unit,
        height: panel.y * unit,
        renderOrder: pass * 100 - index,
        fragment,
        uniforms: { ...uniforms, pass: { value: pass } },
      }));
      return [{
        update(f: number, visible: boolean) {
          const pose = sample(f, index, glyphs.length);
          const c = Math.cos(pose.angle);
          const s = Math.sin(pose.angle);
          const x = center + pose.dx - baseY * pose.size * s;
          const y = pose.dy + baseY * pose.size * c;
          const tx = -x * .043;
          const ty = 9.45 - y * .043;
          depth.set(tx * c + ty * s, ty * c - tx * s);
          size.value = Math.max(.1, pose.size);
          opacity.value = pose.opacity;
          for (const { mesh } of passes) {
            mesh.visible = visible && pose.opacity > 0;
            mesh.position.set(x * unit, -y * unit, 0);
            mesh.rotation.z = -pose.angle;
          }
        },
        dispose() {
          for (const pass of passes) {
            ctx.scene.remove(pass.mesh);
            pass.dispose();
          }
          map.dispose();
        },
      }];
    });
    if (letters.length) for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        for (const letter of letters) letter.update(f, visible);
      },
      dispose() {
        for (const letter of letters) letter.dispose();
      },
    };
  },
};
export default template;

const fragment = /* glsl */ `
${GLSL_COMPOSITE}
varying vec2 vUv;
uniform sampler2D ink;
uniform vec2 span, panel, depth;
uniform vec3 tint, outline;
uniform float size, opacity, slant, split, glyph, pass;

// 顶缘亮线、左上反光和底部的方形折射都随字形坐标转动。
vec3 enamel(vec2 p, vec3 field, float distanceIn) {
  vec2 normalized = p / (span - 10.) + .5;
  float y = normalized.y + .48 - split;
  float x = normalized.x;
  vec3 base = pow(tint, vec3(1. / 2.2));
  float light = .68 + .35 * (1. - smoothstep(.45, 1.08, y + .13 * (x - .5)));
  float top = .53 * (1. - smoothstep(-.1, .56, y + .13 * (x - .5)));
  float spec = 1. - smoothstep(.10, .43, y + .34 * x);
  vec2 cell = floor((p + (span - 10.) * .5) * 1.4);
  float facet = mod(cell.x + 3. * cell.y + glyph * 2., 7.);
  float streak = (1. - smoothstep(.2, .63, x)) * (1. - smoothstep(.15, .58, y));
  float shine = field.b * (.68 - .29 * clamp(y, 0., 1.));
  float glint = step(5., facet) * (.21 + .35 * streak);
  float warm = smoothstep(.04, .38, base.r - base.g);
  float cool = smoothstep(.04, .38, base.g - base.r);
  float lower = smoothstep(.73,.94,y);
  float band = 1. - smoothstep(.055,.20,abs(y - .42 + (x-.5)*.23));
  vec3 color = mix(base * light, vec3(1., 1., .88), top);
  color += vec3(.13, .19, .05) * (streak + glint);
  color += vec3(.04, .23, .04) * max(0., base.g - base.r) * (1. - .75 * x);
  color += vec3(.19, .20, .07) * glint * (1. + smoothstep(.58, .93, y));
  // 稳态时橙字有暖白斜线和下缘反光，绿色竖笔下端仍然明亮。
  color += warm * (vec3(.01,.135,.12) * band - vec3(.09,.066,.035) * smoothstep(.43,.61,y));
  color += lower * (cool * vec3(.12,.145,.063) + warm * vec3(.035,.045,.0));
  float flash = smoothstep(.34,.58,x) * (1. - smoothstep(.67,.89,x));
  color += warm * lower * flash * vec3(.3,.4,.17);
  color = mix(color, vec3(1.), clamp(shine + spec + streak * glint, 0., 1.));
  color *= .94 + .06 * smoothstep(0., .65, distanceIn);
  return pow(clamp(color, 0., 1.), vec3(2.2));
}
void main() {
  vec2 local = (vUv - .5) * panel * vec2(1., -1.);
  vec2 p = local;
  if (pass < .5) p -= depth * .55;
  else if (pass < 1.5) p -= depth;
  p.x += slant * p.y;
  float pixel = max(.25, fwidth(local.y));
  float stepSize = pass < .5 ? mix(8.3, size, .48) : pass < 1.5 ? .957 * size : size;
  p /= stepSize;
  vec2 uv = p / span + .5;
  if (any(lessThan(uv, vec2(0.))) || any(greaterThanEqual(uv, vec2(1.)))) discard;
  vec3 field = texture2D(ink, uv).rgb;
  float distanceIn = (field.r - .5) * 4.016 * stepSize;
  float a;
  vec3 rgb;
  if (pass < .5) {
    a = min(.9, field.g * 1.48) * smoothstep(0., 5., size);
    rgb = tint * .013;
  } else {
    float aa = max(.63, pixel * .66);
    float border = min(2.04, stepSize * 1.45);
    a = smoothstep(-border - aa, -border + aa, distanceIn);
    vec3 surface = pass < 1.5
      ? tint * (.039 + .039 * smoothstep(.0, 3.5, distanceIn))
      : enamel(p, field, distanceIn);
    rgb = mix(outline, surface, smoothstep(-aa, aa, distanceIn));
  }
  gl_FragColor = vec4(rgb, a * opacity);
  #include <colorspace_fragment>
}`;
