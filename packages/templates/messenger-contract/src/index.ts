// C177 信使委托（docs/templates/messenger-contract.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, messengerPose, pose, titleOpacity } from './layout';
import { createGui, fontOf, num, skinOf, str } from '../../_lib/src/gui-kit';
import { containSize, loadImage } from '../../_lib/src/channel-image';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { capital } from '../../_lib/src/capitals';
import { engraved, inscription } from './inscription';
const fragment = `
varying vec2 vPos;
uniform vec3 gold, paper, gems;
uniform float fit, leftEdge, rightEdge, mid, opening;
float diamond(vec2 p,float radius,float k){
  return k>0.?abs(p.x)+abs(p.y)-k*radius:100.;
}
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.)+vec2(320.,180.);
  vec2 q=p-vec2(mid,184.5);
  float dx=min(p.x-leftEdge,rightEdge-p.x);
  float dy=68.-abs(q.y);
  float edge=min(dx,dy);
  vec2 top=vec2(q.x,p.y-116.58);
  float gem=min(diamond(top,5.58,gems.y),min(diamond(top+vec2(16.,0.),3.6,gems.x),diamond(top-vec2(16.,0.),3.6,gems.z)));
  if(edge< -3.6 && gem>9.)discard;
  float shine=exp(-dot(top/vec2(76.,53.),top/vec2(76.,53.)));
  vec2 pos=(q-vec2(1.,-35.))/vec2(172.,148.);
  float tone=clamp(1.06-dot(pos,pos),.065,1.);
  vec3 c=paper*tone*vec3(1.32,1.02,.21);
  // 透过棕色底板能看见部分底图，顶部冷色反光在两侧收窄。
  c+=shine*vec3(.009,.037,.033)*smoothstep(-104.,-39.,q.x);
  float horizontal=smoothstep(-1.,1.,dx-dy);
  float upper=1.-step(0.,q.y);
  float middle=exp(-q.x*q.x/14500.);
  float end=smoothstep(116.,185.,abs(q.x));
  // 竖边主脊在外侧，向内一像素有暗金副线，再往内直接回到底板。
  float ridge=exp(-1.95*abs(dx));
  float inset=.59*exp(-3.2*abs(dx-.94));
  float vertical=max(ridge,inset);
  float band=1.31-.35*upper;
  float line=mix(vertical,exp(-abs(dy)*band),horizontal);
  float a=edge>0.?.81:exp(edge*mix(1.36,1.35-.65*upper,horizontal));
  a*=1.-.62*end*horizontal*smoothstep(.25,1.85,-dy);
  vec3 side=gold*1.71+vec3(.013,.068,.088)*ridge;
  vec3 metal=gold*mix(1.88+1.02*middle,1.59+.85*middle,upper);
  metal+=shine*vec3(.0,.40,.12)*upper;
  metal.r*=1.12;
  metal+=upper*smoothstep(.1,.9,dy)*(1.-smoothstep(1.1,2.1,dy))*gold*.63;
  metal.b+=.027*smoothstep(30.,135.,q.x);
  c=mix(c,mix(side,metal,horizontal),line);
  // 分隔线上沿 y147 比下沿 y148 暗，两端与标题一起向右移。
  if(abs(p.y-148.)<1. && abs(q.x+.5)<53.*opening){
    c=gold*mix(vec3(.50,.87,1.),vec3(.62,1.07,1.),step(148.,p.y))
      +shine*vec3(.0,.018,.066);
  }
  float halo=exp(-max(gem,0.)*.69);
  c=mix(c,vec3(1.),halo);
  a=max(a,max(line,halo));
  gl_FragColor=vec4(c,a);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const image = await loadImage(ctx, params.portrait);
    // 默认粗手臂由资源栈选择，用户皮肤保留库中的手臂型号。
    const player = image ? null : await ctx.resources.player(skinOf(params.skin), {
      optional: true,
      armor: { head: 'iron', chest: 'iron', legs: 'netherite', feet: 'netherite' },
      pose: messengerPose(),
    });
    const knight = new THREE.Group();
    const viewport = player ? ctx.compositions.create({ width: 124 * fit, height: 200 * fit }) : null;
    if (player && viewport) {
      // 用脚底以上 79 单位为枢轴。只给角色提亮、补冷光，不改变顶边、文字或用户图片。
      player.object.scale.setScalar(79);
      player.object.position.y = -79;
      const rig = new THREE.Group();
      rig.scale.setScalar(fit);
      rig.rotation.x = .058;
      rig.add(player.object);
      viewport.scene.add(rig);
      viewport.setEffects({ brightness: .081, saturation: .06, tint: .32, tintColor: 0xabc9ff });
      viewport.object.scale.setScalar(1 / fit);
      viewport.object.renderOrder = 6;
      knight.add(viewport.object);
      gui.root.add(knight);
    }
    const portrait = image ? gui.quads(1, image.texture, 10) : null;
    const {
      width,
      height
    } = containSize(image?.aspect ?? .52, 88, 169);
    const font = fontOf(params.font);
    const ink = str(params.ink, '#F7E6CD');
    const owned: { dispose(): void }[] = [];
    const leftEdge = {
        value: 0
      },
      rightEdge = {
        value: 0
      },
      mid = {
        value: 0
      },
      opening = {
        value: 0
      },
      scale = {
        value: fit
      };
    const gems = { value: new THREE.Vector3() };
    const panel = shaderQuad(ctx, {
      fragment,
      renderOrder: -8,
      uniforms: {
        leftEdge,
        rightEdge,
        mid,
        opening,
        gems,
        fit: scale,
        gold: {
          value: new THREE.Color(str(params.gold, '#B56510'))
        },
        paper: {
          value: new THREE.Color(str(params.paper, '#412609'))
        }
      }
    });
    panel.mesh.position.z = -800;
    panel.material.depthTest = true;
    const plain = font.family === 'embedded:sans' && !font.italic && !font.bold && !font.underline && !font.strikethrough && !font.outline && !font.shadow;
    const lines = ['title', 'line1', 'line2'].map((key, i) => {
      const text = str(params[key], '');
      const measured = plain ? inscription(i, text) : null;
      let count = 0;
      const chars = [...text].map(c => {
        const letter = measured && c.trim() ? engraved(ctx, c, measured.height, ink)
          : plain ? capital(ctx, c, i ? 9.2 : 10.35, ink) : null;
        if (letter) owned.push(letter);
        const t = letter ?? ctx.text.create({
          text: c,
          size: i ? 1.42 : 1.55,
          font, color: ink,
          align: 'center'
        });
        gui.put(t.object, 0, 0, 3);
        return {
          t,
          index: c.trim() ? count++ : -1,
          opacity(a: number) {
            if ('setOpacity' in t) t.setOpacity(a);
            else {
              const mat = t.object.material;
              if (Array.isArray(mat)) for (const m of mat) m.opacity = a;
              else mat.opacity = a;
            }
          },
          w: c.trim() ? t.width + (i ? 1.74 : 2.14) : 4.9
        };
      });
      const width = chars.reduce((n, c) => n + c.w, 0);
      return {
        chars, count, measured,
        width,
        sx: Math.min(1.35, (i === 0 ? 97 : i === 1 ? 233 : 138) / Math.max(1, width)),
        i
      };
    });
    // 自定义正文共用缩放，默认行的逐字坐标不参与自定义行的宽度计算。
    const body = lines.slice(1).filter(line => !line.measured);
    const bodyScale = Math.min(1.35, ...body.map(line => line.sx));
    for (const line of body) line.sx = bodyScale;
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible && p.size > 0;
        panel.mesh.visible = visible && p.open > 1e-6 && p.size > 0;
        gui.root.scale.setScalar(fit * p.size);
        scale.value = Math.max(.001, fit * p.size);
        leftEdge.value = p.x + 21 * p.open;
        rightEdge.value = p.right + .38 - 1.43 * (1 - p.open);
        mid.value = p.right - 181;
        opening.value = p.open;
        gems.value.set(p.gems[0]!, p.gems[1]!, p.gems[2]!);
        portrait?.rect(0, p.x - 320 - width * p.rise / 2, 2 - height * p.rise / 2, width * p.rise, height * p.rise);
        portrait?.commit();
        knight.position.set(p.x - 320, -2 + 3.65 * p.rise, 65);
        knight.scale.set(1.04 * p.rise, 1.055 * p.rise, p.rise);
        for (const {
          chars, count, measured,
          width,
          sx,
          i
        } of lines) {
          let x = -width / 2;
          const show = i === 1 ? p.first : p.second;
          for (const [j, {
            t: letter, index, opacity,
            w
          }] of chars.entries()) {
            const u = measured && index >= 0 ? measured.centers[index]! + mid.value - 330
              : mid.value + (i === 1 ? 3.3 : i === 2 ? 4.75 : 0) + (x + w / 2) * sx;
            const alpha = i ? Math.min(1, Math.max(0, show * chars.length - j)) : titleOpacity(f, index, count);
            letter.object.position.set(u - 320, measured ? 180 - measured.y : i ? 20 - 16 * i : 46.35, 3);
            letter.object.scale.set(measured ? 1 : sx, 1, 1);
            letter.object.visible = index >= 0 && u > p.x + 36 && u < p.right - 6 && alpha > 1e-6;
            if (letter.object.visible) opacity(alpha);
            x += w;
          }
        }
      },
      dispose() {
        viewport?.dispose();
        panel.dispose();
        portrait?.dispose();
        for (const glyph of owned) glyph.dispose();
      }
    };
  }
};
export default template;
