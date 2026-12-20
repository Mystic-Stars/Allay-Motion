import type { EntityHandle } from '@allay/template-sdk';
import { bool, fontOf, str, textAtScale } from '../../_lib/src/gui-kit';
import { portrait, rise } from '../../_lib/src/p20-player-card';
import { lerpKeys } from '../../_lib/src/ref-track';
import { curtain, landscape } from './landscape';

// 原片的队员、门架是交替保持 2、3 帧的动画，擦入和擦出则每帧变化。
function exposure(f: number) {
  return Math.floor(Math.floor((Math.floor(f + .5) + .5) * .4 + .00001) * 2.5 + .001);
}

const roster = [
  { x: 163, feet: 286, height: 118, yaw: 20 },
  { x: 233, feet: 294, height: 132, yaw: 4 },
  { x: 324, feet: 308, height: 151, yaw: 0 },
  { x: 421, feet: 291, height: 124, yaw: -16 },
  { x: 497, feet: 282, height: 116, yaw: -7 },
];

export default portrait(29, 162, 192, async s => {
  const { THREE, params, stage } = s.ctx;
  const gate = { value: 0 };
  const arrival = { value: 0 };
  const spread = { value: 0 };
  const reach = { value: 0 };
  const extent = { value: new THREE.Vector2(stage.width / s.fit, stage.height / s.fit) };
  const solid = { value: bool(params.solid, false) };
  s.backdrop(landscape, {
    frame: s.frame, accent: { value: new THREE.Color(s.accent) }, gate, spread, arrival, extent, solid,
  }).renderOrder = -200;
  const wipe = s.ctx.post(curtain, { extent, reach, solid, frame: s.frame });
  // 竖屏和方屏的设计宽度为 640。三路距离取最小值，单用东侧起点到最远角即可包住全屏。
  // 加上最大噪声 59 和羽化内沿 36，在关闭后处理或隐藏舞台前一帧扫完。
  const fullReach = Math.ceil(Math.hypot(648 * .73, (extent.value.y / 2 + 1) * .89) + 59 + 36);

  const paper = '#FBFAFA';
  const ink = s.ink(38, 0, 0, 295);
  function border(x: number, y: number, w: number, h: number) {
    ink.rect(x, y, w, h, '#100C10', .59);
    ink.rect(x, y, w, .7, paper, .69);
    ink.rect(x, y + h, w, .7, paper, .69);
    ink.rect(x, y, .7, h, paper, .69);
    ink.rect(x + w, y, .7, h, paper, .69);
  }
  border(24, 14.5, 82, 51.5);
  border(543, 14.5, 82, 51.5);
  border(23.5, 75, 82.5, 30);
  border(593.5, 79, 31, 156);
  border(24, 297, 178.5, 41);
  ink.rect(106, 14.5, 437, .7, paper, .6);
  ink.rect(287.5, 15, 68.5, 7.5, paper);
  for (const [x,y] of [[24,15], [106,66], [543,15], [624,80]] as const) {
    ink.rect(x - 2, y - 2, 4.5, 4.5, paper);
  }
  ink.layer.commit();

  const slot = s.ink(30, 0, 0, -10);
  slot.rect(478,194,35,35,'#120C10',.93);
  for (const h of [0, 34]) {
    for (const v of [0, 34]) slot.rect(475.5 + h,191.5 + v,5.5,5.5,paper);
    for (let i = 0; i < 5; i++) {
      slot.rect(482 + 6 * i,193.5 + h,3,1.5,paper);
      slot.rect(477.5 + h,198 + 6 * i,1.5,3,paper);
    }
  }
  slot.layer.commit();

  const color = str(params.titleColor, paper);
  const font = fontOf(params.font);
  function type(key: string, x: number, y: number, width: number, height: number, slant = false,
    value = str(params[key], ''), tint = color) {
    const line = textAtScale(s.ctx, {
      text: value || ' ', color: tint, size: height / 7, align: 'center',
      font: { ...font, italic: slant || font.italic },
    }, s.fit * 1.65);
    const holder = s.group(x, y + height / 15, 540);
    line.object.scale.x = Math.min(1.65, width / Math.max(1, line.width));
    holder.add(line.object);
    // 用同一份可编辑字形补足标题和数字的粗笔画。
    if (height >= 27) {
      const stroke = height > 40 ? 2.25 : 1.15;
      for (const [dx, dy] of [[-stroke, 0], [stroke, 0], [0, -stroke], [0, stroke]] as const) {
        const copy = line.object.clone();
        copy.position.x += dx;
        copy.position.y += dy;
        holder.add(copy);
      }
    }
    return holder;
  }
  const title = type('title', 329, 66.5, 194, 53, true);
  type('count', 66.5, 46, 72, 30);
  type('team', 585, 44.5, 73, 27);
  type('gear', 53, 94, 46, 13, true);
  type('countCaption', 66, 21, 74, 3.6);
  type('gearCaption', 63, 82, 67, 3.8);
  type('selector', 322, 18.6, 60, 3.8, false, str(params.selector,''), '#211013');
  type('numberCaption', 573, 21, 51, 3.6);
  type('rosterCaption', 609, 85, 23, 2.4);
  type('footer', 592, 336, 78, 5.4);
  const note = str(params.subtitle, '').split('\n').slice(0, 5).map((line, i) => {
    const width = Math.min(138, 5 * line.length);
    return type('', 61 + width / 2, 303 + i * 7.15, width, 4, false, line);
  });
  const image = str(params.emblem, '');
  if (image) {
    const tex = await s.ctx.resources.texture(image, { optional: true });
    if (tex) {
      const sprite = s.ctx.sprite.create(tex);
      sprite.setSize(24, 30);
      s.group(42, 318, 540).add(sprite.object);
    }
  }
  const vacancy = type('', 495.5, 211, 7, 7, false, '+');
  const smallPlus = type('', 609, 220, 7, 7, false, '+');

  const members: (Awaited<ReturnType<typeof s.actor>> & { head: EntityHandle | null })[] = [];
  for (const [i, person] of roster.entries()) {
    const key = i ? `skin${i+1}` : 'skin';
    const actor = await s.actor(person.x, person.feet, person.height / .9375, key, 40 * (2 - Math.abs(i - 2)));
    const head = await s.ctx.resources.entity('minecraft:player_head', { skin: s.skin(key), optional: true });
    if (head) s.group(609.4, 116 + 29 * i, 400).add(head.object);
    members.push({ ...actor, head });
  }
  s.cue(92);
  const landscapeView = stage.width > stage.height;
  const first = s.sample(.5 / stage.fps).f;
  const last = s.sample(s.duration - .5 / stage.fps).f;
  return f => {
    const tick = exposure(f);
    const enter = lerpKeys([[0, 28], [2, 71], [4, 100], [7, 145], [9, 189], [11, 225],
      [14, 273], [18, 319], [24, 402]], f);
    const leave = lerpKeys([[171, -54], [174, 2], [177, 47], [179, 91], [182, 129],
      [184, 155], [186, 209], [188, 254], [190, 300], [192, 372]], f);
    // 第 1 和 191 帧仍有烟幕，只有首末的快门区间必须清空。
    if (landscapeView) s.root.visible = f > first && f < last;
    const opening = f < 24;
    wipe.enabled = s.root.visible && (opening || f > 171);
    let radius = opening ? enter : leave;
    if (stage.width <= stage.height) {
      radius += (fullReach - radius) * (opening ? rise(f, 7, 23) : rise(f, 174, 190));
    }
    if (landscapeView) {
      // 保留已标定的 f7、18、188 锚点，幕缘在画面下方和右侧的推进速度不同。
      radius += opening
        ? lerpKeys([[0,22],[2,18],[4,15],[7,0],[11,0],[14,10],[18,0]], f)
        : lerpKeys([[171,0],[177,16],[179,15],[182,8],[184,0],[186,-12],[188,0],[190,-9],[191,-12]], f);
    }
    reach.value = opening ? radius : -Math.max(.001, radius);
    gate.value = lerpKeys([[0, 255], [22, 228], [25, 221], [27, 210], [30, 196], [32, 183],
      [35, 173], [40, 161], [45, 151], [50, 147], [60, 139], [70, 135], [82, 132], [95, 130]], tick);
    spread.value = lerpKeys([[0, 0], [7, .33], [12, .49], [17, .66], [22, .82], [29, .94], [43, 1]], tick);
    title.scale.setScalar(lerpKeys([[0,.02], [7,.76], [17,.95], [27,1]], tick));
    note.forEach((line,i) => { line.visible = tick >= i * 7; });
    const size = lerpKeys([[90,0], [92,.018], [95,.053], [97,.11], [100,.255], [102,.43],
      [105,.76], [107,.945], [110,1.035], [112,1.066], [115,1.036], [120,1]], tick);
    const badge = lerpKeys([[92,0], [95,.17], [97,.42], [100,1], [102,1.12], [110,1]], tick);
    arrival.value = Math.min(1, size);
    slot.holder.visible = tick < 105;
    vacancy.visible = tick < 92;
    smallPlus.visible = tick < 95;
    members.forEach(({ player, holder, head }, i) => {
      const person = roster[i]!;
      const scale = i === 4 ? size : 1;
      holder.visible = scale > 0;
      holder.scale.setScalar(scale);
      if (i === 4) holder.position.y = 180 - (216 + scale * 66);
      if (head) {
        head.object.visible = i < 4 || badge > 0;
        head.object.scale.setScalar(51.5 * (i === 4 ? badge : 1));
      }
      const turn = i === 2 ? lerpKeys([[10, -6], [38, 13], [76, 13], [110, -4], [160, -6]], tick)
        : i === 3 ? 43 * rise(tick, 127, 154) : 5 * Math.sin(tick * .053 + i);
      const sway = 4.3 + 2.4 * Math.sin(tick * .055 + i);
      player?.setPose({
        bodyYaw: person.yaw, headYaw: turn, headPitch: 2 * Math.sin(tick * .052 + i),
        parts: { head: { z: i === 1 ? -4 * rise(tick, 118, 149) : -1 },
          rightArm: { z: sway }, leftArm: { z: -sway }, rightLeg: { z: 1.4 }, leftLeg: { z: -1.4 } },
      });
    });
  };
});
