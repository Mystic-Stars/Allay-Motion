// C106 四角样品。模型和独立的紫光合成共用同一姿态，光带只落在可见像素上。
import type { ItemHandle, SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { bool, num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { armorPose, delayAt, glintAt, SEG, windows } from './layout';

const ITEMS = ['netherite_helmet', 'netherite_chestplate', 'netherite_leggings', 'netherite_boots'];

function display(ctx: SetupContext, handle: ItemHandle, size: number) {
  const { THREE, params } = ctx;
  const side = Math.ceil(128 * size);
  const bounds = { width: side, height: side };
  const layer = ctx.compositions.create(bounds);
  const depth = handle.kind === 'item' ? num(params.thickness, 2) : 1;
  const edge = 93.75 * size;
  const model = () => {
    const object = handle.single({ view: 'model', glint: false });
    object.scale.set(edge, edge, edge * depth);
    if (handle.kind === 'item') object.rotation.y = (depth - 2) * Math.PI / 144;
    return object;
  };
  layer.scene.add(model());
  layer.setEffects({
    blur: 0.95 * size, shadow: num(params.shadow, 0.75),
    shadowRadius: 12.4 * size, shadowX: size, shadowY: -size,
  });
  ctx.scene.add(layer.object);

  // 线性相加的光带用顶点色插值，遮罩沿用同一个物品句柄，保留胸甲领口、靴子之间的空隙。
  const strength = num(params.glint, 1);
  const matte = ctx.compositions.create(bounds);
  matte.scene.add(model());
  const shine = ctx.compositions.create(bounds);
  shine.setMatte(matte);
  shine.setBlend('add');
  shine.object.position.z = edge;
  shine.object.visible = strength > 0;
  layer.scene.add(shine.object);

  const geometry = new THREE.PlaneGeometry(edge, edge, 16, 16);
  const colors = new THREE.BufferAttribute(new Float32Array(17 * 17 * 3), 3);
  geometry.setAttribute('color', colors);
  shine.scene.add(new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ vertexColors: true })));

  return {
    update(pose: ReturnType<typeof armorPose>, unit: number) {
      layer.object.visible = pose.scale > 0;
      if (!layer.object.visible) return;
      layer.object.position.set((pose.x - 320) * unit, (180 - pose.y) * unit, 0);
      layer.object.scale.setScalar(pose.scale);
      if (!shine.object.visible) return;
      for (let i = 0; i < colors.count; i++) {
        const level = glintAt(pose.local, i % 17 - 8, Math.floor(i / 17) - 8);
        const blue = level * level * strength;
        const green = 0.12 + 0.07 * level;
        colors.setXYZ(i, 0.24 * blue, green * green * blue, blue);
      }
      colors.needsUpdate = true;
    },
    dispose() {
      layer.dispose();
      shine.dispose();
      matte.dispose();
    },
  };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { stage, params } = ctx;
    const win = windows(stage.fps, params);
    const pitch = num(params.pitch, 52);
    const scale = num(params.scale, 1);
    const diagonal = bool(params.diagonalFirst, false);
    const extent = 34 + 100 * pitch / 52 + 110 * scale;
    const unit = Math.min(stage.height / 360, stage.width / extent, stage.height / extent);
    const slots: { index: number; item: ReturnType<typeof display> }[] = [];
    const cues = new Set<number>();
    for (const [index, name] of ITEMS.entries()) {
      const id = str(params[`item${index + 1}`], `minecraft:${name}`);
      if (!id.trim()) continue;
      slots.push({ index, item: display(ctx, await ctx.resources.item(id), unit * scale) });
      const delay = delayAt(index, diagonal);
      cues.add(4 + delay);
      cues.add(98 + delay);
    }
    if (typeof params.sound === 'string') {
      for (const frame of cues) {
        ctx.audio.cue(params.sound, timeAtRef(frame, win, SEG), { gain: num(params.volume, 0.4) });
      }
    }

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        const frame = refFrameAt(t, win, SEG);
        for (const { index, item } of slots) item.update(armorPose(index, frame, pitch, diagonal), unit);
      },
      dispose() {
        for (const { item } of slots) item.dispose();
      },
    };
  },
};
export default template;
