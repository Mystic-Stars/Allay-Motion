import type { SetupContext } from '@allay/template-sdk';
import { cover, diamondSd, pointPetalTexture } from '../../_lib/src/dungeons/enchant';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { num, str, type Gui, type Quads } from '../../_lib/src/gui-kit';
import { CARD, flightPoint, petalCenter, RADIUS, slotCenter, type VISUALS, type EnchantFrame, type Plan, type Point } from './timeline';

// 自建的点数尾迹和落位碎光。相位由序号推导，速度和半径在三种画幅都按参考像素算。
export const FX = {
  trail: { steps: 6, interval: 0.037, size: 48, tail: 18, glow: 74, color: '#eec5ff', fade: 0.72 },
  shards: { count: 16, offset: Math.PI / 9, start: 48, distance: 82, spread: 28, size: 13, stretch: 1.65, color: '#fff2b2' },
  aura: { diameter: 348, scale: 0.68, flash: 0.74, ring: 1.38 },
} as const;

type Texture = InstanceType<SetupContext['THREE']['Texture']>;
export type Palette = (typeof VISUALS)[keyof typeof VISUALS];

export function centered(q: Quads, index: number, p: Point, diameter: number) {
  q.rect(index, p.x - diameter / 2, p.y - diameter / 2, diameter, diameter);
}

// 统一的斜切宝石和空心选框。用归一化距离画出外沿、内壁和四片明暗面。
function facet(ctx: SetupContext, hollow: boolean) {
  const { THREE } = ctx;
  const n = 128;
  const data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const d = diamondSd(x + 0.5, y + 0.5, n / 2, n / 2, n / 2 - 1);
      const alpha = cover(hollow ? Math.max(d, -d - 3) : d, 1);
      if (!alpha) continue;
      const intensity = y < 64 ? (x < 64 ? 255 : 230) : (x < 64 ? 178 : 207);
      const light = hollow || d > -3 ? 255 : d > -7 ? 152 : intensity;
      data.set([light, light, light, Math.round(255 * alpha)], ((n - 1 - y) * n + x) * 4);
    }
  }
  const tex = new THREE.DataTexture(data, n, n, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export async function createEffects(ctx: SetupContext, gui: Gui, plan: Plan, palette: Palette) {
  const iconId = str(ctx.params.pointIcon, '');
  const imported = iconId ? await ctx.resources.texture(iconId, { optional: true, filter: 'linear' }) : null;
  const point: Texture = imported ?? pointPetalTexture(ctx);
  const intensity = num(ctx.params.glow, 1);
  const glow = glowTexture(ctx, 128, 0.08);
  const gem = facet(ctx, false);
  const ring = facet(ctx, true);
  const center = slotCenter(plan.choose);
  const chosen = plan.initial > 0 ? center : petalCenter(plan.choose, plan.candidate + 1);
  const halo = gui.quads(3, glow, -1);
  const rims = gui.quads(2, ring, 14);
  const shards = gui.quads(FX.shards.count, gem, 16);
  const charges = plan.upgrades.flatMap((upgrade) => upgrade.charges);
  const trails = gui.quads(charges.length * FX.trail.steps, glow, 20);
  const points = gui.quads(1 + charges.length, point, 21);
  const flash = gui.quads(1, glow, 15);
  const rank = gui.quads(9, gem, 7);
  const marks = gui.quads(4, gem, 2);
  const stamps = [{ x: 298, y: 264 }, { x: 802, y: 264 }, { x: 54, y: 670 }, { x: 1046, y: 670 }];
  stamps.forEach((p, i) => {
    centered(marks, i, p, i < 2 ? 14 : 10);
    marks.color(i, palette.gold, 0.86);
  });
  marks.commit();

  function illuminate(frame: EnchantFrame) {
    const fade = 1 - frame.burst;
    const extension = 1 - fade ** 3;
    const zoom = frame.collapse;
    const selection = {
      x: chosen.x + (center.x - chosen.x) * zoom,
      y: chosen.y + (center.y - chosen.y) * zoom,
    };
    const radius = RADIUS.petal + (RADIUS.chosen - RADIUS.petal) * zoom;
    const power = Math.min(1, frame.focus * intensity);
    centered(halo, 0, center, FX.aura.diameter);
    halo.color(0, palette.violet, power * (0.28 + fade * 0.46));
    centered(halo, 1, selection, radius * 3.2);
    halo.color(1, palette.gold, power * FX.aura.scale);
    centered(halo, 2, CARD.point, 134 + frame.pulse * 34);
    halo.color(2, palette.violet, Math.min(1, intensity * (0.24 + frame.pulse * 0.45)));
    halo.commit();
    centered(rims, 0, selection, 2 * radius * (1.1 + 0.08 * fade));
    rims.color(0, palette.gold, frame.focus);
    centered(rims, 1, center, 2 * RADIUS.chosen * (1 + extension * (FX.aura.ring - 1)));
    rims.color(1, palette.violet, power * fade);
    rims.commit();
    centered(flash, 0, center, FX.aura.diameter * (0.75 + extension * 0.5));
    flash.color(0, '#fff4bc', power * FX.aura.flash * fade ** 3);
    flash.commit();
    const p = FX.shards;
    shards.object.visible = fade > 0 && power > 0;
    for (let i = 0; i < p.count; i++) {
      const angle = p.offset + i * (2 * Math.PI / p.count);
      const distance = p.start + extension * (p.distance + p.spread * Math.sin(i * 3.7));
      const x = center.x + Math.cos(angle) * distance;
      const y = center.y + Math.sin(angle) * distance;
      const size = p.size * (0.55 + (i % 3) * 0.22) * fade;
      shards.rect(i, x - size / 2, y - size * p.stretch / 2, size, size * p.stretch);
      shards.color(i, i % 2 ? p.color : palette.violet, power * fade);
    }
    shards.commit();
  }

  function drawRanks(frame: EnchantFrame) {
    plan.slots.forEach((slot, i) => {
      const chosenSlot = i === plan.choose;
      const level = chosenSlot ? frame.level : slot.kind === 'chosen' ? slot.entry.level : 0;
      const x = slotCenter(i).x;
      for (let j = 0; j < 3; j++) {
        const idx = 3 * i + j;
        const pulse = chosenSlot && j === level - 1 ? 1 - frame.burst : 0;
        centered(rank, idx, { x: x + (j - 1) * 31, y: CARD.slots.rankY }, 19 + 11 * pulse);
        rank.color(idx, j < level ? palette.gold : '#74657c', slot.kind === 'empty' ? 0.32 : 1);
      }
    });
    rank.commit();
  }

  function fly(t: number, frame: EnchantFrame) {
    centered(points, 0, CARD.point, 66 * (1 + 0.15 * frame.pulse));
    const trail = FX.trail;
    charges.forEach((charge, i) => {
      const active = t >= charge.launch && t < charge.arrival;
      if (active) {
        const p = flightPoint(charge, t);
        centered(points, i + 1, p, trail.size * (1 - 0.44 * p.u));
      } else points.hide(i + 1);
      for (let j = 0; j < trail.steps; j++) {
        const index = i * trail.steps + j;
        const time = t - (charge.arrival - charge.launch) * j * trail.interval;
        if (time < charge.launch || time >= charge.arrival) {
          trails.hide(index);
          trails.color(index, trail.color, 0);
          continue;
        }
        const p = flightPoint(charge, time);
        const weight = 1 - j / trail.steps;
        centered(trails, index, p, trail.tail + (trail.glow - trail.tail) * weight);
        trails.color(index, j ? palette.violet : trail.color, Math.min(1, trail.fade * weight * intensity));
      }
    });
    points.commit();
    trails.commit();
  }

  return {
    glow, point,
    update(t: number, frame: EnchantFrame) {
      illuminate(frame);
      drawRanks(frame);
      fly(t, frame);
    },
    dispose() {
      for (const q of [halo, rims, shards, trails, points, flash, rank, marks]) q.dispose();
      for (const tex of [glow, gem, ring]) tex.dispose();
      if (!imported) point.dispose();
    },
  };
}
