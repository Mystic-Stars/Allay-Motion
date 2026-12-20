// C284 展纸留白（docs/templates/blank-survey-sheet.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, pose, SEG } from './layout';
import { WOODLAND } from './woodland';
import { itemMap } from '../../_lib/src/split-item';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
// 由两端轴的位置反推纸面可见区域。字和图案留在纸上，卷轴经过时自然遮住。
const FRAGMENT = `
${GLSL_COMMON}
${WOODLAND}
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
vec3 icon(vec3 c,sampler2D tex,vec2 pos,float size,float angle) {
  if (size<=0.0) return c;
  vec2 uv=rot2(angle)*vec2(pos.x,-pos.y)/size+0.5;
  if (any(greaterThan(abs(uv-0.5),vec2(0.62)))) return c;
  vec4 a=relief(tex,uv);
  float shadow=texture2D(tex,uv-vec2(0.09,-0.08)).a;
  return mix(c*(1.0-0.32*shadow),a.rgb,a.a);
}
uniform sampler2D leftBadge, rightBadge, bg, chestSheet, liquid;
uniform float useChest, usePotion, isMace;
vec3 chestFront(vec3 c, vec2 p) {
  // 箱盖、箱身和锁分别使用箱子实体贴图的前面，按原版 64×64 展开图换算。
  vec2 cell=floor(p/2.42+7.0);
  float m=max(abs(p.x),abs(p.y));
  if (m>17.5) return c;
  if (m>16.7) return vec3(0.011,0.008,0.006);
  vec2 tile=vec2(42.0+cell.x,cell.y<5.0 ? 18.0-cell.y : 46.0-cell.y);
  bool clasp=cell.x>=6.0 && cell.x<8.0 && cell.y>=4.0 && cell.y<6.0;
  if (clasp) tile=vec2(cell.x-2.0,8.0-cell.y);
  vec2 uv=(tile+0.5)/64.0;
  vec4 tex=texture2D(chestSheet,vec2(uv.x,1.0-uv.y));
  float shade=clamp(0.85+0.55*luma(tex.rgb),0.86,1.15);
  vec3 wood=vec3(0.51,0.205,0.010)*shade;
  if (cell.y==1.0 && cell.x<12.0) wood=vec3(0.96,0.44,0.06);
  if (cell.y==5.0) wood*=0.07;
  if (cell.y>5.0 && cell.y<8.0) wood*=0.49;
  if (m>14.5) wood*=0.15;
  if (clasp) wood=vec3(0.64,0.55,0.44)*shade;
  return mix(c,mix(wood,tex.rgb,clasp ? 0.10 : 0.055),tex.a);
}

vec3 bottleFront(vec3 c, vec2 p) {
  // 瓶颈直接取纹理，瓶腹的内外两层按描边和折光分开采样。
  vec2 uv=vec2(p.x,-p.y)/38.0+0.5;
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) return c;
  if (p.y< -6.0) return icon(c,rightBadge,p,38.0,0.0);
  vec2 v=p-vec2(0,4.5);
  float m=max(abs(v.x),abs(v.y));
  if (m>12.7) return c;
  vec4 glass=texture2D(rightBadge,uv);
  vec4 drop=texture2D(liquid,vec2(p.x,-v.y)/50.0+vec2(0.5,0.34));
  vec3 tint=vec3(0.008,0.103,0.79)*(0.94+0.12*drop.r);
  if (m>7.0 || v.y< -6.0) tint=vec3(0.13,0.35,0.78);
  if ((v.x< -8.0 || v.y>8.0) && m<10.5) tint=vec3(0.36,0.66,1.0);
  if (m>10.5) tint=vec3(0.011,0.022,0.059);
  return mix(tint,glass.rgb,glass.a*0.06);
}
uniform vec4 cropUv;
uniform float hole, travel, forest;
uniform vec2 badges;
float stamp(int row, vec2 uv) {
  if (any(greaterThan(abs(uv-0.5),vec2(0.5)))) return 0.0;
  return texture2D(letters,vec2(uv.x,(float(row)+uv.y)/4.0)).r;
}
vec3 label(vec3 c,int row,vec2 pos,vec2 dim,vec3 dye,float start) {
  vec2 uv=pos/dim+0.5;
  if (uv.x<0.0 || uv.x>=1.0) return c;
  float cell=floor(texture2D(letters,vec2(uv.x,(float(row)+0.5)/4.0)).g*255.0+0.5);
  float delay=row==0 ? 2.2 : row==1 ? 0.87 : row==2 ? 1.06 : 1.85;
  float age=f-start-delay*cell;
  if (age<=0.0) return c;
  float k=smoothstep(0.0,row==0 ? 9.0 : 5.0,age);
  float jump=row==0 ? 1.74 : 0.22;
  uv.y=(uv.y-0.5-jump*(1.0-k))/max(k,0.001)+0.5;
  vec2 shadow=row==0 ? vec2(3.8,3.8) : vec2(1.72,1.8);
  c=mix(c,c*0.39,stamp(row,uv-shadow/dim)*k);
  return mix(c,dye,stamp(row,uv)*k);
}

// 卷纸的折口固定在纸的局部格子上。左右卷边的折口深浅和间隔不同。
vec4 roller(float u, float v, bool left) {
  float row=floor((v+117.0)/3.66);
  float end=abs(v);
  float reach=left ? 31.6 : 26.9;
  bool cut=left ? (row==4.0 || row==16.0 || row==22.0 || row==28.0 || row==42.0 || row==57.0 || row==61.0)
                : (row==3.0 || row==10.0 || row==22.0 || row==34.0 || row==41.0 || row==52.0);
  bool fold=left ? (row==5.0 || row==17.0 || row==23.0 || row==41.0 || row==43.0 || row==58.0 || row==60.0)
                 : (row==4.0 || row==11.0 || row==23.0 || row==35.0 || row==42.0 || row==53.0);
  if (left && (row>=11.0 && row<16.0 || row>=20.0 && row<27.0 || row>=38.0 && row<=43.0 || row>=55.0 && row<60.0)) reach-=3.7;
  if (!left && (row>=8.0 && row<13.0 || row>=20.0 && row<25.0 || row>=33.0 && row<38.0 || row>=49.0 && row<58.0)) reach-=3.7;
  float crease=left ? (row==42.0 ? 25.5 : row==16.0 ? 17.8 : 13.2) : (row==41.0 ? 14.0 : 12.3);
  float tip=left ? (v<0.0 ? 113.1 : 114.0) : (v<0.0 ? 115.5 : 117.0);
  if (u>=0.0 && u<reach && end<tip-(u<4.0 ? 3.6 : 0.0)) {
    bool dark=u>reach-3.65 || (cut && u>reach-crease) || (fold && u>reach-7.2) || end>tip-3.6;
    return vec4(paper*(dark ? 0.50 : 1.0),1.0);
  }
  float edge=left ? 42.6 : 36.3;
  if (u>=edge-25.0 && u<edge && end<132.0) {
    vec3 wood=u<edge-6.4 ? vec3(0.11,0.046,0.014) : vec3(0.108,0.067,0.037);
    if (end>129.4 || u>edge-1.8) wood*=0.39;
    if (mod(row,16.0)<4.0) wood*=0.78;
    return vec4(wood,1.0);
  }
  if (u>=-3.7 && u<edge && ((v>0.0 && end<tip+6.0) || (u>=edge-26.5 && v<139.0 && v>0.0)))
    return vec4(vec3(0.045,0.026,0.009),0.93);
  if (u>=-3.7 && u<0.0 && v> -tip && v<0.0) return vec4(vec3(0.045,0.026,0.009),0.93);
  return vec4(0.0);
}

float trim(float x, bool top) {
  float i=floor((x+183.0)/3.66);
  // 左右两段纸的压痕间距不同，深缺口两边有逐级变浅的台阶。
  if (i<50.0) {
    float n=mod(i,25.0);
    if (top) {
      if (n==5.0) return 4.0;
      if (n==4.0 || n==14.0 || n==21.0) return 2.0;
      if (n<11.0 || n==13.0 || n==15.0 || n==22.0) return 1.0;
    } else {
      if (n==0.0) return 4.0;
      if (n==5.0 || n==20.0) return 3.0;
      if (n==1.0 || n==2.0 || n==12.0 || n==13.0 || n==19.0) return 2.0;
      if (n==3.0 || n==4.0 || n>=9.0 && n<22.0) return 1.0;
    }
  } else {
    float n=mod(i-50.0,30.0);
    if (top) {
      if (n==22.0) return 3.0;
      if (n==2.0 || n==3.0 || n==10.0) return 2.0;
      if (n==1.0 || n==4.0 || n==5.0 || n>=17.0 && n<29.0) return 1.0;
    } else {
      if (n==23.0) return 3.0;
      if (n==9.0 || n==24.0) return 2.0;
      if (n>=4.0 && n<=6.0 || n>=22.0 && n<=27.0 || n==29.0) return 1.0;
    }
  }
  return 0.0;
}
void main() {
  vec2 screen=vec2(vPos.x,-vPos.y)/fit;
  vec2 p=screen+vec2(320,180);
  vec4 outCol=vec4(0.0);
  vec2 pitch=vec2(640.0,360.0)/45.0;
  vec2 cell=(floor(p/pitch)+0.5)*pitch;
  if (length(cell-vec2(311.0,174.6))<hole*max(1.0,length(uStage)/(fit*734.3024))) discard;
  vec2 stagePoint=screen*fit/uStage+0.5;
  if (forestVisible(p,forest)) {
    vec3 col=forestColor(p);
    vec2 uv=mix(cropUv.xy,cropUv.zw,stagePoint);
    vec4 tex=texture2D(bg,vec2(uv.x,1.0-uv.y));
    outCol=vec4(mix(col,tex.rgb,tex.a),1.0);
  }
  vec2 q=rot2(-lean)*(p-roll.xy)/zoom;

  // 透视只改变两侧高度，第二幕的木杆仍近乎垂直。
  float turn=smoothstep(250.0,285.0,f);
  q.y/=1.0+turn*(0.00031*q.x-0.01);
  bool left=q.x<0.0;
  float rim=roll.z-abs(q.x);
  float bar=left ? 42.6 : 36.3;
  if (rim<bar) {
    vec4 shaft=roller(rim,q.y,left);
    if (shaft.a>0.0) outCol=shaft;
  } else {
    float bite=trim(q.x,q.y<0.0);
    float depth=roll.w-abs(q.y)-3.66*bite;
    if (depth<0.0 && depth> -5.8 && q.y>0.0) outCol=vec4(0.044,0.025,0.009,0.94);
    if (depth>=0.0) {
      vec3 c=paper*mix(vec3(1.018,1.013,1.028),vec3(1.),turn);
      if (depth<3.66) c*=0.51;
      if (rim<bar+0.7) c*=0.74;
      c*=mix(vec3(1.0),vec3(1.013,1.038,1.058),turn);
      if (f<224.0) {
        c=label(c,0,q+vec2(.85,77.35),vec2(186,23.35),ink,38.5);
        float gain=smoothstep(45.0,56.0,f);
        c=icon(c,first,q+vec2(118,-26),81.0*gain,-0.94);
        c=icon(c,last,q-vec2(128,26),85.0*gain,-0.74);
      } else {
        c=label(c,1,q+vec2(24.1,12.55),vec2(101,13.5),ink,259.0);
        c=label(c,2,q-vec2(1.0,12.45),vec2(151,15.5),ink,267.0);
        c=label(c,3,q-vec2(4.3,49.8),vec2(157,15.5),ink,271.5);
        for (int i=0;i<2;i++) {
          float gain=badges[i];
          if (gain<=0.0) continue;
          vec2 v=(q-vec2(i==0 ? -40.6 : 28.0,-67.4))/gain;
          float m=max(abs(v.x),abs(v.y));
          if (m<23.5) {
            c=i==0 ? vec3(0.017,0.47,0.49) : vec3(0.023,0.117,0.486);
            if (min(v.x,v.y)<-21.0) c=i==0 ? vec3(0.17,0.75,0.69) : vec3(0.07,0.23,0.79);
            if (max(v.x,v.y)>19.4) c*=0.43;
            if (max(v.x,v.y)>21.0) c*=0.05;
            if (i==0) c=useChest>0.5 ? chestFront(c,v) : icon(c,leftBadge,v,38.0,0.0);
            else c=usePotion>0.5 ? bottleFront(c,v) : icon(c,rightBadge,v,38.0,0.0);
          }
        }
      }
      outCol=vec4(c,1.0);
    }
  }
  if (f>45.0) {
    vec2 origin=vec2(min(roll.x,318.0),roll.y)+zoom*vec2(6,20);
    vec2 rel=p-mix(origin,vec2(192,176),travel);
    float k=smoothstep(45.0,54.0,f)*mix(118.0,189.0,travel)*zoom;
    // 对重锤沿柄轴压低锤头、拉长柄。轮廓和凹凸仍全部来自运行时物品。
    vec2 local=vec2(rel.x,-rel.y)/max(0.01,k);
    vec2 axis=rot2(.255)*local;
    if (isMace>.5) {
      axis.x*=mix(1.39,.94,smoothstep(.065,.19,axis.y));
      axis.y=axis.y*.85+.63*max(0.,axis.y-.13)-.079;
    }
    vec2 uv=rot2(-.825)*axis+.5;
    if (all(lessThan(abs(uv-0.5),vec2(0.5)))) {
      vec4 sprite=relief(mainItem,uv);
      if (isMace>.5) {
        float metal=smoothstep(.036,.117,axis.y);
        vec3 handle=vec3(.92,.30,.13)*luma(sprite.rgb);
        sprite.rgb=mix(handle,sprite.rgb*vec3(.88,.99,1.09),metal);
      }
      outCol=straight(over(pm(sprite.rgb,sprite.a),pm(outCol.rgb,outCol.a)));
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
    const lines = [params.title, params.line1, params.line2, params.line3];
    const width = 744, height = 92;
    const data = new Uint8Array(width * height * 4 * lines.length);
    lines.forEach((line, row) => {
      const text = str(line, '').trim();
      if (!text) return;
      const b = ctx.text.rasterize({ text, font: fontOf(row === 0 ? params.titleFont : params.font), size: 2, cells: 2 });
      const first = b.data.indexOf(1), last = b.data.lastIndexOf(1);
      if (first < 0) return;
      const y0 = Math.floor(first / b.width), h = Math.floor(last / b.width) - y0 + 1;
      // 用字间的空列划分动画单元，避免一个字的左右笔画分两次进入。
      const spans: [number, number][] = [];
      for (let x = 0; x < b.width; x++) {
        for (let y = y0; y < y0 + h; y++) {
          if (!b.data[y * b.width + x]) continue;
          const prev = spans.at(-1);
          if (prev && prev[1] === x) prev[1]++;
          else spans.push([x, x + 1]);
          break;
        }
      }
      if (!spans.length) return;
      const x0 = spans[0]![0], w = spans[spans.length - 1]![1] - x0;
      const end = row === 0 ? 8 : row === 1 ? 10 : 14;
      let j = 0;
      for (let x = 0; x < width; x++) {
        const sx = x0 + Math.floor((x + 0.5) * w / width);
        while (j + 1 < spans.length && sx >= spans[j]![1]) j++;
        const cell = Math.round(end * j / Math.max(1, spans.length - 1));
        for (let y = 0; y < height; y++) {
          const i = (y0 + Math.floor((y + 0.5) * h / height)) * b.width + sx;
          const index = 4 * ((row * height + y) * width + x);
          data[index] = b.data[i] ? 255 : 0;
          data[index + 1] = cell;
        }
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
    const chest = params.item4 === 'minecraft:chest' ? await ctx.resources.texture('minecraft:entity/chest/normal', { optional: true }) : null;
    const bottle = params.item5 === 'minecraft:potion' ? await ctx.resources.texture('minecraft:item/potion', { optional: true }) : null;
    const liquid = bottle ? await ctx.resources.texture('minecraft:item/potion_overlay', { optional: true }) : null;
    const left = chest ? null : await get('item4');
    const right = bottle ?? await get('item5');
    const bg = await loadImage(ctx, params.background);
    const u = {
      letters: { value: letters }, fit: { value: Math.min(stage.width / 640, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
      paper: { value: linearColor(ctx, params.paper, '#D3BC93') }, ink: { value: linearColor(ctx, params.ink, '#FFFFFF') },
      roll: { value: [0, 0, 0, 0] }, lean: { value: 0 }, f: { value: 0 },
      forest: { value: 0 }, badges: { value: [0, 0] },
      first: { value: first }, mainItem: { value: mainItem }, last: { value: last },
      chestSheet: { value: chest }, liquid: { value: liquid },
      isMace: { value: Number(params.item2 === 'minecraft:mace') },
      useChest: { value: Number(!!chest) }, usePotion: { value: Number(!!liquid) },
      leftBadge: { value: left }, rightBadge: { value: right }, bg: { value: bg?.texture ?? null },
      cropUv: { value: coverUv(bg?.aspect ?? 1, stage.width / stage.height) }, hole: { value: 0 }, travel: { value: 0 },
    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const f of CUES) {
      if (f === 213 || f === 374) clock.cue(f, 'turnSound', 'turnVolume');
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
        u.hole.value = p.hole;
        u.forest.value = p.forest;
        u.badges.value = p.badges;
        u.travel.value = p.offset;
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
