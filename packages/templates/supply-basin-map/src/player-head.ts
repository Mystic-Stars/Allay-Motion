import type { SetupContext } from '@allay/template-sdk';

// 正面朝镜头。实体底面在原点，边长半格，旋转和缩放都以头像中心为轴。
export async function playerHead(ctx: SetupContext, side: number, skin: string | null = null) {
  const selected = skin ? await ctx.resources.entity('minecraft:player_head', { skin, optional: true }) : null;
  const entity = selected ?? await ctx.resources.entity('minecraft:player_head', { skin: null, optional: true })
    ?? await ctx.resources.entity('minecraft:player_head', { skin: 'minecraft:entity/steve', optional: true });
  if (!entity) return null;
  const object = new ctx.THREE.Group();
  entity.object.scale.setScalar(2 * side);
  entity.object.position.y = -side / 2;
  // 与透明纸面同一渲染队列，保留实体自身的深度测试、皮肤和外层材质。
  entity.object.traverse(node => {
    if (!(node instanceof ctx.THREE.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) material.transparent = true;
  });
  object.add(entity.object);
  return object;
}
