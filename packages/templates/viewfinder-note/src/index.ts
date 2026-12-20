// C318 取景速记（docs/templates/viewfinder-note.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, str, fontOf } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, noteSample, SEG, noteLines } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, hasImage, inkAlpha;
uniform vec3 blank;
uniform vec4 crop;
uniform sampler2D photo, skin;
uniform float hasSkin, blockTitle;
uniform float rightEdge, alpha, stroke, inset, second, shift, exposure;
uniform vec3 outline, letter;
uniform sampler2D letters;
uniform float rows;
float ink(float row, vec2 q, vec2 size) {
  vec2 uv=q/size+0.5;
  if (any(greaterThanEqual(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(letters,vec2(uv.x,(row+uv.y)/rows)).r;
}
vec4 picture(vec2 uv) {
  if (hasImage<0.5) return vec4(blank,1.0);
  vec2 src=mix(crop.xy,crop.zw,uv);
  return texture2D(photo,vec2(src.x,1.0-src.y));
}

// 默认标题的竖笔宽约 10.5，孔宽约 4。先对笔画求并，再向外扩描边，避免堵住内孔。
float bar(vec2 p, float l, float t, float r, float b) {
  vec2 d=max(vec2(l,t)-p,p-vec2(r,b));
  return length(max(d,0.0))+min(max(d.x,d.y),0.0);
}
float blockWord(vec2 p) {
  float d=99.0;
  for (int i=0;i<9;i++) {
    float x=i==0 ? 92.2 : i==1 ? 123.14 : i==2 ? 150.3 : i==3 ? 181.3 : i==4 ? 212.22 :
            i==5 ? 243.13 : i==6 ? 284.46 : i==7 ? 315.36 : 346.3;
    vec2 q=p-vec2(x,29.33);
    if (q.x< -13.0 || q.x>39.0) continue;
    float w=25.65;
    if (i==3) {
      d=min(d,bar(q,0.0,0.0,11.0,18.4));
      d=min(d,bar(q,14.6,0.0,w,18.4));
      d=min(d,bar(q,0.0,11.0,w,18.4));
      d=min(d,bar(q,7.3,16.0,18.3,36.73));
    } else if (i==8) {
      d=min(d,bar(q,0.0,0.0,11.0,22.0));
      d=min(d,bar(q,14.6,0.0,w,22.0));
      d=min(d,bar(q,0.0,14.75,w,22.0));
      d=min(d,bar(q,3.66,20.0,22.0,29.35));
      d=min(d,bar(q,7.3,28.0,18.3,36.73));
    } else {
      d=min(d,bar(q,0.0,0.0,11.0,36.73));
      if (i!=1) d=min(d,bar(q,0.0,0.0,w,7.34));
      if (i==1 || i==4 || i==7) d=min(d,bar(q,0.0,29.35,i==1 ? 22.0 : w,36.73));
      if (i!=1 && i!=7) d=min(d,bar(q,0.0,14.75,(i==4 || i==5) ? 22.0 : w,22.0));
      if (i==5) {
        // R 上右竖笔在横笔处向内收一个台阶，再向外折回。
        d=min(d,bar(q,14.65,0.0,w,14.75));
        d=min(d,bar(q,14.65,18.35,w,36.73));
      } else if (i!=1 && i!=4) {
        d=min(d,bar(q,14.65,0.0,w,(i==0 || i==6) ? 22.0 : 36.73));
      }
    }
  }
  return d;
}
void main() {
  vec2 p=vec2(vPos.x+uStage.x*0.5,uStage.y*0.5-vPos.y)/fit;
  vec2 a=(p-vec2(inset-18.0,0))/zoom+vec2(377.0-rightEdge,0.0);
  if (a.y>102.0 || a.x>390.0 || a.x< -5.0) discard;
  vec2 q=a-vec2(46.5+shift,49.2);
  vec4 c=vec4(0.0);
  float x=abs(q.x)/34.5;
  float top=-38.0+x*17.0;
  float joinY=-5.0-x*16.0;
  // 头部六边形向左下投影。透明底只保留投影本身。
  vec2 h=abs(q+vec2(2.2,-1.2));
  float rim=max(h.x-34.5,(h.y+0.493*h.x-38.0)*0.897);
  c.a=0.19*(1.0-smoothstep(-10.0,10.0,rim));
  if (x<1.0 && top<q.y && q.y<38.3-17.0*x) {
    bool roof=q.y<joinY;
    vec2 uv=vec2(q.x>0.0 ? x : 1.0-x,(q.y-joinY)/43.0);
    if (roof) uv=vec2((q.y+38.0)/33.0)+vec2(q.x,-q.x)/69.0;
    vec4 pic=picture(uv);
    if (hasSkin>0.5) {
      vec2 offset=roof ? vec2(8,0) : q.x<0.0 ? vec2(0,8) : vec2(8,8);
      vec2 size=vec2(64,textureSize(skin,0).y==textureSize(skin,0).x ? 64 : 32);
      vec2 st=(offset+clamp(uv,0.001,0.999)*8.0)/size;
      pic=texture2D(skin,vec2(st.x,1.0-st.y));
      vec4 hat=texture2D(skin,vec2(st.x+0.5,1.0-st.y));
      pic.rgb=mix(pic.rgb,hat.rgb,hat.a);
    }
    float light=hasSkin>0.5 ? (roof ? 0.56 : q.x<0.0 ? 0.24 : 0.51)
                            : (roof ? 0.68 : q.x<0.0 ? 0.36 : 0.93);
    vec3 lit=mix(blank,pic.rgb,pic.a)*light;
    if (hasSkin>0.5 && !roof) lit+=vec3(0.0008,0.003,0.009)*smoothstep(0.0,0.1,lit.r);
    c=vec4(lit,1.0);
  }
  float face=0.0;
  if (a.x>81.0 && blockTitle>0.5) {
    float d=blockWord(a);
    float coverage=1.0-smoothstep(stroke-0.5,stroke+0.5,d);
    // 保持描边锐利。只在白字移动时积分笔画，避免线性累积把黑色字孔冲白。
    face=clamp(0.41-d*2.0,0.0,1.0);
    if (exposure>0.2 && coverage>0.0) {
      face=0.0;
      for (int j=-6;j<=6;j++) {
        float sd=blockWord(a+vec2(float(j)*exposure/6.5,0.0));
        face+=clamp(0.5-sd,0.0,1.0)/13.0;
      }
    }
    if (coverage>0.0) c=vec4(outline,coverage);
  } else if (a.x>81.0 && abs(a.y-47.5)<37.0) {
    vec2 r=a-vec2(232.0+shift,46.5);
    float row=second>0.0 && r.y>0.0 ? 1.0 : 0.0;
    r.y-=second*(row*24.0-12.0);
    vec2 size=vec2(276.0,34.0-second*20.0);
    float center=ink(row,r,size);
    float weight=1.1-0.65*second;
    float border=center;
    for (int i=0;i<12;i++) {
      float angle=float(i)*0.523599;
      vec2 d=vec2(cos(angle),sin(angle));
      center=max(center,ink(row,r+d*weight,size));
      border=max(border,max(ink(row,r+d*(stroke+weight),size),ink(row,r+d*(0.5*stroke+weight),size)));
    }
    face=center;
    if (max(center,border)>0.0) c=vec4(outline,1.0);
  }
  // 两层各自淡出。先在显示色域合成实色字与其背后的黑底，保留透明背景。
  c.a*=mix(alpha,inkAlpha,face);
  if (face>0.0) {
    vec3 inkColor=sRGBTransferOETF(vec4(letter,1.0)).rgb;
    vec3 borderColor=sRGBTransferOETF(vec4(outline,1.0)).rgb;
    float weight=face*alpha/max(mix(alpha,inkAlpha,face),0.00001);
    c.rgb=sRGBTransferEOTF(vec4(mix(borderColor,inkColor,weight),1.0)).rgb;
  }
  gl_FragColor=c;
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage } = ctx;
    const clock = recipeClock(ctx, SEG);
    const pic = await loadImage(ctx, params.image);
    // 文字只在初始化时光栅化。逐行裁掉上下空白，保留空行的索引。
    const lines = noteLines(str(params.note, ''));
    const font = fontOf(params.font);
    const letters = makeTextAtlas(ctx, lines, font);
    const blockTitle = params.note === 'PLAYER POV' && font.family === 'minecraft:default' &&
      !font.italic && !font.bold && !font.strikethrough && !font.underline;
    const skinId = str(params.skin, '');
    const primary = !pic && skinId ? await ctx.resources.texture(skinId, { optional: true }) : null;
    const skin = !pic && !primary && skinId === 'minecraft:entity/player/wide/steve'
      ? await ctx.resources.texture('minecraft:entity/steve', { optional: true }) : primary;
    const blur = bool(params.motionBlur, true);
    const uniforms = {
      shift: { value: 0 }, exposure: { value: 0 },
      skin: { value: skin },
      hasSkin: { value: Number(!!skin) },
      blockTitle: { value: Number(blockTitle) },
      fit: { value: Math.min(stage.width / 416, stage.height / 360) },
      zoom: { value: num(params.scale, 1) },
      inkAlpha: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#6E4B31') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 1) },
      rightEdge: { value: 0 },
      alpha: { value: 0 },
      stroke: { value: num(params.stroke, 3) * 1.68 },
      inset: { value: num(params.inset, 18) },
      second: { value: lines[1] ? 1 : 0 },
      outline: { value: linearColor(ctx, params.outline, '#000000') },
      letter: { value: linearColor(ctx, params.typeColor, '#FFFFFF') },
      letters: { value: letters },
      rows: { value: lines.length },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms });
    for (const frame of CUES) clock.cue(frame);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = noteSample(f, frame, blur);
        uniforms.shift.value = p.shift;
        uniforms.exposure.value = p.exposure;
        layer.mesh.visible = visible && p.visible;
        uniforms.inkAlpha.value = p.inkAlpha;
        uniforms.rightEdge.value = p.right;
        uniforms.alpha.value = p.alpha;
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
