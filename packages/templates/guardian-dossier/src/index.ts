// C175 守关者档案（docs/templates/guardian-dossier.md）
import type { TemplateModule } from '@allay/template-sdk';
import { romanLine } from '../../_lib/src/capitals';
import { armoredGuard } from './guard';
import { titleGlow } from './glow';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { containSize, loadImage } from '../../_lib/src/channel-image';
import { GLSL_NOISE, shaderQuad } from '../../_lib/src/shader-kit';
const fragment = `
${GLSL_NOISE}
varying vec2 vPos;
uniform float fit, frame, flash, flare;
uniform vec3 mist;
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.);
  vec2 q=p/vec2(220.,180.);
  float smoke=fbm(q*3.5+vec2(frame*.002,frame*.003),175u);
  float smokePatch=fbm(q*7.-vec2(frame*.004,0.),7u);
  // 顶部窄光源沿两侧烟弧向下扩散。侧面树影以近黑色为主，只在烟雾前留下逆光。
  float dx=p.x+10.+.11*p.y;
  float side=abs(dx);
  float distanceToSmoke=side-(153.-.0043*(p.y+20.)*(p.y+20.));
  float curl=fbm(p*.079+vec2(.003*frame,-.005*frame),51u);
  float density=.36+.82*smokePatch+.62*(curl-.5);
  float cloud=exp(-abs(distanceToSmoke+61.*(smoke-.5))/35.)*density;
  float beam=exp(-dot(vec2(dx/84.,(p.y+180.)/70.),vec2(dx/84.,(p.y+180.)/70.)));
  float back=exp(-dot(vec2((dx-8.)/55.,(p.y+185.)/24.),vec2((dx-8.)/55.,(p.y+185.)/24.)));
  float glow=exp(-abs(dx)/116.-abs(p.y+98.)/90.);
  float bark=smoothstep(.43,.82,vnoise(vec2(p.x*.083+curl*.6,p.y*.016),26u));
  float light=cloud*(.45+.22*smoke)*(1.-smoothstep(-80.,93.,p.y));
  light+=.38*beam+.11*glow;
  light*=1.-.85*smoothstep(124.,219.,side);
  light*=1.-.52*bark*smoothstep(90.,153.,side);
  float embers=exp(-abs(p.y-175.)/24.)*(.4+.75*smokePatch);
  light+=.037*embers+.014*smokePatch*smoothstep(-157.,5.,p.y);
  // 左上方的烟在中后段单独亮起，右肩背后的光衰减更快。
  float patchLight = exp(-dot((p-vec2(-183.,-77.))/vec2(103.,91.),(p-vec2(-183.,-77.))/vec2(103.,91.)));
  light*=1.-.58*smoothstep(99.,175.,p.x)*smoothstep(-143.,-50.,p.y);
  light+=flare*(.022*smoothstep(0.,220.,-p.x)+patchLight*(.21+.37*curl));
  light*=1.+.23*flash;
  vec3 c=vec3(.00385,.00325,.0046)+mist*light*vec3(1.,.86,1.34)+vec3(.18,.165,.153)*back;
  c+=vec3(.066,.115,.14)*flash*(back+.38*beam);
  c+=vec3(.003,.002,.003)*flash;
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      params,
      stage,
      scene,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const frame = { value: 0 }, flash = { value: 0 }, flare = { value: 0 };
    const bg = shaderQuad(ctx, {
      fragment,
      uniforms: {
        frame, flash, flare,
        fit: {
          value: fit
        },
        mist: {
          value: new THREE.Color(str(params.mist, '#AB3220'))
        }
      },
      renderOrder: -20
    });
    bg.mesh.position.z = -650;
    bg.material.depthTest = true;
    // 两片深度遮挡板同步裁切模型、图片、文字和底图。
    const geometry = new THREE.PlaneGeometry(stage.width, stage.height);
    const mat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true
    });
    const shutters = [-1, 1].map(side => {
      const mesh = new THREE.Mesh(geometry, mat);
      mesh.renderOrder = -1000;
      scene.add(mesh);
      return {
        mesh,
        side
      };
    });
    const body = new THREE.Group();
    body.scale.set(fit, fit, 1);
    scene.add(body);
    const image = await loadImage(ctx, params.portrait);
    const id = str(params.guardian, 'none');
    const mob = image || id === 'none' ? null : await ctx.resources.entity(id, {
      optional: true
    });
    const guard = !image && id === 'none' && params.armored !== false ? await armoredGuard(ctx, fit) : null;
    if (guard) body.add(guard.object);
    if (image) {
      const size = containSize(image.aspect, 400, 350);
      const portrait = ctx.sprite.create(image.texture);
      portrait.setSize(size.width, size.height);
      body.add(portrait.object);
    } else if (mob) {
      // 实体子树有手动矩阵，先把模型像素换成格，再量投影包围盒。
      mob.object.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(mob.object);
      const size = box.getSize(new THREE.Vector3());
      const centre = box.getCenter(new THREE.Vector3());
      const k = Math.min(430 / Math.max(.001, size.x), 402 / Math.max(.001, size.y));
      mob.object.scale.setScalar(k);
      mob.object.position.set(-centre.x * k, 201 - (centre.y + size.y / 2) * k, 0);
      body.add(mob.object);
    }
    // 角色下半段压暗，给下方两行白字留出对比度。
    const shade = shaderQuad(ctx, {
      renderOrder: 120, uniforms: { fit: { value: fit } },
      fragment: `varying vec2 vPos;
        uniform float fit;
        void main(){
          vec2 p=vPos/fit;
          float fade=smoothstep(12.,147.,-p.y)*(1.-smoothstep(133.,266.,abs(p.x)));
          gl_FragColor=vec4(.005,.0046,.0049,.83*fade);
          #include <colorspace_fragment>
        }`
    });
    shade.mesh.position.z = 250;
    shade.material.depthTest = true;
    const type = new THREE.Group();
    type.scale.set(fit, fit, 1);
    scene.add(type);
    const headings: { dispose(): void }[] = [];
    function label(value: string, x: number, y: number, size: number, max: number, alpha: number) {
      const font = fontOf(params.font);
      if (size > 1 && font.family === 'embedded:sans' && !font.bold && !font.italic && !font.underline && !font.strikethrough && !font.shadow && !font.outline) {
        const line = romanLine(ctx, value, 19, max, str(params.ink, '#FFF6EE'));
        if (line) {
          headings.push(line);
          line.object.position.set(x - 320, 180 - y, 350);
          line.object.renderOrder = 130;
          type.add(line.object);
          const glow = titleGlow(ctx, line.object, max, str(params.ink, '#FFF6EE'));
          if (glow) {
            type.add(glow.object);
            headings.push(glow);
          }
          return;
        }
      }
      // 小字按最终像素密度栅格化，避免先生成四像素的模糊字条再放大。
      const resolution = Math.max(1, Math.ceil(fit));
      const text = ctx.text.create({
        text: value,
        size: size * resolution,
        color: str(params.ink, '#FFF6EE'),
        font: fontOf(params.font),
        align: 'center',
        shadow: size > 1
      });
      text.object.scale.set(Math.min(1.6 / resolution, max / Math.max(1, text.width)), 1 / resolution, 1);
      text.object.position.set(x - 320, 180 - y, 350);
      text.object.traverse(o => { o.renderOrder = 130; });
      text.setOpacity(alpha);
      type.add(text.object);
    }
    label(str(params.title, ''), 318.5, 281.25, 2.7, 98, 1);
    label(str(params.name, ''), 319.25, 314.5, 2.7, 146, 1);
    // 同侧三个词组的字间距、组间距分别处理。用户输入整句时按整行限宽。
    for (const side of ['left', 'right']) {
      const value = str(params[side], '');
      const parts = value.split(/ {2,}/);
      const boxes = side === 'left' ? [[39, 36], [94, 40], [150, 33]] : [[503.5, 17], [543, 20], [595.5, 47]];
      if (parts.length === 3) {
        for (const [i, word] of parts.entries()) {
          const box = boxes[i]!;
          label(word, box[0]!, 17, .51, box[1]!, .102);
        }
      } else label(value, side === 'left' ? 93 : 557, 17, .51, side === 'left' ? 145 : 124, .102);
    }
    label(str(params.footer, ''), 319, 337, .78, 239, .0035);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        shade.mesh.visible = body.visible = type.visible = bg.mesh.visible = visible && p.open > 0;
        for (const {
          mesh,
          side
        } of shutters) mesh.position.set(stage.width * (-2.5 / 640 + side * (.5 + p.open / 1280)), 0, 1750);
        frame.value = f;
        flash.value = p.flash;
        flare.value = p.flare;
        guard?.update(p.yaw, p.flash);
        mob?.setPose({
          controls: {
            headYaw: p.yaw,
            headPitch: 4,
            heart: .32,
            tendrils: .13
          }
        });
      },
      dispose() {
        guard?.dispose();
        geometry.dispose();
        mat.dispose();
        for (const heading of headings) heading.dispose();
        shade.dispose();
        bg.dispose();
      }
    };
  }
};
export default template;
