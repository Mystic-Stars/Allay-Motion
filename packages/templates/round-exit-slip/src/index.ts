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
  threshold: .93,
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
uniform float fit, frame, size, turn, stamp, fog, edge, sparks, titleWidth, exitAt;
uniform sampler2D letters, mark;
float maskAt(sampler2D tex,vec2 uv) {
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(tex,uv).a;
}
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.)-badge;
  vec2 viewport=abs(vPos/halfStage);
  float vignette=smoothstep(.56,1.65,length(viewport))*edge*fog;
  vec4 col=vec4(accent,vignette);
  float angle=atan(p.y,p.x+.0001);
  float distanceToEdge=abs(p.x)+abs(p.y)*1.07;
  float cut=length(p)+21.*sin(7.*angle)+15.*sin(13.*angle)+8.*sin(17.*angle);
  // 第 162 帧中心只剩两条斜臂。用同一裁切边穿过白徽、底板和字面。
  float notch=abs(abs(p.x+.5)-.42*(21.-p.y));
  float centreCut=max(notch*4.6+29.,length(p)*2.25);
  cut=mix(cut,centreCut,smoothstep(151.,162.,frame)*(1.-smoothstep(23.,54.,length(p))));
  if(cut<exitAt && length(p)<180.){
    float border=distanceToEdge-65.*stamp;
    float pulse=(.68*exp(-abs(border)*.047)+.32*exp(-abs(border)*.016))*stamp;
    float ring=length(p)-max(0.,(frame-4.)*4.);
    float flame=.55*exp(-.004*ring*ring)*smoothstep(0.,12.,frame)*(1.-smoothstep(18.,32.,frame));
    float hot=rand1(int(floor(angle*${SPARK.cellsPerRadian}.-frame*${SPARK.drift})),${SPARK.seed}u);
    vec2 cell=(floor(p/${SPARK.cell}.)+.5)*${SPARK.cell}.;
    float spark=rand2(ivec2(floor(cell/${SPARK.cluster}.)),${SPARK.seed}u);
    float rimDist=abs(cell.x)+abs(cell.y)*1.07-65.*stamp;
    float grit=step(${SPARK.threshold},spark)*step(0.,rimDist)*step(rimDist,${SPARK.radius}.+fract(hot*${SPARK.scatter}.)*${SPARK.jitter}.);
    col.a=max(col.a,min(1.,pulse*(.53+.44*hot)+flame+grit*stamp*sparks));
    if(stamp>0. && (border<0.||abs(p.x)+abs(p.y-7.)*1.07<65.*stamp)){
      vec3 rim=mix(vec3(.19,.12,.12),vec3(.087,.026,.01),smoothstep(-40.,40.,p.y));
      col=vec4(border>0.?vec3(.012,.0009,.001):border> -5.?rim:vec3(.011,.002,.002),.98);
    }
    vec2 local=p-vec2(0.,-6.*(1.-smoothstep(3.,18.,frame)));
    vec2 q=mat2(cos(turn),-sin(turn),sin(turn),cos(turn))*local/max(.001,size);
    vec2 coord=q/vec2(55.,47.)+.5;
    float icon=maskAt(mark,coord);
    if(maskAt(mark,coord-vec2(0.,.08))>.5)col=vec4(skull*.22,1.);
    if(icon>.5)col=vec4(skull*(1.-.2*coord.y),1.);
    float x=p.x/titleWidth+.5;
    float rise=smoothstep(0.,7.,frame-5.-21.*x);
    if(rise>.001){
      float y=(p.y-110.)/(35.*rise)+1.;
      float face=max(maskAt(letters,vec2(x,y)),maskAt(letters,vec2(x-.006,y)));
      float shade=maskAt(letters,vec2(x,y-.16));
      if(shade>.5)col=vec4(ink*.094,1.);
      if(face>.5){
        float bevel=1.-maskAt(letters,vec2(x-.008,y-.038));
        col=vec4(mix(ink*(1.21-.57*y),vec3(1.),bevel*.26),1.);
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
    const rows = ['0110000000110', '1110000000111', '1111110111111', '0111111111110', '0010111110100', '0010001000100', '0010001000100', '0011110111100', '0010111110100', '0000101010000', '0000101010000'];
    const mark = mask(13, 11, Uint8Array.from(rows.join(''), Number));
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
        exitAt,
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
