// C270 桌面照片归叠（docs/templates/desk-photo-sort.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, deskProjection, paperEdges, PRINTS, printWindow, grainRow, SEG } from './layout';

// 六张图用同一套四边形反投影，先判断包围盒，再为落在纸上的像素采样。
const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D grain;
uniform vec4 cameraPose;
uniform vec2 grainMotion;
uniform vec3 paper, blank;
uniform float fit, zoom, opacity;
uniform vec4 centrePitch, projection;
${PRINTS.map((_, i) => `uniform sampler2D image${i}, note${i}; uniform vec4 crop${i}; uniform vec4 info${i}; uniform float lineHeight${i}; uniform vec4 top${i}, bottom${i};`).join('\n')}
vec3 page(vec3 c, vec2 p, vec4 a, vec4 b, sampler2D photo, sampler2D caption, vec4 crop, vec4 info, float lineHeight) {
  // 分别取上下沿的外接范围，防止斜放的照片和右下投影被矩形裁掉。
  float halfWidth=0.57*max(a.z,b.z);
  if (p.x<min(a.x,b.x)-halfWidth || p.x>max(a.x,b.x)+halfWidth ||
      p.y<a.y-0.5*a.z*abs(a.w) || p.y>b.y+0.58*b.z*abs(b.w)+0.08*(b.y-a.y)) return c;
  float t=(p.y-a.y-a.w*(p.x-a.x))/max(0.01,b.y-a.y+b.w*(p.x-b.x)-a.w*(p.x-a.x));
  if (t<0.0 || t>1.07) return c;
  float u=(p.x-mix(a.x,b.x,t))/max(0.01,mix(a.z,b.z,t))+0.5;
  vec2 uv=vec2(u,t);
  vec2 edge=min(uv,1.0-uv)*vec2(110,62);
  float loss=rand2(ivec2(floor(uv*vec2(54,32))),21u);
  float margin=min(edge.x,edge.y)-1.7*step(0.68,loss);
  if (margin<=0.0) {
    vec2 d=abs(uv-vec2(0.54,0.56));
    return all(lessThan(d,vec2(0.5))) ? c*0.31 : c;
  }
  float rough=(fbm(uv*vec2(70.0,39.0),27u)-0.5)*0.035;
  float wear=rand2(ivec2(floor(uv*vec2(34,21))),17u);
  float rimWidth=0.76+step(0.71,wear)*1.28;
  c=paper*(margin<rimWidth ? 0.61+0.10*wear : 1.0+rough);
  float imageHeight=max(0.001,info.z-info.y);
  vec2 q=(uv-vec2(0.026,info.y))/vec2(0.924,imageHeight);
  vec2 dist=min(q,1.0-q)*vec2(115,52);
  float brush=(fbm(uv*vec2(59,35),39u)-0.5)*4.5;
  if (min(dist.x,dist.y)>brush && info.z>info.y) {
    // 小窗初开时只揭出源图中段，防止整张相片压成窄条。
    vec2 imageUv=vec2(q.x,0.5+(q.y-0.5)*min(1.0,imageHeight/0.711));
    vec2 src=mix(crop.xy,crop.zw,clamp(imageUv,0.0,1.0));
    vec4 img=texture2D(photo,vec2(src.x,1.0-src.y));
    float rim=1.0-smoothstep(0.0,1.35,min(dist.x,dist.y)-brush);
    c=mix(mix(c,blank,0.82*rim),img.rgb,img.a);
  }
  vec2 l=(uv-vec2(0.039,info.w))/vec2(max(0.001,info.x),lineHeight);
  if (info.x>0.0 && all(lessThan(abs(l-0.5),vec2(0.5)))) c*=1.0-texture2D(caption,l).r;
  return c;
}
void main() {
  vec2 screen=vec2(vPos.x,-vPos.y)/fit;
  if (screen.y*fit/uStage.y*360.0+180.0 < cameraPose.w) discard;
  vec2 p=(screen+vec2(320,180)-cameraPose.xy)/(cameraPose.z*zoom)+vec2(222,55);
  screen.y-=grainMotion.x;
  screen.y+=(screen.y-112.2)*(grainMotion.y-1.0);
  float perspective=max(0.08,1.0+dot(screen.yx,projection.xy));
  vec2 coord=centrePitch.xy+(screen+projection.zw*screen.yx)/(centrePitch.zw*perspective);
  vec2 tile=fract(coord*vec2(1.0,-1.0)/16.0);
  vec4 tex=texture2D(grain,tile);
  float base=(0.72+rand2(ivec2(tile*16.0),11u)*0.49)*(mod(floor(tile.y*16.0),4.0)==0.0 ? 0.4 : 1.0);
  vec3 c=mix(vec3(0.016,0.16,0.15)*base,tex.rgb*vec3(1.018,0.971,0.993),tex.a);
  ${PRINTS.map((_, i) => `c=page(c,p,top${i},bottom${i},image${i},note${i},crop${i},info${i},lineHeight${i});`).join('\n')}
  gl_FragColor=vec4(c,opacity);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    const wood = await loadImage(ctx, params.wood);
    const centrePitch = { value: [0, 0, 1, 1] }, projection = { value: [0, 0, 0, 0] };
    const cameraPose = { value: [0, 0, 0, 0] }, opacity = { value: 0 };
    const grainMotion = { value: [0, 1] };
    const prints = await Promise.all(PRINTS.map(async (p, i) => {
      const image = await loadImage(ctx, params['image' + (i + 1)]);
      const caption = str(params['note' + (i + 1)], '').trim();
      const bmp = ctx.text.rasterize({ text: caption || ' ', font: fontOf(params.font), size: 2, cells: 2 });
      const pixels = new Uint8Array(4 * Math.max(1, bmp.width) * Math.max(1, bmp.height));
      bmp.data.forEach((v, j) => { pixels[j * 4] = v * 255; });
      const note = new THREE.DataTexture(pixels, Math.max(1, bmp.width), Math.max(1, bmp.height), THREE.RGBAFormat);
      note.needsUpdate = true;
      note.magFilter = note.minFilter = THREE.LinearFilter;
      const info = { value: [caption ? Math.min(0.90, bmp.width * 0.00255) : 0, 0, 0, 0] };
      const lineHeight = { value: 0 };
      const top = { value: [0, 0, 0, 0] }, bottom = { value: [0, 0, 0, 0] };
      return { note, info, lineHeight, top, bottom, start: p, uniforms: {
        ['top' + i]: top, ['bottom' + i]: bottom,
        ['image' + i]: { value: image?.texture ?? null }, ['note' + i]: { value: note },
        ['crop' + i]: { value: coverUv(image?.aspect ?? 1, 16 / 9) }, ['info' + i]: info, ['lineHeight' + i]: lineHeight,
      } };
    }));
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: {
      ...Object.assign({}, ...prints.map(p => p.uniforms)), cameraPose, opacity, centrePitch, projection, grainMotion,
      grain: { value: wood?.texture ?? null }, zoom: { value: num(params.scale, 1) }, fit: { value: Math.min(stage.width / 640, stage.height / 360) },
      paper: { value: linearColor(ctx, params.paper, '#D3BC95') }, blank: { value: linearColor(ctx, params.blank, '#334950') },
    } });
    for (const f of CUES) {
      if (f === 393) clock.cue(f, 'deskSound', 'deskVolume');
      else clock.cue(f);
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.edge < 360;
        opacity.value = p.alpha;
        const row = grainRow(f, p.edge);
        grainMotion.value = [row.anchor, row.shrink];
        const plane = deskProjection(f);
        centrePitch.value = plane.slice(0, 4);
        projection.value = plane.slice(4);
        cameraPose.value = [p.cx, p.cy, p.k, p.edge];
        for (const [i, entry] of prints.entries()) {
          const edges = paperEdges(i, f, p);
          entry.top.value = edges.slice(0, 4);
          entry.bottom.value = edges.slice(4);
          const window = printWindow(f, entry.start);
          entry.info.value[1] = window.top;
          entry.info.value[2] = window.bottom;
          entry.info.value[3] = window.note;
          entry.lineHeight.value = window.height;
        }
      },
      dispose() { layer.dispose(); for (const entry of prints) entry.note.dispose(); },
    };
  },
};
export default template;
