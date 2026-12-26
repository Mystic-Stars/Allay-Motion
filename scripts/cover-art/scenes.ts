// 可整张换成用户截图的布景。远近山脊用不同步长，近景留出给玩家、建筑和标题的位置。
import { clamp, clouds, rgb, shade } from './blocks';
import { Light, mix, packed } from './light';
import { PANORAMAS } from './panoramas';

const SKY = {
  valley: [0x0358bc, 0x54caff, 0xffefac, 0x277645],
  sunset: [0x322975, 0xe6508b, 0xffc053, 0x674196],
  clouds: [0x0063e8, 0x25c9ff, 0xc7faff, 0x65b5eb],
  ice: [0x081442, 0x194887, 0x3af8df, 0x16487e],
  forest: [0x053d74, 0x23b4cc, 0xfff7a2, 0x177458],
} as const;

type Sky = keyof typeof SKY;

function daylight(p: Light, id: Sky) {
  const [high, mid, low, land] = SKY[id];
  const a = rgb(high), b = rgb(mid), c = rgb(low);
  const sunset = id === 'sunset', ice = id === 'ice', sky = id === 'clouds';
  const r = p.rng;
  const noise = clouds(113 + id.length);
  const silver = rgb(sunset ? 0xffd18a : 0xffffff);
  const front = rgb(sunset ? 0x8a426c : ice ? 0x1c5791 : 0xb5e4ff);
  const haze = rgb(sunset ? 0xf16f76 : 0xe2f6ff);
  p.fill((x, y) => {
    const q = clamp(y / (sky ? 511 : 330));
    const color = q < 0.7 ? mix(a, b, q / 0.7) : mix(b, c, (q - 0.7) / 0.3);
    if (ice) return mix(color, [91, 255, 213], Math.pow(clamp(1 - Math.abs(y / 220 - 0.47 - 0.28 * Math.sin(x / 83))), 4) * (0.31 + 0.05 * Math.sin(x)));
    const u = x / 145, v = y / 99;
    const n = noise(u, v);
    const height = n + 0.18 * Math.cos(1.9 * u + 0.59 * v) + (sky ? 0.065 : 0);
    const cloud = clamp((height - 0.51) * 4.8);
    const rim = clamp((height - 0.48) * 8);
    const lit = mix(silver, front, clamp((height - 0.58) * 2.3 + y * 0.0007));
    const paint = mix(mix(color, haze, rim * 0.27), lit, cloud * 0.9);
    return mix(paint, sky ? [201, 248, 255] : b, clamp((y - 313) / 275));
  });
  const sunX = sunset ? 307 : sky ? 802 : 605, sunY = sunset ? 193 : sky ? 127 : 167;
  p.glow(sunX, sunY, 402, 342, ice ? 0x6bd8ff : 0xffeda5, ice ? 0.2 : 0.59);
  p.glow(sunX, sunY, 161, 159, 0xffffbb, 0.87);
  p.glow(sunX, sunY, 78, 78, 0xfffce5, 0.94);
  if (sky) return;
  for (let d = 0; d < 5; d++) {
    const step = 6 + d * 2;
    const mountain = packed(mix(rgb(land), [12, 32, 60], d * 0.21));
    const mist = ice ? 0x79dafa : sunset ? 0xffb88d : 0x96eaff;
    let val = 0;
    for (let x = 0; x <= 960; x += step) {
      val = 0.78 * val + r() * 20 - 10;
      const hill = 236 + 47 * d + Math.sin(x / 107 + 1.84 * d) * 48 + 24 * Math.sin(x / 51 - 2 * d) + Math.cos(x / 27) * 12;
      const y = step * Math.round((hill + val - 96 * Math.abs(x - 480) / 480) / step);
      p.rect(x, y, step, 600, shade(mountain, 0.88 + r() * 0.2));
      p.rect(x, y, step, 4 + d * 2, ice || (y < 144 && !sunset) ? 0xe4faff : shade(mountain, 1.4));
      if (d > 0 && r() < 0.27) {
        const s = 0.8 + d * d * 0.13 + r();
        p.rect(x - s, y - s * 18, 3 * s, s * 21, shade(mountain, 0.53));
        for (let j = 0; j < 4; j++) {
          const w = (3 + j * 2) * s;
          p.rect(x - w, y + (j * 4 - 24) * s, w * 2 + s, 5 * s, shade(mountain, 1.26 - j * 0.12));
        }
      }
    }
    p.rect(0, 0, 960, 540, mist, 0.06 - d * 0.01);
    p.glow(490, 370, 870, 310, mist, 0.34 - d * 0.05);
  }
  if (id === 'valley' || id === 'forest') {
    for (let row = 0; row < 12; row++) {
      const y = 355 + row * row * 1.5, w = 18 + row * 6;
      for (let x = -w * r(); x < 960; x += w) {
        const dye = r() * 0.33 + x / 2100;
        p.rect(x, y, w, 80, shade(row < 9 ? 0x77ad2c : 0x418725, 0.83 + dye));
        for (let g = 0; g < 7; g++) p.rect(x + r() * w, y + r() * 16, w * 0.24, 1.2 + r() * 2, r() < 0.5 ? 0xd7ee44 : 0x1d6725, 0.46);
      }
    }
  }
  p.glow(sunX, 239, 538, 419, sunset ? 0xff934e : ice ? 0x47eebb : 0xffea96, 0.27);
}

function clash(p: Light) {
  const noise = clouds(4034);
  p.fill((x, y) => {
    const edge = x - 480 + (y - 270) * 0.27;
    const cold = edge < 0;
    const u = (x - (cold ? 252 : 697)) / 420, v = (y - 213) / 354;
    const distance = Math.sqrt(u * u + v * v);
    const gas = noise(x / 111, y / 111);
    const cloud = noise(x / 72 + gas * 1.79, y / 75 - gas * 1.68);
    const energy = clamp(1.13 - distance + (gas - 0.5) * 0.65 + (cloud - 0.5) * 0.53);
    const low = cold ? mix([5, 5, 36], [8, 81, 193], energy * 1.5) : mix([25, 3, 19], [213, 16, 24], energy * 1.41);
    return mix(low, cold ? [162, 251, 255] : [255, 195, 25], clamp((energy - 0.47) * 1.84));
  });
  const r = p.rng;
  for (let i = 0; i < 255; i++) {
    const x = r() * 960, y = r() * 540;
    p.streak(x, y, x + 23 * r(), y - 36 * r(), 0.7 + r() * 3.5, x < 480 ? 0xabfeff : 0xffc745, 0.27 + 0.64 * r());
  }
  p.streak(563, -45, 249, 1118, 14, 0x100a1c, 1);
}

function cave(p: Light, hot: boolean) {
  const r = p.rng, base = hot ? 0x7f2534 : 0x332681;
  const a = rgb(hot ? 0xff5903 : 0x00cce2), b = rgb(hot ? 0x481130 : 0x111453);
  p.fill((x, y) => mix(a, b, clamp((Math.abs(x - 548) + 1.22 * Math.abs(310 - y)) / 620)));
  for (let i = 0; i < 4; i++) {
    const w = 16 + i * 10;
    for (let x = 0; x < 960; x += w) {
      const k = Math.abs(x - 525) / 520;
      const t = 46 + (365 + r() * 100) * k * k * k + 82 * r() - 36 * i;
      const floor = 392 - (130 + r() * 156) * k ** 3 + i * 32 + r() * 28;
      const wall = shade(base, (1 - i * 0.27) * (r() * 0.55 + 0.65));
      p.rect(x, 0, w, t, wall);
      p.rect(x, t - w * 1.6, 5, w * 1.6, hot ? 0xff7641 : 0x7463dd, 0.48);
      p.rect(x, floor, w, 460, wall);
      p.rect(x, floor, w, 7, hot ? 0xf65716 : 0x26849c, 0.74);
      if (r() < 0.11 && i < 2) {
        p.rect(x, t, 3, floor - t, hot ? 0xffdb1b : 0x6bb7ff, 0.59);
        p.glow(x + 2, floor, 106, 119, hot ? 0xffaa00 : 0x9653ff, 0.93);
      }
    }
  }
  p.glow(568, 259, 390, 321, hot ? 0xff8a04 : 0x25fff3, 0.79);
  for (let i = 0; i < 240; i++) p.spark(r() * 960, r() * 540, 1 + r() * 6, hot ? 0xffce36 : 0x97fffc, r());
}

function workshop(p: Light) {
  const r = p.rng;
  for (let j = 0; j < 7; j++) for (let i = 0; i < 12; i++) {
    const x = i * 80, y = j * 80;
    p.rect(x, y, 80, 80, 0x161326);
    p.rect(x + 2, y + 2, 77, 77, shade(0x493e52, 0.72 + r() * 0.42));
    p.rect(x + 4, y + 4, 73, 6, 0x787193);
    p.rect(x + 8, y + 12, 64, 61, 0x252236);
    for (let k = 0; k < 9; k++) p.rect(x + 9 + r() * 42, y + 15 + r() * 52, 20, 6, 0x5a4a5d, 0.32);
    if ((i + j * 3) % 5 === 0) {
      p.rect(x + 34, y + 13, 12, 58, 0xff241e);
      p.rect(x + 12, y + 35, 56, 12, 0xff241e);
      p.glow(x + 40, y + 40, 102, 102, 0xff2e10, 0.75);
    }
  }
  p.glow(585, 237, 510, 513, 0xff900a, 0.61);
}

export const SCENES = ['valley', 'sunset', 'clash', 'workshop', 'cavern', 'clouds', 'ice', 'forest', 'volcano', 'highlands', 'lagoon', 'midnight', 'spectrum'] as const;
export function scene(id: typeof SCENES[number], height: number) {
  const p = new Light(height, 256 + id.charCodeAt(1));
  if (id === 'clash') clash(p);
  else if (id === 'workshop') workshop(p);
  else if (id === 'cavern' || id === 'volcano') cave(p, id === 'volcano');
  else if (id === 'highlands' || id === 'lagoon' || id === 'midnight' || id === 'spectrum') PANORAMAS[id](p);
  else daylight(p, id);
  p.vignette(0.53);
  return p.img;
}
