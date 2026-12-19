// D013 掉落光柱。物品和可选的地面结构走公开资源栈，程序光效和文字在相机平面上与落点对齐。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { topDownCamera } from '../../_lib/src/dungeons/camera';
import { rarityColors, readRarity } from '../../_lib/src/dungeons/rarity';
import { bool, createGui, num, str } from '../../_lib/src/gui-kit';
import { lootEffects } from './effects';
import { lootLabel } from './label';
import { floorScale, lootAt, lootLayout, lootTiming } from './layout';

// 资源缺失时只标出槽位的四角，保留抛出、落地和旋转的运动。
function emptySlot(ctx: SetupContext, color: string) {
  const gui = createGui(ctx, 1);
  const corners = gui.quads(8, null);
  for (let i = 0; i < 4; i++) {
    const x = i % 2 === 0 ? -0.4 : 0.4;
    const y = i < 2 ? -0.4 : 0.4;
    corners.rect(i * 2, x < 0 ? x : x - 0.22, y < 0 ? y : y - 0.05, 0.22, 0.05);
    corners.rect(i * 2 + 1, x < 0 ? x : x - 0.05, y < 0 ? y : y - 0.22, 0.05, 0.22);
    corners.color(i * 2, color);
    corners.color(i * 2 + 1, color);
  }
  corners.commit();
  return { root: gui.root, dispose: corners.dispose };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, params, stage } = ctx;
    const plan = lootTiming(stage.fps, params);
    const { view, origin, block, worldPerUnit, pitch, second } = lootLayout(stage, params);
    const camera = topDownCamera(ctx, view);
    ctx.setCamera(camera);
    const rarity = readRarity(params.rarity);
    const gilded = bool(params.gilded, false);
    const [handle, structure] = await Promise.all([
      ctx.resources.item(str(params.item, 'minecraft:diamond_sword'), { optional: true }),
      bool(params.showFloor, false)
        ? ctx.resources.structure(str(params.structure, ''), { shading: true, optional: true })
        : null,
    ]);
    const root = new THREE.Object3D();
    root.position.set(origin.x * worldPerUnit, origin.y * worldPerUnit, 0).applyQuaternion(camera.quaternion);
    root.scale.setScalar(block.k * worldPerUnit);
    ctx.scene.add(root);

    const floor = structure?.mesh();
    if (floor && structure) {
      const [w, h, d] = structure.size;
      const k = floorScale(structure.size, pitch);
      floor.object.scale.setScalar(k);
      floor.object.position.set(-w * k / 2, -h * k, -d * k / 2);
      // 沿相机深度错开结构和光，不改变正交投影下的屏幕位置。
      floor.object.position.add(new THREE.Vector3(0, 0, -600).applyQuaternion(camera.quaternion));
      floor.object.traverse((node) => { node.renderOrder = -12; });
      root.add(floor.object);
    }

    const fx = lootEffects(ctx, rarity, gilded, second);
    // 倾斜地面也有纵深，整张光圈放在物品之后、结构之前。
    fx.pool.position.set(0, 0, -340).applyQuaternion(camera.quaternion);
    fx.billboard.quaternion.copy(camera.quaternion);
    root.add(fx.pool, fx.billboard);
    const label = bool(params.showLabel, true) ? lootLabel(ctx, rarity, gilded) : null;
    if (label) fx.billboard.add(label.root);

    // 移动轴沿镜头在地面的投影。物品先转到可读的俯视倾角，再在局部坐标里自转。
    const flight = new THREE.Object3D();
    flight.rotation.y = view.yaw * Math.PI / 180;
    root.add(flight);
    const pivot = new THREE.Object3D();
    pivot.rotation.x = -pitch;
    flight.add(pivot);
    const marker = handle ? null : emptySlot(ctx, rarityColors(rarity, gilded).glow);
    const item = handle ? handle.single({ view: 'model' }) : marker!.root;
    const cube = handle?.kind === 'block';
    const itemSize = cube ? 86 : 114;
    pivot.add(item);

    const gain = num(params.volume, 0.72);
    if (typeof params.dropSound === 'string' && gain > 0) {
      const position = { x: 14 * origin.x / stage.width, y: 8 * origin.y / stage.height, z: -4 };
      const rate = { common: 0.86, rare: 1.04, unique: 1.24 }[rarity];
      ctx.audio.cue(params.dropSound, plan.rise.start, { position, gain, rate });
      if (rarity === 'unique' || gilded) {
        const answer = plan.rise.start + (plan.rise.end - plan.rise.start) * 0.33;
        ctx.audio.cue(params.dropSound, answer, { position, gain: gain * 0.42, rate: rate * (gilded ? 1.5 : 1.25) });
      }
    }

    return {
      duration: plan.duration,
      cutTime: null,
      update(t: number) {
        const frame = lootAt(plan, t);
        root.visible = frame.visible;
        pivot.position.set(frame.x, frame.height / Math.cos(pitch), -frame.groundY / Math.sin(pitch));
        // 空框是单面几何，只摆动到侧面，避免转到背面时消失。
        const yaw = marker ? Math.sin(frame.yaw) * 0.85 : frame.yaw + (cube ? Math.PI / 4 : 0);
        item.rotation.set(cube ? 0.44 : 0.14, yaw, frame.roll);
        item.scale.setScalar(Math.max(0.0001, itemSize * frame.scale));
        if (floor) {
          floor.setOpacity(frame.alpha);
          floor.commit();
        }
        fx.update(frame);
        label?.update(frame.label);
      },
      dispose() {
        ctx.scene.remove(root);
        marker?.dispose();
        floor?.dispose();
        label?.dispose();
        fx.dispose();
      },
    };
  },
};

export default template;
