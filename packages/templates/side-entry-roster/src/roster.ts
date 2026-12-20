import type { SetupContext } from '@allay/template-sdk';
import { bool, fontOf, num, rgbOf } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import { CUES, portraitTone, SEG } from './layout';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;

export const FACE_SIZE = 55.5;
export const FACE_Y = 199.25;

function shade(hex: string, factor: number) {
  const channels = [1, 3, 5].map(i => {
    const v = Number.parseInt(hex.slice(i, i + 2), 16);
    return Math.min(255, Math.round(v * factor)).toString(16).padStart(2, '0');
  });
  return '#' + channels.join('');
}

export function roster(ctx: SetupContext) {
  const s = showcase(ctx, SEG);
  const { params, stage, THREE } = ctx;
  CUES.forEach((f, i) => s.cue(f, i ? `sound${i + 1}` : 'sound'));

  // 让头像朝向两盏光的中间，正交镜头与名册一起转，正脸仍和屏幕平行。
  const angle = Math.PI / 4;
  const distance = Math.max(stage.width, stage.height) * 4;
  const camera = new THREE.OrthographicCamera(
    -stage.width / 2, stage.width / 2, stage.height / 2, -stage.height / 2, 1, distance * 3,
  );
  camera.position.set(0, distance * Math.sin(angle), distance * Math.cos(angle));
  camera.rotation.x = -angle;
  s.root.rotation.x = -angle;
  ctx.setCamera(camera);

  const top = { value: 360 };
  const curve = { value: 0 };
  const skew = { value: 0 };
  // 写深度的幕边同步裁切标题、实体和底板。入场是一道偏左的弧，退场是水平直边。
  s.backdrop(`
    varying vec2 screen;
    uniform float top, curve, skew;
    void main() {
      float u = screen.x * 2.0 - 1.0;
      if (screen.y * 360.0 >= top + u * u * (curve + u * skew)) discard;
      gl_FragColor = vec4(0.0);
    }`, { top, curve, skew }, true);
  if (bool(params.background, true)) {
    const color = new THREE.Color(rgbOf(params.backgroundColor, '#C4C4C4'));
    s.backdrop('uniform vec3 paper; void main() { gl_FragColor = vec4(paper, 1.0); }', {
      paper: { value: color },
    }).renderOrder = -100;
  }

  function frame(parent: Node, step: number, color: string) {
    const q = s.keep(s.quads(72, null));
    parent.add(q.object);
    let index = 0;
    function rect(x: number, y: number, w: number, h: number, fill: string) {
      q.rect(index, x, y, w, h);
      q.color(index++, fill);
    }

    // 队名牌三阶切角，顶边与左侧共用亮部，右下两边为深色压边。
    function plate(x: number, y: number, w: number, h: number, fill: string) {
      rect(x + 3.5, y, w - 7, h, fill);
      rect(x + 1.75, y + 1.75, w - 3.5, h - 3.5, fill);
      rect(x, y + 3.5, w, h - 7, fill);
    }
    plate(-146.55, 78.65, 292.85, 53.25, '#060606');
    plate(-144.8, 80.4, 289.35, 49.75, shade(color, 0.51));
    plate(-144.8, 80.4, 285.8, 46.2, shade(color, 1.82));
    rect(-141.25, 83.95, 282.25, 42.65, color);
    const width = 438.3 + (step - 340 / 3) * 4;
    rect(2.9 - width / 2, 259.6, width, 4.85, '#555555');
    rect(0.55 - width / 2, 257.5, width, 4.8, color);

    for (let j = 0; j < 4; j++) {
      const x = (j - 1.5) * step - 2.05;
      const white = '#FFFFFF';
      const dark = '#525252';
      // 外框在两个对角各错开一格，右上和左下保留面板色。
      rect(x - 46.4, 156.55, 92.8, 85.9, '#C4C4C4');
      rect(x - 42.7, 152.85, 81.5, 3.7, white);
      rect(x - 46.4, 156.55, 3.7, 82.6, white);
      rect(x - 42.7, 156.55, 3.7, 3.7, white);
      rect(x + 42.7, 160.1, 3.7, 82.2, dark);
      rect(x - 38.8, 242.25, 81.5, 3.7, dark);
      rect(x + 39, 238.6, 3.7, 3.7, dark);
      // 凹槽的明暗反过来；头像下的短投影随新头像缩放。
      rect(x - 35.4, 163.45, 70.8, 71.7, '#898989');
      rect(x - 35.4, 163.45, 67.1, 3.7, '#343434');
      rect(x - 35.4, 167.15, 3.7, 64.3, '#343434');
      rect(x - 31.7, 231.78, 67.1, 3.9, white);
      rect(x + 31.95, 167.45, 3.45, 64.33, white);
    }
    q.commit();
  }

  function label(parent: Node, text: string, y: number, size: number, width: number, color: string, x = 0) {
    if (!text.trim()) return;
    const font = fontOf(params.font);
    const holder = s.group(x, y, 110, parent);
    holder.scale.x = 0.945;
    holder.scale.y = 0.977;
    function line(fill: string, dx: number, dy: number, z: number) {
      const label = ctx.text.create({
        text, font: { ...font, shadow: false }, size, align: 'center', color: fill,
      });
      label.object.scale.setScalar(Math.min(1, width / Math.max(1, label.width)));
      label.object.position.set(dx, -dy, z);
      holder.add(label.object);
    }
    if (font.shadow) line(shade(color, 0.39), size * 1.1, size * 1.12, 0);
    line('#FFFFFF', 0, 0, 1);
  }

  // 在独立材质上做显示色域的调色，相同的宽臂默认皮肤也能辨认新人交接。
  function toneHead(root: Node, tone: number | null) {
    const strength = num(params.portraitTone, 1);
    if (strength <= 0) return;
    const target = new THREE.Vector3();
    if (tone !== null) target.set(tone >> 16, (tone >> 8) & 255, tone & 255).multiplyScalar(1 / 255);
    root.traverse(part => {
      if (!(part instanceof THREE.Mesh) || !(part.material instanceof THREE.ShaderMaterial)) return;
      const source = part.material;
      const material = s.keep(source.clone());
      material.uniforms = { ...source.uniforms, portrait: { value: target },
        amount: { value: strength }, neutral: { value: tone === null } };
      material.fragmentShader = 'uniform vec3 portrait; uniform float amount; uniform bool neutral;\n' +
        source.fragmentShader.replace('#include <colorspace_fragment>', `
          vec3 src = sRGBTransferOETF(gl_FragColor).rgb;
          float gray = dot(src,vec3(0.299,0.587,0.114));
          vec3 natural = src*vec3(0.72,0.77,0.76)+vec3(0.142,0.13,0.136);
          vec3 dyed = portrait+(gray-0.39)*0.78+(src-vec3(gray))*0.16;
          vec3 result = mix(src,clamp(neutral ? natural : dyed,0.,1.),amount);
          gl_FragColor = sRGBTransferEOTF(vec4(result,gl_FragColor.a));
          #include <colorspace_fragment>
        `);
      part.material = material;
    });
  }

  async function head(parent: Node, key: string, x: number, depth: number, team: number, seat: number) {
    const skin = params[key];
    const model = skin && typeof skin === 'object' && !Array.isArray(skin) ? skin : null;
    const chosen = model?.model === 'slim' ? 'slim' : 'wide';
    const skull = await ctx.resources.entity('minecraft:player_head', {
      optional: true,
      skin: model?.source === 'user' && typeof model.id === 'string'
        ? { source: 'user', id: model.id, model: chosen }
        : chosen === 'slim' ? { source: 'default', model: 'slim' } : null,
    });
    const group = s.group(x - 2.05, FACE_Y, depth, parent);
    if (skull) {
      if (model?.source !== 'user' && chosen === 'wide') {
        toneHead(skull.object, portraitTone(team, seat, key === 'skin'));
      }
      const shadow = s.keep(s.quads(1, null, 1));
      shadow.rect(0, 2.2 - FACE_SIZE / 2, 2.2 - FACE_SIZE / 2, FACE_SIZE, FACE_SIZE);
      shadow.color(0, '#444444');
      shadow.commit();
      group.add(shadow.object);
      // 头颅底面为原点，边长半格。外层和基础层由资源栈处理。
      skull.object.scale.setScalar(FACE_SIZE * 2);
      skull.object.position.y = -FACE_SIZE / 2;
      group.add(skull.object);
    }
    return group;
  }

  return { ...s, frame, label, head, top, curve, skew };
}
