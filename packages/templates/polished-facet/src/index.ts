// C128 抛光棱面。沿用资源栈的模型、侧壁和材质，用合成的透明度差提取受光边。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { overlayWindows } from '../../_lib/src/timing';
import { dressFeather } from './feather';
import { appearAt, exitAt, poseAt, sectionAt, SEG } from './layout';
import { refDurations } from '../../_lib/src/ref-track';

type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;
const RAD = Math.PI / 180;
const DEFAULT_THICKNESS = 2;

// 正反面的透明留白会放大包围盒。只量有厚度的三角形，用侧壁顶点定位模型。
function outline(ctx: SetupContext, model: Object3D) {
  const points: { x: number; y: number; z: number }[] = [];
  model.updateMatrixWorld(true);
  model.traverse(node => {
    if (!(node instanceof ctx.THREE.Mesh)) return;
    const pos = node.geometry.getAttribute('position');
    const index = node.geometry.getIndex();
    if (!pos) return;
    const vertex = (i: number) => index ? index.getX(i) : i;
    const seen = new Set<number>();
    for (let i = 0; i + 2 < (index?.count ?? pos.count); i += 3) {
      const a = vertex(i);
      const b = vertex(i + 1);
      const c = vertex(i + 2);
      if (pos.getZ(a) === pos.getZ(b) && pos.getZ(b) === pos.getZ(c)) continue;
      for (const v of [a, b, c]) {
        if (seen.has(v)) continue;
        seen.add(v);
        points.push(node.localToWorld(new ctx.THREE.Vector3(pos.getX(v), pos.getY(v), pos.getZ(v))));
      }
    }
  });
  return points;
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params, compositions } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const overshoot = num(params.overshoot, 0.139);
    const thickness = num(params.thickness, DEFAULT_THICKNESS);
    const scale = num(params.scale, 1);
    const rim = bool(params.rimLight, true) ? num(params.rim, 0.45) : 0;
    const id = str(params.item, 'minecraft:feather');
    const original = id === 'minecraft:feather';
    const item = await ctx.resources.item(id);
    const feather = item.single({ view: 'model' });
    const align = new THREE.Group();
    align.rotation.z = Math.PI / 4;
    align.add(feather);
    const points = outline(ctx, align);
    const depth = item.kind === 'block' ? 1 : DEFAULT_THICKNESS;
    align.scale.z = item.kind === 'block' ? 1 : thickness;

    // 压紧合成范围。运动只移动最外层，避免让投影跑出局部缓冲。
    const unit = Math.min(stage.height, stage.width * 1.45) / 1080;
    const size = Math.ceil(680 * unit);
    const makeLayer = () => compositions.create({ width: size, height: size });
    const finish = makeLayer();
    const base = makeLayer();
    finish.scene.add(base.object);
    ctx.scene.add(finish.object);
    finish.object.scale.setScalar(scale);
    const tint = bool(params.tint, true);
    const tintColor = new THREE.Color(rgbOf(params.featherColor, '#A33CB1')).getHex();
    const edge = rim > 0 ? makeLayer() : null;
    const inset = edge ? makeLayer() : null;
    if (edge && inset) {
      edge.setMatte(inset, 'alphaInverted');
      edge.setEffects({ brightness: 0.55, tint: tint ? 0.86 : 0, tintColor: 0xf9bdff });
      edge.object.renderOrder = 1;
      finish.scene.add(edge.object);
    }

    function mount(object: Object3D, scene: Object3D, offset: number) {
      const turn = new THREE.Group();
      const roll = new THREE.Group();
      const fit = new THREE.Group();
      turn.add(object);
      roll.add(turn);
      fit.add(roll);
      scene.add(fit);
      return { turn, roll, fit, offset };
    }
    const rigs = [mount(align, base.scene, 0)];
    if (edge && inset) {
      rigs.push(mount(align.clone(), edge.scene, 0), mount(align.clone(), inset.scene, 4 * unit));
    }
    // 提取轮廓的两份模型仍用原材质，仅在主体上分开调羽片与羽轴。
    const paint = original && tint
      ? dressFeather(ctx, feather, tintColor, rgbOf(params.shaftColor, '#D8921D')) : null;
    const shadow = num(params.shadow, 0.3);
    const turnDelta = (num(params.turn, 58) - 58) * RAD;
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, appearAt(win), { gain: num(params.volume, 0.4) });
    if (typeof params.outSound === 'string') ctx.audio.cue(params.outSound, exitAt(win), { gain: num(params.volume, 0.4) });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const pose = poseAt(t, win, stage.height, overshoot);
        finish.object.visible = pose.visible;
        if (!pose.visible) return;
        const section = original ? sectionAt(pose.frame) : { span: 1, depth: 1, tip: 0 };
        const yaw = pose.yaw * RAD;
        const tilt = pose.tilt * RAD;
        const cos = Math.cos(tilt);
        const sin = Math.sin(tilt);
        const rotation = yaw + turnDelta * Math.sin(2 * yaw) / 2;
        const face = Math.cos(yaw);
        const side = Math.sin(yaw);
        let x0 = Infinity;
        let x1 = -Infinity;
        let y0 = Infinity;
        let y1 = -Infinity;
        for (const p of points) {
          const across = p.x * section.span * face + depth * section.depth * p.z * side;
          const x = across * cos + p.y * sin;
          const y = p.y * cos - across * sin;
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
        const k = unit * 1080 / stage.height;
        const pad = (original ? 1.5 + 2 * Math.abs(face) : 5) * unit;
        const sx = x1 > x0 ? (pose.width * k - pad) / (x1 - x0) : 420 * unit;
        const sy = y1 > y0 ? (pose.height * k - pad) / (y1 - y0) : 420 * unit;
        for (const { turn, roll, fit, offset } of rigs) {
          turn.scale.set(section.span, 1, section.depth);
          turn.rotation.y = rotation;
          roll.rotation.z = -tilt;
          fit.scale.set(sx, sy, Math.min(sx, sy));
          fit.position.set(offset - (x1 > x0 ? sx * (x0 + x1) / 2 : 0), -offset - (y1 > y0 ? sy * (y0 + y1) / 2 : 0), 0);
        }
        finish.object.position.set(pose.x * k + section.tip * unit * 3, pose.y, 0);
        const light = Math.abs(Math.cos(rotation));
        if (paint?.active) paint.facing.value = light;
        else base.setEffects({
          tint: tint ? 0.97 : 0, tintColor,
          brightness: tint ? -0.2 + light * 0.11 : 0,
          contrast: tint ? 0.46 : 0,
        });
        edge?.setOpacity(rim * (paint?.active ? 0.36 + 0.3 * light : 0.52 + 0.48 * light));
        finish.setEffects({
          blur: (paint?.active ? 2.6 : 1.8) * unit, glow: rim * (0.2 + 0.2 * light), glowRadius: (paint?.active ? 21 : 29) * unit,
          shadow, shadowX: 11 * unit, shadowY: -12 * unit, shadowRadius: 18 * unit,
        });
      },
      dispose() {
        paint?.dispose();
        finish.dispose();
        edge?.dispose();
        inset?.dispose();
        base.dispose();
      },
    };
  },
};

export default template;
