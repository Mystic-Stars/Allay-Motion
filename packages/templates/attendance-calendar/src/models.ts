import type { ParamValue, PlayerSkin, SetupContext, StructureHandle, StructureMesh } from '@allay/template-sdk';

function chosenSkin(value: ParamValue | undefined): PlayerSkin {
  if (!value || typeof value !== 'object' || !('source' in value)) return null;
  const model = 'model' in value && value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && 'id' in value && typeof value.id === 'string') return { source: 'user', id: value.id, model };
  return { source: 'default', model };
}

export async function makeBadge(ctx: SetupContext) {
  const skin = chosenSkin(ctx.params.skin);
  const head = await ctx.resources.entity('minecraft:player_head', { skin, optional: true });
  if (!head) return null;
  // 将原版头像正投到纸面，再沿纸页投影放置，避免立体头部在翻页时穿出标题框。
  const side = 112;
  const badge = ctx.compositions.create({ width: side, height: side });
  head.object.scale.setScalar(2 * side);
  head.object.position.y = -side / 2;
  badge.scene.add(head.object);
  badge.object.scale.setScalar(34.8 / side);
  if (!skin || typeof skin === 'string' || skin.source !== 'user') badge.setEffects({ brightness: .118, contrast: .09 });
  return badge;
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
        model.scale.set(31, 62.9, 44);
        holder.position.set(.7, 2, 0);
        holder.rotation.z = -0.75;
      } else if (crossed) {
        const back = item.single({ view: 'gui', glint: true });
        model.scale.setScalar(44);
        back.scale.set(-44, 44, 44);
        model.position.set(-4, -2.3, 0);
        back.position.set(4, -2.3, -3);
        holder.add(back);
      } else {
        model.scale.setScalar(53.2);
        if (id === 'minecraft:crafting_table') model.position.set(-.4, -.7, 0);
      }
    }
    return holder;
  }

  return { create, dispose: () => frames.forEach((frame) => frame.dispose()) };
}
