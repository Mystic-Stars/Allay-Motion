// C264 夜航影窗（docs/templates/night-slide.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, fontOf, num, str } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, ECHOES, echoAt, letterAt, pose, SEG } from './layout';

const STARS = { spacing: 32, radius: 1.2, opacity: 0.18, seed: 264 };
const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform vec4 cropUv;
uniform float moonMode, radius, irisX;
uniform vec4 satellites[6];
uniform float side;
uniform float passing;
uniform vec2 blockLetters;
uniform vec4 labelMove;
uniform vec4 glyphs[10];
uniform vec2 arcPose;
uniform vec2 center;
uniform vec3 blank, tint, accent;
uniform sampler2D photo, letters;
uniform float fit, zoom, f, spin, size, fade, shift, topY, density, echo, loaded;
float ink(vec2 uv, float row) {
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(letters,vec2(uv.x,(uv.y+row)/3.0)).r;
}
vec3 moonSample(vec2 q) {
  vec2 uv=mix(cropUv.xy,cropUv.zw,clamp(q+0.5,0.001,0.999));
  return texture2D(photo,vec2(uv.x,1.0-uv.y)).rgb;
}
vec3 printAt(vec2 q,float softness) {
  if (moonMode<0.5) {
    vec2 uv=mix(cropUv.xy,cropUv.zw,clamp(q+0.5,0.001,0.999));
    vec4 c=texture2D(photo,vec2(uv.x,1.0-uv.y));
    return mix(blank,c.rgb,loaded*c.a);
  }
  // 只在月面内插值，不让月相图的黑底渗入。主图保留方形坑纹，副本散焦更强。
  vec2 grid=(q+0.5)*8.0-0.5;
  vec2 xy=(floor(grid)+0.5)/8.0-0.5;
  vec2 k=smoothstep(0.5-softness,0.5+softness,fract(grid));
  vec3 surface=mix(mix(moonSample(xy),moonSample(xy+vec2(0.125,0)),k.x),
                   mix(moonSample(xy+vec2(0,0.125)),moonSample(xy+0.125),k.x),k.y);
  // 月光由左上向右下衰减，背光两边各有独立的半影，最外圈再次受光。
  float sx=smoothstep(0.04,0.39,q.x), sy=smoothstep(0.09,0.46,q.y);
  float direct=(1.49-0.52*q.x-0.71*q.y)*(1.0-0.64*sx)*(1.0-0.47*sy);
  float rim=max(abs(q.x),abs(q.y));
  float bevel=smoothstep(0.404,0.506,rim)*(0.19+0.13*max(q.x,-q.y));
  float ambient=0.106*(1.0-smoothstep(-0.32,0.39,q.x+q.y));
  float shade=0.058*exp(-dot(q,q)*15.0);
  vec3 lit=surface*direct+ambient+shade;
  // 月面下缘留有一层横向反射光，沿边逐渐暗下。
  lit+=0.117*exp(-pow(abs(q.y-0.31)/0.105,2.0))*(1.0-smoothstep(-0.08,0.31,q.x));
  return (lit+bevel)*vec3(0.949,1.0,1.135)+vec3(0.0,0.003,0.022);
}
vec3 copyAt(vec3 c, vec2 p, vec4 target) {
  vec2 uv=rot2(-target.z)*(p-target.xy)/target.w;
  float softness=mix(0.031,0.12,smoothstep(-0.16,0.5,uv.y));
  float strength=1.0-smoothstep(0.516-softness,0.516+softness,max(abs(uv.x),abs(uv.y)));
  if (strength>0.0) {
    // 副本上半部保留方格，下沿向暗部化开。
    vec3 image=printAt(uv,0.26);
    float upper=1.0-smoothstep(-77.0,-18.0,target.y);
    if (moonMode>0.5) {
      image=mix(min(image,vec3(0.85,0.96,1.0)),vec3(0.37,0.57,0.82),0.34);
      image*=1.0-0.86*smoothstep(0.07,0.51,uv.y);
    }
    c=mix(c,min(image,vec3(1.0)),(0.212-0.051*upper)*strength);
  }
  return c;
}
// 默认标题每个字用 7 × 7 阶梯笔画，6.1 宽的横笔配 12.2 宽的竖笔。
float stroke(int glyph, vec2 pos) {
  ivec2 q=ivec2(floor(pos/vec2(6.14,6.34)));
  int x=q.x, y=q.y;
  if (x<0 || x>=7 || y<0 || y>=7) return 0.0;
  bool cap=y==0 || y==6;
  bool stem=x<2 || x>=5;
  if (glyph==0 || glyph==7) {
    int offset=cap ? 2 : y==1 || y==5 ? 1 : 0;
    return float((x>=offset && (cap || x<offset+2)) || (y==3 && x>=4) || (x>=5 && y>3));
  }
  if (glyph==1) return float(x<2 || y==6);
  if (glyph==2 || glyph==3) return float(cap ? x>0 && x<6 : stem);
  if (glyph==4) return float(stem || (y==1 && (x==2 || x==4)) || y==2 || y==3 || (y==4 && x==3));
  if (glyph==5) return float(stem || (y==1 && x==2) || (y==2 && x>=2 && x<=3) ||
    (y==3 && x>=2 && x<=4) || (y==4 && x>=3 && x<=4) || (y==5 && x==4));
  if (glyph==6 || glyph==9) return float(((glyph==6 ? cap : y==0) && x<6) || x==2 || x==3);
  return float(stem || y==3);
}
vec3 lettering(vec3 c, vec2 p, int row) {
  if (abs(p.x)>187.0 || p.y>20.0) return c;
  for (int i=0;i<5;i++) {
    int glyph=row*5+i;
    vec4 box=glyphs[glyph];
    if (box.z<=0.0 || p.x<box.x || p.x>=box.x+box.z) continue;
    vec2 q=(p-box.xy)*vec2(42.98,44.38)/box.zw;
    if (q.y< -0.88 || q.y>55.0) continue;
    float face=stroke(glyph,q);
    float extrude=max(stroke(glyph,q-vec2(0,9.6)),stroke(glyph,q-vec2(0,5)));
    float sheen=1.0-stroke(glyph,q-vec2(1.85,1.7));
    float gloss=1.0-stroke(glyph,q-vec2(3.45,3.35));
    vec3 color=mix(accent,vec3(1,0.151,1),0.73*gloss);
    color=mix(color,vec3(1,0.66,1),0.87*sheen);
    // 发亮的上沿和左沿在相邻背景上留下窄色带。
    float edgeGlow=(stroke(glyph,q+vec2(0.88,0))+stroke(glyph,q+vec2(0,0.88)))*0.5;
    c=mix(c,accent,0.21*edgeGlow*(1.0-face));
    float alpha=smoothstep(0.0,24.0,box.w);
    c=mix(c,vec3(0.009,0.001,0.013),extrude*alpha);
    c=mix(c,color,face*alpha);
  }
  return c;
}
void main() {
  vec2 screen=vec2(vPos.x,-vPos.y)/fit;
  vec2 curtain=screen-vec2(irisX-320.0,topY-180.0+radius);
  float opening=1.0-smoothstep(radius-1.2,radius+1.2,length(curtain));
  if (opening<=0.0) discard;
  vec2 p=screen/(size*zoom);
  vec2 q=p-center;
  vec2 arc=p-vec2(3.6,arcPose.x);
  float d=length(arc)-arcPose.y;
  float inside=(1.0-smoothstep(-9.0,0.0,d))*(1.0-smoothstep(-17.0,65.0,arc.y));
  vec3 c=tint*mix(vec3(1.05,1.0,1.02),vec3(1.04,0.45,1.09),inside);
  float halo=(1.0-smoothstep(-24.0,56.0,arc.y))*smoothstep(4.0,18.0,f);
  halo*=smoothstep(62.0,136.0,abs(arc.x));
  c+=vec3(0.099,0.151,0.246)*halo*(0.65*(1.0-smoothstep(1.25,2.32,abs(d)))+0.099*exp(-abs(d)/10.0));
  vec2 wash=(p-vec2(6,-72))/vec2(125,68);
  c+=vec3(0.012,0.0001,0.017)*exp(-dot(wash,wash));
  c+=vec3(0.002,0.0,0.004)*exp(-dot(p,p)/33000.0);
  c*=1.0-0.88*smoothstep(231.0,366.0,length(screen));
  vec2 grid=p/${STARS.spacing}.0;
  ivec2 cell=ivec2(floor(grid));
  float seed=rand2(cell,${STARS.seed}u);
  vec2 star=vec2(rand2(cell,5u),rand2(cell,6u));
  float dotSize=length(fract(grid)-star)*${STARS.spacing}.0;
  if (seed<density) c+=vec3(0.4,0.65,1.0)*${STARS.opacity}*(1.0-smoothstep(0.1,${STARS.radius},dotSize));
  if (echo>0.5) {
    // 顶部转过字牌的副本先被遮住，再从左下补入。
    if (f<100.0) {
      vec2 xy=vec2(0.0,160.0)+rot2(passing)*vec2(0.0,-271.0);
      c=mix(c,copyAt(c,p,vec4(xy,passing+0.79,52.0)),1.0-smoothstep(70.0,100.0,f));
    }
    for (int i=0;i<6;i++) c=copyAt(c,p,satellites[i]);
  }
  vec2 label=p-labelMove.xy;
  label.x/=labelMove.w;
  if (abs(label.x)<95.25 && label.y>=-10.85 && label.y<13.65) {
    vec3 plate=vec3(0.36,0.382,0.739);
    if (label.y< -9.15 || label.x< -93.55) plate=vec3(0.89,0.907,1.0);
    if (label.y>10.25 || label.x>94.1) plate=vec3(0.14,0.12,0.264);
    // 左边缘固定在 -86，第二、三词各自留出字间空白。
    float dx=label.x+86.0;
    float pen=dx-1.55*smoothstep(48.0,57.0,dx)-1.08*smoothstep(78.0,87.0,dx);
    vec2 text=vec2(pen/171.8,(label.y-labelMove.z)/10.0+0.5);
    vec2 delta=vec2(0.0033,0.036);
    float glyph=0.5*max(ink(text,0.0),ink(text-vec2(0.0054,0),0.0));
    glyph+=0.25*(ink(text+delta,0.0)+ink(text-delta*vec2(2.2,1.0),0.0));
    plate=mix(plate,vec3(0.0025,0.001,0.011),min(1.0,1.38*glyph));
    c=mix(c,plate,smoothstep(40.0,48.0,f));
  }
  for (int j=0;j<2;j++) {
    if (blockLetters[j]>0.5) {
      c=lettering(c,p,j);
      continue;
    }
    float r=float(j);
    vec2 pos=p-vec2(9.0+shift,-88.0+50.0*r);
    float cell=clamp(floor((pos.x+117.0)/47.0),0.0,4.0);
    float arrive=smoothstep(15.0,21.0,f-12.3*r-2.14*cell);
    pos.y-=33.0*(1.0-arrive);
    vec2 uv=pos/vec2(230.0,41.0)+0.5;
    if (abs(uv.y-0.6)>0.72 || arrive<=0.0) continue;
    vec2 w=vec2(0.009,0.046);
    float face=max(ink(uv,r+1.0),max(ink(uv-w,r+1.0),ink(uv+w,r+1.0)));
    face=max(face,max(ink(uv-w*vec2(1,-1),r+1.0),ink(uv+w*vec2(1,-1),r+1.0)));
    float edge=max(ink(uv-vec2(0.0,0.22),r+1.0),ink(uv-vec2(0.0,0.12),r+1.0));
    c=mix(c,vec3(0.008,0.0,0.007),edge*arrive);
    float highlight=1.0-ink(uv-vec2(0.005,0.032),r+1.0);
    c=mix(c,mix(accent,vec3(1.0,0.75,1.0),highlight*0.26),face*arrive);
  }
  vec2 tile=rot2(-spin)*q/side;
  if (moonMode>0.5) tile=(tile+vec2(0.001,0.007))*vec2(1.013,0.995);
  vec2 shadowTile=tile-vec2(0.075,0.0);
  if (all(lessThan(abs(shadowTile),vec2(0.5)))) c*=0.235;
  float coverage=1.0-smoothstep(0.496,0.504,max(abs(tile.x),abs(tile.y)));
  if (coverage>0.0) c=mix(c,printAt(tile,0.29),coverage);
  gl_FragColor=vec4(c,fade*opening);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    // 中央和六张副本共享同一时刻的帧，一次取样即可。
    const video = params.video ? await ctx.resources.video(params.video) : null;
    const image = video ?? await loadImage(ctx, params.image);
    const moonId = str(params.moon, '');
    const moon = !image && moonId ? await ctx.resources.texture(moonId, { optional: true }) : null;
    const old = !moon && !image && moonId === 'minecraft:environment/celestial/moon/full_moon'
      ? await ctx.resources.texture('minecraft:environment/moon_phases', { optional: true }) : null;
    const source = image?.texture ?? moon ?? old;
    const width = 512, height = 32;
    const data = new Uint8Array(width * height * 3 * 4);
    [params.caption, params.title1, params.title2].forEach((value, row) => {
      const text = str(value, '').trim();
      if (!text) return;
      const bmp = ctx.text.rasterize({ text, size: 2, cells: 2, font: fontOf(params.font) });
      const first = bmp.data.indexOf(1), last = bmp.data.lastIndexOf(1);
      if (first < 0) return;
      const y0 = Math.floor(first / bmp.width), h = Math.floor(last / bmp.width) - y0 + 1;
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = (y0 + Math.floor(y * h / height)) * bmp.width + Math.floor(x * bmp.width / width);
        data[4 * ((row * height + y) * width + x)] = bmp.data[i] ? 255 : 0;
      }
    });
    const letters = new THREE.DataTexture(data, width, height * 3, THREE.RGBAFormat);
    letters.needsUpdate = true;
    const font = fontOf(params.font);
    const plain = !font.shadow && !font.outline && font.family === 'minecraft:default' && !font.bold && !font.italic && !font.underline && !font.strikethrough;
    const u = {
      blockLetters: { value: [Number(plain && params.title1 === 'GLOOM'), Number(plain && params.title2 === 'NIGHT')] },
      glyphs: { value: new Array<number>(40).fill(0) }, arcPose: { value: [0,0] }, labelMove: { value: [0,0,0,1] },
      letters: { value: letters }, photo: { value: source }, loaded: { value: Number(!!source) },
      side: { value: 120 }, passing: { value: 0 },
      satellites: { value: ECHOES.flatMap((_,i) => echoAt(0,i)) }, moonMode: { value: Number(!!(moon || old)) }, radius: { value: 0 }, irisX: { value: 315 },
      cropUv: { value: old ? [0.09375, 0.1875, 0.15625, 0.3125] : moon ? [0.375, 0.375, 0.625, 0.625] : coverUv(image?.aspect ?? 1, 1) },
      fit: { value: Math.min(stage.width / 640, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
      tint: { value: linearColor(ctx, params.tint, '#081621') }, blank: { value: linearColor(ctx, params.blank, '#DEE5F5') }, accent: { value: linearColor(ctx, params.accent, '#ED25E9') },
      echo: { value: Number(bool(params.echo, true)) }, density: { value: num(params.stars, 5) / 12 },
      center: { value: [0, 0] }, spin: { value: 0 }, f: { value: 0 }, size: { value: 1 }, fade: { value: 0 }, shift: { value: 0 }, topY: { value: 0 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const f of CUES) {
      if (f === 43) clock.cue(f);
      else clock.cue(f, 'slideSound', 'slideVolume');
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.alpha > 0;
        if (layer.mesh.visible) video?.sample(t);
        u.f.value = f;
        u.center.value = [(p.x - 320) / p.size, (p.y - 180) / p.size];
        u.spin.value = p.spin;
        u.side.value = p.side / p.size;
        u.passing.value = p.passing;
        u.satellites.value = ECHOES.flatMap((_,i) => echoAt(f, i, p.size));
        u.size.value = p.size;
        u.fade.value = p.alpha;
        u.shift.value = p.shift;
        u.glyphs.value = Array.from({ length: 10 }, (_, i) => letterAt(f, i, p)).flat();
        u.arcPose.value = [(p.arcY - 180) / p.size, p.arcRadius / p.size];
        u.labelMove.value = [(p.labelX - 320) / p.size, (p.labelY - 180) / p.size,
          (p.captionY - p.labelY) / p.size, p.labelWidth / (190.5 * p.size)];
        u.topY.value = p.top;
        u.radius.value = p.radius;
        u.irisX.value = p.irisX;
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
