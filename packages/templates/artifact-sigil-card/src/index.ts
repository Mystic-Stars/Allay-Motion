// C280 遗物印记牌（docs/templates/artifact-sigil-card.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';

// 竖向光丝按固定列分布，亮度随相位向上移动。
const STREAK = {
  width: 5,
  seed: 3,
  threshold: .72,
  low: .5,
  high: .96,
  period: 230,
  phase: 12,
  speed: .004,
  gain: .029
} as const;
const fragment = `
${GLSL_NOISE}
varying vec2 vPos, vUv;
uniform float frame,fit;
uniform vec3 beam,night;
uniform float centreY,b,zoom;
void main(){
 vec2 p=vPos/fit*vec2(1.,-1.);
 float u=rand1(int(floor(p.x/${STREAK.width}.)),${STREAK.seed}u);
 float rain=step(${STREAK.threshold},u)*smoothstep(${STREAK.low},${STREAK.high},fract(p.y/${STREAK.period}.+u*${STREAK.phase}.+${STREAK.speed}*frame));
 vec3 c=night+beam*rain*${STREAK.gain};
 float phi=mix(-1.55,-.55,smoothstep(8.,80.,frame));
 vec2 q=mat2(cos(phi),sin(phi),-sin(phi),cos(phi))*floor(p/5.)*5.;
 float w=abs(q.y+13.*sin(q.x*.017+frame*.009));
 float glow=1.-smoothstep(30.,85.,w);
 float y=centreY;
 vec2 s=p/zoom-vec2(0.,y);
 s.x+=s.y*.17;s.y+=s.x*mix(-.12,.15,smoothstep(24.,79.,frame));
 float dist=length(max(vec2(0.),abs(s)-vec2(116.,103.)))-11.;
 c+=beam*glow;
 if(dist<0.)c=vec3(.004,.004,.008)+beam*pow(glow,2.1)*.58+vec3(.012)*smoothstep(-4.,0.,dist);
 gl_FragColor=vec4(c,b);

  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
    const frame = {
      value: 0
    };
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    function label(key: string, x: number, y: number, size: number, width: number, color: string, align: 'left' | 'center' | 'right' = 'left', face = 'font', shadow = false) {
      const t = ctx.text.create({
        text: str(params[key], ''),
        font: { ...fontOf(params[face]), ...(key === 'title' || key === 'second' ? { bold: true } : {}) },
        size,
        color,
        align: align === 'left' || align === 'right' ? align : 'center',
        shadow
      });
      t.object.scale.x = Math.min(1.55, width / Math.max(1, t.width));
      gui.put(t.object, x - 320, y - 180, 130);
      return t;
    }
    const maskGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const a = {
        value: 0
      },
      b = {
        value: 0
      };
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: {
        a,
        b
      },
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      uniform float a,b;
      void main(){vec2 p=st*vec2(640.,360.);vec2 q=abs(mod(p,36.)-18.);if(length(p-vec2(320.,180.))+(q.x+q.y-18.)*13.<a&&b>0.)discard;gl_FragColor=vec4(0.);}`
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const zoom = { value: 1 };
    const centreY = {
      value: 0
    };
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -100,
      uniforms: {
        frame,
        fit: {
          value: fit
        },
        beam: tint('beam'),
        night: tint('night'),
        centreY, zoom,
        b
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    bg.material.depthTest = true;
    // 闪白位于物品、字面和光带之前，透明尾帧不能残留白色。
    const flash = shaderQuad(ctx, {
      renderOrder: 500,
      uniforms: { frame, b },
      fragment: `uniform float frame,b;
        void main(){ gl_FragColor=vec4(1.,1.,1.,b*smoothstep(174.,176.5,frame)); }`
    });
    own.push(flash);
    const item = await recipePiece(ctx, gui, 'item', 0, 0, 178, 0, undefined, 'model');
    const title = label('title', 320, 259, 4.54, 185, str(params.ink, ''), 'center', 'font', true);
    const second = label('second', 320, 293, 4.47, 255, str(params.ink, ''), 'center', 'font', true);
    const note = label('note', 320, 323, .77, 97, '#FFFFFF', 'center', 'small');
    const tag = gui.quads(1, null, 120);
    own.push(tag);
    tag.rect(0, -24, -163, 48, 12);
    tag.color(0, str(params.tag, ''));
    tag.commit();
    const rank = label('rarity', 320, 23, .8, 44, '#14071E', 'center');
    const mats: InstanceType<typeof THREE.Material>[] = [];
    item.holder.traverse(o => {
      if (o instanceof THREE.Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        m.transparent = true;
        mats.push(m);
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
        gui.root.visible = visible;
        frame.value = f;
        bg.mesh.visible = visible;
        flash.mesh.visible = visible && f > 174 && p.fade > 0;
        a.value = p.radius;
        b.value = p.fade;
        centreY.value = p.y - 180;
        zoom.value = p.zoom;
        gui.root.scale.setScalar(fit * p.zoom);
        gui.root.visible = visible && p.fade > 0;
        item.holder.position.y = 180 - p.y;
        item.holder.rotation.z = p.tilt * .5;
        item.holder.rotation.x = -.39;
        item.holder.rotation.y = p.tilt;
        item.pose(1);
        item.holder.scale.x = .92;
        for (const m of mats) m.opacity = p.fade;
        title.setOpacity(p.name * p.fade);
        second.setOpacity(p.name * p.fade);
        note.setOpacity(p.fade * Math.min(1, Math.max(0, (f - 30) / 30)));
        title.object.position.y = -79 - p.rise;
        second.object.position.y = -113 - p.rise;
        note.object.position.y = -143 - p.rise;
        title.object.scale.y = p.name;
        second.object.scale.y = p.name;
        tag.setOpacity(p.fade);
        rank.setOpacity(p.fade);
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
