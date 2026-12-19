// 地图图例使用几何符号。游戏中的物品、方块或实体不参与绘制。
import type { SetupContext } from '@allay/template-sdk';
import { cover } from '../../_lib/src/dungeons/enchant';
import { glowTexture } from '../../_lib/src/dungeons/glow';
import { roundRectDistance } from '../../_lib/src/dungeons/mask';
import { bool, createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { visibilityAt } from './fog';
import { projectMarker, toMap, type Kind, type MapLayout, type Marker, type Point, type Route } from './route';

type Texture = InstanceType<SetupContext['THREE']['Texture']>;
const LEGEND = {
  objective: { color: '#ffd85d', scale: 1.16, period: 1.12 },
  chest: { color: '#ffae45', scale: 0.92, period: 1.55 },
  player: { color: '#78f2ed', scale: 1, period: 0.94 },
} as const;

// 目标用双菱形和中心亮点，宝箱是带锁扣的定位符，玩家用带指向缺口的箭头。
function glyph(kind: Kind, u: number, v: number) {
  const x = Math.abs(u);
  const y = Math.abs(v);
  if (kind === 'objective') {
    const r = x + y;
    const rim = Math.abs(r - 0.74) - 0.105;
    return Math.min(rim, r - 0.315, Math.max(Math.min(x, y) - 0.04, Math.abs(r - 0.8) - 0.16));
  }
  if (kind === 'player') {
    const arrow = Math.max(x - (v + 0.9) * 0.43, v - 0.23 - x * 0.71);
    const arc = Math.max(Math.abs(Math.hypot(x, y) - 0.81) - 0.044, -v - 0.39);
    return Math.min(arrow, arc);
  }
  const lid = Math.max(x - 0.76, y - 0.56, v + 0.16, x - v - 1.13);
  const body = Math.max(x - 0.76, Math.abs(v - 0.25) - 0.31);
  const latch = Math.max(x - 0.12, Math.abs(v + 0.06) - 0.2);
  const gap = Math.max(x - 0.23, Math.abs(v + 0.06) - 0.29);
  return Math.min(Math.max(Math.min(lid, body), -gap), latch);
}

export function symbolPixels(kind: Kind, n: number) {
  const pixels = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const u = (x + 0.5) * 2 / n - 1;
      const v = (y + 0.5) * 2 / n - 1;
      const d = glyph(kind, u, v);
      const alpha = cover(d - 0.067, 2 / n);
      const face = cover(d, 2 / n);
      const light = Math.round(20 + (v < -0.1 ? 235 : 218) * face);
      pixels.set([light, light, light, Math.round(255 * alpha)], ((n - 1 - y) * n + x) * 4);
    }
  }
  return pixels;
}

function symbolTexture(ctx: SetupContext, kind: Kind) {
  const { THREE } = ctx;
  const tex = new THREE.DataTexture(symbolPixels(kind, 96), 96, 96, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export async function createMarkers(ctx: SetupContext, layout: MapLayout, route: Route, markers: Marker[], leader: number) {
  const { params } = ctx;
  const { world, radius, block, mini } = layout;
  const gui = createGui(ctx, block.k);
  gui.root.position.set(block.x(0), block.y(0), 2);
  const halo = glowTexture(ctx, 96, 0.09);
  const glows = gui.quads(markers.length, halo, 1);
  const own = new Set<Texture>([halo]);
  const sprites = new Map<Kind, Texture>();
  const font = fontOf(params.labelFont);
  const allowLabels = bool(params.labels, true);
  const scale = num(params.markerScale, 1);
  const kinds = new Set(markers.map((m) => m.kind));
  await Promise.all([...kinds].map(async (kind) => {
    const id = str(params[kind + 'Icon'], '');
    const image = id ? await ctx.resources.texture(id, { optional: true, filter: 'linear' }) : null;
    const texture = image ?? symbolTexture(ctx, kind);
    if (!image) own.add(texture);
    sprites.set(kind, texture);
  }));
  const entries = markers.map((m, i) => {
    const kind = m.kind;
    const point = toMap(m, world);
    const visibility = visibilityAt(route, point, radius);
    const style = LEGEND[kind];
    const color = rgbOf(params[kind + 'Color'], style.color);
    const size = (mini ? 35 : 58) * style.scale * scale;
    const texture = sprites.get(kind)!;
    const sprite = gui.quads(1, texture, kind === 'player' ? 5 : 3);
    const image = texture.image as { width?: number; height?: number } | undefined;
    const ratio = (image?.width || 1) / (image?.height || 1);
    const w = size * Math.min(1, ratio);
    const h = size * Math.min(1, 1 / ratio);
    sprite.rect(0, -w / 2, -h / 2, w, h);
    sprite.color(0, own.has(texture) ? color : '#ffffff');
    sprite.commit();
    const label = m.label && allowLabels ? ctx.text.create({
      text: m.label, size: (mini ? 1.9 : 2.8) * block.k, align: 'center', font, color: '#fff8e6',
    }) : null;
    let textWidth = 0;
    let textHeight = 0;
    if (label) {
      const fit = Math.min(1, (mini ? 117 : 250) * block.k / Math.max(1, label.width));
      textWidth = fit * label.width / block.k;
      textHeight = fit * label.height / block.k;
      label.object.scale.setScalar(fit);
      gui.put(label.object, 0, 0, 6);
    }
    return { point, kind, visibility, size, color, style, sprite, label, textWidth, textHeight, moving: i === leader };
  });

  // 标签先试图标下侧，再试上侧，避开可见图标和先放好的文字。
  const placed: Array<{ x: number; y: number; w: number; h: number }> = [];
  return {
    update(t: number, view: { x: number; y: number; w: number; h: number }, walk: Point & { angle: number }, u: number, alpha: number) {
      gui.root.visible = alpha > 0;
      placed.length = 0;
      // 先算完本帧所有标记的透明度，避免尚未探索到的宝箱挡住排在前面的名字。
      const projected = entries.map(({ moving, point, size, kind, visibility }) => {
        const p = projectMarker(layout, view, moving ? walk : point, size);
        const discovered = kind === 'chest' && route.nodes.length
          ? visibility.strength * Math.max(0, Math.min(1, 1 + (u - visibility.first) / 0.052)) : 1;
        p.alpha = alpha * p.alpha * discovered;
        return p;
      });
      entries.forEach((entry, i) => {
        const { moving, sprite, size, style, label, textWidth, textHeight } = entry;
        const p = projected[i]!;
        const wave = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI / style.period + i * 1.7);
        const a = p.alpha;
        sprite.object.position.set(p.x * block.k, -p.y * block.k, entry.kind === 'player' ? 5 : 3);
        sprite.object.rotation.z = moving ? walk.angle : 0;
        sprite.object.scale.setScalar(0.98 + 0.1 * wave);
        sprite.object.visible = a > 0;
        sprite.setOpacity(a * (0.82 + 0.18 * wave));
        const hw = block.width / 2;
        const hh = block.height / 2;
        const room = -roundRectDistance(p.x - hw, p.y - hh, hw, hh, layout.corner);
        const spread = Math.min(size * (1.15 + wave * 0.36), Math.max(0, room));
        glows.rect(i, p.x - spread, p.y - spread, spread * 2, spread * 2);
        glows.color(i, entry.color, a * (0.48 + 0.42 * wave));
        if (!label) return;
        label.object.visible = false;
        label.object.position.set(0, 0, 6);
        label.setOpacity(a);
        if (a <= 0) return;
        const x = Math.min(block.width - textWidth / 2 - 6, Math.max(textWidth / 2 + 6, p.x));
        for (const sign of [1, -1]) {
          const y = p.y + sign * (size * 0.59 + textHeight / 2);
          const d = roundRectDistance(Math.abs(x - hw) + textWidth / 2, Math.abs(y - hh) + textHeight / 2, hw, hh, layout.corner);
          if (d > -5) continue;
          if (projected.some((other, j) => {
            if (j === i || other.alpha <= 0) return false;
            const r = entries[j]!.size * 0.55;
            return Math.abs(x - other.x) < r + textWidth / 2 && Math.abs(y - other.y) < r + textHeight / 2;
          })) continue;
          if (placed.some((box) => Math.abs(x - box.x) < (box.w + textWidth) / 2 + 5 && Math.abs(y - box.y) < (box.h + textHeight) / 2 + 4)) continue;
          label.object.position.set(x * block.k, -y * block.k, 6);
          label.object.visible = true;
          placed.push({ x, y, w: textWidth, h: textHeight });
          break;
        }
      });
      glows.commit();
    },
    dispose() {
      glows.dispose();
      for (const { sprite } of entries) sprite.dispose();
      for (const tex of own) tex.dispose();
    },
  };
}
