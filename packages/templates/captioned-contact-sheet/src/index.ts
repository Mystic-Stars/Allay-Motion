// C196 图注索引（docs/templates/captioned-contact-sheet.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { scenery } from './scenery';
import { CUES, noteAt, photoHeights, pose, SEG } from './layout';

// 所有层在同一圆窗中合成。相纸坐标先反投影再取图，纸纹只出现在留白处。
const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D photo1, photo2, backdrop, atlas, lights;
uniform vec4 uv1, uv2, uvBg, tracks, introPlane, introCrop;
uniform vec3 fill1, fill2, accent, notes;
uniform vec2 loaded, photoY;
uniform float blockTitle;
uniform float fit, zoom, f, aperture, angle, panel;
vec3 photo(sampler2D tex, vec4 crop, vec2 uv, vec3 empty) {
  vec2 q = mix(crop.xy,crop.zw,uv);
  vec4 c = texture2D(tex,vec2(q.x,1.0-q.y));
  return mix(empty,c.rgb,c.a);
}
vec4 paper(vec2 q, bool rear, bool intro) {
  if (abs(q.x)>79.5 || abs(q.y)>106.0) {
    vec2 shadow=abs(q-(intro ? vec2(15,16) : vec2(6,9)))-vec2(79.5,106);
    float opacity=intro ? 0.65 : 0.43;
    return vec4(0.0,0.0,0.0,opacity*(1.0-smoothstep(-1.2,1.2,max(shadow.x,shadow.y))));
  }
  float rim=intro ? 12.0 : 16.0;
  vec2 uv = (q+vec2(74.0,106.0-rim))/vec2(148.0,186.0-rim);
  float grain=fbm(q/12.0,3u)*0.075+fbm(q/3.5,11u)*0.045;
  vec3 c = vec3(0.686,0.697,0.727)+grain;
  if (all(greaterThan(uv,vec2(0.0))) && all(lessThan(uv,vec2(1.0)))) {
    vec4 crop=rear ? uv2 : uv1;
    if (intro) {
      // 首幕的短上边与长下边在透视下向两侧展开，中心略靠上。
      uv.y=uv.y/(1.22-0.22*uv.y);
      crop=introCrop;
    }
    if ((rear ? loaded.y : loaded.x)<0.5) {
      vec2 edge=min(uv,1.0-uv)*vec2(148,186.0-rim);
      return min(edge.x,edge.y)<0.85 ? vec4(rear ? fill2 : fill1,1.0) : vec4(0.0);
    }
    vec2 at=mix(crop.xy,crop.zw,uv);
    vec4 pic=rear ? texture2D(photo2,vec2(at.x,1.0-at.y)) : texture2D(photo1,vec2(at.x,1.0-at.y));
    return pm(pic.rgb,pic.a);
  }
  return vec4(c,1.0);
}
float ink(int row, vec2 uv) {
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(atlas,vec2(uv.x,(float(row)+uv.y)/9.0)).r;
}
// 默认下行按 31 × 25 字格排版。O 的内口下方有一个朝左的斜切角。
float slab(vec2 uv) {
  if (any(greaterThanEqual(abs(uv-0.5),vec2(0.5)))) return 0.0;
  int cell=int(uv.x*5.0);
  float x=fract(uv.x*5.0)*31.0, y=uv.y*25.0;
  if (x<0.65 || x>30.2) return 0.0;
  // 每个字保留独立的断口，切面透出下方的灰色厚边。
  if ((cell==0 && x<6.0 && y<3.0) || (cell==0 && x<5.0 && y>22.0) ||
      (cell==2 && abs(x+0.8*y-34.0)<0.53 && y>18.0 && y<22.5) ||
      (cell==3 && abs(x-0.6*y+6.0)<1.15 && y>20.0) ||
      (cell==4 && x>8.0 && x<11.8 && y>17.0 && y<18.0)) return 0.0;
  bool left=x<11.2, right=x>19.4, cap=y<6.0, foot=y>18.5;
  if (cell==0) return float(left || cap || foot || (x>20.0 && y>12.0));
  if (cell==1) return float(left || right || cap || foot || (x+y>36.8 && y>15.0));
  if (cell==2) return float(left || foot);
  if (cell==3) return float(left || cap || foot || (y>9.0 && y<15.0));
  float notch=abs(x-15.5);
  return float(left || right || (notch<4.2 && y>=6.0 && y<16.0) || (notch>2.1 && y>3.0 && y<9.0));
}
vec3 title(vec2 p, vec3 c, bool intro) {
  for (int i=0;i<2;i++) {
    vec2 size = i==0 ? vec2(120.0,13.0) : vec2(155.0,26.0);
    vec2 uv = (p-vec2(0.0,i==0 ? -8.0 : 13.0))/size+0.5;
    if (i==1) {
      uv.y=(uv.y-0.5)*1.04+0.5-0.065*(uv.x-0.5);
      uv.x=(uv.x-0.5)/(0.94+0.06*uv.y)+0.5;
    }
    float cell = floor(clamp(uv.x,0.0,1.0)*(i==0 ? 9.0 : 5.0));
    float age=f-34.4-cell*(i==0 ? 1.63 : 3.73);
    if (intro && age<=0.0) continue;
    float a=intro ? min(1.0,0.029+age/(i==0 ? 6.0 : 5.6)) : 1.0;
    if (intro) {
      float fall=1.0-smoothstep(0.0,9.0,age);
      uv.y=(uv.y-1.0-fall*(i==0 ? 1.26 : 0.15))/a+1.0;
      uv.x=(uv.x-0.5)/(1.0+0.13*exp(-pow(abs(age-9.0)/8.0,2.0)))+0.5;
    }
    if (uv.y < -0.1 || uv.y > 1.5) continue;
    for (int j=4;j>=0;j--) {
      vec2 coord = uv-vec2(0.0,float(j)*0.082);
      float m = max(ink(i,coord),max(ink(i,coord+vec2(0.017,0.0)),ink(i,coord-vec2(0.004,0.065))));
      if (i==1) m=blockTitle>0.5 ? slab(coord) : max(m,ink(i,coord+vec2(0.004,0.05)));
      c = mix(c,(i==0 ? accent : vec3(1.0))*(j==0 ? 1.0 : 0.14),m);
    }
  }
  return c;
}
void main() {
  vec2 screen = vec2(vPos.x,-vPos.y);
  vec2 p = screen/fit;
  vec2 r = p/zoom;
  float rad = aperture * max(1.0,length(uStage)/(fit*790.0));
  vec2 stepSize=f<50.0 ? vec2(10.0) : vec2(640.0/78.0,360.0/54.0);
  vec2 tile=(floor(p/stepSize)+0.5)*stepSize;
  float distanceToCenter=length(tile-vec2(0.0,f<50.0 ? 64.0 : 0.0));
  float opening=1.0-smoothstep(rad-3.3,rad+3.3,distanceToCenter);
  bool open=opening>0.0;
  if (!open && f>128.0) discard;
  vec4 c=vec4(0.0);
  if (open) {
    vec2 b=p*(1.0-(f-75.0)*vec2(0.00048,0.0003024))+vec2(320,180);
    float shade=texture2D(lights,(b+16.0)/vec2(672,392)).r;
    float haze=fbm(b/vec2(15,22),45u)-0.5;
    float corner=(1.-smoothstep(45.,195.,p.x+320.))*(1.-smoothstep(10.,100.,p.y+180.));
    shade=max(0.0,shade+0.043*haze-.041*corner*smoothstep(120.,310.,f));
    vec3 srgb=vec3(shade,0.0,shade*1.052);
    vec3 bg=mix(srgb/12.92,pow((srgb+0.055)/1.055,vec3(2.4)),step(vec3(0.04045),srgb));
    float opacity=f<50.0 ? opening : 1.0;
    c=pm(photo(backdrop,uvBg,screen/uStage+0.5,bg),opacity);
  }
  vec2 a = r+vec2(320.0,180.0);
  if (f<128.0) {
    float top=tracks.x-introPlane.x*(a.x-385.0);
    float bottom=introPlane.y-0.075*(a.x-395.0);
    float u=(a.y-top)/(bottom-top);
    float right=385.4+max(0.0,a.y-tracks.x)*mix(0.073,0.055,smoothstep(75.0,126.0,f));
    float left=246.5-0.092*(a.y-tracks.x-139.0*introPlane.x);
    if (u> -0.06 && u<1.1) {
      vec2 q=vec2((a.x-left)/(right-left)-0.5,u-0.5)*vec2(159.0,212.0);
      c=over(paper(q,false,true),c);
    }
    if (f>34.0) {
      vec2 pt = a-vec2(320.0,introPlane.z);
      c.rgb=title(pt/1.22,c.rgb,true);
      c.rgb=mix(c.rgb,vec3(1.0),ink(2,(a-vec2(320.0,317.0))/vec2(241.0,8.0)+0.5)*smoothstep(49.0,61.0,f)*(1.0-smoothstep(76.0,84.0,f)));
    }
  }
  if (f>106.0) {
    vec2 rear=rot2(0.42+max(0.0,135.0-f)*0.013)*vec2(a.x-tracks.z,a.y-photoY.y);
    vec2 front=rot2(-angle)*vec2(a.x-tracks.y,a.y-photoY.x);
    // 空的前窗透出布景，后框的纸边不能横穿窗口。自带透明通道的照片仍正常叠合。
    if (loaded.x>.5 || abs(front.x)>=79.5 || abs(front.y)>=106.) c=over(paper(rear,true,false),c);
    c=over(paper(front,false,false),c);
    vec2 b = vec2(a.x-panel,r.y);
    if (abs(b.x)<139.0 && abs(b.y)<162.0) c.rgb=c.rgb*0.206+vec3(0.003,0.0,0.003);
    vec2 edge=abs(b)-vec2(143.5,167.0);
    float border=max(edge.x,edge.y);
    float path=edge.x>edge.y ? (b.x>0.0 ? 0.0 : 454.0-b.y) :
      (b.y>0.0 ? 143.5-b.x : 764.5+b.x);
    if (path<=introPlane.w && f>=142.0) {
      float mask=1.0-smoothstep(0.12,1.08,abs(border));
      c.rgb=mix(c.rgb,vec3(0.22,0.042,0.22),mask*0.68);
    }
    c.rgb=title(b+vec2(1.,103.),c.rgb,false);
    for (int i=0;i<6;i++) {
      float w = i==0 ? 162.0 : i==1 ? 181.0 : i==2 ? 156.0 : i==3 ? 144.0 : i==4 ? 197.0 : 112.0;
      float second=float(i%2);
      float y=-29.5+float(i/2)*46.0+second*14.;
      vec2 uv=(b-vec2(0.,y))/vec2(w-1.,10.7)+.5;
      float age=notes[i/2]-(.49*uv.x+.39*second);
      float k=smoothstep(0.,.12,age);
      // 字脚先落下，随后向上长高。每行的下沿保持不动。
      uv.y=1.-(1.-uv.y)/max(.01,smoothstep(0.,.28,age));
      vec3 tint=i==1 && uv.x>0.55 ? vec3(1,0,0) : i==3 && uv.x>0.2 ? vec3(0.2,1,0) : i==5 ? vec3(1,0.75,0.05) : vec3(1.0);
      c.rgb=mix(c.rgb,tint,k*ink(3+i,uv));
    }
  }
  gl_FragColor=straight(c);
  if (f>128.0) gl_FragColor.a*=opening;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { THREE, stage, params } = ctx;
    const clock = recipeClock(ctx, SEG);
    const [a, b, bg] = await Promise.all([params.image1, params.image2, params.background].map(id => loadImage(ctx, id)));
    const lines = [str(params.kicker, ''), str(params.title, ''), str(params.caption, '')];
    for (let i = 1; i <= 3; i++) {
      const [first, second] = str(params['note' + i], '').split('\n');
      lines.push(first ?? '', second ?? '');
    }
    // 字形只在初始化时光栅化，压进同一张九行遮罩。裁掉墨迹上下的空白。
    const width = 512, height = 32;
    const data = new Uint8Array(width * height * lines.length * 4);
    lines.forEach((text, row) => {
      if (!text.trim()) return;
      const glyph = ctx.text.rasterize({ text, size: 2, cells: 2, font: fontOf(row < 2 ? params.titleFont : params.font), bold: row < 2 });
      const first = glyph.data.indexOf(1), last = glyph.data.lastIndexOf(1);
      if (first < 0) return;
      const y0 = Math.floor(first / glyph.width), h = Math.floor(last / glyph.width) - y0 + 1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const index = (y0 + Math.floor(y * h / height)) * glyph.width + Math.floor(x * glyph.width / width);
        data[4 * ((row * height + y) * width + x)] = glyph.data[index] ? 255 : 0;
      }
    });
    const atlas = new THREE.DataTexture(data, width, height * lines.length, THREE.RGBAFormat);
    atlas.needsUpdate = true;
    const heading = fontOf(params.titleFont);
    const lights = scenery(ctx);
    const uniforms = {
      lights: { value: lights },
      loaded: { value: [Number(!!a), Number(!!b)] },
      photoY: { value: new THREE.Vector2() },
      blockTitle: { value: Number(lines[1] === 'GOLEM' && heading.family === 'minecraft:default' && !heading.italic && !heading.bold && !heading.strikethrough) },
      atlas: { value: atlas }, photo1: { value: a?.texture ?? null }, photo2: { value: b?.texture ?? null }, backdrop: { value: bg?.texture ?? null },
      uv1: { value: coverUv(a?.aspect ?? 1, 148 / 170) }, uv2: { value: coverUv(b?.aspect ?? 1, 148 / 170) }, uvBg: { value: coverUv(bg?.aspect ?? 1, stage.width / stage.height) },
      fill1: { value: linearColor(ctx, params.blank1, '#537F36') }, fill2: { value: linearColor(ctx, params.blank2, '#632875') }, accent: { value: linearColor(ctx, params.accent, '#EF18ED') },
      fit: { value: Math.min(stage.width / 640, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
      introCrop: { value: coverUv(a?.aspect ?? 1,148/174) },
      introPlane: { value: [0,0,0,0] },
      tracks: { value: [0, 0, 0, 0] }, notes: { value: [0, 0, 0] }, angle: { value: 0 }, panel: { value: 0 }, f: { value: 0 }, aperture: { value: 0 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const f of CUES) {
      if (f === 16 || f >= 117) clock.cue(f, 'slideSound', 'slideVolume');
      else clock.cue(f);
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible;
        uniforms.f.value = f;
        uniforms.aperture.value = p.iris;
        uniforms.angle.value = p.angle;
        const heights = photoHeights(f);
        uniforms.photoY.value.set(heights.front, heights.rear);
        uniforms.panel.value = p.panel;
        uniforms.introPlane.value = [p.slope, p.bottom, p.baseline, p.outline];
        uniforms.tracks.value = [p.top, p.front, p.back, 0];
        uniforms.notes.value = [0, 1, 2].map(i => noteAt(f, i));
      },
      dispose() { lights.dispose(); atlas.dispose(); layer.dispose(); },
    };
  },
};
export default template;
