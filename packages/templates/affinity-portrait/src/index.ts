// C164 属性像。共用舞台负责时钟；圆窗、远景、演员和两侧卷轴都由解码帧号求值。
import { num, str } from '../../_lib/src/gui-kit';
import { portrait, rise } from '../../_lib/src/p20-player-card';
import { lerpKeys } from '../../_lib/src/ref-track';
import { lightInstance } from './lighting';
import { panelsAt, playerAt, radiusAt, titleSize } from './layout';
import { landscape, mask, plaque, scroll } from './surface';

export default portrait(35, 220, 256, async s => {
  const { THREE, params, stage } = s.ctx;
  const floorY = { value: 0 }, scale = { value: 1 };
  const size = new THREE.Vector2(stage.width / s.fit, stage.height / s.fit);
  const accent = { value: new THREE.Color(s.accent) };
  const common = { size: { value: size }, frame: s.frame, open: s.open };
  s.backdrop(landscape, {
    ...common, floorY, scale, accent, solid: { value: params.solid === true },
    density: { value: num(params.density, .99) },
  }).renderOrder = -200;
  s.backdrop(mask, common, true);

  const actor = await s.actor(320, 323, 256);
  s.keep(lightInstance(s.ctx, actor.holder, 'player', s.fit, s.frame, s.accent));
  const left = s.group(116, 190, -300);
  const panelHeight = { value: 0 }, skew = { value: 0 };
  s.plane(left, 162, 226, 0, plaque, { frame: s.frame, height: panelHeight, skew, accent }).renderOrder = -100;
  const blade = await s.item('item', 124, 182, 148, 'model');
  s.keep(lightInstance(s.ctx, blade, 'item', s.fit, s.frame, s.accent, { value: num(params.tint, 1) }));
  const right = s.group(524, 190, -300);
  const rollHeight = { value: 0 };
  s.plane(right, 188, 256, 0, scroll, { height: rollHeight }).renderOrder = -100;

  const chars = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.title, '').trim());
  const title = Array.from(chars, ({ segment }) => {
    const shadow = s.label('title', 0, 0, 4.5, 90, '#060311', 'center', segment);
    const line = s.label('title', 0, 0, 4.5, 90, str(params.titleColor, '#FFFFFF'), 'center', segment);
    shadow.holder.position.z -= 2;
    s.keep(lightInstance(s.ctx, line.holder, 'heading', s.fit, s.frame, s.accent));
    return { line, shadow, width: line.line.width / Math.max(1, s.fit) };
  });
  const total = title.reduce((sum, t) => sum + t.width, 0);
  const stretch = Math.min(1.177, 310 / Math.max(1, total));
  let cursor = -total * .5;
  const centers = title.map(t => {
    cursor += t.width;
    return (cursor - t.width / 2) * stretch + 1;
  });

  // 正文先从卷轴中间露出两行，上下两端随后拉开。行内按从左往右的顺序显字。
  const lines = [s.label('subtitle', 524, 119, 2.55, 122, s.accent),
    ...Array.from({ length: 6 }, (_, i) =>
      s.label(`line${i + 1}`, 452, 152 + 18 * i, 1.72, 144, '#F4F0FF', 'left'))]
    .map((label, i) => {
      const amount = { value: 0 };
      s.keep(lightInstance(s.ctx, label.holder, 'copy', s.fit, s.frame, s.accent, amount));
      const start = [80, 75, 69, 71, 74, 77, 81][i]!;
      return { label, amount, start };
    });
  s.cue(61);
  return f => {
    const radius = radiusAt(f);
    s.open.value = Math.min(1, radius / Math.hypot(320, 180));
    s.root.visible = radius > 0;
    const p = playerAt(f);
    floorY.value = p.floor;
    scale.value = p.scale * .95;
    actor.holder.position.set(p.x - 320, 180 - p.feet, 0);
    actor.holder.scale.setScalar(p.scale);
    const advance = rise(f, 105, 230);
    actor.player?.setPose({
      bodyYaw: p.turn, headYaw: 2 + 4 * advance, headPitch: -3,
      parts: {
        head: { z: -3.8 },
        rightArm: { x: -9 - 53 * p.stride, z: 4 + 19 * p.stride },
        leftArm: { x: 6 + 45 * p.stride, z: -5 - 12 * p.stride },
        leftLeg: { x: -5 - 19 * p.stride, z: -9 + 13 * advance },
        rightLeg: { x: 6 + 9 * p.stride + 34 * advance, z: 6 - 10 * advance },
      },
    });
    title.forEach(({ line, shadow }, i) => {
      const pop = titleSize(f, i / Math.max(1, title.length - 1));
      const y = 53 - 15.7 * pop;
      const x = centers[i]!;
      for (const label of [line, shadow]) {
        label.holder.visible = pop > 0;
        label.holder.position.x = x;
        label.holder.position.y = 180 - y - (label === shadow ? 5 * pop : 0);
        label.holder.scale.set(stretch * pop, pop, 1);
      }
    });

    const panel = panelsAt(f);
    left.visible = panel.panel > 0;
    panelHeight.value = panel.panel;
    skew.value = lerpKeys([[48, 0], [115, .045], [155, .037], [215, .069]], f);
    left.position.y = 180 - lerpKeys([[48, 193], [90, 191], [150, 188], [220, 189]], f);
    left.rotation.z = lerpKeys([[48, .02], [84, .028], [145, .008], [210, -.014]], f);
    blade.visible = panel.sword > 0;
    blade.position.set(-201 + 6 * rise(f, 59, 112), 180 - panel.swordY, 340);
    blade.rotation.set(0, .59, .941 + .026 * Math.sin((f - 92) / 46), 'YXZ');
    blade.scale.set(Math.min(1, panel.sword / 176), panel.sword / 207, Math.min(1, panel.sword / 120));

    right.visible = panel.roll > 0;
    right.position.y = 180 - panel.rollY;
    right.rotation.z = panel.tilt;
    rollHeight.value = panel.roll;
    lines.forEach(({ label, amount, start }, i) => {
      const pop = rise(f, start, start + 7);
      const offset = (i === 0 ? -74 : -43 + (i - 1) * 18) * Math.min(1, panel.roll / 218);
      const x = i === 0 ? 0 : -71;
      label.holder.visible = pop > 0 && panel.roll > 40;
      label.line.setOpacity(pop);
      label.holder.scale.set(1, pop * (i === 0 ? 1.06 : 1), 1);
      label.holder.rotation.z = panel.tilt - offset * .00074;
      label.holder.position.x = 204 + x + offset * Math.sin(panel.tilt);
      label.holder.position.y = 180 - panel.rollY - offset * (1 + .069 * x / 86) + x * Math.sin(panel.tilt);
      amount.value = rise(f, start, start + 12) * 1.25;
    });
  };
});
