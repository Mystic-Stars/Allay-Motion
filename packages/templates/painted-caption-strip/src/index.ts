// C162 渐染底签。底签、字距、各字生长和扫光使用同一参考时钟。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, str } from '../../_lib/src/gui-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { coverage, lettering } from './ink';
import { CELL, CUES, PLATE_HEIGHT, SEG, glint, glyphAt, layout, sample } from './layout';

const template: TemplateModule = {
  setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    const font = fontOf(params.font);
    const line = str(params.line, '').trim();
    const chars = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(line);
    const glyphs = Array.from(chars, ({ segment: text }) => {
      const source = ctx.text.rasterize({ text, size: 2, cells: 2, font });
      return lettering(text, source, font.family === 'minecraft:default' && !font.bold);
    });
    const row = layout(glyphs.map(g => g.width));
    const unit = row.fit * Math.min(stage.width / 640, stage.height / 360);
    const plateWidth = { value: 0 };
    const plateSize = new THREE.Vector2(row.plate + 4, PLATE_HEIGHT + 4);
    const plate = shaderQuad(ctx, {
      width: plateSize.x * unit,
      height: plateSize.y * unit,
      fragment: background,
      uniforms: {
        plateWidth,
        panel: { value: plateSize },
        height: { value: PLATE_HEIGHT },
        back: { value: linearColor(ctx, params.back, '#000000') },
      },
    });
    const stops = new THREE.Vector3();
    const from = linearColor(ctx, params.fromColor, '#EF2CF5');
    const to = linearColor(ctx, params.toColor, '#87FCFD');
    const letters = glyphs.flatMap((glyph, i) => {
      if (!glyph.height) return [];
      const { rgba, w, h } = coverage(glyph);
      const ink = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
      ink.minFilter = THREE.LinearFilter;
      ink.magFilter = THREE.LinearFilter;
      ink.needsUpdate = true;
      const center = row.centers[i]!;
      const left = .5 + (center - glyph.width * CELL / 2) / row.width;
      const right = left + glyph.width * CELL / row.width;
      const sweep = new THREE.Vector2();
      const opacity = { value: 0 };
      const uniforms = {
        ink: { value: ink },
        rangeX: { value: new THREE.Vector2(left, right) },
        stops: { value: stops },
        sweep: { value: sweep },
        fromColor: { value: from },
        toColor: { value: to },
        outline: { value: linearColor(ctx, font.outline, '#000000') },
        hasOutline: { value: !!font.outline },
        slant: { value: font.italic ? .22 : 0 },
        opacity,
      };
      const passes = (font.shadow === false ? [false] : [true, false]).map(shade => ({
        shade,
        quad: shaderQuad(ctx, {
          width: w * CELL * unit / 2,
          height: h * CELL * unit / 2,
          renderOrder: (shade ? 1 : 100) + i,
          fragment: letteringShader,
          uniforms: { ...uniforms, shade: { value: shade } },
        }),
      }));
      return [{
        update(f: number, state: ReturnType<typeof sample>, visible: boolean) {
          const pose = glyphAt(f, i, glyphs.length, center, row.width, state);
          sweep.set(glint(f, left), glint(f, right));
          opacity.value = pose.alpha;
          const y = pose.baseline - glyph.height * CELL * pose.size / 2;
          for (const { shade, quad } of passes) {
            const shift = shade ? 4.66 : 0;
            quad.mesh.visible = visible && pose.size > .005 && pose.alpha > 0;
            quad.mesh.position.set((pose.x + shift) * unit, -(y + shift) * unit, 0);
            quad.mesh.scale.setScalar(pose.size);
          }
        },
        dispose() {
          for (const { quad } of passes) {
            ctx.scene.remove(quad.mesh);
            quad.dispose();
          }
          ink.dispose();
        },
      }];
    });
    if (letters.length) for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const state = sample(f);
        plateWidth.value = state.plate * row.plate;
        plate.mesh.position.x = state.plateX * unit;
        plate.mesh.visible = visible && letters.length > 0 && state.plate > 0;
        stops.set(state.start, state.middle, state.end);
        for (const letter of letters) letter.update(f, state, plate.mesh.visible);
      },
      dispose() {
        ctx.scene.remove(plate.mesh);
        plate.dispose();
        for (const letter of letters) letter.dispose();
      },
    };
  },
};
export default template;

const background = /* glsl */ `
varying vec2 vUv;
uniform vec3 back;
uniform vec2 panel;
uniform float plateWidth, height;
void main() {
  vec2 p = (vUv - .5) * panel;
  float r = min(8.55, plateWidth * .27);
  vec2 q = abs(p) - vec2(plateWidth, height) * .5 + r;
  float d = length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r;
  float aa = max(.25, .58 * fwidth(d)) + .32 * (1. - smoothstep(1., 4., plateWidth));
  gl_FragColor = vec4(back, .56 * (1. - smoothstep(-aa, aa, d)));
  #include <colorspace_fragment>
}`;

const letteringShader = /* glsl */ `
varying vec2 vUv;
uniform sampler2D ink;
uniform vec2 rangeX, sweep;
uniform vec3 stops, fromColor, toColor, outline;
uniform bool shade, hasOutline;
uniform float opacity, slant;

void main() {
  vec2 dim = vec2(textureSize(ink, 0));
  vec2 p = vec2(vUv.x, 1. - vUv.y) * dim;
  p.x += slant * (p.y - .5 * dim.y);
  vec2 edge = floor(p + .5);
  vec2 q = edge + clamp((p - edge) / max(vec2(.4), fwidth(p)), -.5, .5);
  float a = texture2D(ink, q / dim).r;
  // 收紧半覆盖的外缘，细竖笔和间隙在小字号下仍分开。
  a = clamp((a - .115) / .885, 0., 1.);
  if (shade) {
    float blur = texture2D(ink, (p + 1.) / dim).g;
    float amount = 1. - (1. - .84 * a) * (1. - .61 * blur);
    gl_FragColor = vec4(0., 0., 0., amount * opacity);
  } else {
    float position = clamp((p.x - 6.) / (dim.x - 12.), 0., 1.);
    float x = mix(rangeX.x, rangeX.y, position);
    float lead = clamp((x - stops.x) / (stops.y - stops.x), 0., 1.);
    float tail = clamp((x - stops.y) / max(.01, stops.z - stops.y), 0., 1.);
    // 两端色在浅色交汇处相接。按整行位置调色，底签颜色不参与计算。
    vec3 first = pow(fromColor, vec3(1. / 2.2));
    vec3 last = pow(toColor, vec3(1. / 2.2));
    vec3 middle = max(first, last) - abs(first - last) * vec3(.012, .088, .08);
    vec3 color = mix(mix(first, middle, lead), last, tail);
    float border = 0.;
    float core = 1.;
    for (int i = 0; i < 4; i++) {
      vec2 direction = vec2(i == 0 ? 1. : i == 1 ? -1. : 0., i == 2 ? 1. : i == 3 ? -1. : 0.);
      float neighbor = texture2D(ink, (p + .83 * direction) / dim).r;
      core = min(core, neighbor);
      border = max(border, neighbor);
    }
    color *= 1. - .105 * core;
    float cap = texture2D(ink, (p - vec2(0., .82)) / dim).r;
    color = mix(color, vec3(1.), .12 * (1. - cap) * a);
    color = mix(color, vec3(1.), mix(sweep.x, sweep.y, position));
    vec3 surface = pow(clamp(color, 0., 1.), vec3(2.2));
    if (hasOutline) {
      surface = mix(outline, surface, a);
      a = max(a, border);
    }
    gl_FragColor = vec4(surface, a * opacity);
  }
  #include <colorspace_fragment>
}`;
