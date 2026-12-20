import { bannerAt } from '../../_lib/src/banner-track';
import { lerpKeys } from '../../_lib/src/ref-track';

// 旗杆和折线沿用 540 高的轨迹，镜头横移和字面按 360 高实测。
export function hallPose(f: number) {
  const p = bannerAt(f);
  const center = lerpKeys([[12,316],[70,316],[82,316.45],[100,317.65],[115,317.9],
    [159,317.7],[213,317.7],[228,316.5],[240,316]], f);
  const rod = p.rod * 2 / 3 - lerpKeys([[18,0],[52,.1],[70,.5],[100,.65],[213,.65],[228,0]],f);
  const scoreY = rod - 49.15;
  return { center, rod, scoreY, fold: p.fold * 2 / 3, alpha: p.alpha,
    visible: Math.round(f) >= 12 && Math.round(f) <= 240 };
}

export function scoreWidth(value: number) {
  return Array.from(String(value)).reduce((w, n) => w + (n === '1' ? 26.5 : 43.8), -3.2);
}
