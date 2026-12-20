// C297 方片拆图（docs/templates/tile-picture-break.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG, SIZE, SEAM } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform float gap, y, shake, gray, angle, rows, cols;
vec4 picture(vec2 uv) {
  if (hasImage<0.5) {
    vec2 edge=min(uv,1.0-uv)*vec2(284,160);
    return vec4(blank,1.0-smoothstep(0.8,1.6,min(edge.x,edge.y)));
  }
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

float seamAt(float t) {
  float seam=float(${SEAM[0][1]});
  ${SEAM.slice(1).map(([at, offset], i) => `seam=mix(seam,float(${offset}),clamp((t-float(${SEAM[i]![0]}))/float(${at - SEAM[i]![0]}),0.0,1.0));`).join(' ')}
  return seam;
}
void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  vec2 size=vec2(${SIZE[0]},${SIZE[1]});
  float travel=1.0+max(0.0,uStage.y/fit-360.0)/390.0;
  vec2 local=p/zoom-vec2(shake,(y-100.0)*travel);
  vec4 c=vec4(0.0);
  float shadow=0.0;
  for (int j=0;j<2;j++) {
    float signX=j==0 ? -1.0 : 1.0;
    vec2 q=rot2(-angle*signX)*(local-vec2(signX*(gap+71.0),0.0))+vec2(signX*71.0,0.0);
    vec2 uv=q/size+0.5;
    float seam=seamAt(1.0-abs(mod(uv.y*rows/4.0,2.0)-1.0))*6.0/cols;
    float side=signX*(q.x-seam);
    vec2 d=abs(q)-size*0.5;
    float outside=max(d.x,d.y);
    if (side>=0.0 && outside<8.0 && outside>0.0) {
      // 只由相邻图像的不透明边缘投影，透明图片不留下实心矩形。
      float edgeAlpha=hasImage<0.5 ? 1.0 : picture(clamp(uv,vec2(.001),vec2(.999))).a;
      shadow=max(shadow,edgeAlpha*.29*exp(-outside*.44));
    }
    if ((side<0.0 || (side==0.0 && j==0)) || outside>0.0) continue;
    vec4 tex=picture(uv);
    tex.rgb=mix(tex.rgb,vec3(luma(tex.rgb)),gray);
    float tear=smoothstep(0.0,6.0,gap)*(1.0-smoothstep(0.5,2.1,side));
    tex.rgb=mix(tex.rgb,vec3(0.95),tear);
    if (hasImage<0.5) tex.a=max(tex.a,tear);
    c=over(pm(tex.rgb,tex.a),c);
  }
  c=straight(over(c,vec4(0.0,0.0,0.0,shadow)));
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    const uniforms = {
      fit: { value: Math.min(stage.width / 418, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#7195AE') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, SIZE[0] / SIZE[1]) },
      gap: { value: 0 },
      y: { value: 0 },
      shake: { value: 0 },
      gray: { value: 0 },
      angle: { value: 0 },
      rows: { value: num(params.rows, 4) },
      cols: { value: num(params.cols, 6) },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) {
      if (frame === 64) clock.cue(frame, 'breakSound', 'breakVolume');
      else clock.cue(frame);
    }
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f, num(params.spread, 33));
        layer.mesh.visible = visible && p.visible;
        uniforms.f.value = f;
        uniforms.gap.value = p.gap;
        uniforms.y.value = p.y;
        uniforms.shake.value = p.shake;
        uniforms.gray.value = p.gray;
        uniforms.angle.value = p.angle;
      },
      dispose() { layer.dispose(); },
    };
  },
};
export default template;
