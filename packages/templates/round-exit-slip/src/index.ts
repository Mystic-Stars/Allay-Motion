// C167 赛程出局签（docs/templates/round-exit-slip.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_NOISE, shaderQuad } from '../../_lib/src/shader-kit';

// 火星按方格分组，距菱形边界的扩散距离随角度和时间变化。
const SPARK = {
  seed: 25,
  cell: 5,
  cluster: 6,
  cellsPerRadian: 13,
  drift: .16,
  threshold: .8,
  radius: 9,
  scatter: 27,
  jitter: 9
} as const;
// 从左到右逐列抬起题字，退场按极角切出不规则尖齿。
const fragment = `
${GLSL_NOISE}
varying vec2 vPos;
uniform vec2 halfStage, badge;
uniform vec3 accent, ink, skull;
uniform float fit, frame, size, turn, stamp, fog, edge, sparks, titleWidth, exitAt, titleScale, offsetY, ember;
uniform sampler2D letters, mark;
float maskAt(sampler2D tex,vec2 uv) {
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(tex,uv).a;
}
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.)-badge;
  vec2 viewport=abs(vPos/halfStage);
  float vignette=smoothstep(.28,1.72,length(viewport))*edge*fog;
  // 参考角落以红通道增亮为主，保留底图的另外两通道。
  vec4 col=vec4(max(accent,vec3(.022)),vignette);
  float angle=atan(p.y,p.x+.0001);
  float distanceToEdge=abs(p.x)+abs(p.y)*1.07;
  vec2 tip=p-vec2(2.,47.);
  float theta=atan(tip.y,tip.x+.0001);
  float tooth=abs(fract((theta+1.52)*1.27324)-.5)*2.;
  float cut=length(tip)/mix(1.,.48+.94*tooth,smoothstep(142.,154.,frame));
  float afterglow=smoothstep(159.,168.,frame)*ember*.43*exp(-length(tip)/max(.1,10.*ember));
  if(afterglow>col.a)col=vec4(accent,afterglow);
  if(cut<exitAt && length(p)<180.){
    float badgeDistance=distanceToEdge-65.*stamp;
    float pulse=exp(-abs(badgeDistance)*.047)*stamp;
    float ring=length(p-vec2(0.,22.))-max(0.,(frame-5.)*5.);
    float flame=.55*exp(-.004*ring*ring)*smoothstep(4.,12.,frame)*(1.-smoothstep(18.,32.,frame));
    float hot=rand1(int(floor(angle*${SPARK.cellsPerRadian}.-frame*${SPARK.drift})),${SPARK.seed}u);
    vec2 cell=(floor(p/${SPARK.cell}.)+.5)*${SPARK.cell}.;
    float spark=rand2(ivec2(floor(cell/${SPARK.cluster}.)),${SPARK.seed}u);
    float rimDist=abs(cell.x)+abs(cell.y)*1.07-65.*stamp;
    float grit=step(${SPARK.threshold},spark)*step(0.,rimDist)*step(rimDist,${SPARK.radius}.+fract(hot*${SPARK.scatter}.)*${SPARK.jitter}.);
    col.a=max(col.a,min(1.,pulse*(.72+.18*hot)+flame+grit*stamp*sparks));
    if(stamp>0. && (badgeDistance<0.||abs(p.x)+abs(p.y-7.)*1.07<65.*stamp)){
      vec3 rim=mix(vec3(.19,.12,.12),vec3(.087,.026,.01),smoothstep(-40.,40.,p.y));
      vec3 base=mix(vec3(.004,.002,.002),vec3(.045,.007,.002),smoothstep(-10.,51.,p.y));
      col=vec4(badgeDistance>0.?vec3(.014,.0009,.001):badgeDistance> -5.?rim:base,.98);
    }
    vec2 local=p-vec2(-.6,offsetY);
    vec2 q=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*local/max(.001,size);
    vec2 coord=q/vec2(55.,47.)+.5;
    float icon=maskAt(mark,coord);
    if(maskAt(mark,coord-vec2(0.,.08))>.5)col=vec4(skull*.22,1.);
    if(icon>.5)col=vec4(skull*(1.-.2*coord.y),1.);
    float x=(p.x+.5)/(titleWidth*titleScale)+.5;
    float age=frame-5.5-25.*x;
    float rise=smoothstep(0.,7.,age)*(1.+.1*exp(-.12*(age-8.)*(age-8.)));
    if(rise>.001){
      float y=(p.y-113.)/(35.*rise)+1.;
      float face=max(maskAt(letters,vec2(x,y)),maskAt(letters,vec2(x-.008,y)));
      float shade=maskAt(letters,vec2(x,y-.16));
      if(shade>.5)col=vec4(ink*.094,1.);
      if(face>.5){
        float bevel=1.-maskAt(letters,vec2(x-.008,y-.038));
        col=vec4(mix(ink*(1.19-.75*y),vec3(1.),bevel*.17),1.);
      }
    }
  }
  gl_FragColor=col;
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  setup(ctx) {
    const {
      params,
      stage,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const bitmap = ctx.text.rasterize({
      font: fontOf(params.font),
      text: str(params.caption, ''),
      size: 1
    });
    function mask(w: number, h: number, data: Uint8Array) {
      const pixels = new Uint8Array(w * h * 4);
      for (let i = 0; i < data.length; i++) pixels[i * 4 + 3] = data[i] ? 255 : 0;
      const tex = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
      tex.needsUpdate = true;
      return tex;
    }
    const letters = mask(Math.max(1, bitmap.width), Math.max(1, bitmap.height), bitmap.data);
    // 角、眼窝、鼻孔和三枚齿尖，奇数列保持左右对称。
    const rows = [
      '0110000000110', '1110000000111', '1111110111111', '0111111111110',
      '0011001001100', '0110001000110', '0110111110110', '0011110111100',
      '0010111110100', '0000111110000', '0000101010000',
    ];
    const mark = mask(13, 11, Uint8Array.from(rows.join(''), Number));
    const titleScale = { value: 1 }, offsetY = { value: 0 }, ember = { value: 0 };
    const frame = {
        value: 0
      },
      size = {
        value: 0
      },
      turn = {
        value: 0
      },
      stamp = {
        value: 0
      },
      fog = {
        value: 0
      },
      exitAt = {
        value: 0
      };
    const colour = (key: string) => ({
      value: new THREE.Color(str(params[key], '#FFFFFF'))
    });
    const quad = shaderQuad(ctx, {
      fragment,
      uniforms: {
        fit: {
          value: fit
        },
        halfStage: {
          value: new THREE.Vector2(stage.width / 2, stage.height / 2)
        },
        badge: {
          value: new THREE.Vector2(-8, -31)
        },
        frame,
        size,
        turn,
        stamp,
        fog,
        exitAt, titleScale, offsetY, ember,
        accent: colour('accent'),
        ink: colour('ink'),
        skull: colour('skull'),
        letters: {
          value: letters
        },
        mark: {
          value: mark
        },
        titleWidth: {
          value: Math.max(1, Math.min(290, bitmap.width * 3.54))
        },
        edge: {
          value: num(params.vignette, .32)
        },
        sparks: {
          value: params.sparks === false ? 0 : 1
        }
      }
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        quad.mesh.visible = visible && f < 180;
        frame.value = f;
        size.value = p.size;
        turn.value = p.turn * Math.PI / 180;
        stamp.value = p.stamp;
        fog.value = p.fog;
        exitAt.value = p.cut;
        titleScale.value = p.titleScale;
        offsetY.value = p.offsetY;
        ember.value = p.ember;
      },
      dispose() {
        quad.dispose();
        mark.dispose();
        letters.dispose();
      }
    };
  }
};
export default template;
