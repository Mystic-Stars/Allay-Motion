// C183。每格在资源模型画完后调色，保留原有的材质组、侧壁和附魔层。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { sampleCues } from '../../_lib/src/cues';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { refDurations } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { CENTRES_X, CENTRES_Y, cellExposure, TOTEM_SIZE, COLS, GRADES, popTime, ROWS, SEG, shrinkTime } from './layout';

const TOTEM = 'minecraft:totem_of_undying';
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

// 灰阶系列仍保留绿色眼睛。裁切原版模型本身的眼部，随格子一起缩放。
// 其他物品和带附加材质组的资源模型沿用整体调色。
function eyeDetails(ctx: SetupContext, model: Object3D, opacity: number) {
  if (opacity <= 0 || !(model instanceof ctx.THREE.Mesh) ||
    !(model.material instanceof ctx.THREE.MeshBasicMaterial) || model.children.length) return [];
  const source = model.material;
  return [-7.5, 12.5].map(offset => {
    const eye = model.clone();
    const material = source.clone();
    material.transparent = true;
    material.opacity = opacity;
    eye.material = material;
    eye.renderOrder = 2;
    const clip = ctx.clip(eye, { x: 0, y: 0, width: 0, height: 0 });
    ctx.scene.add(eye);
    return { eye, clip, offset, material, strength: opacity };
  });
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage } = ctx;
    const defaults = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, defaults.inDuration),
      num(params.hold, defaults.hold), num(params.outDuration, defaults.outDuration));
    const overshoot = num(params.overshoot, 0.085);
    const tint = bool(params.tint, true);
    const unit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const id = str(params.item, TOTEM);
    const resource = await ctx.resources.item(id);
    const centreOffset = id === TOTEM ? 2.5 : 0;
    const modelSize = id === TOTEM ? TOTEM_SIZE : 80;
    const shadow = num(params.shadow, 0.19);
    const cells = Array.from({ length: ROWS * COLS }, (_, i) => {
      const x = (CENTRES_X[i % COLS]! - 320) * unit;
      const y = (180 - CENTRES_Y[Math.floor(i / COLS)]!) * unit;
      const model = resource.single({ view: 'gui' });
      model.position.y = centreOffset * unit;
      model.scale.setScalar(modelSize * unit);
      const layer = ctx.compositions.create({ width: 86 * unit, height: 86 * unit });
      layer.scene.add(model);
      layer.object.position.set(x, y, 0);
      layer.object.visible = false;
      ctx.scene.add(layer.object);
      const [hue, saturation, brightness, contrast] = GRADES[i]!;
      layer.setEffects({
        ...(tint ? { hue, saturation, brightness, contrast } : {}),
        // 缩放和线性采样已经柔化轮廓，减少额外模糊，补足边缘外 1–4 像素的柔影。
        blur: 0.42 * unit, shadow: shadow * (1 + .296 * (1 - shadow)), shadowRadius: 7.4 * unit,
        shadowX: 0, shadowY: -0.35 * unit,
      });
      const opacity = [0.09, 0.14, 0.21, 0.65, 1][i - 23] ?? 0;
      const eyes = tint && id === TOTEM ? eyeDetails(ctx, model, opacity) : [];
      return { layer, x, y, eyes };
    });
    const gain = num(params.volume, 0.3);
    const arrivals = cells.map((_, i) => popTime(win, i));
    const departures = Array.from({ length: 7 }, (_, i) => shrinkTime(win, i));
    if (typeof params.sound === 'string') {
      const times = params.sound === params.outSound ? [...arrivals, ...departures] : arrivals;
      for (const time of sampleCues(times)) ctx.audio.cue(params.sound, time, { gain });
    }
    if (typeof params.outSound === 'string' && params.outSound !== params.sound) {
      for (const time of departures) ctx.audio.cue(params.outSound, time, { gain });
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        cells.forEach(({ layer, x, y, eyes }, i) => {
          const { scale, opacity } = cellExposure(t, win, i, overshoot);
          layer.setOpacity?.(opacity);
          layer.object.visible = scale > 0;
          layer.object.scale.setScalar(scale);
          const pixel = scale * unit;
          for (const { eye, clip, offset, material, strength } of eyes) {
            eye.visible = scale > 0;
            material.opacity = strength * opacity;
            eye.scale.setScalar(modelSize * pixel);
            eye.position.set(x, y + centreOffset * pixel, 1);
            clip.setRect(x + offset * pixel, y + 12.5 * pixel, 5 * pixel, 10 * pixel);
          }
        });
      },
      dispose() {
        for (const { layer, eyes } of cells) {
          for (const { material } of eyes) material.dispose();
          layer.dispose();
        }
      },
    };
  },
};

export default template;
