// C277 双行简测（docs/templates/two-line-measure.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock, recipePiece } from '../../_lib/src/recipe-grid';
import { CUES, SEG, notePose, pose, titlePose, visibleAt } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { shaderQuad, GLSL_NOISE } from '../../_lib/src/shader-kit';
const curtain = `
uniform float a,b,bulge,drop;
float opening(vec2 st) {
  vec2 p=st*vec2(640.,360.);
  float y=(p.y-182.)/180., x=(p.x-330.)/330.;
  return min(p.x-a-bulge*y*y*(.92+.08*y*y),p.y-b-drop*x*x);
}`;
const fragment = `
${GLSL_NOISE}
${curtain}
varying vec2 vPos, vUv;
uniform float frame,fit;
uniform vec3 dark;
void main(){
  vec2 p=vPos/fit*vec2(1.,-1.)+vec2(320.,180.);
  float grain=fbm(p*.033,277u);
  float offset=10.*sin(frame*.016)+18.*(grain-.5);
  float band=p.x-185.-.67*(p.y-80.)+offset;
  float glow=1.-smoothstep(49.,63.,abs(band));
  float vignette=1.-smoothstep(.18,.73,length((vUv-vec2(.455,.51))*vec2(1.08,.81)));
  float light=mix(.044,.412,vignette)+(.51+.11*grain)*glow*(.40+.60*vignette);
  light+=.037*(grain-.5);
  vec3 color=dark*vec3(1.,.68,1.1)*light+vec3(0.,0.,.0038);
  float alpha=smoothstep(-3.4,3.4,opening(vec2(vUv.x,1.-vUv.y)));
  gl_FragColor=vec4(color,alpha);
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
    const boundary = { a: { value: 0 }, b: { value: 0 }, bulge: { value: 0 }, drop: { value: 0 } };
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: boundary,
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      ${curtain}
      void main(){if(opening(st)>-3.4)discard;gl_FragColor=vec4(0.);}`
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
        ...boundary, frame,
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
    const bow = params.item === 'minecraft:bow';
    if (bow) {
      own.push(materialCopies(THREE, item.holder, material => {
        const key = material.customProgramCacheKey();
        const compile = material.onBeforeCompile.bind(material);
        material.onBeforeCompile = (shader, renderer) => {
          compile(shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            vec3 wood=sRGBTransferOETF(vec4(outgoingLight,1.)).rgb;
            float stringMask=1.-smoothstep(.01,.09,abs(wood.r-wood.b));
            vec3 plum=vec3(1.08,.74,1.14)*wood+vec3(.055,.009,.126);
            vec3 cord=vec3(.54,.33,.66)*wood;
            outgoingLight=sRGBTransferEOTF(vec4(clamp(mix(plum,cord,stringMask),0.,1.),1.)).rgb;
            #include <opaque_fragment>`);
        };
        material.customProgramCacheKey = () => key + '|measure-bow';
      }));
    }
    const plate = gui.quads(1, null, 10);
    own.push(plate);
    plate.rect(0, -244, -117, 86, 19);
    plate.color(0, str(params.gold, ''));
    plate.commit();
    const rank = label('rarity', 119, 73.2, 1.58, 73, '#220A35', 'center', 'bold');
    const name = ['title', 'second'].map((key, row) => {
      const value = str(params[key], '');
      const face = fontOf(params.bold);
      const standard = face.family === 'embedded:default' && face.bold && !face.italic &&
        !face.underline && !face.strikethrough && !face.outline && !face.shadow && value === (row ? 'NAME' : 'ITEM');
      const advances = row ? [46.6, 46.6, 47.2, 46.6] : [41.4, 40.7, 46.7, 46.7];
      const letters = [...value].map((text, i) => {
        const glyph = clipGlyph(ctx, { text, size: 6.1, font: face, top: str(params.ink, ''), bottom: str(params.ink, ''),
          cells: 2, thicken: 0, thickenY: 0, bevel: true, edgeLight: .55, shadow: { color: '#100016', offset: 1 } });
        own.push(glyph);
        gui.put(glyph.object, 0, -69 + row * 49, 130);
        const width = standard ? advances[i]! : text.trim() ? glyph.width + 5 : 18;
        return { glyph, width, stretch: standard ? (width - 5) / Math.max(1, glyph.width) : 1 };
      });
      const scale = standard ? 1 : Math.min(1.45, 185 / Math.max(1, letters.reduce((sum, g) => sum + g.width, 0)));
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
      // 各字独立从基线升起，延迟按整行长度分配，避免长文本拖长入场段。
      const letters = [...str(params[`info${i + 1}`], '')].map(text => {
        const t = ctx.text.create({ text, font: fontOf(params.font), size: 1.76, color: '#FFFAFF', align: 'left', shadow: true });
        gui.put(t.object, 0, 0, 130);
        return { t, advance: text.trim() ? t.width : 7.04 };
      });
      const width = letters.reduce((sum, l) => sum + l.advance, 0);
      const sx = Math.min(1.35, 120 / Math.max(1, width));
      let x = -220;
      for (const { t, advance } of letters) {
        t.object.position.x = x;
        t.object.scale.x = sx;
        x += advance * sx;
      }
      return { badge, letters, i, y };
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const sample = clock.sample(t);
        const { f } = sample;
        const visible = sample.visible && visibleAt(sample.frame);
        const p = pose(f);
        gui.root.visible = bg.mesh.visible = mask.visible = visible;
        frame.value = f;
        boundary.a.value = p.left;
        boundary.b.value = p.top;
        boundary.bulge.value = p.bulge;
        boundary.drop.value = p.drop;
        item.holder.position.set(p.x - 320, 180 - p.y, 0);
        item.holder.rotation.set(.18, -.36, p.turn, 'ZXY');
        item.pose(bow ? 1.055 : 1);
        plate.object.position.x = p.tagX;
        rank.object.position.x = -201 + p.tagX;
        plate.setOpacity(p.tag);
        rank.setOpacity(Math.min(1, p.tag * 6));
        for (const { row, letters, scale } of name) {
          let x = -244.5 - 52 * (1 - p.position);
          for (const [j, { glyph, width, stretch }] of letters.entries()) {
            const q = titlePose(f, row, j, letters.length);
            glyph.object.position.x = x + (width - 5) * scale / 2;
            glyph.object.position.y = 180 - q.y - 2.9 * q.scale;
            glyph.object.scale.set(stretch * scale * q.scale, q.scale, 1);
            glyph.object.visible = q.scale > 0;
            glyph.setOpacity(q.opacity);
            x += width * scale;
          }
        }
        for (const { badge, letters, i, y } of notes) {
          const u = pose(f, i).note;
          badge.object.scale.setScalar(.94 * u);
          badge.object.visible = u > 0;
          for (const [j, { t }] of letters.entries()) {
            const v = notePose(f, i, j, letters.length);
            t.object.scale.y = v;
            t.object.position.y = 180 - y - 1.65 - (1 - v) * 6;
            t.setOpacity(Math.min(1, v));
          }
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
