// C311 下落挂画（docs/templates/descending-blind.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform float angle, x, y, inset;
vec4 picture(vec2 uv) {
  if (hasImage<0.5) {
    vec2 edge=min(uv,1.0-uv)*vec2(222,234);
    return vec4(blank,1.0-smoothstep(0.8,1.6,min(edge.x,edge.y)));
  }
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  float travel=1.0+max(0.0,uStage.y/fit-360.0)/500.0;
  vec2 q=rot2(-angle)*(p-vec2(x-320.0,(y-185.0)*travel+5.0))/zoom;
  vec2 uv=q/(vec2(222,234)*inset)+0.5;
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) discard;
  vec4 c=picture(uv);
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    const uniforms = {
      fit: { value: Math.min(stage.width / 328, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#B93C31') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 222 / 234) },
      angle: { value: 0 },
      x: { value: 0 },
      y: { value: 0 },
      inset: { value: 1 - (num(params.border, 6) - 6) / 111 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f, num(params.drop, 84), num(params.swing, 5));
        layer.mesh.visible = visible && p.visible;
        uniforms.f.value = f;
        uniforms.angle.value = p.angle;
        uniforms.x.value = p.x;
        uniforms.y.value = p.y;
      },
      dispose() { layer.dispose(); },
    };
  },
};
export default template;
