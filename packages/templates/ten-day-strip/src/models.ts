import type { SetupContext, StructureHandle, StructureMesh } from '@allay/template-sdk';

// 五格框架共用烘焙结果，每格有自己的变换。先确认原版层有眼部贴图，空资源栈时保留空格。
export function slotModels(ctx: SetupContext) {
  const { resources, THREE } = ctx;
  let portal: StructureHandle | null | undefined;
  const frames: StructureMesh[] = [];

  async function create(id: string) {
    const holder = new THREE.Group();
    if (id === 'minecraft:end_portal_frame') {
      if (portal === undefined) {
        const available = await resources.texture('minecraft:block/end_portal_frame_eye', { optional: true });
        portal = available ? await resources.buildStructure({
          size: [1, 1, 1], palette: ['air', `${id}[eye=true,facing=north]`], blocks: [1],
        }) : null;
      }
      if (portal) {
        const frame = portal.mesh();
        frames.push(frame);
        frame.object.position.set(-0.5, -0.42, -0.5);
        holder.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
        holder.scale.setScalar(29.6);
        holder.add(frame.object);
      }
    } else if (id === 'minecraft:chest') {
      const chest = await resources.entity(id, { optional: true });
      if (chest) {
        chest.object.position.y = -7 / 16;
        holder.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
        holder.scale.setScalar(29.6);
        holder.add(chest.object);
      }
    } else {
      const item = await resources.item(id, { optional: true });
      if (!item) return holder;
      const crossed = id === 'minecraft:diamond_sword';
      const model = item.single({ view: 'gui', glint: crossed });
      holder.add(model);
      if (id === 'minecraft:diamond') {
        // 参考晶体的长轴朝右上方，压窄原版钻石后再旋转。
        model.scale.set(24, 54, 39);
        holder.rotation.z = -0.75;
      } else if (crossed) {
        const back = item.single({ view: 'gui', glint: true });
        model.scale.setScalar(42.6);
        back.scale.set(-42.6, 42.6, 42.6);
        model.position.set(-2, -1.7, 0);
        back.position.set(2, -1.7, -3);
        holder.add(back);
      } else {
        model.scale.setScalar(47.3);
      }
    }
    return holder;
  }

  return { create, dispose: () => frames.forEach((frame) => frame.dispose()) };
}
