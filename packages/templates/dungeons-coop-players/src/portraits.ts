import type { Composition, SetupContext } from '@allay/template-sdk';
import { imageAspect } from '../../_lib/src/channel-image';
import { maskedImage } from '../../_lib/src/dungeons/mask';
import { str } from '../../_lib/src/gui-kit';
import { skinOf, type Member } from './roster';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;
type Node = InstanceType<SetupContext['THREE']['Object3D']>;

interface Source {
  image: Texture | null;
  head: Node | null;
}

async function source(ctx: SetupContext, slot: number): Promise<Source> {
  const id = str(ctx.params['avatar' + slot], '').trim();
  const image = id ? await ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null;
  if (image) return { image, head: null };

  // 玩家头按公开实体接口装载。默认粗手臂由引擎挑选路径，旧版资源包再尝试传统路径。
  const skin = skinOf(ctx.params['skin' + slot]);
  const load = (value: typeof skin) => ctx.resources.entity('minecraft:player_head', { optional: true, skin: value });
  const head = await load(skin) ?? (skin ? await load(null) : null) ?? await load('minecraft:entity/steve');
  return { head: head?.object ?? null, image: null };
}

/** 只合成头像的小方框。去色由公开合成接口完成，实体的皮肤、帽层和深度交给引擎。 */
export async function portraits(ctx: SetupContext, members: Member[], side: number, round: number) {
  const slots = new Map<number, Source>();
  await Promise.all(Array.from(new Set(members.map(member => member.slot)), async slot => {
    slots.set(slot, await source(ctx, slot));
  }));
  const size = { width: side, height: side };
  let mask: Composition | null = null;
  if (round > 0 && Array.from(slots.values()).some(slot => slot.head)) {
    mask = ctx.compositions.create(size);
    const shape = maskedImage(ctx, null, { ...size, round, fallback: '#ffffff' });
    mask.scene.add(shape.mesh);
  }
  const faces = members.map(member => {
    const slot = slots.get(member.slot)!;
    if (!slot.image && !slot.head) return null;
    const face = ctx.compositions.create(size);
    if (slot.image) {
      const image = maskedImage(ctx, slot.image, { ...size, round, aspect: imageAspect(slot.image) });
      face.scene.add(image.mesh);
    } else if (slot.head) {
      // 同槽的不同队员共享资源但各有一份变换，正视半格宽的头颅，原点在底面中心。
      const head = slot.head.clone();
      head.scale.setScalar(2 * side);
      head.position.set(0, -side / 2, 0);
      face.scene.add(head);
      if (mask) face.setMatte(mask);
    }
    return face;
  });
  return {
    faces,
    dispose() {
      // 合成负责内部网格和材质，资源栈持有头像贴图。
      for (const face of faces) face?.dispose();
      mask?.dispose();
    },
  };
}
