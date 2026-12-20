// C312 升台亮相（docs/templates/rising-easel.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform float angle, x, y, lip;
uniform vec3 shadow;
vec4 picture(vec2 uv) {
  if (hasImage<0.5) {
    vec2 edge=min(uv,1.0-uv)*vec2(260,260);
    return vec4(blank,1.0-smoothstep(0.8,1.6,min(edge.x,edge.y)));
  }
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  if (p.y>uStage.y*0.5/fit-lip) discard;
  float offset=y-182.0;
  float travel=1.0+max(0.0,uStage.y/fit-360.0)/510.0;
  vec2 q=rot2(-angle)*(p-vec2(x-320.0,2.0+offset*travel))/zoom;
  vec2 uv=q/260.0+0.5;
  if (any(greaterThan(abs(q),vec2(144)))) discard;
  // 空槽没有需要投影的主体，九次采样描边会在图窗外产生平行重影。
  if (hasImage<0.5) {
    if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) discard;
    gl_FragColor=picture(uv);
    #include <colorspace_fragment>
    return;
  }
  float shade=0.0;
  for (int i=-1;i<=1;i++) for (int j=-1;j<=1;j++) {
    vec2 r=uv+(vec2(i,j)*5.5-vec2(0,1.5))/260.0;
    if (all(lessThan(abs(r-0.5),vec2(0.5)))) shade+=picture(r).a/9.0;
  }
  vec4 c=pm(shadow*0.28,shade*0.52);
  if (all(lessThan(abs(uv-0.5),vec2(0.5)))) {
    vec4 img=picture(uv);
    c=over(pm(img.rgb,img.a),c);
  }
  c=straight(c);
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    const uniforms = {
      fit: { value: Math.min(stage.width / 320, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      blank: { value: linearColor(ctx, params.blank, '#254279') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 1) },
      angle: { value: 0 },
      x: { value: 0 },
      y: { value: 0 },
      shadow: { value: linearColor(ctx, params.tray, '#526366') },
      lip: { value: num(params.lip, 8) - 8 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = pose(f, num(params.rise, 72), frame);
        layer.mesh.visible = visible && p.visible && !p.cleared;
        uniforms.angle.value = p.angle;
        uniforms.x.value = p.x;
        uniforms.y.value = p.y;
      },
      dispose() { layer.dispose(); },
    };
  },
};
export default template;
