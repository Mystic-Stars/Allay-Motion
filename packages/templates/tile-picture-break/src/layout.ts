// C297，参考片 367，坐标按 640 × 360 量取。
import { lerpKeys } from '../../_lib/src/ref-track';

export const SEG = { inStart: 1, inEnd: 52, outStart: 63, outEnd: 112 };
export const CUES = [18, 64];
export const SIZE = [284, 160] as const;
// 第 82 帧逐行取两片间的透明段中点，扣除整体水平位移。
export const SEAM = [[0,-10],[0.15,-5],[0.31,-22],[0.47,4],[0.56,-6],[0.61,1],[0.70,-10],[0.86,4],[1,-11]] as const;
export function pose(f: number, spread: number) {
  const y = lerpKeys([[0,300],[1,276],[3,238],[5,214],[8,187],[12,165],[16,149],[24,126],[32,113],[40,105],[48,101],[54,100],[62,100],[63,94],[64,95],[66,102],[70,99],[72,105],[80,117],[90,149],[98,193],[104,242],[108,288],[110,315],[112,355]], f);
  const gap = lerpKeys([[62,0],[64,7],[66,11],[72,18],[80,24],[92,31],[110,37]], f) * spread / 33;
  const shake = lerpKeys([[62,0],[64,9],[66,10],[69,3],[72,11],[74,10],[92,15],[110,17]], f);
  const gray = lerpKeys([[64,0],[67,0.55],[70,1]], f);
  return { y, gap, shake, gray, angle: gap * 0.0018, visible: f < 112 };
}
