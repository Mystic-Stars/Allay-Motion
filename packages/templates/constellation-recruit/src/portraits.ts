import type { ParamValue, PlayerSkin, SetupContext } from '@allay/template-sdk';
import { FACE, FINAL_ROW, ROW_GAP, WINDOW_HEIGHT, WINDOW_Y, portraitLight, skinKey, slotX } from './layout';
import { paint, type Node, type Stage } from './panel';

function skin(value: ParamValue | undefined): Exclude<PlayerSkin, string> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const model = value.model === 'slim' ? 'slim' : 'wide';
  if (value.source === 'user' && typeof value.id === 'string') return { source: 'user', id: value.id, model };
  return model === 'slim' ? { source: 'default', model } : null;
}

// 头像顶缘的窄高光和较宽的扫光用独立透明片绘制，不接触头颅的材质。
function reflection(stage: Stage, holder: Node, strength = .125) {
  const shine = stage.keep(stage.quads(28, null, 70));
  holder.add(shine.object);
  shine.object.renderOrder = 70;
  for (let i = 0; i < 14; i++) {
    const profile = Math.exp(-Math.pow((i - 6.5) / 3.2, 2));
    shine.color(i, '#FFFFFF', strength * profile);
    shine.color(i + 14, '#FFFFFF', .73 * profile);
  }
  return (phase: number) => {
    shine.object.visible = Math.abs(phase) < 1;
    if (!shine.object.visible) return;
    const center = phase * FACE;
    const half = FACE / 2;
    for (let i = 0; i < 14; i++) {
      const left = center + (i - 7) * 9;
      const x = Math.max(-half, left);
      const width = Math.max(0, Math.min(half, left + 9) - x);
      shine.rect(i, x, -half, width, FACE);
      shine.rect(i + 14, x, -half, width, 3.5);
    }
    shine.commit();
  };
}

async function face(ctx: SetupContext, stage: Stage, holder: Node, key: string) {
  const selectedSkin = skin(ctx.params[key]);
  const head = await ctx.resources.entity('minecraft:player_head', { optional: true, skin: selectedSkin });
  const { rect, finish } = paint(stage, holder, -2);
  const half = FACE / 2;
  rect(-half + 7, -half + 7, half + 7, half + 7, '#000000', .60);
  if (head) {
    // 公开头颅的底面中心为原点，边长半格，正面朝 +Z。外层随引擎的皮肤模型保留。
    head.object.scale.setScalar(2 * FACE);
    head.object.position.y = -half;
    holder.add(head.object);
    const light = portraitLight(key, selectedSkin?.source === 'user');
    if (light && ctx.params.portraitLight !== false) {
      const bounce = paint(stage, holder, 60);
      bounce.rect(-half, -half, half, half, light[0], light[1]);
      bounce.finish();
    }
  } else {
    // 缺资源时保留空槽和明暗边，仍可观察滚动、替换和回弹。
    rect(-half, -half, half, half, '#888888');
    rect(-half + 4, -half + 4, half, half, '#474747');
    rect(-half + 4, -half + 4, half - 4, half - 4, '#353535');
  }
  finish();
}

export async function portraits(ctx: SetupContext, stage: Stage, tray: Node, members: number, scale: number) {
  // 头颅的实体材质不能套用仅支持基础材质的 clip。只合成头像带，窗口边缘裁掉相邻排。
  // 按峰值放大倍率分配分辨率，像素密度至少和显示时相同。
  const density = Math.max(1, scale * 1.37);
  const strip = ctx.compositions.create({
    width: (members * 129.6 + 40) * density,
    height: WINDOW_HEIGHT * density,
  });
  strip.object.scale.setScalar(1 / density);
  strip.object.position.set(960, -WINDOW_Y, 1);
  tray.add(strip.object);
  const content = stage.group(0, 0, 0, strip.scene);
  content.scale.setScalar(density);
  const loads: Promise<void>[] = [];
  const rows = Array.from({ length: FINAL_ROW + 1 }, (_, row) => {
    const lane = stage.group(0, 0, 0, content);
    const slots = Array.from({ length: members }, (_, i) => {
      const holder = stage.group(slotX(i, members) - 960, 0, 0, lane);
      if (row === FINAL_ROW && i === members - 1) holder.scale.setScalar(.93);
      loads.push(face(ctx, stage, holder, skinKey(row, i, members)));
      return holder;
    });
    return { lane, slots };
  });
  const selected = rows[FINAL_ROW]!;
  const last = selected.slots[members - 1]!;
  const recruit = stage.group(last.position.x, 0, 150, selected.lane);
  loads.push(face(ctx, stage, recruit, 'memberSkin'));
  await Promise.all(loads);
  const glints = selected.slots.map(holder => reflection(stage, holder));
  const recruitGlint = reflection(stage, recruit, .045);

  return (f: number, selectedY: number, size: number, joined: boolean) => {
    rows.forEach(({ lane }, row) => {
      const y = selectedY + (FINAL_ROW - row) * ROW_GAP - WINDOW_Y;
      lane.position.y = -y;
      lane.visible = Math.abs(y) < WINDOW_HEIGHT / 2 + FACE / 2 + 10;
    });
    // 首次铺满后旧头像已移走，回弹时不会从新人背后再次露边。
    last.visible = !joined;
    recruit.visible = size > 0;
    recruit.scale.setScalar(size);
    glints.forEach((draw, i) => draw((f - 89 - i * 34 / (members - 1)) / 7));
    recruitGlint((f - 136) / 7);
  };
}
