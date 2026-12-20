import type { SetupContext } from '@allay/template-sdk';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { cooldownSector, sectorMask } from '../../_lib/src/dungeons/mask';
import { rgbOf, str, type Gui } from '../../_lib/src/gui-kit';
import type { RescueFrame, RescuePlan } from './layout';
import { caption, disposeMesh } from './stage';

export function rescueRing(ctx: SetupContext, gui: Gui, plan: RescuePlan, diameter: number) {
  const { params } = ctx;
  const solo = plan.mode === 'solo';
  const green = rgbOf(params.reviveColor, '#73EF9E');
  const white = '#fffdf5';
  const disc = (color: string, inner: number, outer: number, z: number) => {
    const mask = sectorMask(ctx, diameter * gui.unit, color, { inner, outer, start: 0, end: 1 });
    gui.put(mask.mesh, 0, 0, z);
    return mask;
  };
  const back = disc('#0e1017', 0, 0.99, 0);
  const rim = disc('#c3c6cb', 0.962, 0.976, 0.1);
  const track = disc('#44474d', 0.77, 0.92, 0.2);
  const waiting = disc(white, 0.784, 0.906, 0.3);
  const filling = disc(green, 0.77, 0.92, 0.4);
  const wave = disc(green, 0.88, 0.909, 0.5);
  const glow = glowTexture(ctx, 96, 0.27);
  const halo = gui.quads(1, glow, -1);
  halo.rect(0, -diameter, -diameter, 2 * diameter, 2 * diameter);
  halo.color(0, green);
  halo.commit();

  // 刻度在环内侧，正上方与进度起点对齐。光标沿圆周顺时针移动。
  const ticks = gui.quads(12, null, 0.6);
  for (let i = 0; i < 12; i++) {
    const a = i * Math.PI / 6;
    const d = i % 3 === 0 ? 5 : 3;
    ticks.rect(i, Math.sin(a) * diameter * 0.349 - d / 2, -Math.cos(a) * diameter * 0.349 - d / 2, d, d);
    ticks.color(i, white, i % 3 === 0 ? 0.88 : 0.48);
  }
  ticks.commit();
  const tip = gui.quads(1, null, 0.7);
  tip.rect(0, -5, -5, 10, 10);
  tip.object.rotation.z = Math.PI / 4;
  tip.color(0, white);
  tip.commit();

  const name = caption(ctx, gui, str(params.playerName, ''), 'nameFont', white, -174, 700, 37);
  const down = caption(ctx, gui, str(params.downText, ''), 'statusFont', white, 177, 700, 39);
  const helping = solo ? null : caption(ctx, gui, str(params.reviveText, ''), 'statusFont', green, 177, 700, 39);
  const done = solo ? null : caption(ctx, gui, str(params.savedText, ''), 'statusFont', green, 177, 700, 39);
  const digits = solo ? Array.from({ length: 1 + Math.ceil(plan.hold.end - plan.hold.start) }, (_, second) =>
    caption(ctx, gui, String(second), 'timerFont', white, -1, 112, 65)) : [];

  // 中心十字和完成勾是独立几何，切换时由完成时间控制，拖回进度条可直接恢复。
  const cross = gui.quads(2, null, 1);
  cross.rect(0, -12, -38, 24, 76);
  cross.rect(1, -38, -12, 76, 24);
  cross.commit();
  const check = gui.quads(2, null, 1);
  check.rect(0, -8, -32, 16, 40);
  check.rect(1, 8, -8, 52, 16);
  check.color(0, green);
  check.color(1, green);
  check.commit();
  check.object.rotation.z = Math.PI / 4;
  check.object.position.set(-12 * gui.unit, -19 * gui.unit, 1);

  return {
    update(frame: RescueFrame) {
      const { hud, saved, green: progress, pulse } = frame;
      const k = gui.unit;
      const step = frame.helping ? progress : 1 - frame.remaining;
      const angle = step * 2 * Math.PI;
      const radius = 0.423 * diameter * k;
      tip.object.position.set(Math.sin(angle) * radius, Math.cos(angle) * radius, 0.7);
      tip.setOpacity(saved || frame.remaining <= 0 ? 0 : hud);
      back.setOpacity(hud * 0.84);
      rim.setOpacity(hud * 0.68);
      track.setOpacity(hud);
      waiting.set(cooldownSector(1 - frame.remaining));
      waiting.setOpacity(hud * (1 - progress));
      filling.set({ end: progress });
      filling.setOpacity(hud);
      wave.mesh.scale.setScalar(1.05 + frame.result * 0.52);
      wave.setOpacity(hud * pulse * (1 - frame.result));
      halo.setOpacity(hud * (progress * 0.3 + pulse * 0.48));
      ticks.setOpacity(hud);
      cross.object.visible = !solo && !saved;
      cross.object.scale.setScalar(0.91 + frame.beat * 0.09);
      cross.setOpacity(hud);
      check.object.visible = saved;
      check.object.scale.setScalar(1 + 0.16 * pulse);
      check.setOpacity(hud);
      name(hud);
      down(frame.helping || saved ? 0 : hud);
      helping?.(frame.helping ? hud : 0);
      done?.(saved ? hud : 0, 1 + 0.07 * pulse);
      digits.forEach((digit, i) => digit(i === frame.seconds ? hud : 0));
    },
    dispose() {
      for (const mask of [back, rim, track, waiting, filling, wave]) disposeMesh(mask.mesh);
      for (const part of [halo, ticks, tip, cross, check]) part.dispose();
      glow.dispose();
    },
  };
}
