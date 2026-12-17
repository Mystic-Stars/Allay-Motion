// C175 守关者档案，参考片 379 的帧号，从零开始。坐标以 640 × 360 左上角为原点。
import { lerpKeys } from '../../_lib/src/ref-track';
export const SEG = {
  inStart: 1,
  inEnd: 47,
  outStart: 191,
  outEnd: 242
};
export const CUES = [6, 16, 212, 230] as const;
export function pose(f: number) {
  const open = lerpKeys([[1, 0], [3, 36], [6, 86], [9, 177], [12, 280], [15, 362], [18, 425], [21, 473], [24, 511], [30, 567], [36, 606], [42, 634], [47, 660], [191, 650], [198, 619], [205, 578], [213, 511], [219, 427], [223, 345], [226, 254], [228, 179], [230, 105], [233, 35], [234, 0]], f);
  return {
    open,
    yaw: 1.4 * Math.sin(f * .037)
  };
}
