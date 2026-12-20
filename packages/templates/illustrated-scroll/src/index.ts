// C307 图鉴卷页（docs/templates/illustrated-scroll.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CAPTION, CUES, pose, SEG, shaftReach } from './layout';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
// 由两端轴的位置反推纸面可见区域。字和图案留在纸上，卷轴经过时自然遮住。
const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D letters;
uniform vec3 paper, ink, matte;
uniform vec4 captionBox;
uniform bool hasPhoto;
uniform float reach;
uniform vec3 roll;
uniform float fit, zoom, lean;
uniform sampler2D photo; uniform vec4 cropUv; uniform vec3 blank; uniform float k, fade;
bool within(float x, float lo, float hi) { return x>=lo && x<hi; }
// 纸边沿固定的格子撕开。图窗外圈保留一格翻起的纸纤维，内侧才裁切图片。
float sheetEdge(vec2 p) {
  float y=floor(p.y/3.72);
  float loss=0.0;
  if (p.x<0.0) {
    if (within(y,-32.0,-29.0) || within(y,-27.0,-16.0) || within(y,-5.0,-1.0)
      || y==2.0 || y==9.0 || within(y,13.0,22.0) || y==25.0) loss=1.0;
    if (y==-30.0 || y==-3.0 || y==8.0 || y==17.0 || y>=31.0) loss=2.0;
  } else {
    if (y<=-33.0 || within(y,-25.0,-21.0) || y==-10.0 || y==-6.0 || within(y,5.0,13.0)
      || within(y,18.0,22.0) || y>=25.0) loss=1.0;
    if (within(y,3.0,5.0) || within(y,9.0,11.0) || within(y,20.0,22.0)) loss=2.0;
  }
  float margin=118.9-abs(p.x)-loss*3.72;
  if (margin>0.0 && margin<11.2 && (y==-30.0 || y==-21.0 || y==-10.0 || y==4.0 || y==11.0 || y==25.0)) margin*=0.33;
  return margin;
}
float windowEdge(vec2 p) {
  float x=floor(p.x/3.72), y=floor(p.y/3.72);
  float left=-94.9, right=94.9, top=-114.8, bottom=63.1;
  if (y<-27.0) left+=3.72*(y<-29.0 ? 2.0 : 1.0);
  if (within(y,-23.0,-20.0) || within(y,-15.0,-13.0)) left+=3.72;
  if (within(y,-20.0,-18.0)) left+=7.44;
  if (y>=16.0) left+=3.72;
  if (y<-24.0 || within(y,-12.0,-9.0) || within(y,9.0,13.0)) right-=3.72;
  if (within(y,-22.0,-17.0) || y==-3.0) right-=7.44;
  if (within(x,-17.0,-12.0) || x==-3.0 || x==6.0 || within(x,10.0,14.0) || x==21.0) top+=3.72;
  if (within(x,-21.0,-18.0) || within(x,-14.0,-9.0) || within(x,-6.0,-1.0) || within(x,4.0,22.0)) bottom+=3.72;
  return min(min(p.x-left,right-p.x),min(p.y-top,bottom-p.y));
}
vec3 sheet(vec2 p, float margin) {
  vec3 c=margin<3.72 ? paper*0.46 : paper;
  float edge=windowEdge(p);
  if (edge>=-3.72 && edge<0.0) c=paper*0.45;
  if (edge>=0.0) {
    vec2 uv=clamp((p+vec2(0.0,25.0))/vec2(192,181)+0.5,0.0,1.0);
    vec2 src=mix(cropUv.xy,cropUv.zw,uv);
    // 未选图时只铺可调底色。用户图片的透明像素仍透出纸面。
    vec4 pic=hasPhoto ? texture2D(photo,vec2(src.x,1.0-src.y)) : vec4(0.0);
    vec3 backing=hasPhoto ? c : matte;
    c=mix(edge<0.95 ? blank : backing,pic.rgb,pic.a);
  }
  // 题签固定在纸面，展开时下杆依次露出字的上部和下部。
  vec2 uv=(p-captionBox.xy)/captionBox.zw+0.5;
  if (all(lessThan(abs(uv-0.5),vec2(0.5)))) c=mix(c,ink,texture2D(letters,uv).r);
  return c;
}
// 上下两端的折线与破口不对称。d 从外沿向卷心递增。
vec4 roller(float x, float d, bool upper) {
  float X=abs(x);
  float lip=upper ? 23.7 : 28.4;
  float ridge=upper ? 19.0 : 24.6;
  float shaft=upper ? 30.7 : 35.8;
  float back=upper ? 13.0 : 17.7;
  float edge=upper ? min(x+(d<8.3 ? 115.0 : 118.8),118.1-x)
                   : min(x+(d<20.0 ? 114.8 : 118.5),(d<3.8 ? 111.3 : 115.0)-x);
  bool notch=false;
  bool fold=false;
  if (upper) {
    notch=within(x,-108.0,-104.5) || within(x,-85.5,-74.3) || within(x,-44.6,-29.8)
      || within(x,3.7,11.2) || within(x,26.0,33.5) || within(x,70.7,93.0);
    fold=(d>=4.1 && (within(x,-81.8,-78.1) || within(x,-37.2,-33.5) || within(x,7.4,11.2)
      || within(x,74.4,78.1) || (d<8.0 && within(x,29.8,33.5))))
      || (d>=8.0 && (within(x,33.5,37.2) || within(x,78.1,81.8)))
      || (d>=14.7 && (within(x,-111.6,-104.0) || within(x,-89.3,-70.7) || within(x,-44.6,-26.0)
      || within(x,3.7,14.9) || within(x,22.3,37.2) || within(x,67.0,96.7)));
  } else {
    notch=within(x,-104.0,-96.7) || within(x,-78.1,-29.7) || within(x,-14.9,22.3)
      || within(x,33.5,44.6) || within(x,89.2,96.7);
    fold=(d>=11.1 && (within(x,-104.0,-100.4) || within(x,-59.5,-55.8) || within(x,-7.4,-3.7)
      || within(x,37.2,40.9) || within(x,93.0,96.7))) || (d>=18.6 && within(x,-44.6,-40.9))
      || (d<7.5 && (within(x,33.5,37.2) || within(x,40.9,44.6)))
      || (d>=20.4 && (within(x,-111.6,-96.7) || within(x,-78.1,-26.0) || within(x,-18.6,22.3)
      || within(x,33.5,44.6) || within(x,85.6,100.4)));
  }
  if (edge>=0.0 && d<(notch ? ridge : lip)) {
    return vec4(paper*((fold || d>=ridge || edge<3.5) ? 0.46 : 1.0),1.0);
  }
  if (X<reach && d>=back && d<shaft) {
    float light=within(x,-86.0,-33.0) || within(x,25.0,74.0) ? 0.91 : 1.04;
    float shade=d<lip && X>118.6 ? .53 : 1.;
    return vec4(vec3(0.060,0.043,0.026)*light*shade,1.0);
  }
  if (X<118.6 && d>=shaft && d<shaft+2.9) return vec4(paper*0.138,1.0);
  return vec4(0.0);
}
void main() {
  vec2 screen=vec2(vPos.x,-vPos.y)/fit;
  vec2 local=rot2(-lean)*(screen+vec2(320,180)-roll.xy)/(zoom*k);
  vec2 p=vec2(-local.y,local.x);
  bool upper=p.y<0.0;
  float d=roll.z-abs(p.y);
  if (d<=0.0 || abs(p.x)>=reach) discard;
  float depth=upper ? 33.6 : 38.7;
  // 合拢后两轴相抵，沿法线压缩卷边，保持横向木杆的长度。
  float compression=min(1.0,roll.z/depth);
  vec4 outCol=roller(p.x,d/compression,upper);
  if (d>=depth) {
    float margin=sheetEdge(p);
    if (margin>0.0) outCol=vec4(sheet(p,margin),1.0);
  }
  outCol.a*=fade;
  if (outCol.a<0.001) discard;
  gl_FragColor=outCol;
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, THREE, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const lines = [params.caption];
    const width = 512, height = 32;
    const data = new Uint8Array(width * height * 4 * lines.length);
    lines.forEach((line, row) => {
      const text = str(line, '').trim();
      if (!text) return;
      const b = ctx.text.rasterize({ text, font: fontOf(row === 0 ? params.titleFont : params.font), size: 2, cells: 2, bold: false });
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
    const image = await loadImage(ctx, params.image);
    const u = {
      letters: { value: letters }, fit: { value: Math.min(stage.width / 340, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
      paper: { value: linearColor(ctx, params.paper, '#CEB18B') }, ink: { value: linearColor(ctx, params.ink, '#503C33') },
      roll: { value: [0, 0, 0] }, lean: { value: 0 },
      hasPhoto: { value: image !== null }, matte: { value: linearColor(ctx, params.matte, '#503C37') },
      captionBox: { value: [CAPTION.x, CAPTION.y, CAPTION.width, CAPTION.height] }, reach: { value: 132.6 },
      photo: { value: image?.texture ?? null }, cropUv: { value: coverUv(image?.aspect ?? 1, 192 / 181) },
      blank: { value: linearColor(ctx, params.blank, '#695341') }, k: { value: 1 }, fade: { value: 1 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const f of CUES) {
      if (f === 15 || f === 233) clock.cue(f, 'turnSound', 'turnVolume');
      else clock.cue(f);
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.visible;
        u.roll.value = [p.x, p.y, p.halfW];
        u.lean.value = p.lean;
        u.k.value = p.k;
        u.reach.value = shaftReach(f);
        u.fade.value = p.alpha;
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
