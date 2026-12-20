// C325 环围珍物。沿用八条实测轨迹，物品、附魔和缺图提示都由引擎提供。
import type { Composition, SetupContext, TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { itemAppearAt, multiPoseAt } from '../../_lib/src/multi-item';
import { refDurations, refFrameAt } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { FRUIT_BASE, FRUIT_COLORS, iconFit, ringHeight, SEG, TRACKS, UNIT_RATIO } from './layout';

const POTION = 'minecraft:splash_potion';
const FRUIT = 'minecraft:chorus_fruit';
const DEG = Math.PI / 180;
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

/** 只认 single() 生成的独立贴图层。组合材质、附魔着色器和其他模型不改。 */
function displayLayer(ctx: SetupContext, node: Object3D | undefined) {
  if (!(node instanceof ctx.THREE.Mesh) || !node.visible) return null;
  const m = node.material;
  return m instanceof ctx.THREE.MeshBasicMaterial && m.map && m.visible ? m : null;
}

function colorItem(ctx: SetupContext, model: Object3D, id: string, i: number) {
  if (i === 0 && id === POTION && model instanceof ctx.THREE.Group && model.children.length === 2) {
    // 喷溅药水标准模型按药液、玻璃的顺序叠放。只改本次实例的药液乘色。
    const liquid = displayLayer(ctx, model.children[0]);
    const glass = displayLayer(ctx, model.children[1]);
    // 第二层自带乘色时可能是换序的资源包，不把第一层当成药液。
    if (liquid && glass && liquid.map !== glass.map && glass.color.getHex() === 0xffffff) {
      liquid.color.set(rgbOf(ctx.params.potionColor, '#E900F5'));
    }
  }
  if (i > 0 && id === FRUIT && bool(ctx.params.colorFruit, true)) {
    const fruit = model instanceof ctx.THREE.Group && model.children.length === 1 ? model.children[0] : model;
    const material = displayLayer(ctx, fruit);
    if (material) {
      const base = new ctx.THREE.Color(FRUIT_BASE);
      const target = new ctx.THREE.Color(FRUIT_COLORS[i - 1]!);
      material.color.setRGB(target.r / base.r, target.g / base.g, target.b / base.b);
    }
  }
}

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const scale = num(params.scale, 1);
    const height = ringHeight(stage.width, stage.height, scale);
    const yaw = num(params.yaw, 0) * DEG;
    const thickness = num(params.thickness, 2);
    const shadow = num(params.shadow, 0.18);
    const items: { i: number; layer: Composition; model: Object3D; spriteTilt: number; calibrated: boolean }[] = [];

    for (let i = 0; i < TRACKS.length; i++) {
      const id = str(params[`item${i + 1}`], i === 0 ? POTION : FRUIT).trim();
      if (!id) continue;
      const handle = await ctx.resources.item(id);
      const flat = handle.kind === 'item';
      const model = handle.single({ view: flat ? 'model' : 'gui' });
      if (flat) colorItem(ctx, model, id, i);

      const edge = height * UNIT_RATIO * scale * (i === 0 ? 1.3 : 1);
      model.scale.set(edge, edge, flat ? edge * thickness : edge);
      // 先绕物品本身的 Y 轴转，再按轨迹在画面内倾斜。投影在合成里始终朝右下。
      model.rotation.set(0, yaw, 0, 'ZXY');
      const side = edge * (i === 0 ? 1.65 : 1.3);
      const layer = ctx.compositions.create({ width: side, height: side });
      layer.scene.add(model);
      layer.setEffects({ shadow, shadowX: edge * 0.028, shadowY: -edge * 0.028, shadowRadius: edge * 0.04 });
      layer.object.visible = false;
      layer.object.renderOrder = i === 0 ? TRACKS.length : i;
      ctx.scene.add(layer.object);

      // 旧轨迹的 22° 是给直立瓶的补偿，喷溅药水贴图本身已有斜瓶颈。
      const calibrated = flat && (i === 0 ? id === POTION : id === FRUIT);
      items.push({ i, layer, model, calibrated, spriteTilt: i === 0 && id === POTION ? 22 : 0 });
      if (typeof params.sound === 'string') {
        ctx.audio.cue(params.sound, itemAppearAt(TRACKS, i, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        for (const { i, layer, model, spriteTilt, calibrated } of items) {
          const p = multiPoseAt(TRACKS, i, t, win, SEG, height);
          layer.object.visible = p.scale > 0;
          const fit = calibrated ? iconFit(f, i) : { x: 0, y: 0, size: 1 };
          const unit = height / 360;
          // 瓶子从画外升起，位移不随缩放消失。果实校正的是图标内的枢轴，弹入时跟随图标缩放。
          layer.object.position.set(p.x + (i ? 0 : fit.x * unit), p.y - (i ? 0 : fit.y * unit), 0);
          layer.object.scale.setScalar(p.scale * fit.size);
          if (i && calibrated) model.position.set(fit.x * unit * scale / fit.size, -fit.y * unit * scale / fit.size, 0);
          model.rotation.z = (spriteTilt - p.tilt) * DEG;
        }
      },
      dispose() {
        for (const { layer } of items) layer.dispose();
      },
    };
  },
};

export default template;
