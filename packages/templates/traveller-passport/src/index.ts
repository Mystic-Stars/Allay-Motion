// C188 旅人证件（docs/templates/traveller-passport.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str, fontOf } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG, nameRows } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo;
uniform vec3 tint;
uniform float k, angle, x, y;
uniform vec3 shadowPose;
uniform sampler2D letters, finePrint;
uniform float rows;
float ink(float row, vec2 q, vec2 size) {
  vec2 uv=q/size+0.5;
  if (any(greaterThanEqual(abs(uv-0.5),vec2(0.5)))) return 0.0;
  // 采样点限制在本行，避免空白第二行收到上行边缘的墨迹。
  bool fine=row==2.0 || row==3.0 || row==5.0;
  vec2 delta=vec2(0.24)/size;
  float halfStroke=(row<2.0 ? 0.56 : 0.32)/size.x;
  float result=0.0;
  for (int i=0;i<4;i++) {
    vec2 p=uv+delta*vec2(i<2 ? 1.0 : -1.0,i%2==0 ? 1.0 : -1.0);
    if (any(greaterThanEqual(abs(p-0.5),vec2(0.5)))) continue;
    vec2 at=vec2(p.x,(row+clamp(p.y,.0125,.9875))/rows);
    if (fine) result+=texture2D(finePrint,at).r;
    else {
      vec2 dx=vec2(halfStroke,0.0);
      result+=min(texture2D(letters,at-dx).r,texture2D(letters,at+dx).r);
    }
  }
  // 白字半覆盖处也要保留暗色底板，避免线性混色使小号笔画粘连。
  return pow(result*0.25,1.72);
}
vec4 picture(vec2 uv) {
  if (hasImage<0.5) return vec4(0.0);
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

// 分别积分两个方向的投影，卡角处由两个方向共同衰减。
float penumbra(float distanceOut, float sigma) {
  float t=clamp(distanceOut/sigma,-3.0,3.0);
  return 1.0/(1.0+exp(t*(1.5976+0.07057*t*t)));
}
void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  vec2 q=rot2(-angle)*(p-vec2(x-320.0,y-180.0))/(zoom*k);
  vec2 b=abs(q)-vec2(59.35,120.3);
  float d=length(max(b,0.0))+min(max(b.x,b.y),0.0)-10.7;
  // 入画时上边的投影略宽。停稳后横向比纵向多扩散约 1 像素。
  float enter=1.0-smoothstep(10.0,35.0,f);
  vec2 shadowDistance=abs(q-vec2(shadowPose.z,0.32-1.24*enter+0.75*smoothstep(9.0,12.0,f)*(1.0-smoothstep(18.0,22.0,f))))-vec2(69.7,130.7);
  float shadow=0.965*penumbra(shadowDistance.x,shadowPose.x)*penumbra(shadowDistance.y,shadowPose.y);
  vec4 c=vec4(0,0,0,shadow);
  if (d<=0.0) {
    float edgeLight=1.0-smoothstep(0.0,75.0,abs(q.x));
    float brightness=mix(0.90,0.61,smoothstep(-130.0,-55.0,q.y));
    brightness*=1.0-0.92*smoothstep(-42.0,55.0,q.y);
    vec3 col=tint*brightness+vec3(0.004,0.001,0.0);
    col+=vec3(0.012,0.086,0.045)*edgeLight*(1.0-smoothstep(-108.0,14.0,q.y));
    col+=vec3(0.008,0.065,0.044)*exp(-pow(abs(q.y+29.0)/27.0,2.0))*smoothstep(12.0,65.0,-q.x);
    col=mix(col,vec3(0.002,0.029,0.022),smoothstep(34.0,53.0,q.y));
    col=mix(col,vec3(0.002,0.014,0.012),smoothstep(71.0,112.0,q.y));
    col*=mix(vec3(1.0,0.96,0.89),vec3(1.0),smoothstep(-108.0,-48.0,q.y));
    col+=vec3(0.008,0.103,0.078)*edgeLight*exp(-pow(abs(q.y+106.0)/28.0,2.0));
    col+=vec3(0.008,0.023,0.02)*edgeLight*smoothstep(86.0,112.0,q.y);
    float right=smoothstep(20.0,65.0,q.x);
    col+=right*vec3(0.0004,0.019,0.009)*(1.0-smoothstep(-93.0,-73.0,q.y));
    col+=right*vec3(0.003,-0.022,-0.030)*exp(-pow(abs(q.y+48.0)/21.0,2.0));
    col+=vec3(0.0,0.012,0.008)*exp(-pow(abs(q.y-102.0)/7.0,2.0))*(1.0-smoothstep(55.0,66.0,abs(q.x)));
    // 整卡等比裁切。空槽透出底板，页脚及姓名不受不透明相片遮挡。
    vec4 pic=picture(q/vec2(139.4,261.4)+0.5);
    col=mix(col,blank,0.08*smoothstep(-120.0,-35.0,q.y)*(1.0-smoothstep(0.0,100.0,q.y)));
    col*=vec3(0.91,0.98,0.965);
    col=mix(col,pic.rgb,pic.a);
    col=mix(col,vec3(0.002,0.015,0.012),pic.a*0.78*smoothstep(36.0,109.0,q.y));
    if (q.y>112.0) {
      float gloss=exp(-pow(abs(q.x+19.0)/42.0,2.0));
      col=vec3(0.0036,0.0039,0.0042)+gloss*vec3(0.0031,0.0031,0.003);
    }
    float a=smoothstep(3.0,8.0,f);
    col=mix(col,vec3(1.0),a*max(0.56*ink(2.0,q+vec2(0,113.7),vec2(48,7.2)),ink(0.0,q+vec2(0.1,96.85),vec2(87.4,19.6))));
    col=mix(col,vec3(1.0),a*ink(1.0,q+vec2(0,74),vec2(85,19)));
    float m=max(0.69*ink(3.0,q-vec2(0.7,81.5),vec2(65.0,6.9)),ink(4.0,q-vec2(0.5,94.75),vec2(67,14.35)));
    col=mix(col,vec3(1.0),m*smoothstep(4.0,10.0,f));
    float seal=length(q-vec2(55.9,120.65));
    float stamp=(1.0-smoothstep(3.8,4.3,seal))*mix(0.39,0.9,smoothstep(2.4,3.1,seal));
    col=mix(col,vec3(0.47),max(0.68*ink(5.0,q-vec2(-30.15,119.55)+vec2(0.27*(q.y-119.95),0),vec2(57,8.2)),stamp));
    if (abs(q.x-55.9)<2.4 && abs(q.y-120.65)<0.65) col=vec3(0.03);
    float rim=1.0-smoothstep(-184.0,-65.0,q.x+q.y);
    col+=vec3(0.02,0.25,0.23)*rim*exp(d/3.8);
    col=mix(col,vec3(0.86,1,1),smoothstep(-3.55,-0.95,d)*rim);
    c=vec4(col,1.0);
  }
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.portrait);
    // 文字只在初始化时光栅化。逐行裁掉上下空白，保留空行的索引。
    const lines = [...nameRows(str(params.name, '')), str(params.label, ''), str(params.subtitle, ''), str(params.role, ''), num(params.serial, 27) === 27 ? str(params.footer, '') : '#' + String(params.serial).padStart(4, '0')];
    const font = fontOf(params.font);
    const letters = makeTextAtlas(ctx, lines.map((text, i) => [2, 3, 5].includes(i) ? '' : text), font);
    const finePrint = makeTextAtlas(ctx, lines.map((text, i) => [2, 3, 5].includes(i) ? text : ''),
      font.family === 'system:sans' ? { ...font, bold: false } : font);
    for (const atlas of [letters, finePrint]) {
      atlas.magFilter = ctx.THREE.LinearFilter;
      atlas.minFilter = ctx.THREE.LinearFilter;
    }
    const uniforms = {
      fit: { value: Math.min(stage.width / 212, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#087961') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 139.4 / 261.4) },
      tint: { value: linearColor(ctx, params.tint, '#09C6AB') },
      k: { value: 0 },
      angle: { value: 0 }, shadowPose: { value: [21.1, 20.4, 0.53] },
      x: { value: 0 }, y: { value: 0 },
      letters: { value: letters }, finePrint: { value: finePrint },
      rows: { value: lines.length },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.visible;
        uniforms.f.value = f;
        uniforms.k.value = p.scale;
        uniforms.angle.value = p.angle;
        uniforms.shadowPose.value = [p.shadowX, p.shadowY, p.shadowShift];
        uniforms.x.value = p.x;
        uniforms.y.value = p.y;
      },
      dispose() { finePrint.dispose(); letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
