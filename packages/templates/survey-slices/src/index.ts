// C190 建筑剖面注解（docs/templates/survey-slices.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, frontPose, pose } from './layout';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { shaderQuad, GLSL_NOISE, VERTEX } from '../../_lib/src/shader-kit';
import { loadImage, coverUv } from '../../_lib/src/channel-image';
import { displayHeading } from './heading';
import { woodland } from './woodland';
// 磨损相纸只画边框，空槽透出布景。
const paperFragment = `
${GLSL_NOISE}
varying vec2 vUv;
uniform vec3 paper;
uniform float hasModel, exposure, back;
uniform vec3 frontFrame;
uniform vec3 backFrame;
vec2 turn(vec2 a, float angle){
  float c=cos(angle),s=sin(angle);
  return vec2(c*a.x-s*a.y,s*a.x+c*a.y);
}
void main(){
  vec2 p=(vUv-.5)*vec2(163.,221.);
  // 后框边缘不能穿过前框的透明照片槽。
  if(back>.5){
    vec2 pos=backFrame.xy+turn(p,backFrame.z);
    vec2 local=abs(turn(pos-frontFrame.xy,-frontFrame.z));
    if(local.x<81.&&local.y<113.)discard;
  }
  vec2 margin=vec2(81.5,110.5)-abs(p);
  float edge=min(margin.x,margin.y);
  float tooth=rand2(ivec2(floor(p/3.)),28u);
  float dust=rand2(ivec2(p*1.4),3u);
  if(edge<.4+tooth*tooth*4.6+dust*1.2)discard;
  vec3 c=paper*(.87+.14*dust+.08*tooth)*exposure;
  vec2 q=abs(p-vec2(0.,5.));
  if(q.x<67.&&q.y<92.){
    if(hasModel<.5)discard;
    c=vec3(.04,.06,.055)*(.5+fbm(p*.09,19u));
  }
  gl_FragColor=vec4(c,1.);
  #include <colorspace_fragment>
}`;
const mask = `
varying vec2 vUv;
uniform float top, bottom;
void main(){
  // 台阶横向约 7.58 px，纵向约 4.26 px，参考片按两轴相同格数取样。
  float x=floor((vUv.x*640.+1.8)/7.58)*7.58+1.99-326.25;
  float arc=411.5-sqrt(411.5*411.5-x*x);
  float y=360.-(floor((vUv.y*360.+.5)/4.26)+.5)*4.26+.5;
  if(y>=top+arc && y<bottom-arc)discard;
  gl_FragColor=vec4(0.);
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
    const own: {
      dispose(): void;
    }[] = [];
    const top = {
        value: 360
      },
      bottom = {
        value: 540
      },
      frame = {
        value: 0
      };
    const sheet = new THREE.PlaneGeometry(stage.width, stage.height);
    const clip = new THREE.ShaderMaterial({
      uniforms: {
        top,
        bottom
      },
      vertexShader: VERTEX,
      fragmentShader: mask,
      colorWrite: false,
      depthWrite: true
    });
    const shutter = new THREE.Mesh(sheet, clip);
    shutter.position.z = 1800;
    shutter.renderOrder = -500;
    scene.add(shutter);
    const exposure = { value: 1 };
    const frontFrame = { value: new THREE.Vector3() };
    const backFrame = { value: new THREE.Vector3() };
    const bg = shaderQuad(ctx, {
      fragment: woodland,
      uniforms: {
        frame, exposure,
        wash: {
          value: new THREE.Color(str(params.wash, '#36F83C'))
        }
      },
      renderOrder: -300
    });
    bg.material.depthTest = true;
    bg.mesh.position.z = -800;
    own.push(bg, sheet, clip);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(fit);
    const photos: InstanceType<typeof THREE.Group>[] = [];
    for (const [i, key] of ['building', 'structure'].entries()) {
      const image = await loadImage(ctx, i ? params.frontPhoto : params.backPhoto);
      const useModel = !image && params.showStructures === true;
      const structure = useModel ? await ctx.resources.structure(str(params[key], ''), {
        optional: true,
        cutaway: i === 1
      }) : null;
      const pivot = new THREE.Group();
      gui.put(pivot, 0, 0, i * 165 - 100);
      const card = new THREE.PlaneGeometry(163, 221);
      const paper = new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: paperFragment,
        uniforms: { exposure, frontFrame, backFrame, back: { value: 1 - i }, paper: { value: new THREE.Color(str(params.paper, '#DDD9D4')) }, hasModel: { value: useModel ? 1 : 0 } }
      });
      const border = new THREE.Mesh(card, paper);
      border.position.z = -65;
      pivot.add(border);
      own.push(card, paper);
      if (i) pivot.scale.set(1.014, 1.036, 1);
      photos.push(pivot);
      if (image) {
        const photo = gui.quads(1, image.texture, 0);
        photo.rect(0, -67, -97, 134, 184);
        photo.uv(0, ...coverUv(image.aspect, 134 / 184));
        photo.commit();
        pivot.add(photo.object);
        own.push(photo);
      }
      if (!useModel) continue;
      const shot = new THREE.Group();
      pivot.add(shot);
      shot.rotation.set(.44, i ? .74 : -.6, 0, 'XYZ');
      if (structure) {
        const mesh = structure.mesh();
        own.push(mesh);
        const [x, y, z] = structure.size;
        if (i) for (let j = 0; j < structure.blockCount; j++) {
          const c = structure.block(j);
          if (c.y > y * .74 || c.z > z * .8 && c.y > y * .3) mesh.setBlock(j, [0, 0, 0], 0);
        }
        mesh.commit();
        mesh.object.position.set(-x / 2, -y / 2, -z / 2);
        shot.add(mesh.object);
        shot.scale.setScalar(Math.min(132 / Math.hypot(x, z), 166 / (y + .46 * Math.hypot(x, z))));
      } else {
        const item = await ctx.resources.item(str(params.item, ''), {
          optional: true
        });
        const fallback = item?.single() ?? ctx.text.create({
          text: '?',
          size: .1,
          align: 'center'
        }).object;
        shot.add(fallback);
        shot.scale.setScalar(73);
      }
    }
    function label(text: string, x: number, y: number, size: number, width: number, align: 'left' | 'right', bold = false, opacity = 1, color = '#FFFDF7') {
      const t = ctx.text.create({
        text,
        size,
        font: fontOf(bold ? params.titleFont : params.font),
        align,
        shadow: true,
        color
      });
      t.object.scale.x = Math.min(size === 1.55 ? 1.05 : 1.4, width / Math.max(1, t.width));
      t.setOpacity(opacity);
      gui.put(t.object, x - 320, y - 180, 205);
      return t;
    }
    const face = fontOf(params.titleFont);
    const useDisplay = face.family === 'embedded:default' && face.bold && face.italic && !face.underline && !face.strikethrough && !face.outline && !face.shadow;
    const titles = ['category', 'name'].map((key, i) => {
      const text = str(params[key], '');
      const heading = useDisplay ? displayHeading(ctx, text, i === 0) : null;
      if (heading) {
        own.push(heading);
        gui.root.add(heading.object);
      } else if (i === 0) {
        label(text, 35, 42, 1.8, 92, 'left', true);
      } else {
        const shade = label(text, 27, 84, 5.8, 322, 'left', true, 1, '#050904');
        shade.object.position.z = 199;
        label(text, 30, 79, 5.8, 322, 'left', true);
      }
      return heading;
    });
    const statusTag = label(str(params.statusTag, ''), 621, 318, 1.12, 40, 'right', true);
    const status = label(str(params.status, ''), 621, 334, 1.85, 86, 'right', true, 1, '#D5FDD8');
    label(str(params.coordTag, ''), 626, 24, 1.3, 73, 'right', true, .28);
    label(str(params.coords, ''), 626, 40, 1.6, 99, 'right', true, .28);
    // 半角片假名按格横移，窗口右沿逐渐展开。首尾的字符随窗口显隐。
    const script = [...str(params.code, '')].map(char => {
      const glyph = ctx.text.create({
        text: char, align: 'center', font: fontOf(params.font), size: 1.46, color: '#D4F2D5'
      });
      glyph.object.scale.x = Math.min(1.8, 9 / Math.max(1, glyph.width));
      gui.put(glyph.object, -295, 153, 205);
      return glyph;
    });
    const notes = [0, 1, 2].map(i => [label('✦', 31, 147 + i * 56, 2.3, 20, 'left'), label(str(params[`line${i + 1}`], ''), 64, 137 + i * 56, 1.55, 155, 'left'), label(str(params.suffix, ''), 64, 154 + i * 56, 1.55, 71, 'left')]);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f, frame: center,
          visible
        } = clock.sample(t);
        const p = pose(f);
        bg.mesh.visible = gui.root.visible = visible;
        top.value = p.top;
        bottom.value = p.bottom;
        frame.value = f;
        exposure.value = p.exposure;
        const front = frontPose(f);
        const drift = Math.min(1, Math.max(0, (f - 30) / 320));
        statusTag.object.position.set(300 + 4 * drift, -137 - 3.4 * drift, 205);
        status.object.position.set(300 + 4 * drift, -154 - 3.4 * drift, 205);
        for (const [i, photo] of photos.entries()) {
          photo.position.x = i ? front.x - 320 : 202 + .68 * p.slide + 4 * Math.cos(f * .018);
          photo.position.y = i ? 180 - front.y : -13 - .055 * p.slide - 3 * Math.sin(f * .026);
          photo.rotation.z = i ? -front.tilt : .27 + .026 * Math.cos(f * .04);
          (i ? frontFrame : backFrame).value.set(photo.position.x, photo.position.y, photo.rotation.z);
        }
        for (const title of titles) title?.update(center);
        for (const [j, glyph] of script.entries()) {
          const x = (j * 11.25 + f) % (script.length * 11.25);
          glyph.object.visible = x <= p.codeWidth;
          glyph.object.position.set(-292 + x - .022 * f, -152 - .008 * f, 205);
        }
        for (const [i, row] of notes.entries()) {
          const note = pose(Math.round(center), i);
          for (const [j, v] of row.entries()) {
            v.setOpacity(j ? note.note : note.star);
            if (j) v.object.position.y = 180 - (j === 1 ? 137 : 154) - i * 56 - 1.25 * drift;
            v.object.position.x = (j ? -256 : -289) + note.jitter - 3.7 * drift;
          }
        }
      },
      dispose() {
        for (const v of own) v.dispose();
      }
    };
  }
};
export default template;
