import type { SetupContext } from '@allay/template-sdk';
import { str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, shaderQuad } from '../../_lib/src/shader-kit';
import { lakes } from './lakes';
import { borderPixels } from './border';

const fragment = /* glsl */ `
${GLSL_COMMON}
varying vec2 vUv;
uniform float uUnit, uScale, uZoom;
uniform vec2 uCenter;
uniform sampler2D uBorder, uImage;
void main(){
  vec2 p = ((vUv-.5)*vec2(uStage.x,-uStage.y)/uUnit-uCenter)/uScale;
  vec2 d = vec2(226.,137.)-abs(p);
  int col = int(clamp(floor(p.x+226.),0.,451.));
  int row = int(clamp(floor(p.y+137.),0.,273.));
  vec2 h = texelFetch(uBorder,ivec2(col,p.y<0.?0:1),0).rg*255.;
  vec2 v = texelFetch(uBorder,ivec2(row,p.x<0.?2:3),0).rg*255.;
  float edge = min(d.x-v.x,d.y-h.x);
  if(edge<0.){
    // 右下方约 6 像素的投影，左上方只有柔边。沿凹槽取阴影，避免整条黑带。
    vec2 shadow = min(vec2(226.,137.) - abs(p - vec2(5.,5.)), vec2(d.x-v.x,d.y-h.x)+5.);
    float inner = min(shadow.x,shadow.y);
    float shade = .28*smoothstep(-10.,3.,inner)+.36*smoothstep(-2.,1.,inner);
    gl_FragColor = vec4(0.,0.,0.,shade);
    return;
  }
  vec3 color = edge<4.6 ? vec3(.317,.239,.148) : vec3(.651,.503,.304);
  if(d.x>=v.y && d.y>=h.y){
    vec2 size = max(vec2(textureSize(uImage,0)),vec2(1.));
    vec2 uv = .5+vec2(p.x,-p.y)/(size*max(452./size.x,274./size.y)*uZoom);
    vec4 image = texture2D(uImage,clamp(uv,0.,1.));
    color = mix(color,image.rgb,image.a);
  }
  gl_FragColor = vec4(color,1.);
}`;

export async function paper(ctx: SetupContext) {
  const T = ctx.THREE;
  const id = str(ctx.params.map, '').trim();
  const user = id ? await ctx.resources.texture(id, { optional: true }) : null;
  const terrain = user ? null : lakes(ctx);
  const border = new T.DataTexture(borderPixels(), 452, 4, T.RGBAFormat);
  border.needsUpdate = true;
  const unit = Math.min(ctx.stage.width / 640, ctx.stage.height / 360);
  const u = { uUnit: { value: unit }, uScale: { value: 1 }, uZoom: { value: 1 },
    uCenter: { value: new T.Vector2() }, uBorder: { value: border }, uImage: { value: user ?? terrain } };
  const sheet = shaderQuad(ctx, { fragment, uniforms: u, renderOrder: -600 });
  return {
    unit, u, mesh: sheet.mesh,
    dispose() { sheet.dispose(); border.dispose(); terrain?.dispose(); },
  };
}
