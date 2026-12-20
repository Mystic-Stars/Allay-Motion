// 参考片的头像各不相同。只从资源栈取已经存在的原版皮肤，用户指定的图片优先。
import type { SetupContext } from '@allay/template-sdk';

const SKINS = [
  'slim/alex', 'wide/kai', 'wide/sunny', 'slim/ari', 'wide/noor', 'wide/zuri', 'slim/alex',
  'wide/steve', 'slim/efe', 'wide/sunny', 'wide/kai', 'wide/makena', 'slim/ari', 'wide/zuri',
] as const;

export async function portraitSkin(ctx: SetupContext, i: number) {
  if (ctx.params.variedSkins === false) return null;
  const skin = SKINS[i];
  if (!skin || skin === 'wide/steve') return null;
  const id = 'minecraft:entity/player/' + skin;
  return await ctx.resources.texture(id, { optional: true }) ? id : null;
}
