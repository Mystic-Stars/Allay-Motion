import type { ParamValue, PlayerSkin, SetupContext } from '@allay/template-sdk';
import type { showcase } from '../../_lib/src/showcase';
import { FACE_SIZE, ROW_PITCH, SLOT_PITCH, WINDOW_HEIGHT, WINDOW_Y, type Pose } from './motion';
import { ink, type Placement } from './stage';

type Node = InstanceType<SetupContext['THREE']['Object3D']>;

// f55、84、87、92、97、104、147 的队列，右侧尚未加入的席位呈半透明默认头像。
// 默认头像缩进约一个像素，用户给空位换了皮肤后按普通成员绘制。
const FILLED = [5, 3, 4, 3, 2, 4, 4] as const;
const WAITING_SIZE = 43.15;

export function playerSkin(value: ParamValue | undefined): Exclude<PlayerSkin, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const model = value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && typeof value.id === 'string' && /^[a-f0-9]{64}$/.test(value.id)) {
    return { source: 'user', id: value.id, model };
  }
  return model === 'slim' ? { source: 'default', model } : null;
}

export async function portraits(
  ctx: SetupContext, s: ReturnType<typeof showcase>, parent: Node, place: Placement, rows: number,
) {
  // 合成边缘就是内框的开口。格子以最大放大倍率渲染，连帽层、投影和弹出的新人一起裁。
  const unit = s.fit * place.scale;
  const strip = s.keep(ctx.compositions.create({ width: 320 * unit, height: WINDOW_HEIGHT * unit }));
  parent.add(strip.object);
  strip.object.position.set(320, -WINDOW_Y, 3);
  strip.object.scale.setScalar(1 / unit);
  strip.object.renderOrder = 4;
  const origin = s.group(0, 0, 0, strip.scene);
  origin.scale.setScalar(unit);

  // 同一张皮肤只申请一次，原模型和副本只改局部变换，材质和贴图由引擎管理。
  const models = new Map<string, Node | null>();
  async function modelFor(key: string) {
    const skin = playerSkin(ctx.params[key]);
    const id = skin?.source === 'user' ? skin.id + skin.model : skin?.model ?? 'wide';
    if (models.has(id)) return models.get(id)?.clone() ?? null;
    const head = await ctx.resources.entity('minecraft:player_head', { skin, optional: true });
    models.set(id, head?.object ?? null);
    return head?.object ?? null;
  }

  const waiting = s.keep(ctx.compositions.create({ width: 320 * unit, height: WINDOW_HEIGHT * unit }));
  strip.scene.add(waiting.object);
  waiting.object.position.z = -90 * unit;
  waiting.object.renderOrder = -1;
  waiting.setEffects({ brightness: .032, contrast: -.06, saturation: -.08 });
  waiting.setOpacity(.947);
  const waitingOrigin = s.group(0, 0, 0, waiting.scene);
  waitingOrigin.scale.setScalar(unit);

  async function face(row: Node, slot: number, key: string, empty: boolean, newcomer = false) {
    const x = (slot - 2) * SLOT_PITCH - .65;
    const holder = s.group(x, -1.35, newcomer ? 100 : 0, row);
    const model = await modelFor(key);
    if (model) {
      // 头颅边长半格，实体原点位于底面中央，放大需要绕头像中心。
      model.scale.setScalar(2);
      model.position.y = -.5;
      holder.add(model);
      // 投影与头像共用中心缩放。低亮空位的阴影较淡，避免右下暗边变成黑框。
      ink(s, holder, [[-.433, -.433, 1, 1, '#000000', empty ? .67 : .84]], 0, -.64);
    } else {
      // 无原版层时仍能辨认五个位置、滚动接缝和入队动作。
      ink(s, holder, [
        [-.433, -.433, 1, 1, '#000000', .6],
        [-.5, -.5, 1, 1, newcomer ? '#FFFFFF' : '#505050'],
        [-.45, -.45, .9, .9, newcomer ? '#9B9B9B' : '#777777'],
      ], newcomer ? 2 : 1);
    }
    holder.scale.setScalar(empty ? WAITING_SIZE : FACE_SIZE);
    return holder;
  }

  const bands: { members: Node; vacancies: Node; seats: Node[] }[] = [];
  for (let r = 0; r < rows; r++) {
    const members = s.group(0, 0, 0, origin);
    const vacancies = s.group(0, 0, 0, waitingOrigin);
    const seats: Node[] = [];
    for (let i = 0; i < 5; i++) {
      const key = `row${r + 1}skin${i + 1}`;
      const empty = i >= FILLED[r]! && playerSkin(ctx.params[key]) === null;
      seats.push(await face(empty ? vacancies : members, i, key, empty));
    }
    bands.push({ members, vacancies, seats });
  }
  const previous = bands[rows - 1]!.seats[4]!;
  const joining = await face(origin, 4, 'newSkin', false, true);
  return (p: Pose) => {
    waiting.object.visible = false;
    bands.forEach(({ members, vacancies }, i) => {
      const y = (i - p.scroll) * ROW_PITCH;
      const inWindow = Math.abs(y) <= WINDOW_HEIGHT / 2 + FACE_SIZE * .6;
      members.position.y = y;
      vacancies.position.y = y;
      members.visible = inWindow;
      vacancies.visible = inWindow && vacancies.children.length > 0;
      if (vacancies.visible) waiting.object.visible = true;
    });
    // f187 回缩时仍露出原头像的边，第二次弹起后彻底换掉原成员。
    previous.visible = !p.joined;
    joining.visible = p.joinWidth > 0;
    joining.scale.setScalar(p.joinWidth);
  };
}
