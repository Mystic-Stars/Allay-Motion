import type { SetupContext } from '@allay/template-sdk';

// 正面朝镜头。实体底面在原点，边长半格，旋转和缩放都以头像中心为轴。
export async function playerHead(ctx: SetupContext, side: number) {
  const entity = await ctx.resources.entity('minecraft:player_head', { skin: null, optional: true })
    ?? await ctx.resources.entity('minecraft:player_head', { skin: 'minecraft:entity/steve', optional: true });
  if (!entity) return null;
  const object = new ctx.THREE.Group();
  entity.object.scale.setScalar(2 * side);
  entity.object.position.y = -side / 2;
  // 实拍正脸受侧光影响只有约 74% 亮度。正面补光只作用于本机玩家头，保留皮肤和帽层。
  entity.object.traverse(node => {
    if (!(node instanceof ctx.THREE.Mesh)) return;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      material.transparent = true;
      if (!(material instanceof ctx.THREE.ShaderMaterial)) continue;
      const front = material.uniforms.light0?.value;
      if (front instanceof ctx.THREE.Vector3) front.set(0, 0, 1);
    }
  });
  object.add(entity.object);
  return object;
}
