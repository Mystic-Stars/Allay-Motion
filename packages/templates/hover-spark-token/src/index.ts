// C181 悬点拾光。物品在局部合成中立体摆放，渐变灯片以模型本身的透明度为遮罩。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { appearAt, exitAt, poseAt, SEG, TILT } from './layout';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
const RAD = Math.PI / 180;

function placeBow(ctx: SetupContext, model: Object3D, unit: number, flat: boolean) {
  const { THREE, params } = ctx;
  const align = new THREE.Group();
  align.rotation.z = Math.PI / 4;
  // 先按实际侧壁厚度投影再取界限，否则薄弦会被缩进外框，较厚的物品还可能切到合成边缘。
  align.scale.z = flat ? num(params.thickness, .25) : 1;
  align.add(model);
  const turn = new THREE.Group();
  turn.rotation.set(0, (flat ? -59 : -55) * RAD, -TILT * RAD, 'ZYX');
  turn.add(align);
  turn.updateMatrixWorld(true);

  // 用侧壁量真正的弓梢。正反面的大矩形中有透明留白，不能用作定位点。
  const p = new THREE.Vector3();
  let left = Infinity;
  let right = -Infinity;
  let top = -Infinity;
  let bottom = Infinity;
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const position = node.geometry.getAttribute('position');
    if (!position) return;
    const index = node.geometry.getIndex();
    const at = (i: number) => index ? index.getX(i) : i;
    for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) {
      const a = at(i);
      const b = at(i + 1);
      const c = at(i + 2);
      if (position.getZ(a) === position.getZ(b) && position.getZ(a) === position.getZ(c)) continue;
      for (const v of [a, b, c]) {
        node.localToWorld(p.set(position.getX(v), position.getY(v), position.getZ(v)));
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        bottom = Math.min(bottom, p.y);
        top = Math.max(top, p.y);
      }
    }
  });
  const fit = new THREE.Group();
  fit.add(turn);
  if (right > left && top > bottom) {
    const sx = 196.5 * unit / (right - left);
    const sy = 234.5 * unit / (top - bottom);
    fit.scale.set(sx, sy, Math.min(sx, sy));
    fit.position.set(-2.5 * unit - sx * (left + right) / 2, 1.5 * unit - sy * (top + bottom) / 2, 0);
  } else {
    fit.scale.setScalar(213 * unit);
  }
  return fit;
}

// 灯片的颜色和透明度由顶点插值。纵向由弓上端向下端排列。
function strip(ctx: SetupContext, unit: number, length: number, colour: string, weights: readonly number[]) {
  const { THREE } = ctx;
  const geometry = new THREE.PlaneGeometry(300 * unit, length * unit, 1, weights.length - 1);
  const rgb = new THREE.Color(colour);
  const colours = new Float32Array(weights.length * 8);
  weights.forEach((alpha, i) => {
    for (const j of [0, 1]) colours.set([rgb.r, rgb.g, rgb.b, alpha], i * 8 + j * 4);
  });
  geometry.setAttribute('color', new THREE.BufferAttribute(colours, 4));
  const light = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    vertexColors: true, transparent: true, depthTest: false, depthWrite: false,
  }));
  light.rotation.z = -TILT * RAD;
  return light;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params, THREE } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const overshoot = num(params.overshoot, 0.04);
    const bob = bool(params.float, true) ? 1 : 0;
    const scale = num(params.scale, 1);
    const unit = Math.min(stage.height / 360, stage.width / 236);
    const resource = await ctx.resources.item(str(params.item, 'minecraft:bow'));
    const model = placeBow(ctx, resource.single({ view: 'model' }), unit, resource.kind === 'item');
    const root = new THREE.Group();
    ctx.scene.add(root);
    const compose = () => ctx.compositions.create({ width: 246 * unit, height: 282 * unit });
    const base = compose();
    base.scene.add(model);
    root.add(base.object);
    const tint = bool(params.tint, true);
    const shine = bool(params.sheen, true);
    base.setEffects({
      brightness: tint ? .388 : 0, contrast: tint ? .62 : 0, saturation: tint ? -.08 : 0,
      blur: .54 * unit, shadow: num(params.shadow, .26),
      shadowX: 4.25 * unit, shadowY: -2.4 * unit, shadowRadius: 5.75 * unit,
    });

    const mask = shine || tint ? compose() : null;
    const light = mask ? compose() : null;
    const sweep = shine ? strip(ctx, unit, 78, '#FFFFFF', [0, .04, .30, .61, .78, .61, .30, .04, 0]) : null;
    if (mask && light) {
      mask.scene.add(model.clone());
      light.setMatte(mask, 'alpha');
      light.object.renderOrder = 1;
      root.add(light.object);
      if (tint) {
        const colour = rgbOf(params.accentColor, '#9B1CDE');
        light.scene.add(strip(ctx, unit, 312, colour,
          [.49, .56, .04, .15, .48, .31, .17, .55, .11, .54, .45, .23, .37]));
      }
      if (sweep) {
        sweep.renderOrder = 1;
        light.scene.add(sweep);
      }
    }
    const gain = num(params.volume, 0.4);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain });
    if (typeof params.outSound === 'string') ctx.audio.cue(params.outSound, exitAt(win), { gain });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pose = poseAt(t, win, 360, overshoot, bob);
        root.visible = pose.scale > 0;
        root.position.set(pose.x * unit, pose.y * unit, 0);
        root.scale.setScalar(pose.scale * scale);
        if (sweep) {
          const distance = (pose.sheen ?? 0) * unit;
          sweep.visible = pose.sheen !== undefined;
          // 收束时窄光带只擦过梢部，避免弓臂两侧同时大面积泛白。
          sweep.scale.y = 1 - .27 * Math.min(1, Math.abs(pose.sheen ?? 0) / 150);
          sweep.position.set(distance * Math.sin(TILT * RAD), distance * Math.cos(TILT * RAD), 0);
        }
        if (light) light.object.visible = tint || pose.sheen !== undefined;
      },
      dispose() {
        light?.dispose();
        mask?.dispose();
        base.dispose();
      },
    };
  },
};

export default template;
