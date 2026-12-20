// C314 散点照片（docs/templates/picture-burst.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, edgeCorrection, pose, SEG, RING } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo, lid, front, sideFace;
uniform float hasBlock;
uniform vec2 centre;
uniform float blockHeight, vertical, smear, roll;
uniform vec4 ringGrid, edgeDelta;
uniform float exposure, shrink, blur, grid, angle, ringAngle, expansion, outerR, innerR;
uniform vec3 flash;
vec4 picture(vec2 uv) {
  if (hasBlock>0.5) {
    // 俯视三面投影。先在整张图上反解 UV，再让分裂格子复用同一投影。
    vec2 p=uv*vec2(130.0,144.0)-vec2(65.0,0.0);
    float slope=abs(p.x)*32.0/65.0;
    if (p.y<slope || p.y>144.0-slope) return vec4(0.0);
    if (p.y<64.0-slope) {
      vec2 top=vec2(p.y/64.0)+vec2(p.x,-p.x)/130.0;
      // 顶面与侧面相接的两条边分别对应纹理的下边和左边。
      vec4 lidColor=texture2D(lid,top.yx);
      float press=smoothstep(0.0,0.56,expansion);
      lidColor.rgb*=mix(vec3(0.96,0.90,1.11),vec3(0.67,0.78,0.97),press);
      lidColor.rgb+=vec3(0.0,0.008,0.014)*exposure*(1.0-press);
      lidColor.rgb*=vec3(0.9,0.85,0.9)+vec3(0.1,0.15,0.1)*smoothstep(28.0,63.0,f);
      lidColor.rgb+=vec3(0.0,0.013,0.008)*press;
      // 第一次白闪顶面偏暗，第二次膨胀时实拍顶面的绿蓝偏亮。
      float firstFlash=exposure*(1.0-smoothstep(85.0,100.0,f));
      lidColor.rgb*=mix(vec3(1.0),vec3(1.06,1.16,1.07),firstFlash);
      lidColor.rgb*=mix(vec3(1.0),vec3(1.04,0.84,0.90),smoothstep(88.0,118.0,f));
      return lidColor;
    }
    vec2 st=vec2(p.x<0.0 ? p.x/65.0+1.0 : p.x/65.0,1.0-(p.y-64.0+slope)/80.0);
    vec4 face=p.x<0.0 ? texture2D(front,st) : texture2D(sideFace,st);
    // 两侧受光不同，闪光时暗面也被照亮。
    float band=1.0-smoothstep(0.08,0.20,abs(face.r-face.g));
    float flashPeak=exposure*(1.0-smoothstep(90.0,104.0,f));
    face.rgb*=mix(p.x<0.0 ? 0.43 : 0.157,p.x<0.0 ? 0.64 : 0.27,exposure);
    face.rgb*=mix(vec3(0.93,0.67,1.09),vec3(1.13,1.16,1.055),band);
    face.rgb*=1.0+flashPeak*(p.x<0.0 ? -0.13 : 0.16);
    float press=smoothstep(0.0,0.9,expansion);
    face.rgb*=vec3(0.93,0.89,1.04)*mix(1.0,p.x<0.0 ? 0.75 : 0.83,press);
    float shake=smoothstep(87.0,123.0,f);
    float lower=smoothstep(86.0,118.0,p.y);
    vec3 sideTint=mix(vec3(1.14,0.85,0.91),vec3(1.27,0.92,1.02),lower);
    face.rgb*=mix(vec3(1.0),mix(sideTint,vec3(0.94,0.80,0.87),band),shake);
    face.rgb*=mix(vec3(0.91,0.88,0.9),vec3(1.0),smoothstep(32.0,62.0,f));
    if (p.x>0.0) face.rgb*=mix(vec3(1.0),vec3(0.98,0.89,0.91),flashPeak);
    face.rgb*=vec3(1.02,0.935,1.01);
    face.rgb*=mix(vec3(1.0),vec3(1.0,0.965,0.96),flashPeak);
    return face;
  }
  if (hasImage<0.5) return vec4(blank,1.0);
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

vec4 sampleBlock(vec2 point, vec2 extent, float split) {
  vec2 uv=rot2(-roll)*point/extent+0.5;
  if (any(greaterThanEqual(abs(uv-0.5),vec2(0.5)))) return vec4(0.0);
  vec2 tile=floor(uv*grid);
  vec2 sub=fract(uv*grid)-0.5;
  sub=rot2(angle*(rand2(ivec2(tile),31u)-0.5))*sub*(1.0+split*0.09);
  if (max(abs(sub.x),abs(sub.y))>=0.5) return vec4(0.0);
  vec4 sampleColor=picture((tile+0.5+sub)/grid);
  return pm(sampleColor.rgb,sampleColor.a);
}
bool ringCell(vec2 cell) {
  vec2 pixel=(cell+0.5)*${RING.step};
  float hole=length(pixel+vec2(${RING.offset * RING.step}));
  return length(pixel)<outerR && (innerR<=0.0 || hole>innerR);
}
// 内孔和外侧沿格子边界同时泛光。只测相邻白格，避免填满孔心或在拐角叠亮。
float rimLight(vec2 st) {
  vec2 here=floor(st);
  float nearest=225.0;
  for (int j=-1;j<=1;j++) for (int i=-1;i<=1;i++) {
    vec2 cell=here+vec2(float(i),float(j));
    if (!ringCell(cell)) continue;
    vec2 d=max(abs(st-cell-0.5)-0.5,vec2(0.0))*ringGrid.xy;
    nearest=min(nearest,dot(d,d));
  }
  return 0.14*exp(-0.0138*nearest)*(1.0-smoothstep(108.0,225.0,nearest));
}
void main() {
  vec2 q=vec2(vPos.x,-vPos.y)/(fit*zoom);
  vec4 c=vec4(0.0);
  float sweep=blur*smear;
  // 反解含快门拖尾的包围盒。白环露出的中心仍能看见两侧接缝。
  float spread=smoothstep(96.0,114.0,f)*(1.0-smoothstep(128.0,129.0,f));
  float width=130.0*(1.0+expansion)*shrink-1.23*sweep+spread*1.1;
  float height=blockHeight*vertical-smoothstep(119.0,126.0,f)*(1.0-smoothstep(128.0,129.0,f))*2.6;
  vec2 extent=max(vec2(1.0),vec2(width,height)+edgeDelta.zw);
  float travel=1.0+max(0.0,uStage.y/fit-360.0)/478.0;
  vec2 point=q-vec2(centre.x,centre.y*travel)-edgeDelta.xy;
  float split=smoothstep(129.0,132.0,f);
  if (shrink>0.0 && abs(point.x)<extent.x*0.65+12.0 && abs(point.y)<extent.y*0.7+12.0) {
    // 水平震颤在闪白前迅速增强，按快门开关将覆盖率与颜色一起积分。
    c=sampleBlock(point,extent,split);
    if (sweep>0.05) {
      for (int i=1;i<=4;i++) {
        // 震颤在横向之外也有纵向分量，第二次闪光时底边比顶面更柔。
        float amplitude=mix(0.18,0.34,smoothstep(107.0,128.0,f));
        float verticalStep=i==1 ? 0.82 : i==2 ? -1.0 : i==3 ? 0.38 : -0.27;
        vec2 delta=sweep*vec2(float(i)/4.0,verticalStep*amplitude);
        c+=sampleBlock(point+delta,extent,split)+sampleBlock(point-delta,extent,split);
      }
      c/=9.0;
    }
    c=straight(c);
    c.rgb*=0.92+exposure*1.54;
    c.rgb=mix(c.rgb,flash,0.006*exposure*exposure);
    c.a*=1.0-smoothstep(131.85,132.5,f);
  }
  if (outerR>0.0) {
    vec2 r=q-vec2(float(${RING.x}),0)-ringGrid.zw;
    vec2 st=rot2(-ringAngle)*r/ringGrid.xy;
    if (ringCell(floor(st))) c=vec4(flash*0.983,1.0);
    else if (length(r)<outerR+23.0) {
      float light=rimLight(st);
      c=straight(over(pm(flash,light),pm(c.rgb,c.a)));
    }
  }
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    const blockId = str(params.block, '');
    const block = !pic && blockId ? await ctx.resources.block(blockId, { optional: true }) : null;
    const uniforms = {
      hasBlock: { value: Number(!!block) },
      lid: { value: block?.faceTexture('up') ?? null },
      front: { value: block?.faceTexture('south') ?? null },
      sideFace: { value: block?.faceTexture('east') ?? null },
      fit: { value: Math.min(stage.width / 364, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#CE4234') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 130 / 144) },
      grid: { value: num(params.grid, 5) },
      centre: { value: [0, 0] },
      edgeDelta: { value: [0, 0, 0, 0] },
      angle: { value: 0 }, roll: { value: 0 },
      ringAngle: { value: 0 },
      blockHeight: { value: 144 }, vertical: { value: 1 }, smear: { value: 0 },
      ringGrid: { value: [RING.step, RING.step, 0, 0] },
      expansion: { value: 0 },
      exposure: { value: 0 }, shrink: { value: 1 },
      blur: { value: Number(params.motionBlur !== false) },
      outerR: { value: 0 },
      innerR: { value: 0 },
      flash: { value: linearColor(ctx, params.flash, '#FFFFFF') },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) {
      if (frame === 126) clock.cue(frame, 'burstSound', 'burstVolume');
      else clock.cue(frame);
    }
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = pose(f, num(params.force, 64), num(params.spin, 18), frame);
        layer.mesh.visible = visible && p.visible;
        uniforms.f.value = f;
        if (block && params.motionBlur !== false) uniforms.edgeDelta.value = edgeCorrection(f);
        uniforms.centre.value = [p.dx + p.boundsX, p.dy + p.boundsY];
        uniforms.roll.value = p.roll;
        uniforms.angle.value = p.angle;
        uniforms.ringAngle.value = p.ringAngle;
        uniforms.blockHeight.value = p.height;
        uniforms.vertical.value = p.vertical;
        uniforms.smear.value = p.smear;
        uniforms.ringGrid.value = p.ringGrid;
        uniforms.expansion.value = p.expansion;
        uniforms.shrink.value = p.shrink;
        uniforms.exposure.value = p.exposure;
        uniforms.outerR.value = p.outer;
        uniforms.innerR.value = p.inner;
      },
      dispose() { layer.dispose(); },
    };
  },
};
export default template;
