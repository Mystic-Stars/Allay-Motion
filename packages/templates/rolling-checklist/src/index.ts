// C285 下展目标纸（docs/templates/rolling-checklist.md）。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_COMMON, linearColor, shaderQuad } from '../../_lib/src/shader-kit';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, inkTiming, bodyDrift, pose, SEG, useBlockHeading } from './layout';

// 默认标题的笔画宽度约 7 像素，I 明显窄于其余字。用矩形笔画和阶梯转角排字。
const TITLE = [[0, 22], [25, 43.5], [46.5, 64.5], [68, 85.5], [89, 108],
  [111, 128.5], [132, 139.5], [143, 161.5], [165, 183]] as const;

function titleStroke(i: number, x: number, y: number, width: number) {
  const edge = Math.min(x, width - x);
  const end = Math.min(y, 23 - y);
  switch (i) {
    case 0: return !(end < 2.2 && edge < 2.6) && (end < 6.1 || edge < 7);
    case 1: return !(x > 7 && x < 10.6 && (Math.abs(y - 7.4) < 1.28 || Math.abs(y - 15.6) < 1.28));
    case 2: return x > width - 7.4 || y > 16.7;
    case 3: case 8: return x < 7 || end < 6.1 || (x < width - 1.9 && Math.abs(y - 11.5) < 2.9);
    case 4: return x < 7.1 || end < 6.1;
    case 5: return y < 6.2 || Math.abs(x - width / 2) < 3.8;
    case 6: return true;
    default: return y < 15.7 ? edge < 7.1 : edge > 2.1 * Math.ceil((y - 15.7) / 2.6);
  }
}

const FRAGMENT = `
${GLSL_COMMON}
varying vec2 vPos;
uniform sampler2D letters;
uniform vec3 paper, ink;
uniform vec4 roll, bounds;
uniform vec3 bend, drift;
uniform vec2 slopes;
uniform float f, fit, zoom;

float lettering(float row, vec2 pos, vec2 dim) {
  vec2 uv=pos/dim+0.5;
  if (uv.x<0.0 || uv.x>=1.0) return 0.0;
  // 各列保存首帧、揭开前已经过的时间和自身字心。笔画围绕字心等比弹出。
  vec3 timing=floor(texture2D(letters,vec2(uv.x,(row+0.5)/3.0)).gba*255.0+0.5);
  if (timing.x<1.0 || f<timing.x-0.5) return 0.0;
  // 说明首笔已经有可见面积，起跳时比单纯的整数帧进度稍大。
  float age=f-timing.x+timing.y+(row==0.0 ? 1.22 : 1.48);
  float t=clamp(age/(row==0.0 ? 12.6 : 9.5),0.0,1.0);
  float k=max(0.005,t*(2.0-t));
  float center=timing.z/255.0;
  uv.x=center+(uv.x-center)/k;
  uv.y=(uv.y-0.5-(1.0-k)*(row==0.0 ? 1.52 : 1.82))/k+0.5;
  if (any(lessThan(uv,vec2(0.0))) || any(greaterThanEqual(uv,vec2(1.0)))) return 0.0;
  vec4 texel=texture2D(letters,vec2(uv.x,(row+uv.y)/3.0));
  if (abs(texel.a*255.0-timing.z)>=0.5) return 0.0;
  // 在当前字格内部取覆盖率，避免次行细笔画因取整忽粗忽细，不能借到邻字。
  vec2 base=vec2(uv.x,(row+uv.y)/3.);
  vec2 d=vec2(.33,.11)/dim;
  float sum=0.;
  for (int i=0;i<4;i++) {
    vec2 delta=i<2 ? vec2(i==0 ? -d.x : d.x,0.) : vec2(0.,i==2 ? -d.y : d.y);
    vec4 tap=texture2D(letters,base+delta);
    if (abs(tap.a*255.-timing.z)<.5 && uv.y+delta.y*3.>=0. && uv.y+delta.y*3.<1.) sum+=tap.r;
  }
  return .56*texel.r+.11*sum;
}

// 上沿和下沿的缺口各自固定在卷纸局部坐标中。每级约为 1.46 像素。
float bite(float x, float lo, float hi) {
  return step(lo,x)*(1.0-step(hi,x));
}
float teeth(float x, bool upper) {
  if (upper) {
    float shallow=bite(x,-105.0,-81.5)+bite(x,-74.5,-70.5)+bite(x,-58.5,-56.5)
      +bite(x,-50.5,-30.5)+bite(x,-24.5,-20.5)+bite(x,-8.5,-6.5)+bite(x,1.5,10.5)
      +bite(x,34.5,58.5)+bite(x,64.5,70.5)+step(95.5,x);
    float deep=bite(x,-93.5,-89.5)+bite(x,-72.8,-71.3)+bite(x,-42.5,-38.5)
      +bite(x,-22.5,-20.5)+bite(x,3.5,6.5)+bite(x,64.5,66.5);
    return shallow+deep;
  }
  float shallow=bite(x,-105.0,-96.5)+bite(x,-84.5,-61.5)+bite(x,-52.5,-44.5)
    +bite(x,-31.5,-8.5)+bite(x,10.5,12.5)+bite(x,18.5,21.5)+bite(x,48.5,57.5)
    +bite(x,73.5,75.5)+bite(x,82.5,84.5);
  return shallow+bite(x,-80.5,-75.5)+bite(x,-52.5,-48.5)+bite(x,-27.5,-23.5)+bite(x,-12.5,-8.5);
}

vec4 spindle(float u, float v, bool left) {
  if (abs(v)>52.3) return vec4(0.0);
  float end=abs(v)+(u<3.0 ? 1.3 : 0.0);
  float cut=left ? bite(v,-32.6,-13.7)+bite(v,-8.7,7.6)+bite(v,12.0,16.0)
                 : bite(v,-36.6,-30.0)+bite(v,-19.6,-13.2)+bite(v,0.0,4.8)
                   +bite(v,8.0,13.6)+bite(v,25.7,36.8);
  float edge=(left ? 17.98 : 15.1)-cut*(left ? 2.48 : 2.8);
  float crease=left ? 6.5*bite(v,-42.4,-40.2)+7.8*bite(v,-25.6,-23.2)+3.2*bite(v,-19.8,-17.4)
    +5.3*bite(v,-5.4,-3.6)+13.1*bite(v,10.8,12.8)+7.6*bite(v,12.8,15.2)+10.2*bite(v,34.1,36.2)
    +5.7*bite(v,36.2,38.1)+4.7*bite(v,40.2,42.8)
    : 6.5*(bite(v,-33.9,-32.3)+bite(v,-16.3,-14.6)+bite(v,1.1,2.9)+bite(v,10.4,12.7)+bite(v,28.2,30.6));
  if (u<edge && end<45.9) {
    float border=smoothstep(edge-3.05,edge-1.65,u+crease);
    float strength=max(border,step(44.45,end));
    return vec4(paper*mix(1.0,0.49,strength),1.0);
  }
  if (u>10.5 && u<(left ? 23.95 : 21.43)) {
    vec3 shaft=vec3(0.102,0.049,0.019);
    if (u<(left ? 17.84 : 14.87)) shaft=vec3(0.043,0.019,0.008);
    return vec4(shaft,1.0);
  }
  return vec4(0.0);
}

void main() {
  vec2 p=vec2(vPos.x/fit+320.0,(uStage.y*0.5-vPos.y)/fit);
  vec2 pivot=vec2(roll.x,(roll.z+roll.w)*0.5);
  p=pivot+(p-pivot)/zoom;
  vec2 sides=roll.x+vec2(-roll.y,roll.y)+slopes*(p.y-60.0);
  // 斜轴的最大宽度落在卷纸端部，按端部边界反求两条斜线。
  vec2 axisY=roll.zw+sign(slopes*vec2(-1,1))*40.7;
  // 顶端还在舞台外时，右斜边只能在露出的那段取极值。
  axisY.y=max(3.5,axisY.y);
  vec2 fitted=bounds.xz+vec2(0.0,1.0)+slopes*(p.y-axisY);
  float spread=smoothstep(24.0,34.0,f)*(1.0-smoothstep(297.0,302.0,f));
  float x=p.x-(sides.x+sides.y)*0.5;
  sides=mix(sides,fitted,spread);
  // 第 22 帧先见左木轴的脚，第 23 帧外层卷纸才进入画面。
  sides.x+=1.4*max(0.0,1.0-abs(f-22.0))-1.08*max(0.0,1.0-abs(f-23.0));
  bool left=x<0.0;
  float u=left ? p.x-sides.x : sides.y-p.x;
  if (u<0.0) discard;
  float centerY=left ? roll.z : roll.w;
  float high=centerY-min(roll.z,roll.w), low=max(roll.z,roll.w)-centerY;
  float upper=mix(centerY-52.3,bounds.y+high,smoothstep(46.0,49.0,f)*(1.0-smoothstep(296.0,299.0,f)));
  // 升离时左轴尖端在右轴之后出画，补入两轴相差的露出量。
  float lower=bounds.w+1.0-low+1.15*max(0.0,1.0-abs(f-311.0));
  float v=(p.y-upper)*104.6/max(1.0,lower-upper)-52.3;
  vec4 outCol=spindle(u,v,left);
  if (u>=(left ? 23.95 : 21.43)) {
    float y=p.y-bend.x-bend.z*cos((x-bend.y)*0.0265);
    float nick=teeth(x,y<0.0);
    float depth=(y<0.0 ? 46.32 : 47.32)-abs(y)-nick*1.46;
    if (depth>=0.0) {
      vec3 c=paper*vec3(1.019,1.012,1.015);
      if (depth<1.22 || (nick>1.5 && depth<2.64)) c*=0.52;
      if (u<(left ? 24.93 : 22.47)) c*=0.61;
      float title=lettering(0.0,vec2(x-1.04,y+20.55),vec2(183.4,23.1));
      float first=lettering(1.0,vec2(x+0.67-drift.x-1.79*(1.0-smoothstep(3.0,86.0,abs(x+3.0))),y-6.4-drift.y),vec2(184.1,14.25));
      float second=lettering(2.0,vec2(x+0.4-drift.z,y-21.9),vec2(98.7,14.25));
      vec3 body=min(vec3(1.0),ink*vec3(2.4,2.68,2.12));
      c=mix(c,body,max(first,second));
      outCol=vec4(mix(c,ink,title),1.0);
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
    const lines = [params.title, params.line1, params.line2];
    const width = 732, height = 92;
    const data = new Uint8Array(width * height * 4 * lines.length);
    lines.forEach((line, row) => {
      const text = str(line, '').trim();
      if (!text) return;
      const font = fontOf(row === 0 ? params.titleFont : params.font);
      const mark = (index: number, cell: number, center: number) => {
        const event = inkTiming(row, cell);
        data[index + 1] = event.first;
        data[index + 2] = event.age;
        data[index + 3] = Math.round(center * 255);
      };
      if (row === 0 && useBlockHeading(text, font)) {
        TITLE.forEach(([l, r], i) => {
          for (let x = l * 4; x < r * 4; x++) for (let y = 0; y < height; y++) {
            const index = 4 * (y * width + x);
            data[index] = titleStroke(i, (x + 0.5) / 4 - l, (y + 0.5) / 4, r - l) ? 255 : 0;
            mark(index, i, (l + r) / 366);
          }
        });
        return;
      }
      const b = ctx.text.rasterize({ text, font, size: 2, cells: 2 });
      const first = b.data.indexOf(1), last = b.data.lastIndexOf(1);
      if (first < 0) return;
      const y0 = Math.floor(first / b.width), h = Math.floor(last / b.width) - y0 + 1;
      // 默认正文按各字实际宽度分段。替换文案按整行时长均分，最长延迟不变。
      const starts = row === 1 && text === 'Description of the' ? [0,12,24,36,48,60,66,78,87,92,104,116,123,135,144,152,161,173]
        : row === 2 && text === 'objective' ? [0,12,24,36,48,60,69,75,87] : null;
      const count = Array.from(text).length;
      const lead = row === 1 ? 184 : 99;
      const measured = starts && font.family === 'minecraft:default' ? starts : null;
      const order = row === 1 ? [0,1,2,3,4,5,6,7,8,9,10,12,13,15,16,17] : [0,1,2,3,4,5,6,7,8];
      for (let x = 0; x < width; x++) {
        const group = Math.floor(x / width * count);
        const cell = measured
          ? measured.filter(at => at <= x / width * lead).length - 1
          : order[Math.round(group * (order.length - 1) / Math.max(1, count - 1))]!;
        const center = measured ? (measured[cell]! + (measured[cell + 1] ?? lead)) / (2 * lead) : (group + 0.5) / count;
        for (let y = 0; y < height; y++) {
          const i = (y0 + Math.floor(y * h / height)) * b.width + Math.floor(x * b.width / width);
          const index = 4 * ((row * height + y) * width + x);
          data[index] = b.data[i] ? 255 : 0;
          mark(index, cell, center);
        }
      }
    });
    const letters = new THREE.DataTexture(data, width, height * lines.length, THREE.RGBAFormat);
    letters.needsUpdate = true;

    const u = {
      letters: { value: letters }, fit: { value: Math.min(stage.width / 290, stage.height / 360) }, zoom: { value: num(params.scale, 1) },
      paper: { value: linearColor(ctx, params.paper, '#D1BC96') }, ink: { value: linearColor(ctx, params.ink, '#392414') },
      bounds: { value: [0, 0, 0, 0] }, roll: { value: [0, 0, 0, 0] }, slopes: { value: [0, 0] },
      drift: { value: bodyDrift(0) }, bend: { value: [0, 0, 0] }, f: { value: 0 },

    };
    const layer = shaderQuad(ctx, { fragment: FRAGMENT, uniforms: u });
    for (const f of CUES) {
      if (f === 34 || f === 316) clock.cue(f, 'turnSound', 'turnVolume');
      else clock.cue(f);
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, visible } = clock.sample(t);
        const p = pose(f);
        layer.mesh.visible = visible && p.visible;
        u.f.value = f;
        u.drift.value = bodyDrift(f);
        u.bounds.value = [p.left, p.top, p.right, p.bottom];
        u.roll.value = [p.x, p.halfW, p.leftY, p.rightY];
        u.slopes.value = [p.leftSlope, p.rightSlope];
        u.bend.value = [p.center, p.crest, p.amplitude];

      },
      dispose() { letters.dispose(); layer.dispose(); },
    };
  },
};
export default template;
