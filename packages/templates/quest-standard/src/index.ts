// C180 委托进度旗（docs/templates/quest-standard.md）
import type { TemplateModule } from '@allay/template-sdk';
import { romanLine } from '../../_lib/src/capitals';
import { heading, smoothLine } from './lettering';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { ARTWORK, CUES, DETAILS, SEG, pose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { loadImage, coverUv } from '../../_lib/src/channel-image';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';
const fragment = `
${GLSL_NOISE}
varying vec2 vPos;
uniform vec3 cloth;
uniform float fit, drift, alpha, photo;
uniform sampler2D image;
uniform vec2 offset,extent,windowSize;
uniform float windowTop;
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.)+vec2(0.,180.-drift);
  // 圆环与三角并不同心。两条支架相交处发暗，顶角有较亮的反光。
  float ring=abs(length(p-vec2(-.7,192.6))-57.25);
  float triangle=max(132.05-p.y,abs(p.x-.93)+.57*(p.y-132.05)-69.65);
  float diamond=abs(p.x+.45)+abs(p.y-77.6);
  float arc=(1.-smoothstep(1.45,4.,ring))*(1.-smoothstep(203.,233.,p.y));
  float arm=(1.-smoothstep(-.85,.65,triangle))*smoothstep(-10.7,-7.8,triangle);
  float gap=exp(-pow(abs((p.y-159.6)/4.7),2.));
  float corner=smoothstep(54.,67.,abs(p.x-.93))*(1.-smoothstep(134.,144.,p.y));
  float fibreLight=fbm(p*.38,13u)-.5;
  float a=max(arc*.373,arm*.36)*(1.-.84*gap)*(1.+.24*fibreLight)+arm*corner*.211;
  vec3 c=cloth*vec3(.46,1.,.19);
  float line=exp(-abs(diamond-23.)*1.04);
  if(line>.006 && p.y<105.){a=.3*line;c=cloth*vec3(.31,.26,.62);}
  vec2 uv=(p-vec2(-windowSize.x*.5,windowTop))/windowSize;
  if(all(greaterThanEqual(uv,vec2(0.)))&&all(lessThan(uv,vec2(1.)))){
    if(photo<.5)discard;
    vec4 tex=texture2D(image,vec2(0.,1.)+(uv*extent+offset)*vec2(1.,-1.));
    float tear=rand2(ivec2(floor(p/4.)),180u);
    float notch=10.*max(0.,1.-abs(p.x)/27.)+tear*5.;
    float fibre=rand2(ivec2(floor(p*vec2(1.,.33))),51u);
    c=tex.rgb*(.94+.12*fibre);
    a=tex.a*(1.-smoothstep(windowSize.y-24.,windowSize.y,windowSize.y*uv.y+notch));
  }
  if(a<.001)discard;
  gl_FragColor=vec4(c,a*alpha);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage,
      THREE,
      scene
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const root = new THREE.Group();
    root.scale.setScalar(fit);
    scene.add(root);
    const image = await loadImage(ctx, params.portrait);
    const [x, y, r, b] = coverUv(image?.aspect ?? 1, ARTWORK.width / ARTWORK.height);
    const drift = {
        value: 0
      },
      alpha = {
        value: 0
      };
    const back = shaderQuad(ctx, {
      fragment,
      renderOrder: -20,
      uniforms: {
        drift,
        alpha,
        fit: {
          value: fit
        },
        windowSize: { value: new THREE.Vector2(ARTWORK.width, ARTWORK.height) },
        windowTop: { value: ARTWORK.top },
        photo: {
          value: image ? 1 : 0
        },
        image: {
          value: image?.texture ?? null
        },
        offset: {
          value: new THREE.Vector2(x, y)
        },
        extent: {
          value: new THREE.Vector2(r - x, b - y)
        },
        cloth: {
          value: new THREE.Color(str(params.cloth, '#218847'))
        }
      }
    });
    const headings: { dispose(): void }[] = [];
    function label(value: string, size: number, y: number, max: number, shape?: 'two' | 'name') {
      const font = fontOf(params.font);
      if (font.family === 'embedded:sans' && !font.bold && !font.italic && !font.underline && !font.strikethrough && !font.shadow && !font.outline) {
        const ink = str(params.ink, '#FAFAFA');
        const strokes = shape ? heading(ctx, shape, ink) : romanLine(ctx, value, size * 7, max, ink);
        if (strokes) {
          const line = smoothLine(ctx, strokes, ink);
          headings.push(line);
          line.object.position.set(0, 180 - y, 60);
          root.add(line.object);
          return line;
        }
      }
      const t = ctx.text.create({
        text: value,
        size,
        font: fontOf(params.font),
        align: 'center',
        color: str(params.ink, '#FFFFFF')
      });
      t.object.scale.x = Math.min(1.25, max / Math.max(1, t.width));
      t.object.position.set(0, 180 - y, 60);
      root.add(t.object);
      return t;
    }
    const number = num(params.count, 2);
    const name = str(params.name, '');
    const count = label(String(number), 3.2, 76, 15, number === 2 ? 'two' : undefined);
    const detail = label(str(params.label, ''), DETAILS.size, DETAILS.y, DETAILS.width);
    const title = label(name, 2.6, 119, 91, name === 'DRYAD' ? 'name' : undefined);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f, num(params.bob, 7));
        back.mesh.visible = root.visible = visible && p.opacity > 0;
        drift.value = p.dy;
        root.position.y = -p.dy * fit;
        alpha.value = p.opacity;
        title.setOpacity(p.opacity);
        count.setOpacity(p.count);
        detail.setOpacity(p.detail);
      },
      dispose() {
        for (const heading of headings) heading.dispose();
        back.dispose();
      }
    };
  }
};
export default template;
