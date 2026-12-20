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
uniform float centreY,b,zoom,direction,skew;
void main(){
 vec2 p=vPos/fit*vec2(1.,-1.);
 float u=rand1(int(floor(p.x/${STREAK.width}.)),${STREAK.seed}u);
 float rain=step(${STREAK.threshold},u)*smoothstep(${STREAK.low},${STREAK.high},fract(p.y/${STREAK.period}.+u*${STREAK.phase}.+${STREAK.speed}*frame));
 vec3 c=night+beam*rain*${STREAK.gain};
 // 光束在中心收束，外侧展开。先旋转，再按光束的局部坐标分格。
 vec2 q=mat2(cos(direction),-sin(direction),sin(direction),cos(direction))*p;
 q=(floor(q/5.)+.5)*5.;
 float along=abs(q.x);
 float w=abs(q.y+9.*sin(q.x*.032+frame*.018)+5.*sin(q.x*.057-frame*.011));
 float radius=17.+max(0.,along-45.)*.225;
 float glow=1.-smoothstep(radius-20.,radius+19.,w);
 vec3 light=beam*glow*(.87+.18*smoothstep(70.,290.,along));
 light+=vec3(.105,.055,.055)*pow(glow,3.);
 c+=light;
 vec2 s=p/zoom-vec2(4.,centreY);
 s.x+=s.y*.17;
 s.y-=skew*s.x;
 float h=mix(42.,111.,smoothstep(11.,54.,frame))+.066*s.x;
 vec2 d=abs(s)-vec2(111.,h-11.);
 float dist=length(max(d,vec2(0.)))-11.;
 if(dist<0.){
   vec3 glass=vec3(.003,.0025,.005)+vec3(.013,.012,.024)*smoothstep(45.,135.,-s.x);
   c=glass+light*.81+vec3(.05)*(1.-smoothstep(0.,1.25,-dist));
 }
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
        font: { ...fontOf(params[face]), shadow, ...(key === 'title' || key === 'second' ? { bold: true } : {}) },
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
    const spread = { value: 0 }, direction = { value: 0 }, skew = { value: 0 };
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: {
        a, spread,
        b
      },
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      uniform float a,b,spread;
      void main(){
        vec2 p=(st-.5)*vec2(640.,360.);
        vec2 grid=abs(mod(vec2(p.x+p.y,p.x-p.y)+18.1,36.2)-18.1);
        if(min(grid.x,grid.y)<(a-length(p))*spread && b>0.)discard;
        gl_FragColor=vec4(0.);
      }`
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
        centreY, zoom, direction, skew,
        b
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    bg.material.depthTest = true;
    const item = await recipePiece(ctx, gui, 'item', 0, 0, 184, 0, undefined, 'model');
    const title = label('title', 320, 259, 4.54, 185, str(params.ink, ''), 'center', 'font', true);
    const second = label('second', 320, 293, 4.47, 255, str(params.ink, ''), 'center', 'font', true);
    const note = label('note', 320, 323, .86, 97, '#FFFFFF', 'center', 'small');
    const tag = gui.quads(1, null, 120);
    own.push(tag);
    tag.rect(0, -24, -163, 48, 12);
    tag.color(0, str(params.tag, ''));
    tag.commit();
    const rank = label('rarity', 320, 23, .8, 44, '#14071E', 'center');
    const mats: InstanceType<typeof THREE.Material>[] = [];
    // 只在本卡上提亮原版钻石剑。克隆材质，不改变资源栈共用的模型。
    item.holder.traverse(o => {
      if (!(o instanceof THREE.Mesh)) return;
      const local = (source: InstanceType<typeof THREE.Material>) => {
        const m = source.clone();
        m.transparent = true;
        if (params.item === 'minecraft:diamond_sword' && (m instanceof THREE.MeshBasicMaterial || m instanceof THREE.MeshLambertMaterial)) {
          m.color.r *= 2.35;
          m.color.g *= 2.75;
          m.color.b *= 3.25;
        }
        own.push(m);
        mats.push(m);
        return m;
      };
      o.material = Array.isArray(o.material) ? o.material.map(local) : local(o.material);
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
        spread.value = p.spread;
        direction.value = p.direction;
        skew.value = p.skew;
        tag.object.position.x = rank.object.position.x = p.tagX;
        a.value = p.radius;
        b.value = p.light;
        centreY.value = p.y - 180;
        zoom.value = p.zoom;
        gui.root.scale.setScalar(fit * p.zoom);
        gui.root.visible = visible && p.fade > 0;
        item.holder.position.y = 180 - p.y;
        item.holder.rotation.z = p.tilt * .46 - p.skew * .42;
        item.holder.rotation.x = -.26;
        item.holder.rotation.y = p.tilt;
        item.pose(1);
        item.holder.scale.x = .94;
        for (const m of mats) m.opacity = p.fade;
        title.setOpacity(p.name * p.fade);
        second.setOpacity(Math.min(1, Math.max(0, (f - 18) / 12)) * p.fade);
        note.setOpacity(p.fade * Math.min(1, Math.max(0, (f - 30) / 30)));
        title.object.position.y = -79 - p.rise;
        second.object.position.y = -113 - p.rise;
        note.object.position.y = -143 - p.rise;
        title.object.scale.y = p.name;
        second.object.scale.y = Math.min(1, Math.max(0, (f - 18) / 12));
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
