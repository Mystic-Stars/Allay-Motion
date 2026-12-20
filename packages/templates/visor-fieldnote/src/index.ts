// C120 观察窗手记（docs/templates/visor-fieldnote.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { num, str, fontOf } from '../../_lib/src/gui-kit';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { makeTextAtlas } from '../../_lib/src/text-atlas';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, letterOffset, letterScale, pose, SEG } from './layout';

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform float fit, zoom, f, hasImage;
uniform vec3 blank, panel;
uniform vec4 crop;
uniform sampler2D photo, shell;
uniform float hasShell, blockType;
uniform vec3 bounce, letterX;
uniform float leftEdge;
// 8 格立方体外壳。正面、左侧和底面按实体展开图取材。
vec3 headColor(vec2 uv, bool front, bool leftFace) {
  vec2 cell=clamp(floor(uv*8.0),0.0,7.0);
  vec2 offset=front ? vec2(8,8) : leftFace ? vec2(0,8) : vec2(16,0);
  vec2 st=(offset+cell+0.5)/vec2(64,32);
  vec4 surface=texture2D(shell,vec2(st.x,1.0-st.y));
  float gleam=surface.g*hasShell;
  float frost=0.80+0.28*gleam+0.06*rand2(ivec2(cell),120u);
  vec3 base=mix(panel,blank,0.14+0.31*uv.x)*frost;
  if (front) {
    bool eye=abs(uv.x-0.5)<0.366 && (cell.x==1.0 || cell.x==2.0 || cell.x==5.0 || cell.x==6.0) && (cell.y==5.0 || cell.y==6.0);
    bool glint=cell.y==1.0 && (cell.x<2.0 || cell.x>5.0);
    if (eye) return cell.y==6.0 ? vec3(0.986) : cell.x<4.0 ? vec3(0.80,0.95,0.98) : vec3(0.88,0.98,0.98);
    if (glint) {
      if (cell.x==0.0) return vec3(0.18,0.435,0.93);
      if (cell.x==1.0) return vec3(0.40,0.605,0.96);
      return cell.x==6.0 ? vec3(0.51,0.74,0.96) : vec3(0.31,0.54,0.96);
    }
    if (cell.y==7.0 || (cell.y==6.0 && abs(cell.x-3.5)<1.0)) {
      if (cell.x==7.0) return vec3(0.38,0.48,0.99);
      if (cell.x<2.0) return vec3(0.18,0.27,0.98);
      return abs(cell.x-3.5)<2.0 ? vec3(0.41,0.54,1.0) : vec3(0.22,0.30,1.0);
    }
    if (cell.y>=1.0 && cell.y<=2.0 && cell.x>=3.0 && cell.x<=5.0) base+=vec3(0.129,0.133,0.13);
    if ((cell.y==2.0 || cell.y==3.0) && cell.x<2.0) base+=vec3(0.102,0.11,0.15);
    if (cell.y==3.0 && cell.x>2.0) base+=vec3(0.049,0.054,0.13);
    if (cell.x==7.0 && cell.y<5.0) base+=vec3(0.12,0.128,0.18);
    if (cell.y==2.0 && (cell.x==2.0 || cell.x==6.0)) base+=vec3(0.044,0.048,0.0);
    if (cell.y==4.0) base+=vec3(0.035,0.036,0.0)*(cell.x==4.0 ? 1.9 : 1.0);
    if (cell.y==0.0) base+=vec3(0.069,0.061,0.0)*smoothstep(0.37,0.83,uv.x);
    if (cell.x==7.0 && cell.y>=5.0) base+=vec3(0.053,0.05,0.0);
    base*=1.0-0.13*smoothstep(0.45,0.65,uv.y);
  }
  base.b=0.98;
  return base;
}
uniform float rightEdge, cube, k, shift, lift, count, opacity, depthY;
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

void main() {
  vec2 p=vec2(vPos.x+uStage.x*0.5,uStage.y*0.5-vPos.y)/fit;
  p=(p-vec2(140,79))/(zoom*k)+vec2(140,79);
  float left=leftEdge;
  vec2 d=min(p-vec2(left,34),vec2(rightEdge,125.18)-p);
  float edge=min(d.x,d.y);
  float glow=exp(-length(min(d,0.0))/13.0)*exp(-pow(abs(p.x-133.0)/107.0,2.0));
  float cap=exp(-pow(abs(p.x-174.0)/110.0,2.0))*exp(-abs(p.y-30.0)/19.0);
  float spread=mix(1.0,0.923,smoothstep(40.0,65.0,f));
  vec4 c=vec4(panel*vec3(0.73,0.66,1.26),(0.143*glow+0.107*cap)*smoothstep(5.0,30.0,f)*spread);
  if (edge>0.0) {
    float u=(p.y-34.0)/91.0;
    float center=exp(-pow(abs(p.x-208.0)/79.0,2.0));
    float nearHead=exp(-pow(abs(p.x-116.0)/68.0,2.0));
    vec3 base=panel*mix(1.49,0.34,u)*(0.75+0.48*center);
    base+=vec3(0.048,0.038,0.14)*center*(1.0-u);
    base+=vec3(0.009,0.012,0.18)*nearHead;
    base+=vec3(0.0,0.0,0.11)*(1.0-smoothstep(0.35,0.87,u));
    base*=1.0-0.29*exp(-d.x/6.5);
    base+=vec3(0.47,0.47,0.64)*exp(-max(0.0,p.y-35.45)/2.85);
    base+=vec3(0.24,0.23,0.70)*(1.0-u*0.58)*exp(-d.x/2.6);
    base+=vec3(0.003,0.003,0.095)*smoothstep(0.20,0.57,u)*(1.0-smoothstep(0.84,0.97,u));
    base+=vec3(0.006,0.018,0.12)*nearHead*smoothstep(0.47,0.73,u);
    base*=vec3(1.0,0.95,1.0);
    base*=1.0-0.16*smoothstep(0.84,0.96,u)*smoothstep(264.0,299.0,p.x);
    vec3 lip=panel*vec3(0.95,0.75,1.37)*(0.76+0.30*center+0.22*nearHead);
    base=mix(base,lip,smoothstep(120.3,124.0,p.y));
    // 图窗周围的蓝光在左右露出的底板上最亮。右端有一层窄暗带，底部反光独立衰减。
    float bloom=exp(-pow(abs(p.x-107.0)/59.0,2.0)-pow(abs(p.y-77.0)/16.0,2.0))*smoothstep(9.0,22.0,f);
    base+=vec3(0.23,0.25,0.42)*bloom;
    float lower=smoothstep(85.0,111.0,p.y)*(1.0-smoothstep(119.0,123.0,p.y));
    base+=lower*(vec3(0.017,0.014,0.042)*center+vec3(0.0,0.0,0.22)*(1.0-smoothstep(56.0,87.0,p.x)));
    base*=1.0-vec3(0.18,0.19,0.125)*exp(-pow(abs(p.x-296.0)/6.2,2.0))*(1.0-smoothstep(99.0,118.0,p.y));
    base.g*=0.956;
    float opening=1.0-smoothstep(4.0,7.0,f);
    float ridge=exp(-abs(p.x-left-1.3)/2.3);
    base+=vec3(0.2,0.18,0.36)*ridge*(1.0-0.52*u);
    base*=1.0-0.105*exp(-pow(abs(p.y-119.4)/3.15,2.0));
    if (min(d.x,p.y-34.0)<0.93) base*=mix(0.29,0.88,opening);
    if (p.y<35.0) base.b*=mix(0.67,1.0,opening);
    // 初露时亮带斜穿窄条，光峰从左缘向右缘错开；两端较暗。
    float x=p.x-left;
    float line=exp(-pow(abs(p.y-77.6-1.15*x)/6.1,2.0));
    float hot=exp(-pow(abs(x-1.62)/1.5,2.0));
    float falloff=0.63+0.26*smoothstep(43.0,80.0,p.y)-0.35*smoothstep(108.0,126.0,p.y);
    float band=(falloff+0.34*line)*(0.64+0.42*hot);
    c=vec4(base,opacity*mix(1.0,band,opening));
  }
  if (cube>0.0) {
    vec2 q=(p-vec2(111.85+shift,lift))/cube;
    q.x-=0.066*q.y;
    q.y-=0.024*q.x;
    q.x/=1.0+0.012*clamp(1.0-abs(q.y)/34.0,0.0,1.0);
    vec2 uv=q/vec2(74,67)+0.5;
    float depth=max(0.0,max((-q.x-37.0)/16.0,(q.y-33.5)/depthY));
    vec2 st=uv+vec2(16.0/74.0,-depthY/67.0)*depth;
    if (max(abs(st.x-0.5),abs(st.y-0.5))<0.501 && depth<=1.0) {
      vec2 side=uv.x<0.0 && depth>0.0 && st.x<0.001 ? vec2(depth,st.y) : vec2(st.x,depth);
      vec2 coord=depth>0.0 ? side : uv;
      vec4 tex=picture(coord);
      vec3 face=hasImage>0.5 ? mix(blank,tex.rgb,tex.a) : headColor(coord,depth==0.0,st.x<0.001);
      bool bottom=depth>0.0 && st.y>0.999;
      vec3 col=face*(depth==0.0 ? 1.0 : bottom ? 0.18 : 0.98);
      if (bottom) col*=vec3(0.70,0.71,0.97)*(0.77+0.10*depth+0.29*st.x);
      if (hasImage<0.5 && !bottom) {
        col.g*=0.966;
        if (depth>0.0) col.r+=0.018;
      }
      if (depth>0.0 && !bottom) {
        col+=vec3(0.037,0.032,0.01)*smoothstep(0.56,0.96,depth);
        col*=1.0-0.32*exp(-pow(abs(st.y-0.76)/0.018,2.0));
      }
      if (!bottom) col+=vec3(0.018,0.019,0.07)*exp(-abs(q.x+31.0)/8.0);
      // 外壳上方高光向中间凸两级，底棱的高光比正面弱。
      if (depth==0.0) {
        col+=vec3(0.15)*exp(-abs(q.y+33.5)/1.75);
        col+=vec3(0.21,0.2,0.0)*exp(-abs(q.x-36.0)/2.05);
      }
      float rim=min(min(coord.x,1.0-coord.x)*(depth>0.0 && st.x<0.001 ? 16.0 : 73.0),min(coord.y,1.0-coord.y)*(depth>0.0 && st.y>0.999 ? 16.0 : 66.0));
      float edgeLight=bottom ? 0.075 : depth>0.0 ? 0.17+0.26*depth :
        q.y< -31.5 || q.x>35.0 ? 1.0 : q.y>31.0 ? 0.31 : 0.32;
      c=vec4(mix(col,vec3(0.92,0.97,1.0),edgeLight*(1.0-smoothstep(0.30,1.96,rim))),1.0);
    } else if (q.y< -33.5 && q.y> -35.2 && abs(q.x)<19.5) {
      c=vec4(0.86,0.9,1.0,1.0);
    }
  }
  for (int j=4;j>=0;j--) {
    vec2 q=p-vec2(222.40,77.95)-float(j)*vec2(-1.06,1.42);
    q.x-=0.052*q.y;
    q.y-=0.021*q.x;
    float cell=floor((q.x/117.0+0.5)*count);
    float t=f-8.0-cell*min(8.0,30.0/count);
    float a=smoothstep(-2.0,12.0,t)+0.09*exp(-pow(abs(t-13.0)/5.0,2.0));
    if (cell<0.0 || cell>=count) continue;
    if (count==3.0) a=bounce[int(cell)];
    if (a<=0.0) continue;
    float x=(cell+0.5)*117.0/count-58.5;
    if (count==3.0) x+=letterX[int(cell)];
    if (blockType>0.5) {
      x+=cell==1.0 ? 0.32 : cell==2.0 ? -0.34 : -0.06;
      q.y+=cell==0.0 ? 0.32+1.25*(1.0-smoothstep(9.0,18.0,f)) : cell==2.0 ? -0.18 : 0.0;
    }
    q=(q-vec2(x,22.0))/a+vec2(0,22.0);
    // 每个字有单独的图集行和裁切范围，粗笔画不能越过字间空白。
    if (abs(q.x)*count>50.0 || abs(q.y)>22.0) continue;
    vec2 size=vec2(85.0/count,38.0);
    vec2 spread=vec2(12.0/count,2.8);
    float row=cell+1.0;
    float white=ink(row,q,size);
    white=max(white,max(ink(row,q+spread,size),ink(row,q-spread,size)));
    spread.y=-spread.y;
    white=max(white,max(ink(row,q+spread,size),ink(row,q-spread,size)));
    // 默认三个块字用实测的矩形笔画，P、O 的窄孔与 V 的台阶各自独立。
    if (blockType>0.5) {
      float side=abs(q.x);
      bool hole=side<1.8 && q.y> -13.0;
      bool stroke=cell==0.0 ? (q.y<5.0 || q.x< -2.0) && !(hole && q.y< -5.0) :
        cell==1.0 ? !(hole && q.y<13.0) : !(side<1.8 && q.y< -5.0) && side<(q.y<5.0 ? 15.93 : q.y<14.0 ? 11.14 : 6.6);
      white=stroke ? 1.0 : 0.0;
    }
    if (white>0.0) {
      if (j==0) c=vec4(0.99,0.974,1.0,1.0);
      else if (edge>0.0) {
        vec3 shade=panel*vec3(0.83,0.65,0.49);
        float strength=smoothstep(47.0,104.0,p.y);
        c=vec4(mix(c.rgb,shade,mix(0.26,0.88,strength)),1.0);
      }
    }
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
    const parts = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.caption, ''));
    const lines = ['', ...Array.from(parts, part => part.segment)];
    const zoom = num(params.scale, 1);
    const letters = makeTextAtlas(ctx, lines, fontOf(params.font));
    const shellId = str(params.shell, '');
    const shell = !pic && shellId ? await ctx.resources.texture(shellId, { optional: true }) : null;
    const uniforms = {
      bounce: { value: [0, 0, 0] }, letterX: { value: [0, 0, 0] }, leftEdge: { value: 0 },
      shell: { value: shell }, hasShell: { value: Number(!!shell) },
      blockType: { value: Number(params.caption === 'POV' && fontOf(params.font).family === 'minecraft:default') },
      fit: { value: Math.min(stage.width / Math.max(360, 140 + 166 * zoom), stage.height / 360) },
      zoom: { value: zoom },
      f: { value: 0 },
      blank: { value: linearColor(ctx, params.blank, '#7585F7') },
      photo: { value: pic?.texture ?? null },
      hasImage: { value: pic ? 1 : 0 },
      crop: { value: coverUv(pic?.aspect ?? 1, 74 / 67) },
      rightEdge: { value: 0 },
      cube: { value: 0 },
      k: { value: 0 },
      shift: { value: 0 },
      lift: { value: 0 }, depthY: { value: 16.6 }, opacity: { value: 0 },
      count: { value: Math.max(1, lines.length - 1) },
      panel: { value: linearColor(ctx, params.panel, '#5157DF') },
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
        const p = pose(f, num(params.parallax, 18));
        layer.mesh.visible = visible && p.visible;
        uniforms.f.value = f;
        uniforms.bounce.value = [letterScale(f, 0, frame), letterScale(f, 1, frame), letterScale(f, 2, frame)];
        uniforms.letterX.value = [0, letterOffset(f, 1), letterOffset(f, 2)];
        uniforms.leftEdge.value = p.left;
        uniforms.rightEdge.value = p.right;
        uniforms.cube.value = p.cube;
        uniforms.k.value = p.scale;
        uniforms.shift.value = p.shift;
        uniforms.lift.value = p.lift + p.drop;
        uniforms.depthY.value = p.depth;
        uniforms.opacity.value = p.opacity;
      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
