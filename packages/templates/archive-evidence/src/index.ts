// C243 纪实资料框（docs/templates/archive-evidence.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, projectionAt, SEG } from './layout';

// 桌面与纸面分开反投影，媒体、笔触和图注共用纸面坐标。
const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D photo, grain, labelMap;
uniform vec3 paper, blank;
uniform vec4 sheet, cropUv;
uniform vec4 limits, grid, perspective;
uniform float drift, expansion;
uniform vec3 page;
// 在纸面坐标中定义四条边沿的短缺口。相邻的一个格子保留暗色纸纤维。
float notch(vec2 cell) {
  float x=cell.x,y=cell.y;
  float top=0.0,bottom=0.0,left=0.0,right=0.0;
  if (y<4.0) {
    if ((x>=2.0&&x<17.0)||(x>=20.0&&x<22.0)||x==28.0||(x>=33.0&&x<37.0)||
        x==49.0||x==50.0||x==54.0||x==55.0||(x>=57.0&&x<61.0)||(x>=73.0&&x<85.0)) top=1.0;
    if (x==11.0||x==12.0||x==21.0||x==34.0||x==58.0) top=2.0;
  }
  if (y>59.0) {
    if (x<11.0||(x>=17.0&&x<28.0)||x==37.0||x==41.0||(x>=54.0&&x<57.0)||
        x==61.0||x==65.0||(x>=79.0&&x<83.0)||x>=86.0) bottom=1.0;
    if (x==0.0||(x>=6.0&&x<9.0)||x==19.0||x==20.0||x==26.0||x==27.0) bottom=2.0;
  }
  if (y==4.0||y==5.0||(y>=11.0&&y<24.0)||(y>=28.0&&y<38.0)||
      (y>=41.0&&y<44.0)||(y>=56.0&&y<59.0)||y>=62.0) left=1.0;
  if (y==16.0||y==42.0||y==43.0) left=2.0;
  if (y==3.0||(y>=9.0&&y<12.0)||(y>=20.0&&y<24.0)||y==33.0||y==34.0||
      y==39.0||y==40.0||(y>=51.0&&y<57.0)) right=1.0;
  return min(min(x-left,87.0-x-right),min(y-top,63.0-y-bottom));
}
uniform float fit, zoom, labelWidth, loaded;
void main() {
  vec2 p=vec2(vPos.x,-vPos.y)/fit;
  float h=uStage.y/fit;
  float y=(p.y/h+0.5)*360.0;
  if (y < limits.x+limits.z*p.x || y > limits.y+limits.w*p.x) discard;
  vec2 pt=vec2(p.x,y-180.0-drift);
  float divisor=max(0.08,1.0+dot(pt.yx,perspective.xy));
  vec2 coord=grid.xy+(pt+perspective.zw*pt.yx)/(grid.zw*divisor);
  vec2 tile=fract(coord*vec2(1.0,-1.0)/16.0);
  vec4 tex=texture2D(grain,tile);
  float base=0.72+rand2(ivec2(tile*16.0),11u)*0.35;
  if (mod(floor(tile.y*16.0),4.0)==0.0) base*=0.55;
  float light=mix(base,clamp(0.04+6.95*luma(tex.rgb),0.23,1.73),tex.a);
  vec3 wood=vec3(0.218,0.117,0.036)*light;
  wood*=mix(vec3(0.99,0.885,0.81),vec3(1.0),smoothstep(0.39,0.65,light));
  float dy=(p.y+180.0-sheet.x-p.x*sheet.w)/max(1.0,sheet.y-sheet.x+p.x*(page.z-sheet.w));
  float den=max(0.1,1.0+expansion*dy);
  float w=sheet.z*den*zoom;
  float x=(p.x-mix(page.x,page.y,dy))/w+0.5;
  vec2 uv=vec2(x,dy*(1.0+expansion)/den);
  vec2 edge=min(vec2(x,dy),1.0-vec2(x,dy))*vec2(w,sheet.y-sheet.x);
  vec2 sh=edge-vec2(0.0,sign(0.5-uv.y)*6.0);
  wood*=1.0-0.66*smoothstep(-15.0,6.0,min(sh.x,sh.y));
  vec3 c=wood;
  if (min(edge.x,edge.y)>0.0) {
    float margin=notch(floor(uv*vec2(88.0,64.0)));
    if (margin>=0.0) {
      c=paper*(margin<1.0 ? 0.505 : 1.0);
      vec2 q=(uv-vec2(0.050,0.095))/vec2(0.902,0.695);
      vec2 dist=min(q,1.0-q)*vec2(w*0.89,164.0);
      if (min(dist.x,dist.y) > -12.0) {
        float brush=(fbm(uv*vec2(83,45),13u)-0.48)*24.0+5.0*(rand2(ivec2(uv*vec2(370,188)),1u)-0.5);
        vec2 src=mix(cropUv.xy,cropUv.zw,clamp(q,0.0,1.0));
        vec4 pic=texture2D(photo,vec2(src.x,1.0-src.y));
        float inside=min(dist.x,dist.y)+brush;
        float coverage=smoothstep(-0.6,0.6,inside);
        vec3 frame=mix(c,blank,0.84*(1.0-smoothstep(0.0,1.6,inside)));
        c=mix(c,mix(frame,pic.rgb,pic.a*loaded),coverage);
      }
      vec2 label=(uv-vec2(0.0625,0.845))/vec2(max(0.001,labelWidth),0.058);
      if (labelWidth>0.0 && all(lessThan(abs(label-0.5),vec2(0.5)))) c*=1.0-texture2D(labelMap,label).r;
    }
  }
  gl_FragColor=vec4(c,1.0);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const video = params.video ? await ctx.resources.video(params.video) : null;
    const photo = video ?? await loadImage(ctx, params.image);
    const wood = await loadImage(ctx, params.wood);
    const caption = str(params.caption, '').trim();
    const bmp = ctx.text.rasterize({ text: caption || ' ', font: fontOf(params.font), size: 2, cells: 2 });
    const pixels = new Uint8Array(4 * Math.max(1, bmp.width * bmp.height));
    bmp.data.forEach((v, i) => { pixels[i * 4] = v * 255; });
    const label = new THREE.DataTexture(pixels, Math.max(1, bmp.width), Math.max(1, bmp.height), THREE.RGBAFormat);
    label.needsUpdate = true;
    const u = {
      sheet: { value: [0, 0, 0, 0] }, limits: { value: [0, 0, 0, 0] },
      grid: { value: [0, 0, 1, 1] }, perspective: { value: [0, 0, 0, 0] },
      drift: { value: 0 }, expansion: { value: 0 }, page: { value: [0, 0, 0] },
      photo: { value: photo?.texture ?? null }, loaded: { value: Number(!!photo) }, grain: { value: wood?.texture ?? null },
      cropUv: { value: coverUv(photo?.aspect ?? 1, 16 / 9) }, labelMap: { value: label },
      labelWidth: { value: caption ? Math.min(0.86, bmp.width * 0.00233) : 0 },
      paper: { value: linearColor(ctx, params.paper, '#D3BC93') }, blank: { value: linearColor(ctx, params.blank, '#201C19') },
      fit: { value: Math.min(stage.width / 640, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const f of CUES) {
      if (f === 50) clock.cue(f);
      else clock.cue(f, 'deskSound', 'deskVolume');
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { visible, f } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible;
        if (visible) video?.sample(t);
        const center = (p.top + p.bottom) / 2;
        u.sheet.value = [center + (p.top - center) * u.zoom.value, center + (p.bottom - center) * u.zoom.value, p.width, p.slope];
        u.limits.value = [p.upper, p.lower, p.upperSlope, p.lowerSlope];
        const plane = projectionAt(f);
        u.grid.value = plane.slice(0, 4);
        u.perspective.value = plane.slice(4);
        u.drift.value = f < 8 ? p.lower - pose(8).lower : f > 322 ? p.upper - pose(322).upper : 0;
        u.expansion.value = p.expansion;
        u.page.value = [p.farX, p.nearX, p.bottomSlope];
      },
      dispose() { label.dispose(); layer.dispose(); },
    };
  },
};
export default template;
