// 四幅可替换的封面远景。每个场景只画远处的环境，人物、道具、建筑全由文档生成。
import { clamp, clouds, rgb, type V } from './blocks';
import { type Light, mix } from './light';

function highlands(p: Light) {
  const field = clouds(411), mist = clouds(649);
  // 分级等高线和植被共用一张高度场，水面、浅滩、树冠按格子取整；云层独立取样。
  p.fill((x, y) => {
    const u = Math.floor(x / 3) / 61, v = Math.floor(y / 3) / 56;
    const h = field(u, v), shade = field(u * 9, v * 9);
    const tier = Math.floor(h * 21);
    const light = field(u + 0.017, v + 0.017) * 21 < tier ? 0.24 : 0;
    const ground: V = h < 0.39 ? mix([10, 84, 163], [39, 195, 222], clamp((h - 0.31) * 12))
      : h < 0.403 ? [255, 224, 155] : mix([15, 66, 69], [165, 222, 76], clamp(0.4 + light + (shade - 0.48) * 2 + (0.47 - h)));
    const air = mix(ground, [135, 197, 242], 0.18 + y / 3800);
    const cloud = mist(x / 173, y / 103);
    const silver = mix([168, 199, 237], [255, 255, 255], clamp((cloud - 0.54) * 7 + 0.2));
    return mix(air, silver, clamp((cloud - 0.48) * 5.6 + (y - 225) / 1650));
  });
  p.glow(491, 270, 433, 353, 0xc4fff3, 0.36);
}

function lagoon(p: Light) {
  const waves = clouds(1791);
  const r = p.rng;
  p.fill((x, y) => {
    if (y < 172) {
      const mist = waves(x / 215, y / 70);
      const sky = mix([10, 119, 245], [191, 247, 255], y / 172);
      return mix(sky, [255, 255, 255], clamp((mist - 0.54) * 8) * 0.88);
    }
    const d = (y - 172) / 368;
    const u = Math.floor(x / 3) * 3, v = Math.floor(y / 2) * 2;
    const wave = waves(u / 69, v / (6 + d * 25));
    const reef = waves(u / 160, v / 91);
    const sea = mix([0, 70, 190], [8, 231, 221], clamp(0.06 + d * 0.72 + (reef - 0.5) * 0.81 + (wave - 0.5) * 0.48));
    return mix(sea, [180, 240, 255], 0.35 * (1 - d) ** 8 + clamp((wave - 0.66) * 4) * 0.45);
  });
  p.glow(184, 112, 285, 251, 0xfffba3, 0.48);
  p.glow(184, 112, 68, 68, 0xffffe3, 0.97);
  for (let i = 0; i < 750; i++) {
    const d = r(), x = r() * 960, y = 173 + d * 362;
    const glint = Math.exp(-Math.abs(x - 184) / (30 + 238 * d));
    p.rect(x, y, (0.2 + d) * (3 + 27 * r()), 1 + 2.3 * d, 0xeaffff, 0.09 + 0.69 * glint);
    if (r() < 0.05) p.spark(x, y, 4 + 12 * r(), 0xe4ffff, 0.35 + glint * 0.55);
  }
}

function midnight(p: Light) {
  const gas = clouds(2563), r = p.rng;
  p.fill((x, y) => {
    const u = x / 165, v = y / 138;
    const k = gas(u, v);
    const haze = gas(u + k * 1.7, v + k * 1.8);
    const t = clamp((haze - 0.25) * 1.1 + k * 0.4 - 0.19);
    return mix([3, 3, 15], x < 400 ? [20, 55, 125] : [84, 22, 111], t * t);
  });
  p.glow(455, 238, 549, 380, 0x521b98, 0.42);
  for (let i = 0; i < 950; i++) {
    const x = r() * 960, y = r() * 540;
    const color = i % 3 === 0 ? 0x7effff : 0xfbdcff;
    if (i < 70) p.spark(x, y, 1 + r() * 7, color, 0.48 + 0.5 * r());
    else p.rect(x, y, 1, 1, color, 0.2 + 0.73 * r());
  }
}

function spectrum(p: Light) {
  const colors = [0x6d31ff, 0xf9298f, 0xff4225, 0xffb820, 0x7df340, 0x00d9fb, 0x2465f3].map(rgb);
  const noise = clouds(713), r = p.rng;
  p.fill((x, y) => {
    const u = clamp((x + (y - 270) * 0.19) / 960) * (colors.length - 1);
    const i = Math.min(Math.floor(u), colors.length - 2);
    const base = mix(colors[i]!, colors[i + 1]!, u - i);
    const haze = noise(x / 140, y / 88);
    return mix([16, 4, 40], base, clamp(0.48 + 0.7 * haze - 0.28 * (y / 540) ** 2));
  });
  for (let i = 0; i < 130; i++) {
    const x = r() * 1120;
    p.streak(x, 0, x - 104, 545, 1 + 11 * r() ** 3, 0xe2feff, 0.03 + r() * 0.21);
  }
  for (let i = 0; i < 130; i++) p.spark(r() * 960, r() * 500, 1 + 10 * r(), 0xffffff, r());
  p.glow(483, 195, 512, 277, 0xfff5bb, 0.56);
}

export const PANORAMAS = { highlands, lagoon, midnight, spectrum };
