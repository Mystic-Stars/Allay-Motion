import type { SetupContext } from '@allay/template-sdk';
import { fontOf } from '../../_lib/src/gui-kit';
import { captionAt } from './layout';
import { VERTEX } from './surface';

// 每行独立存储墨量前缀和。高速平移时对水平区间直接积分，不把离散的文字副本叠在一起。
const CAPTION = /* glsl */ `
varying vec2 screen;
uniform sampler2D atlas,poses;
uniform vec2 cells,extent,stepSize;
uniform float sweep;
uniform vec3 ink;
vec4 texel(float x,float y){
  return texture2D(atlas,(floor(vec2(x,y))+.5)/cells);
}
float integral(float x,float y){
  x=clamp(x,0.,cells.x-1.);
  vec4 s=texel(x,y);
  return dot(s.rg,vec2(65280.,255.))+fract(x)*s.a;
}
void main(){
  vec2 p=screen*extent-vec2(64.,4.);
  float x=p.x/stepSize.x;
  vec2 pose=texture2D(poses,vec2((texel(x,0.).b*255.+.5)/cells.x,.5)).rg;
  float y=(p.y-(pose.x*51.-4.))/stepSize.y;
  if(y<0.||y>=cells.y)discard;
  float a;
  if(sweep>0.){
    float w=sweep/stepSize.x;
    float coverage=clamp((integral(x+w*.5,y)-integral(x-w*.5,y))/w,0.,1.);
    // 在暗色砖面上混合时，半覆盖的线性白光会使细笔画显得过亮。
    // 只在拖影连成片后按显示亮度折算墨量，保留静止和慢移时的字形。
    float moving=smoothstep(.12,1.1,w);
    float mid=1.-smoothstep(1.5,6.,w);
    a=mix(coverage,pow(coverage,2.25+.45*mid)*(1.-.13*mid),moving);
  }else{
    if(x<0.||x>=cells.x-1.)discard;
    a=texel(x,y).a*pose.y;
  }
  if(a<=0.)discard;
  gl_FragColor=vec4(ink,clamp(a,0.,1.));
  #include <colorspace_fragment>
}`;

export function caption(ctx: SetupContext, text: string, second: boolean, wide: boolean) {
  const { THREE, params } = ctx;
  const font = fontOf(second ? params.descriptionFont : params.titleFont);
  const size = second ? 4.45 : 5.85;
  const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' });
  const glyphs = Array.from(segmenter.segment(text), ({ segment }) => segment === ' ' ? null
    : ctx.text.rasterize({ text: segment, cells: 2, size, align: 'left', font: { ...font, shadow: false } }));
  const w = 1 + glyphs.reduce((s, g) => s + (g?.width ?? 8), 0);
  const h = Math.max(1, ...glyphs.map(g => g?.height ?? 0));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    let x = 0, sum = 0;
    for (const [i, g] of glyphs.entries()) {
      for (let j = 0; j < (g?.width ?? 8); j++) {
        const pixel = g?.data[y * g.width + j] ?? 0;
        data.set([sum >> 8, sum & 255, i, pixel * 255], (y * w + x) * 4);
        sum += pixel;
        x++;
      }
    }
    data.set([sum >> 8, sum & 255], (y * w + x) * 4);
  }
  const atlas = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  const motion = new Uint8Array(w * 4);
  const poses = new THREE.DataTexture(motion, w, 1, THREE.RGBAFormat);
  for (const tex of [atlas, poses]) {
    tex.minFilter = tex.magFilter = THREE.NearestFilter;
    tex.needsUpdate = true;
  }
  const dx = size * .5 * (second ? 1 : .96);
  const width = Math.max(1, (w - 3) * dx);
  const scale = Math.min(1, 395 / width);
  const extent = new THREE.Vector2(width * scale + size + 128, h * size * .5 * scale + 52);
  const stepSize = new THREE.Vector2();
  const sweep = { value: 0 };
  const material = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: CAPTION, transparent: true, depthWrite: false,
    uniforms: { atlas: { value: atlas }, poses: { value: poses }, cells: { value: new THREE.Vector2(w, h) },
      extent: { value: extent }, stepSize: { value: stepSize }, sweep, ink: { value: new THREE.Color(second ? '#B5ABB8' : '#FF007E') } } });
  const geometry = new THREE.PlaneGeometry(extent.x, extent.y);
  const object = new THREE.Mesh(geometry, material);
  return { object,
    draw(f: number, spread: number) {
      const p = captionAt(f, 0, glyphs.length, second);
      object.visible = p.alpha > 0;
      if (!object.visible) return;
      const k = scale * p.scale;
      const x = wide ? p.x - 479 : -width * k / 2;
      const y = (wide ? 0 : -264) + (second ? -16 : 41);
      object.position.set(x - 64 + extent.x / 2, y + 4 - extent.y / 2, 30);
      stepSize.set(dx * k, size * .5 * k);
      sweep.value = spread;
      for (let i = 0; i < glyphs.length; i++) {
        const pose = captionAt(f, i, glyphs.length, second);
        motion[4 * i] = Math.round((pose.drop + 4) * 5);
        motion[4 * i + 1] = Math.round(pose.alpha * 255);
      }
      poses.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); atlas.dispose(); poses.dispose(); },
  };
}
