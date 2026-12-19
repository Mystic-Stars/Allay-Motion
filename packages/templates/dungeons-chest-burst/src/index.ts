// D018 开宝箱。箱子与可选结构在俯视世界里，物品和光束在平行于相机的平面上展开。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { topDownCamera } from '../../_lib/src/dungeons/camera';
import { bool, createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { makeChest } from './chest';
import { chestEffects } from './effects';
import { CHESTS, chestAt, chestKind, chestLayout, chestTiming, FIELD, floorScale, lootAt, lootIds } from './layout';

// 缺图槽沿同一条轨迹飞出，四角的亮边和暗边分别照顾深、浅背景。
function emptySlot(ctx: SetupContext, color: string) {
  const gui = createGui(ctx, 1);
  const corners = gui.quads(16, null);
  let i = 0;
  for (const signX of [-1, 1]) {
    for (const signY of [-1, 1]) {
      for (const inset of [0, 0.025]) {
        const x = signX * (0.42 - inset);
        const y = signY * (0.42 - inset);
        const length = 0.26 - 2 * inset;
        const weight = 0.1 - 2 * inset;
        corners.rect(i, x < 0 ? x : x - length, y < 0 ? y : y - weight, length, weight);
        corners.rect(i + 1, x < 0 ? x : x - weight, y < 0 ? y : y - length, weight, length);
        corners.color(i, inset ? color : '#3D2636');
        corners.color(i + 1, inset ? color : '#3D2636');
        i += 2;
      }
    }
  }
  corners.commit();
  corners.object.renderOrder = 8;
  return { root: gui.root, dispose: corners.dispose };
}

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { params, stage, THREE } = ctx;
    const kind = chestKind(params.chest);
    const palette = CHESTS[kind];
    const layout = chestLayout(stage, params);
    const plan = chestTiming(stage.fps, params);
    const { view, origin, worldPerUnit, block, center } = layout;
    const camera = topDownCamera(ctx, view);
    ctx.setCamera(camera);
    const [entity, handles, structure] = await Promise.all([
      ctx.resources.entity('minecraft:chest', { variant: palette.variant, optional: true }),
      Promise.all(lootIds(params.items).map(id => ctx.resources.item(id, { optional: true }))),
      bool(params.showFloor, false)
        ? ctx.resources.structure(str(params.structure, ''), { optional: true, shading: true })
        : null,
    ]);
    const world = new THREE.Object3D();
    world.scale.setScalar(worldPerUnit * block.k);
    world.position.set(origin.x * worldPerUnit, origin.y * worldPerUnit, 0).applyQuaternion(camera.quaternion);
    ctx.scene.add(world);

    const floor = structure?.mesh();
    if (structure && floor) {
      const [width, height, depth] = structure.size;
      const k = floorScale(structure.size, layout.pitch);
      floor.object.scale.setScalar(k);
      floor.object.position.set(-width * k / 2, -height * k, -depth * k / 2);
      // 沿正交相机的深度移到投影阴影后面，顶面仍和箱底对齐。
      floor.object.position.add(new THREE.Vector3(0, 0, -520).applyQuaternion(camera.quaternion));
      floor.object.traverse(node => { node.renderOrder = -12; });
      world.add(floor.object);
    }
    const chest = makeChest(ctx, kind, entity);
    const effects = chestEffects(ctx, layout, kind, camera);
    world.add(chest.root, effects.billboard);

    const loot = handles.map(handle => {
      const marker = handle ? null : emptySlot(ctx, palette.core);
      const object = handle ? handle.single({ view: 'model' }) : marker!.root;
      effects.billboard.add(object);
      return { object, marker, cube: handle?.kind === 'block' };
    });

    const label = str(params.label, '').trim();
    const caption = bool(params.showLabel, false) && label
      ? ctx.text.create({ text: label, font: fontOf(params.font), size: 5.8, color: '#FFFBE9', align: 'center' })
      : null;
    if (caption) {
      caption.object.scale.setScalar(Math.min(1, 676 / Math.max(1, caption.width), 64 / Math.max(1, caption.height)));
      caption.object.traverse(node => { node.renderOrder = 10; });
      effects.billboard.add(caption.object);
    }

    const gain = num(params.volume, 0.8);
    const position = { x: 14 * center.x / stage.width, y: 8 * center.y / stage.height, z: -4 };
    if (typeof params.openSound === 'string' && gain > 0) {
      ctx.audio.cue(params.openSound, plan.lid.start, { position, rate: palette.rate, gain });
    }
    const burstGain = num(params.burstVolume, 0.52);
    if (typeof params.burstSound === 'string' && burstGain > 0) {
      ctx.audio.cue(params.burstSound, plan.burst.start, { position, rate: 1.18, gain: burstGain });
    }

    return {
      duration: plan.duration,
      cutTime: plan.cutTime,
      update(t: number) {
        const frame = chestAt(plan, t);
        world.visible = frame.visible;
        chest.root.visible = frame.size > 0;
        chest.root.scale.setScalar(FIELD.chest * Math.max(0.0001, frame.size));
        chest.root.rotation.set(0, 0.23 + frame.tremor * 0.065, frame.tremor * 0.041);
        chest.root.position.set(frame.tremor * 6, layout.mouth * (1 - frame.size) * frame.exit, 0);
        chest.open(frame.lid);
        if (floor) {
          floor.setOpacity(frame.floor);
          floor.commit();
        }
        effects.update(frame);
        loot.forEach(({ object, marker, cube }, index) => {
          const pose = lootAt(frame, layout, index, loot.length);
          object.visible = pose.size > 0;
          object.position.set(pose.x, pose.y, 485 + index);
          // 空槽为单面，转至侧边后回摆。方块保留三面明暗，平面物品可见挤出厚度。
          const yaw = marker ? 0.72 * Math.sin(pose.yaw) : pose.yaw + (cube ? 0.55 : 0);
          object.rotation.set(cube ? 0.52 : 0.11, yaw, pose.roll);
          object.scale.setScalar(Math.max(0.0001, pose.size * (cube ? 0.72 : 1)));
        });
        if (caption) {
          caption.object.position.set(0, FIELD.captionY - 13 * (1 - frame.label), 550);
          caption.setOpacity(frame.label);
        }
      },
      dispose() {
        ctx.scene.remove(world);
        effects.dispose();
        chest.dispose();
        floor?.dispose();
        for (const item of loot) item.marker?.dispose();
      },
    };
  },
};

export default template;
