import type { SetupContext, StructureHandle, StructureMesh } from '@allay/template-sdk';

// 格内模型独立摆放，三份带眼框架共享同一次结构烘焙。
export function eventModels(ctx: SetupContext) {
  const { THREE, resources } = ctx;
  const frames: StructureMesh[] = [];
  let portal: StructureHandle | null | undefined;

  async function create(id: string) {
    const model = new THREE.Group();
    if (id === 'minecraft:chest') {
      const chest = await resources.entity(id, { optional: true });
      if (chest) {
        chest.object.position.y = -7 / 16;
        model.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
        model.scale.setScalar(29.4);
        model.add(chest.object);
      }
    } else if (id === 'minecraft:end_portal_frame') {
      if (portal === undefined) {
        const available = await resources.texture('minecraft:block/end_portal_frame_eye', { optional: true });
        portal = available ? await resources.buildStructure({
          size: [1, 1, 1],
          palette: ['air', 'minecraft:end_portal_frame[eye=true,facing=north]'],
          blocks: [1],
        }, { shading: true }) : null;
      }
      if (portal) {
        const frame = portal.mesh();
        frames.push(frame);
        frame.object.position.set(-0.5, -0.48, -0.5);
        model.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
        model.scale.setScalar(29.9);
        model.add(frame.object);
      }
    } else {
      const item = await resources.item(id, { optional: true });
      if (!item) return model;
      if (id === 'minecraft:diamond_sword') {
        // 剑柄在下沿分开，左柄的剑刃处在交叉点前方。
        const back = item.single({ view: 'gui', glint: true });
        back.scale.set(-41.4, 41.4, 41.4);
        back.position.set(2.6, -2.3, -4);
        const blade = item.single({ view: 'gui', glint: true });
        blade.scale.setScalar(41.4);
        blade.position.set(-2.6, -2.3, 0);
        model.add(back, blade);
      } else if (id === 'minecraft:experience_bottle') {
        // 参考的两支绿色道具斜向右上，原版瓶身较宽，按瓶身轴线收窄。
        const bottle = item.single({ view: 'gui', glint: false });
        bottle.scale.set(29.6, 50.6, 42);
        bottle.position.set(-0.93, 1.58, 0);
        model.rotation.z = -Math.PI / 4;
        model.add(bottle);
      } else {
        const object = item.single({ view: 'gui' });
        object.scale.setScalar(47.3);
        model.add(object);
      }
    }
    return model;
  }

  return { create, dispose: () => frames.forEach((frame) => frame.dispose()) };
}
