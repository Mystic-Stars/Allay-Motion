import type { ParamValue, PlayerSkin, SetupContext, StructureHandle, StructureMesh } from '@allay/template-sdk';

function chosenSkin(value: ParamValue | undefined): PlayerSkin {
  if (!value || typeof value !== 'object' || !('source' in value)) return null;
  const model = 'model' in value && value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && 'id' in value && typeof value.id === 'string') return { source: 'user', id: value.id, model };
  return { source: 'default', model };
}

export async function makeBadge(ctx: SetupContext) {
  const head = await ctx.resources.entity('minecraft:player_head', { skin: chosenSkin(ctx.params.skin), optional: true });
  if (!head) return null;
  const holder = new ctx.THREE.Group();
  head.object.scale.setScalar(69.6);
  head.object.position.y = -17.4;
  holder.add(head.object);
  return holder;
}

// 物件各占一格。用户把同一种框架放进多格时只烘焙一次。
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
        holder.scale.setScalar(33.2);
        holder.add(frame.object);
      }
    } else if (id === 'minecraft:chest') {
      const chest = await resources.entity(id, { optional: true });
      if (chest) {
        chest.object.position.y = -7 / 16;
        holder.rotation.set(Math.PI / 6, -Math.PI / 4, 0);
        holder.scale.setScalar(33.2);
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
        model.scale.set(27.8, 62.9, 44);
        holder.position.set(0.2, 1.05, 0);
        holder.rotation.z = -0.75;
      } else if (crossed) {
        const back = item.single({ view: 'gui', glint: true });
        model.scale.setScalar(48.5);
        back.scale.set(-48.5, 48.5, 48.5);
        model.position.set(-5.3, -2.75, 0);
        back.position.set(5.3, -2.75, -3);
        holder.add(back);
      } else {
        model.scale.setScalar(53.2);
      }
    }
    return holder;
  }

  return { create, dispose: () => frames.forEach((frame) => frame.dispose()) };
}
