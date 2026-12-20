// C107 三拍拾取。自制方孔币用资源栈的圆形海洋之心代替。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { cueFrames, SEG, tokenPose, TOKENS, windows } from './layout';
import { coinFinish } from './finish';

type Model = InstanceType<SetupContext['THREE']['Object3D']>;
const ROUND_ITEM = 'minecraft:heart_of_the_sea';

// 只量有厚度的侧壁。正反面的矩形含透明留白，资源包更换分辨率后也按可见直径居中。
function fitRoundModel(ctx: SetupContext, model: Model, diameter: number) {
  const { THREE } = ctx;
  const p = new THREE.Vector3();
  let left = Infinity;
  let right = -Infinity;
  let bottom = Infinity;
  let top = -Infinity;
  model.updateMatrixWorld(true);
  model.traverse((mesh) => {
    if (!(mesh instanceof THREE.Mesh)) return;
    const position = mesh.geometry.getAttribute('position');
    if (!position) return;
    const index = mesh.geometry.getIndex();
    const vertex = (i: number) => index ? index.getX(i) : i;
    for (let i = 0; i + 2 < (index?.count ?? position.count); i += 3) {
      const a = vertex(i);
      const b = vertex(i + 1);
      const c = vertex(i + 2);
      if (position.getZ(a) === position.getZ(b) && position.getZ(a) === position.getZ(c)) continue;
      for (const v of [a, b, c]) {
        mesh.localToWorld(p.set(position.getX(v), position.getY(v), position.getZ(v)));
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        bottom = Math.min(bottom, p.y);
        top = Math.max(top, p.y);
      }
    }
  });
  const centered = new THREE.Group();
  centered.add(model);
  if (right > left && top > bottom) {
    const sx = diameter / (right - left);
    const sy = diameter / (top - bottom);
    centered.scale.set(sx, sy, Math.min(sx, sy));
    centered.position.set(-sx * (right + left) / 2, -sy * (top + bottom) / 2, 0);
  } else {
    centered.scale.setScalar(diameter);
  }
  return centered;
}

function tokenLayer(ctx: SetupContext, size: number, color: string, model: Model, round: boolean) {
  const side = Math.ceil(144 * size);
  const layer = ctx.compositions.create({ width: side, height: side });
  const finish = round ? coinFinish(ctx, model, 100 * size, color) : null;
  if (round) {
    layer.scene.add(fitRoundModel(ctx, model, 100 * size));
    ctx.clip(model, { x: 0, y: 0, width: 14.25 * size, height: 14.25 * size, invert: true });
  } else {
    const group = new ctx.THREE.Group();
    group.scale.setScalar(112 * size);
    group.add(model);
    layer.scene.add(group);
  }
  layer.setEffects({
    blur: (round ? 0.36 : 1.05) * size, shadow: num(ctx.params.shadow, 0.75), shadowRadius: 5.5 * size,
    shadowX: size, shadowY: -1.8 * size,
  });
  ctx.scene.add(layer.object);
  return { layer, finish };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = windows(stage.fps, params);
    const stagger = num(params.stagger, 5 / 60);
    const spacing = num(params.rowGap, 42);
    const scale = num(params.scale, 1);
    const unit = Math.min(stage.height / 360, stage.width / (66 + 144 * spacing / 42 + 130 * scale));
    const slots: (ReturnType<typeof tokenLayer> & { index: number })[] = [];
    for (const [index, token] of TOKENS.entries()) {
      const id = str(params[`item${index + 1}`], ROUND_ITEM);
      if (!id.trim()) continue;
      const round = id === ROUND_ITEM;
      const item = await ctx.resources.item(id);
      const model = item.single(round ? { view: 'model', glint: false } : { view: 'model' });
      if (item.kind === 'item') {
        model.scale.z = num(params.thickness, 2);
        model.rotation.x = round ? -0.035 : -0.23;
      }
      const color = rgbOf(params[`color${index + 1}`], token.color);
      slots.push({ index, ...tokenLayer(ctx, unit * scale, color, model, round) });
    }
    if (typeof params.sound === 'string' && slots.length) {
      for (const frame of cueFrames(stagger)) {
        ctx.audio.cue(params.sound, timeAtRef(frame, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = refFrameAt(t, win, SEG);
        for (const { index, layer } of slots) {
          const pose = tokenPose(index, frame, stagger, spacing);
          layer.object.visible = t > win.in.start && t < win.out.end && pose.diameter > 0;
          if (!layer.object.visible) continue;
          layer.object.position.set((pose.x - 320) * unit, (180 - pose.y) * unit, pose.z);
          layer.object.scale.setScalar(pose.diameter / 100);
          layer.object.rotation.z = -pose.angle * Math.PI / 180;
        }
      },
      dispose() {
        for (const { layer, finish } of slots) {
          finish?.dispose();
          layer.dispose();
        }
      },
    };
  },
};
export default template;
