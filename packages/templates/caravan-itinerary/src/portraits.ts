import type { SetupContext } from '@allay/template-sdk';
import { playerHead } from './player-head';
import { str } from '../../_lib/src/gui-kit';

// 自绘面罩、彩条帽与兜帽，用户贴图优先。每个槽位只创建一张小纹理。
const faces = [
  ['ABCDEFGH','ABCDEFGH','ABCDEFGH','ABCDEFGH','ABCDEFGH','AIBJEIIH','KKKJKKKK','LLLMMLLL'],
  ['NNOOOONN','NOOOOOON','OOOOOOOO','PPPOOPPP','PPPOOPPP','QQOOOORR','QOOOOOOR','OOOOOOOO'],
  ['STTTTTTS','TTUUUUTT','TUUVVUUT','TTUUUUTT','TTTTTTTT','STTTTTTS','PSSSSSSP','PPPPPPPP'],
  ['SSSSSSSS','SWWWWWWS','WWWWWWWW','XXXXXXXX','PPSXXSPP','PPPSSPPP','SSSYYSSS','SSSSSSSS'],
  ['SSSSSSSS','SZZZZZZS','ZZZZZZZZ','KKKKKKKK','KPPKKPPK','KISKKSIK','KKKLLKKK','LLLKKLLL'],
] as const;
const colors: Record<string, number> = {
  A:0x179ca3,B:0x56b234,C:0xc9cf38,D:0xf37230,E:0xde1422,F:0xe76789,G:0xd9a2b0,H:0xe5bfd0,
  I:0x170f21,J:0xc24435,K:0xd3846f,L:0xa45447,M:0x703738,N:0x411b15,O:0x02c4e0,P:0xfefdfb,
  Q:0xf5bb8b,R:0xffcd9c,S:0x171623,T:0x31313d,U:0x41414e,V:0x4d4b56,W:0x095ac6,X:0x103485,
  Y:0x282431,Z:0x619a41,
};
export async function portrait(ctx: SetupContext, index: number) {
  const id = str(ctx.params['avatar' + (index + 1)], '').trim();
  const texture = id ? await ctx.resources.texture(id, { optional: true }) : null;
  if (texture) return { texture, owned: null, head: null };
  const head = await playerHead(ctx, 48);
  if (head) return { texture: null, owned: null, head };
  const data = new Uint8Array(256);
  faces[index]!.forEach((line, y) => {
    for (let x = 0; x < 8; x++) {
      const c = colors[line[x]!]!;
      data.set([c >> 16, (c >> 8) & 255, c & 255, 255], ((7 - y) * 8 + x) * 4);
    }
  });
  const owned = new ctx.THREE.DataTexture(data, 8, 8, ctx.THREE.RGBAFormat);
  owned.colorSpace = ctx.THREE.SRGBColorSpace;
  owned.needsUpdate = true;
  return { texture: owned, owned, head: null };
}
