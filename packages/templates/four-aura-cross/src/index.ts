// C294 四象光域（docs/templates/four-aura-cross.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { defocus } from './defocus';
import { heading as display } from './heading';
import { CUES, SEG, exhibitAt, pose } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { itemMap } from '../../_lib/src/split-item';
import { softSilhouette } from '../../_lib/src/soft-silhouette';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';
const DUST = {
  dx: 83,
  dy: 60,
  seed: 294,
  threshold: .8,
  speedX: .004,
  speedY: .008,
  core: .001,
  edge: .026,
  aspect: 1.75
} as const;
const fragment = `
${GLSL_NOISE}
varying vec2 vPos, vUv;
uniform float frame,fit;
uniform vec3 base,halo[4];
uniform vec2 pos[4];
uniform float alpha,focus,dust,heading;
void main(){
 vec2 p=vPos/fit*vec2(1.,-1.);
 vec3 c=base;
 // 青色轮廓后方还有一层离散的紫蓝色反射和标题照下的紫光。
 float violet=length((p-vec2(-104.,-9.))/vec2(108.,91.));
 float reflected=length((p-vec2(39.,-13.))/vec2(78.,101.));
 float noise=fbm(p*.043+frame*.002,23u);
 float ambient=.54+.46*focus;
 float titleLight=length((p-vec2(0.,heading-180.))/vec2(133.,31.));
 c+=vec3(.025,.002,.124)*exp(-pow(violet,2.45))*ambient*(.69+.56*noise);
 c+=vec3(.046,.004,.132)*exp(-pow(reflected,2.67))*ambient*(.54+.99*noise);
 c+=vec3(.058,.001,.153)*exp(-titleLight*titleLight*1.34)*ambient;
 vec2 streak=vec2(p.x+19.,p.y-heading+177.+p.x*.11);
 c+=vec3(.037,.002,.12)*exp(-abs(streak.y)/5.-abs(streak.x)/99.)*ambient;
 for(int i=0;i<4;i++){
   vec2 q=p-pos[i];q.x+=q.y*(i==1?.24:i==2?.61:-.22);
   if(i==1)q.y+=32.;
   vec2 axes=i==1?vec2(59.,108.):i==2?vec2(49.,88.):vec2(65.,73.);
   float r=length(q/axes);
   float lobe=exp(-r*r*(1.5+.65*focus));
   if(i==1)c.gb*=1.-.81*lobe;
   float energy=i==1?.73:i==2?.29:i==3?.53:.47;
   float mottling=.55+.86*noise+.22*(fbm(p*.117-frame*.003,17u)-.5);
   c+=halo[i]*((.56+.44*focus)*energy*lobe+.012*exp(-r*r*.93))*mottling;
 }
 vec2 st=p/vec2(${DUST.dx},${DUST.dy})+frame*vec2(${DUST.speedX},${DUST.speedY});
 float u=rand2(ivec2(floor(st)),${DUST.seed}u);
 c+=vec3(dust*step(${DUST.threshold},u)*(1.-smoothstep(${DUST.core},${DUST.edge},length((fract(st)-.5)*vec2(1.,${DUST.aspect})))));
 gl_FragColor=vec4(c,alpha);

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
    const alpha = {
        value: 0
      },
      focus = {
        value: 0
      };
    const heading = { value: 0 };
    const dust = {
      value: params.sparks === false ? 0 : 1
    };
    const pos = Array.from({
      length: 4
    }, () => new THREE.Vector2());
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -24,
      uniforms: {
        frame,
        fit: {
          value: fit
        },
        base: tint('base'),
        alpha,
        focus,
        dust, heading,
        pos: {
          value: pos
        },
        halo: {
          value: [1, 2, 3, 4].map(i => tint(`halo${i}`).value)
        }
      }
    });
    own.push(bg);
    const ink = tint('ink').value;
    const font = fontOf(params.font);
    const custom = params.title === 'WEAPON' && font.family === 'embedded:default' && font.bold &&
      !font.italic && !font.shadow && !font.underline && !font.strikethrough && !font.outline;
    const letters = custom ? display(ctx, ink) : null;
    const title = letters ?? clipGlyph(ctx, {
      text: str(params.title, ''), font, size: 5.8,
      top: '#' + ink.clone().lerp(tint('halo2').value, .33).getHexString(),
      bottom: '#' + ink.clone().multiplyScalar(.075).getHexString(),
      cells: 2, thicken: 2, thickenY: 0, bevel: true, wideEdge: true, edgeLight: .32, shadow: null
    });
    own.push(title);
    gui.put(title.object, 0, -118, 130);
    const titleWidth = letters ? 1 : Math.min(1.55, 278 / Math.max(1, title.width));
    const pieces = await Promise.all([0, 1, 2, 3].map(async i => {
      const key = `item${i + 1}`;
      const { size } = exhibitAt(0, i);
      const part = await recipePiece(ctx, gui, key, 0, 0, size, 0, undefined, 'model');
      const mats: InstanceType<typeof THREE.Material>[] = [];
      part.holder.traverse(o => {
        if (o instanceof THREE.Mesh) for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          m.transparent = true;
          mats.push(m);
        }
      });
      // 只在初始化读平面物品贴图。方块或不可读的纹理保留原模型和环境光。
      const id = str(params[key], '').trim();
      const handle = id ? await ctx.resources.item(id, { optional: true }) : null;
      const map = handle?.kind === 'item' ? itemMap(ctx, handle) : null;
      const soft = map ? softSilhouette(ctx, map, 5, 2.4) : null;
      if (!soft || !map) return { i, part, mats, glow: null, blur: null };
      const blur = defocus(ctx, map, size);
      if (blur) {
        part.holder.add(blur.object);
        own.push(blur);
      }
      const geometry = new THREE.PlaneGeometry(size * soft.scale, size * soft.scale);
      const glow = new THREE.MeshBasicMaterial({
        map: soft.texture, color: tint(`halo${i + 1}`).value,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      });
      const outline = new THREE.Mesh(geometry, glow);
      outline.renderOrder = -10;
      outline.position.z = -10;
      part.holder.add(outline);
      own.push(soft.texture, geometry, glow);
      return { i, part, mats, glow, blur };
    }));
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        frame.value = f;
        bg.mesh.visible = visible && f < 168.5;
        heading.value = p.title;
        alpha.value = p.alpha;
        focus.value = p.focus;
        gui.root.visible = bg.mesh.visible && p.alpha > 0;
        title.object.position.y = 180 - p.title;
        title.object.scale.x = titleWidth * Math.max(1, p.k);
        letters?.setFocus(p.focus);
        title.setOpacity(p.alpha * (letters ? Math.min(1, p.focus * 1.9) : p.focus));
        for (const {
          i,
          part,
          glow,
          blur,
          mats
        } of pieces) {
          const q = pose(f, i);
          pos[i]?.set(q.x, q.y);
          part.holder.position.set(q.x, -q.y, 0);
          const { roll, mirrored } = exhibitAt(f, i);
          part.holder.rotation.set([.25, .16, .18, .31][i]!, [-.43, .29, -.24, .4][i]!, roll, 'ZXY');
          part.pose(q.k);
          if (mirrored) part.holder.scale.x = -q.k;
          if (glow) glow.opacity = q.alpha * (.15 + (i === 1 ? .26 : .48) * q.focus);
          if (blur) {
            blur.object.visible = q.focus < 1;
            blur.material.opacity = q.alpha * (1 - q.focus * q.focus);
          }
          for (const m of mats) m.opacity = q.alpha * (glow ? q.focus * q.focus : .25 + .75 * q.focus);
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
