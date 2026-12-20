import type { SetupContext } from '@allay/template-sdk';
import { skinOf, str } from '../../_lib/src/gui-kit';

// 头盔上沿 y21，肩宽约 240，脚在画面以下。持盾走玩家副手，剑使用真实物品的独立展示视角。
export async function armoredGuard(ctx: SetupContext, fit: number) {
  const { THREE, params } = ctx;
  const player = await ctx.resources.player(skinOf(params.skin), {
    optional: true, armor: { head: 'netherite', chest: 'netherite', legs: 'netherite', feet: 'netherite' },
    items: { offHand: 'minecraft:shield' },
  });
  if (!player) return null;
  const blade = str(params.blade, 'minecraft:netherite_sword');
  const weapon = blade ? await ctx.resources.item(blade, { optional: true }) : null;
  // 在局部合成中压暗装备，避免改变资源栈材质；立绘和可选生物不受这层调色影响。
  const density = Math.min(fit, ctx.stage.height / 360);
  const layer = ctx.compositions.create({ width: 676 * density, height: 410 * density });
  layer.object.scale.setScalar(1 / density);
  const figure = new THREE.Group();
  figure.scale.setScalar(density);
  layer.scene.add(figure);
  const unit = 11.6;
  player.object.scale.set(13 * 16 / .9375, unit * 16 / .9375, unit * 16 / .9375);
  player.object.position.set(-4, 159 - 33 * unit, 0);
  figure.add(player.object);
  if (weapon) {
    const item = weapon.single({ view: 'model', glint: false });
    item.scale.setScalar(186);
    item.rotation.set(0, -.23, 146 * Math.PI / 180);
    item.position.set(-230, -83, 73);
    figure.add(item);
  }
  return {
    object: layer.object,
    update(yaw: number, flash: number) {
      player.setPose({
        bodyYaw: -2, headYaw: yaw, headPitch: 1,
        parts: { rightArm: { x: -27, z: 16 }, leftArm: { x: -7, z: -15 } },
      });
      layer.setEffects({ brightness: -.059 + .025 * flash, contrast: -.055, saturation: -.36,
        tint: .3, tintColor: 0xffc3a5 });
    },
    dispose() { layer.dispose(); },
  };
}
