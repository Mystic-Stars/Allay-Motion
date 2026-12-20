// C319 斜插地图牌（docs/templates/tilted-map-tile.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str, fontOf } from '../../_lib/src/gui-kit';
import { containSize, coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform float x, y, angle, k;
uniform vec3 outline;
uniform vec2 extent;
uniform sampler2D letters;
uniform float rows;
float ink(float row, vec2 q, vec2 size) {
  vec2 uv=q/size+0.5;
  if (any(greaterThanEqual(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(letters,vec2(uv.x,(row+uv.y)/rows)).r;
}
vec4 picture(vec2 uv) {
  if (hasImage<0.5) return vec4(blank,1.0);
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}
// 相邻两条有向边向内平移，交点即圆心。只在切点之间取圆弧。
float roundedJoin(float a, float b, float cosine, float radius) {
  vec2 v=vec2(a,b)+radius;
  if (v.x<=cosine*v.y || v.y<=cosine*v.x) return max(a,b);
  return sqrt((dot(v,v)-2.0*cosine*v.x*v.y)/(1.0-cosine*cosine))-radius;
}
float maskDistance(vec2 q) {
  float upper=-28.94-0.0028125*pow(abs(q.x+5.0),2.0);
  float lower=41.75-0.00243*pow(abs(q.x+30.0),2.0);
  // 尾端下角比上角方，尾面比旧版更直。下弧在杆身中段略向外。
  float radius=mix(14.5,9.0,smoothstep(-24.0,18.0,q.y));
  float tail=-107.55-q.x-q.y*0.045;
  vec2 shaft=vec2(max(tail,q.x-35.0),max(upper-q.y,q.y-lower))+radius;
  float stem=length(max(shaft,0.0))+min(max(shaft.x,shaft.y),0.0)-radius;
  vec2 left=normalize(vec2(-1.0,0.012));
  vec2 up=normalize(vec2(0.71875,-1.0));
  vec2 down=normalize(vec2(1.003125,1.0));
  float a=dot(q-vec2(17.5,0),left);
  float b=dot(q-vec2(0,-93.75),up);
  float c=dot(q-vec2(0,107),down);
  float head=max(roundedJoin(a,b,dot(left,up),8.5),roundedJoin(a,c,dot(left,down),8.5));
  return min(stem,max(head,roundedJoin(b,c,dot(up,down),4.5)));
}
float bevel(vec2 q) {
  float lip=-11.56-0.0035*pow(abs(q.x+18.0),2.0);
  float shoulder=30.3+0.014*q.y;
  float upper=max(q.y-lip,q.x-shoulder);
  float lower=max(35.05-0.35*(q.x-20.0)-q.y,q.x-27.3-0.035*q.y);
  return 1.0-smoothstep(-0.55,0.55,min(upper,lower));
}
float maskAt(vec2 uv) {
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return picture(uv).a;
}
void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  vec2 q=rot2(-angle)*(p-vec2(x-320.0,y-180.0))/(zoom*k);
  if (max(abs(q.x),abs(q.y))>155.0) discard;
  vec4 c=vec4(0.0);
  if (hasImage<0.5) {
    float d=maskDistance(q);
    vec3 face=mix(blank,blank*0.56+vec3(0.0,0.0075,0.015),bevel(q));
    // 白纸上缘露出窄灰边，正面的暗带只沿杆身和两处肩角延伸。
    float backing=1.0-smoothstep(9.8,10.9,maskDistance(q+vec2(1.9,1.3)));
    float white=1.0-smoothstep(9.8,10.8,d);
    vec3 ink=mix(face,outline,smoothstep(-0.1,0.8,d));
    c=straight(over(pm(ink,white),vec4(0,0,0,0.24*backing)));
  } else {
    vec2 uv=q/extent+0.5;
    float border=0.0;
    for (int i=0;i<16;i++) {
      float a=float(i)*0.392699;
      vec2 delta=vec2(cos(a),sin(a))/extent;
      border=max(border,max(maskAt(uv-10.3*delta),maskAt(uv-5.15*delta)));
    }
    vec4 tex=picture(uv);
    c=straight(over(pm(tex.rgb,maskAt(uv)),pm(outline,border)));
  }
  if (ink(0.0,q-vec2(-11,0),vec2(136,20))>0.0 && c.a>0.0) c.rgb=outline;
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    const box = containSize(pic?.aspect ?? 1, 227, 174);
    // 文字只在初始化时光栅化。逐行裁掉上下空白，保留空行的索引。
    const lines = [str(params.caption, '')];
    const letters = makeTextAtlas(ctx, lines, fontOf(params.font));
    const uniforms = {
      fit: { value: Math.min(stage.width / 290, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      blank: { value: linearColor(ctx, params.blank, '#D7142A') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, pic?.aspect ?? 1) },
      x: { value: 0 },
      y: { value: 0 },
      angle: { value: 0 },
      k: { value: 0 },
      outline: { value: linearColor(ctx, params.outline, '#F2F2F2') },
      extent: { value: [box.width, box.height] },
      letters: { value: letters },
      rows: { value: lines.length },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = pose(f, num(params.tilt, 14), params.side === 'right');
        layer.mesh.visible = visible && p.visible && frame < SEG.outEnd + 0.5;
        uniforms.x.value = p.x;
        uniforms.y.value = p.y;
        uniforms.angle.value = p.angle;
        uniforms.k.value = p.k;
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
