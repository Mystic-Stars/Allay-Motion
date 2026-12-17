// C306 装箱卷单（docs/templates/packing-scroll.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG } from './layout';
import { itemMap } from '../../_lib/src/split-item';
// 由两端轴的位置反推纸面可见区域。字和图案留在纸上，卷轴经过时自然遮住。
const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D letters;
uniform vec3 paper, ink;
uniform vec4 roll;
uniform float f, fit, zoom, lean;
uniform sampler2D first, mainItem, last;
// 按像素透明度沿局部斜轴投影侧面。
vec4 relief(sampler2D tex, vec2 uv) {
  for (int i=0;i<=6;i++) {
    vec2 at=uv+float(i)*vec2(-0.011,0.009);
    if (any(greaterThan(abs(at-0.5),vec2(0.5)))) continue;
    vec4 surface=texture2D(tex,at);
    if (surface.a>0.0) {
      surface.rgb*=i==0 ? 1.0 : 0.36-0.027*float(i);
      return surface;
    }
  }
  return vec4(0.0);
}
uniform vec3 defaultTint;
vec3 icon(vec3 c,sampler2D tex,vec2 pos,float size,float angle,vec3 dyeColor,float amount) {
  if (size<=0.0) return c;
  vec2 uv=rot2(angle)*vec2(pos.x,-pos.y)/size+0.5;
  if (any(greaterThan(abs(uv-0.5),vec2(0.62)))) return c;
  vec4 a=relief(tex,uv);
  float shade=clamp(luma(a.rgb)*1.7,0.1,1.0);
  a.rgb=mix(a.rgb,shade*dyeColor,amount);
  float shadow=texture2D(tex,uv-vec2(0.09,-0.08)).a;
  return mix(c*(1.0-0.32*shadow),a.rgb,a.a);
}
float stamp(int row, vec2 uv) {
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(letters,vec2(uv.x,(float(row)+uv.y)/1.0)).r;
}
vec3 label(vec3 c,int row,vec2 pos,vec2 dim,vec3 dye,float start) {
  vec2 uv=pos/dim+0.5;
  float count=row==0 ? 9.0 : row==1 ? 11.0 : 15.0;
  float cell=floor(clamp(uv.x,0.0,0.999)*count);
  float k=smoothstep(start,start+8.0,f-cell*(row==0 ? 2.25 : 1.75));
  uv.y=(uv.y-0.5)/max(k,0.001)+0.5-1.15*(1.0-k);
  c=mix(c,c*0.26,stamp(row,uv-vec2(0.017,0.16))*k);
  float mask=stamp(row,uv);
  if (row==0) {
    mask=max(mask,stamp(row,uv-vec2(0.011,0.0)));
    mask=max(mask,stamp(row,uv-vec2(0.0,0.065)));
  }
  return mix(c,dye,mask*k);
}
void main() {
  vec2 screen=vec2(vPos.x,-vPos.y)/fit;
  vec2 p=screen+vec2(320,180);
  vec4 outCol=vec4(0.0);

  vec2 q=rot2(-lean)*(p-roll.xy)/zoom;

  float x=abs(q.x), y=abs(q.y);
  float halfH=roll.w, halfW=roll.z;
  float unit=halfH/32.0;
  float bar=min(halfW*0.70,9.0*unit);
  float rim=halfW-x;
  float bite=rand1(int(floor(q.x/unit)),q.y<0.0 ? 132u : 24u);
  float cut=halfH-unit*(bite>0.975 ? 2.0 : bite>0.8 ? 1.0 : 0.0);
  if (rim>0.0 && y<halfH+unit*4.0) {
    float tooth=rand1(int(floor(q.y/unit)),q.x<0.0 ? 26u : 16u);
    float groove=bar-(tooth>0.7 ? unit : 0.0);
    if (rim<groove && y<halfH-unit) {
      vec3 c=paper;
      if (rim<unit || rim>groove-unit || y>halfH-2.0*unit || (tooth>0.89 && rim>bar*0.52)) c*=0.47;
      if (rim>groove-2.0*unit && tooth>0.42) c*=0.64;
      if (rim>unit && rim<bar*0.46) c*=1.08;
      outCol=vec4(c,1.0);
    } else if (rim>=groove && rim<bar+unit*3.0) {
      vec3 wood=rim>bar+unit*2.0 ? vec3(0.045,0.018,0.006) : vec3(0.147,0.071,0.026);
      if (q.y>halfH+2.8*unit) wood*=0.33;
      outCol=vec4(wood,1.0);
    } else if (rim>=bar+unit*3.0 && y<=cut) {
      vec3 c=paper;
      float depth=(cut-y)/unit;
      if (depth<1.0 || (bite>0.96 && depth<2.0)) c*=0.48;
      if (q.y>0.0 && depth<1.0) c*=0.46;
      if (depth<3.0 && bite>0.91) c*=0.67;
      c=label(c,0,q+vec2(0,70),vec2(172,22),ink,40.0);
      float gain=smoothstep(44.0,52.0,f)*(1.0+0.12*exp(-abs(f-54.0)*0.28));
      c=icon(c,first,q+vec2(106,-26),85.0*gain,-0.1,vec3(0.29,0.03,0.78),defaultTint.x);
      c=icon(c,mainItem,(q-vec2(3,23))*vec2(1.54,0.92),138.0*gain,0.09,vec3(0.04,0.93,0.67),defaultTint.y);
      c=icon(c,last,q-vec2(115,30),88.0*gain,0.67,vec3(0.89,0.91,1.0),defaultTint.z);
      outCol=vec4(c,1.0);
    }
  }

  if (outCol.a<0.001) discard;
  gl_FragColor=outCol;
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const lines = [params.title];
    const width = 512, height = 32;
    const data = new Uint8Array(width * height * 4 * lines.length);
    lines.forEach((line, row) => {
      const text = str(line, '').trim();
      if (!text) return;
      const b = ctx.text.rasterize({ text, font: fontOf(row === 0 ? params.titleFont : params.font), size: 2, cells: 2, bold: row === 0 });
      const first = b.data.indexOf(1), last = b.data.lastIndexOf(1);
      if (first < 0) return;
      const y0 = Math.floor(first / b.width), h = Math.floor(last / b.width) - y0 + 1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y0 + Math.floor(y * h / height)) * b.width + Math.floor(x * b.width / width);
        data[4 * ((row * height + y) * width + x)] = b.data[i] ? 255 : 0;
      }
    });
    const letters = new THREE.DataTexture(data, width, height * lines.length, THREE.RGBAFormat);
    letters.needsUpdate = true;
    const get = async (key: string) => {
      const id = str(params[key], '').trim();
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      return handle ? itemMap(ctx, handle) : null;
    };
    const [first, mainItem, last] = await Promise.all(['item1', 'item2', 'item3'].map(get));
    const u = {
      letters: { value: letters }, fit: { value: Math.min(stage.width / 460, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
      paper: { value: linearColor(ctx, params.paper, '#D1BC96') }, ink: { value: linearColor(ctx, params.ink, '#FFFFFF') },
      roll: { value: [0, 0, 0, 0] }, lean: { value: 0 }, f: { value: 0 },
      defaultTint: { value: [Number(params.item1 === 'minecraft:enchanted_book'), Number(params.item2 === 'minecraft:flow_banner_pattern'), Number(params.item3 === 'minecraft:paper')] },
      first: { value: first }, mainItem: { value: mainItem }, last: { value: last },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const f of CUES) {
      if (f === 15 || f === 255) clock.cue(f, 'turnSound', 'turnVolume');
      else clock.cue(f);
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.visible;
        u.f.value = f;
        u.roll.value = [p.x, p.y, p.halfW, p.halfH];
        u.lean.value = p.lean;

      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
