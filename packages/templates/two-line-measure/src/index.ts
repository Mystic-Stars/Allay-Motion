// C277 双行简测（docs/templates/two-line-measure.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';
const fragment = `
${GLSL_NOISE}
varying vec2 vPos, vUv;
uniform float frame,fit;
uniform vec3 dark;
void main(){
 vec2 p=vPos/fit;
 float w=sin(p.x*.009+p.y*.026+frame*.006+fbm(p*.009,3u)*2.);
 float band=smoothstep(.26,.56,w)*(.66+.47*fbm(p*.019,277u));
 float vig=1.-smoothstep(.21,.66,length(vUv-.5));
 gl_FragColor=vec4(dark*(.107+.41*vig+.32*band*vig),1.);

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
        font: fontOf(params[face]),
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
      void main(){vec2 p=st*vec2(640.,360.);if(p.x>a+pow(abs(p.y-180.),2.)/1030.&&p.y>b+pow(abs(p.x-330.),2.)/1300.)discard;gl_FragColor=vec4(0.);}`
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -100,
      uniforms: {
        frame,
        fit: {
          value: fit
        },
        dark: tint('dark')
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    bg.material.depthTest = true;
    const item = await recipePiece(ctx, gui, 'item', 150, 13, 241, 0, undefined, 'model');
    const plate = gui.quads(1, null, 10);
    own.push(plate);
    plate.rect(0, -244, -117, 86, 19);
    plate.color(0, str(params.gold, ''));
    plate.commit();
    const rank = label('rarity', 119, 72, 1.64, 76, '#220A35', 'center', 'bold');
    const name = ['title', 'second'].map((key, row) => {
      const letters = [...str(params[key], '')].map(text => {
        const glyph = clipGlyph(ctx, { text, size: 6.1, font: fontOf(params.bold), top: str(params.ink, ''), bottom: str(params.ink, ''),
          cells: 2, thicken: 2, thickenY: 0, bevel: true, wideEdge: true, edgeLight: .64, shadow: { color: '#100016', offset: 1 } });
        own.push(glyph);
        gui.put(glyph.object, 0, -69 + row * 49, 130);
        return { glyph, width: text.trim() ? glyph.width + 5 : 18 };
      });
      const scale = Math.min(1.45, 185 / Math.max(1, letters.reduce((sum, g) => sum + g.width, 0)));
      return { row, letters, scale };
    });
    const notes = [0, 1, 2].map(i => {
      const y = 225 + i * 32;
      const badge = gui.quads(2, null, 10);
      own.push(badge);
      badge.rect(0, -5, -5, 10, 10);
      badge.color(0, '#FFF8C0');
      badge.rect(1, -3.5, -3.5, 7, 7);
      badge.color(1, str(params.gold, ''));
      badge.commit();
      badge.object.position.set(-238, 180 - y, 10);
      badge.object.rotation.z = Math.PI / 4;
      const t = label(`info${i + 1}`, 99, y, 1.82, 120, '#FFFAFF', 'left', 'font', true);
      return {
        badge,
        t,
        i
      };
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
        a.value = p.left;
        b.value = p.top;
        item.holder.position.set(p.x - 320, -13 + 2 * Math.cos(f * .063), 0);
        item.holder.rotation.set(.18, -.36, p.turn, 'ZXY');
        item.pose(1);
        plate.setOpacity(p.tag);
        rank.setOpacity(p.tag);
        for (const { row, letters, scale } of name) {
          let x = -245 - 52 * (1 - p.position);
          for (const [j, { glyph, width }] of letters.entries()) {
            const pop = Math.max(0, Math.min(1, (p.name - row * .34 - .4 * j / letters.length) * 4));
            glyph.object.position.x = x + width * scale / 2;
            glyph.object.position.y = 69 - row * 49 - (1 - pop) * 18 + 3 * Math.sin(pop * Math.PI);
            glyph.object.scale.set(scale * pop, pop, 1);
            glyph.object.visible = pop > 0;
            x += width * scale;
          }
        }
        for (const {
          badge,
          t,
          i
        } of notes) {
          const u = pose(f, i).note;
          badge.object.scale.setScalar(Math.min(1, u * 3));
          t.setOpacity(u);
          t.object.scale.y = u;
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
