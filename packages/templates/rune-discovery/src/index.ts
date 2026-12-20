// C168 符印发现（docs/templates/rune-discovery.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { GLSL_NOISE, shaderQuad } from '../../_lib/src/shader-kit';
const fragment = `
${GLSL_NOISE}
varying vec2 vPos;
uniform float fit, span, beamAlpha, spin, size, top, bottom, fade, glow, titleWidth, noteWidth;
uniform sampler2D title, note;
uniform vec3 ink, line;
float sampleInk(sampler2D map,vec2 uv){
  if(any(lessThan(uv,vec2(0.)))||any(greaterThanEqual(uv,vec2(1.))))return 0.;
  return texture2D(map,uv).a;
}
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.);
  float x=abs(p.x)/max(.1,span);
  float bar=max(0.,1.-pow(x,1.55))*1.68;
  float beam=(1.-smoothstep(bar-.77,bar+.77,abs(p.y)))*step(x,1.);
  float halo=glow*exp(-abs(p.y)/7.)*max(0.,1.-x);
  vec4 c=vec4(line,max(beam,halo)*beamAlpha);
  vec2 q=mat2(cos(spin),-sin(spin),sin(spin),cos(spin))*(p+vec2(1.,0.));
  float d=max(abs(q.x),abs(q.y));
  float soft=glow*size*exp(-max(0.,length(q)-12.*size)*.13);
  if(c.a<soft)c=vec4(ink,soft);
  if(d<12.4*size)c=vec4(d<9.2*size?mix(ink,line,.026):line,1.);
  // 不规则小块只控制显隐，笔画本身保持原字体的栅格。
  float threshold=rand2(ivec2(floor(p/3.+vec2(.38*sin(p.y*.4),.25*cos(p.x*.35)))),166u);
  if(p.y< -17. && threshold<top){
    vec2 uv=vec2((p.x-3.1)/noteWidth,(p.y+30.6)/15.5)+.5;
    if(sampleInk(note,uv-vec2(1.6/noteWidth,.12))>0.)c=vec4(line*.06,1.);
    float face=sampleInk(note,uv);
    if(face>0.)c=vec4(line,face);
    else if(abs(p.x-3.)<noteWidth*.5 && c.a<glow*.17)c=vec4(line,glow*.17*exp(-abs(p.y+31.)*.14));
  }
  if(p.y>14. && threshold<bottom){
    // 文字中心沿字距轻微起伏，基线以原片的 y200–221 为限。
    float wave=.63*sin(p.x*.042+spin*.17);
    vec2 uv=vec2((p.x-1.25)/titleWidth,(p.y-31.9-wave)/21.8)+.5;
    float shadow=sampleInk(title,uv-vec2(0.,.16));
    if(shadow>0.)c=vec4(ink*.235,1.);
    if(sampleInk(title,uv)>0.){
      float bevel=1.-sampleInk(title,uv-vec2(1./titleWidth,.055));
      c=vec4(mix(ink,vec3(1.),.25*bevel),1.);
    }else if(shadow==0. && abs(p.x)<titleWidth*.53 && abs(p.y-30.)<16.){
      float shine=exp(-.079*abs(p.y-32.))*glow*.79;
      shine*=1.-smoothstep(.43,.53,abs(p.x)/titleWidth);
      if(shine>c.a)c=vec4(ink,shine);
    }
  }
  gl_FragColor=vec4(c.rgb,c.a*fade);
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
    function lettering(key: string, font: string, maxWidth: number, unit: number) {
      const bmp = ctx.text.rasterize({
        text: str(params[key], ''),
        font: fontOf(params[font]),
        size: 1,
        cells: 2
      });
      const w = Math.max(1, bmp.width),
        h = Math.max(1, bmp.height);
      const pixels = new Uint8Array(w * h * 4);
      for (let i = 0; i < bmp.data.length; i++) pixels[4 * i + 3] = bmp.data[i] ? 255 : 0;
      const tex = new THREE.DataTexture(pixels, w, h, THREE.RGBAFormat);
      tex.needsUpdate = true;
      return {
        tex,
        width: Math.min(maxWidth, w * unit / 2)
      };
    }
    const title = lettering('title', 'titleFont', 316, 3.45);
    const note = lettering('notice', 'font', 254, 2.07);
    const beamAlpha = { value: 0 };
    const span = {
        value: 0
      },
      spin = {
        value: 0
      },
      size = {
        value: 0
      },
      top = {
        value: 0
      },
      bottom = {
        value: 0
      },
      fade = {
        value: 0
      };
    const quad = shaderQuad(ctx, {
      fragment,
      uniforms: {
        span, beamAlpha,
        spin,
        size,
        top,
        bottom,
        fade,
        fit: {
          value: fit
        },
        glow: {
          value: num(params.glow, .18)
        },
        title: {
          value: title.tex
        },
        note: {
          value: note.tex
        },
        titleWidth: {
          value: title.width
        },
        noteWidth: {
          value: note.width
        },
        line: {
          value: new THREE.Color(str(params.line, '#FFFFFF'))
        },
        ink: {
          value: new THREE.Color(str(params.ink, '#FF1DFA'))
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
        quad.mesh.visible = visible && p.span > 0;
        span.value = p.span;
        beamAlpha.value = p.beamAlpha;
        spin.value = p.turn * Math.PI / 180;
        size.value = p.size;
        top.value = p.top;
        bottom.value = p.bottom;
        fade.value = p.fade;
      },
      dispose() {
        quad.dispose();
        title.tex.dispose();
        note.tex.dispose();
      }
    };
  }
};
export default template;
