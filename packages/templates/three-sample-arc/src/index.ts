// C274 三样展弧（docs/templates/three-sample-arc.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock, recipePiece } from '../../_lib/src/recipe-grid';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { CUES, SEG, captionPose, framing, letterScale, panelVisible, pose, samplePose } from './layout';
import { headingGlyph } from './heading';
import { armorOf, armorTextureId, buildArmor } from '../../_lib/src/controls/armor';
import { materialCopies } from '../../_lib/src/material-copies';

// 同一组台阶同时裁物品和面板，内框在角落再错开一格。
const shape = `
uniform vec2 centre,halfSize;
uniform float fit;
float border(vec2 p, float inset){
  vec2 stepSize=halfSize*vec2(8.3/142.5,9.3/94.5);
  vec2 d=halfSize-abs(p)-inset*stepSize*vec2(.86,1.);
  return min(min(d.x,d.y),max(d.x-stepSize.x,d.y-stepSize.y));
}`;
const fragment = `
${shape}
varying vec2 vPos;
uniform vec3 base,ink;
uniform float fade,heading;
uniform vec2 leftItem,middleItem,rightItem;
float halo(vec2 p,vec2 center){
  vec2 d=(p-center)/vec2(43.,52.);
  return exp(-dot(d,d));
}
void main(){
  vec2 point=vPos/fit*vec2(1.,-1.);
  vec2 p=point-centre;
  float edge=border(p,0.);
  if(edge<0.){
    float shade=(.53*exp(-edge*edge/277.)+.18*exp(-edge*edge/6.))*smoothstep(1.,13.,min(halfSize.x,halfSize.y));
    gl_FragColor=vec4(0.,0.,0.,shade*fade);
  }else{
    vec2 grid=(point+vec2(320.,180.))*vec2(.075)-vec2(0.,.5);
    float check=mod(floor(grid.x)+floor(grid.y),2.);
    vec3 c=base*(.76+.42*check);
    float inset=border(p,1.);
    float line=(1.-smoothstep(.34,1.04,abs(inset)))*smoothstep(2.,16.,min(halfSize.x,halfSize.y));
    c+=vec3(.065)*line;
    vec2 title=vec2(max(0.,abs(p.x)-halfSize.x*.42),p.y+.33*halfSize.y*2.)/vec2(24.,15.5);
    c+=ink*.056*heading*exp(-dot(title,title));
    c+=vec3(.014,.009,.004)*halo(point,leftItem);
    c+=vec3(.012,.033,.002)*halo(point,middleItem);
    c+=vec3(.046,.022,.002)*halo(point,rightItem);
    gl_FragColor=vec4(c,fade);
  }
  #include <colorspace_fragment>
}`;

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const own: { dispose(): void }[] = [];
    const centre = { value: new THREE.Vector2() }, halfSize = { value: new THREE.Vector2() };
    const bounds = { centre, halfSize, fit: { value: fit } };
    const maskGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false, depthWrite: true, uniforms: bounds,
      vertexShader: `varying vec2 st;
      void main(){st=position.xy*vec2(1.,-1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      ${shape}
      void main(){if(border(st/fit-centre,0.)>=0.)discard;gl_FragColor=vec4(0.);}`
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const ink = str(params.ink, '#3CFF3C');
    const fade = { value: 0 }, heading = { value: 0 }, sweep = { value: 0 };
    const lights = [0, 1, 2].map(() => ({ value: new THREE.Vector2() }));
    const bg = shaderQuad(ctx, {
      fragment, renderOrder: -100,
      uniforms: {
        ...bounds, fade, heading, ink: { value: new THREE.Color(ink) },
        base: { value: new THREE.Color(str(params.base, '#242424')) },
        leftItem: lights[0]!, middleItem: lights[1]!, rightItem: lights[2]!
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    const face = fontOf(params.bold);
    const useDisplay = face.family === 'embedded:default' && face.bold && !face.italic && !face.outline && !face.shadow && !face.underline && !face.strikethrough;
    const title = [...str(params.title, '')].map(text => {
      const glyph = useDisplay ? headingGlyph(gui, text, ink) : null;
      if (glyph) own.push(glyph);
      const t = glyph ?? ctx.text.create({ text, size: 2.3, font: face, color: ink, align: 'center', shadow: true });
      if (!glyph) gui.put(t.object, 0, 0, 130);
      return { t, w: text.trim() ? t.width + 1.64 : 5.3 };
    });
    const titleWidth = title.reduce((v, letter) => v + letter.w, 0);
    const titleScale = Math.min(1.24, 167.4 / Math.max(1, titleWidth));
    // 中间的护肩和头盔、右侧的金靴各有独立侧面。换成普通物品时沿用同一运动轨迹。
    ctx.scene.add(new THREE.AmbientLight(0xffffff, 2.1));
    const keyLight = new THREE.PointLight(0xfff8de, 4, 0, 0);
    keyLight.position.set(-200 * fit, 240 * fit, 170 * fit);
    ctx.scene.add(keyLight);
    async function exhibit(i: number) {
      const key = `item${i + 1}`;
      const spec = armorOf(str(params[key], ''));
      if (!spec) return recipePiece(ctx, gui, key, 0, 0, i === 1 ? 85 : 78, 0, undefined, 'model');
      const holder = new THREE.Group();
      gui.put(holder, 0, 0, 4);
      const texture = await ctx.resources.texture(armorTextureId(spec.slot, spec.material), { optional: true });
      if (texture) {
        const dye = spec.material === 'leather' ? str(params.dye, '#2BD572') : null;
        const shell = buildArmor(ctx, spec.slot, texture, dye, own);
        const pair = i === 1 && spec.slot === 'chest';
        shell.scale.setScalar(pair ? 3.72 : spec.slot === 'feet' ? 5.1 : 3.3);
        shell.position.y = pair ? -20 : spec.slot === 'feet' ? 21 : 0;
        holder.add(shell);
        if (pair) {
          const helmet = buildArmor(ctx, 'head', texture, dye, own);
          helmet.scale.setScalar(3.65);
          helmet.position.y = 27;
          holder.add(helmet);
        }
      }
      return { holder, pose(scale: number) {
        holder.visible = scale > 0;
        holder.scale.setScalar(scale);
      } };
    }
    const icons = await Promise.all([0, 1, 2].map(async i => {
      const piece = await exhibit(i);
      const item = str(params[`item${i + 1}`], '');
      const frame = new THREE.Group();
      gui.root.add(frame);
      frame.add(piece.holder);
      piece.holder.position.set(0, 0, 0);
      // 在材质本身的透明裁切之后叠加一束白光，换物品也会紧贴可见轮廓。
      const copies = materialCopies(THREE, piece.holder, m => {
        m.transparent = true;
        const compile = m.onBeforeCompile.bind(m);
        const key = m.customProgramCacheKey();
        m.onBeforeCompile = (shader, renderer) => {
          compile(shader, renderer);
          shader.uniforms.uSweep = sweep;
          shader.uniforms.uFit = bounds.fit;
          shader.vertexShader = `varying vec2 vStagePoint;\n` + shader.vertexShader.replace('#include <project_vertex>', `
            vStagePoint=(modelMatrix*vec4(transformed,1.)).xy;
            #include <project_vertex>`);
          shader.fragmentShader = `varying vec2 vStagePoint;uniform float uSweep,uFit;\n` + shader.fragmentShader.replace('#include <opaque_fragment>', `
            float distanceToBeam=(vStagePoint.x+.46*vStagePoint.y)/uFit-uSweep;
            outgoingLight+=vec3(.58)*exp(-distanceToBeam*distanceToBeam/76.);
            #include <opaque_fragment>`);
        };
        m.customProgramCacheKey = () => key + '-three-sample-arc-sweep';
      });
      own.push(copies);
      const letters = [...str(params[`name${i + 1}`], '')].map(text => {
        const t = ctx.text.create({ text, size: 1.03, color: '#FFFDF8', font: fontOf(params.font), align: 'center', shadow: true });
        gui.put(t.object, 0, 0, 130);
        return { t, w: text.trim() ? t.width : 4.12 };
      });
      const width = letters.reduce((sum, l) => sum + l.w, 0);
      return { piece, frame, item, letters, width, i, copies };
    }));
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame: centerFrame, visible } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = bg.mesh.visible = mask.visible = visible && panelVisible(centerFrame) && p.fade > 1e-6;
        halfSize.value.set(p.w / 2, p.h / 2);
        centre.value.set(p.x, p.y);
        fade.value = p.fade;
        heading.value = letterScale(f, 0, 1);
        sweep.value = -2.68 * (f - 174.5);
        const titleFit = titleScale * p.w / 285;
        let left = -titleWidth / 2;
        for (const [i, { t, w }] of title.entries()) {
          const grow = letterScale(f, i, title.length);
          const sy = grow * p.h / 189;
          t.object.scale.set(titleFit * grow, sy, 1);
          t.object.position.set(p.x + (left + w / 2) * titleFit, p.h * .286 - p.y + 8.2 * sy, 130);
          t.object.visible = grow > 1e-6;
          left += w;
        }
        for (const { piece, frame, item, letters, width, i, copies } of icons) {
          copies.syncOpacity();
          const q = samplePose(f, i);
          lights[i]!.value.set(q.x - 320, q.y - 180);
          const box = framing(item, i, f);
          frame.position.set(q.x - 320 + box.dx * q.size, 180 - q.y - box.dy * q.size, 4);
          frame.scale.set(box.sx, box.sy, 1);
          piece.holder.rotation.set([.14, .19, .34][i]!, [-.27, -.46, -.64][i]!, q.turn, 'ZXY');
          piece.pose(centerFrame + 1e-6 >= [29, 29, 42][i]! ? q.size : 0);
          const sx = q.size * Math.min(1.38, 33 / Math.max(1, width));
          let cursor = -width / 2;
          for (const [j, { t, w }] of letters.entries()) {
            const caption = captionPose(f, i, j, letters.length);
            const x = q.x - [6.2, .6, 11.7][i]! * q.size + caption.x + (cursor + w / 2) * sx;
            t.object.position.set(x - 320, 180 - caption.y - [1.13, .56, .45][i]! * q.size, 130);
            t.object.scale.set(sx, q.size * 1.035, 1);
            t.object.visible = caption.alpha > 1e-6;
            t.setOpacity(caption.alpha);
            cursor += w;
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
