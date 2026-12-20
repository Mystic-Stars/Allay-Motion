import { lerpKeys } from '../../_lib/src/ref-track';

// f220 仍有薄烟，保留该帧，f221 清空。
export const SEG = { inStart: 1, inEnd: 80, outStart: 197, outEnd: 220 };
export const CUES = [7, 49, 75, 197];
export const STREAKS = { count: 39, radius: 314, length: 31, span: 53, speed: 2.8, width: .57 };

export function shot(f: number) {
  const scale = lerpKeys([[1,.43],[10,.4],[25,.365],[40,.343],[50,.35],[60,.36],[66,.406],[70,.458],[80,.586],[90,.716],[100,.803],[110,.876],[120,.913],[145,.967],[175,.997],[190,1]], f);
  const spread = lerpKeys([[1,.024],[5,.1],[10,.189],[20,.286],[25,.325],[30,.367],[40,.42],[50,.444],[60,.452],[70,.506],[80,.657],[90,.774],[100,.852],[110,.899],[130,.945],[145,.976],[175,1]], f);
  const center = lerpKeys([[1,302],[12,312],[25,320],[55,320],[75,325],[90,328],[145,333],[190,334]], f);
  const mid = lerpKeys([[1,186],[25,186],[50,188],[70,190],[90,197],[145,202],[190,203]], f);
  const color = lerpKeys([[56,0],[64,.14],[66,.28],[70,.55],[76,.94],[80,1]], f);
  const title = lerpKeys([[4,0],[10,.23],[25,.68],[38,1]], f);
  const titleWidth = lerpKeys([[4,106],[25,111],[50,115],[66,160],[80,236],[90,291],[110,342],[130,359],[190,360]], f);
  const subtitle = lerpKeys([[8,0],[12,.067],[20,.30],[30,.54],[40,.857],[46,1]], f);
  const opacity = lerpKeys([[0,0],[1,.244],[2,.497],[3,.746],[4,1],[215,1],[218,.55],[219,.32],[220,.2],[221,0]], f);
  const aperture = lerpKeys([[0,188],[1,227],[2,277],[3,316],[4,350],[5,372],[6,394],[8,435],[10,480],[13,550]], f);
  // 烟从左下、中央下方和右侧包抄，参考片的上左角最后消失。
  const smokeAge = lerpKeys([[197,0],[198,1],[201,3.5],[203,5.6],[205,7.5],[208,10.4],[211,13.7],[215,18.1],[220,23]], f);
  const smoke = lerpKeys([[SEG.outStart,0],[200,.09],[203,.22],[205,.34],[207,.48],[210,.66],[215,.83],[219,.98],[220,.995],[221,1]], f);
  const light = lerpKeys([[1,.04],[10,.12],[25,.37],[45,.91],[60,.83],[70,.88],[89,1],[110,.78],[145,1],[190,.74]], f);
  return { scale, spread, center, mid, color, title, titleWidth, subtitle, opacity, aperture, smoke, smokeAge, light };
}

// 近景前的九个落点是固定的。前一名还在回落时，对侧下一名已经开始弹入。
const entries = [27,18,9,1,1,5,13,22,31];
const startingX = [232,255,272,296,320,343,364,386,406];
const heightsAtRest = [37,39,44,42,45,42,40,37,35];
// 九人版沿前后错开的弧线站位。变更人数时按同一条曲线等距取样。
const offsets = [-205,-161,-116,-54,14,74,121,170,203];
const heights = [99,108,116,126,134,117,110,100,92];
export function slot(f: number, i: number, count: number, p = shot(f)) {
  const u = count === 1 ? 4 : i * 8 / (count - 1);
  const sample = (list: number[]) => {
    const a = Math.floor(u);
    return list[a]! + (list[Math.min(a + 1, 8)]! - list[a]!) * (u - a);
  };
  const depth = 4 - Math.abs(u - 4);
  const start = Math.round(sample(entries));
  const age = f - start;
  const pop = start === 1
    ? lerpKeys([[1, .73], [2, .95], [4, 1.12], [7, 1.19], [10, 1.05], [12, 1]], f)
    : lerpKeys([[-.5, 0], [0, .46], [1, .94], [2, 1.09], [4, 1.19], [6, 1.16], [8, 1.04], [10, 1]], age);
  const approach = lerpKeys([[40, 0], [53, .23], [63, .6], [80, 1]], f);
  const farX = sample(startingX);
  const x = farX + (p.center + sample(offsets) * p.spread - farX) * approach;
  const y = p.mid - Math.abs(u - 4) * 1.5 * p.scale * approach;
  const farHeight = sample(heightsAtRest);
  const height = (farHeight + (sample(heights) * p.scale - farHeight) * approach) * pop * Math.min(1, 9 / count);
  const yaw = sample([-8,-3,-28,9,-4,6,11,2,13]) * approach + 3 * Math.sin((f - 62) * .033 + i * 1.28);
  return { x, y, height, yaw, z: depth * 13, start, visible: f >= start - .5 };
}
