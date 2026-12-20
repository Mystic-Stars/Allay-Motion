import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 224，60 fps。640 × 360 下先扣掉不随字面缩小的两侧黑边，再按阅读宽度归一化。
// 引擎计入首末端点。f128 留一个黑点，f129–143 是原片已有的空尾。
export const SEG = { inStart: 1, inEnd: 49, outStart: 106, outEnd: 142 };

export function visibleAt(t: number, fps: number, duration: number, f: number) {
  return Math.min(t, duration - t) * fps > .5 && f < 128.5;
}

// 从方笔正面的横竖边分开量收分。纵向略有透视，不能把每行都压成等高。
export function projectFace(x: number, y: number) {
  return { x: x * (1 - .000495 * y), y: y + .74 - .00062 * y * y };
}
const ENTER = [
  [1,102],[2,124],[3,146],[4,167],[5,184],[6,200],[7,214],[8,226],[9,237],[10,246],
  [11,255],[12,263],[13,271],[14,277],[15,284],[16,290],[18,300],[20,309],[22,317],[24,323],
  [26,329],[28,335],[30,339],[32,343],[34,346],[36,350],[38,352],[41,354],[44,356],
  [46,358],[49,359],[52,360],
] as const;
const EXIT = [
  [107,360],[108,359],[109,358],[110,357],[111,355],[112,352],[113,349],[114,344],
  [115,339],[116,331],[117,323],[118,313],[119,300],[120,285],[121,265],[122,241],
  [123,206],[124,158],[125,95],[126,47],[127,22],[128,12],[129,11],
] as const;

export function pose(f: number) {
  return Math.min(1, Math.max(0, f)) * (lerpKeys(ENTER, f) - 11) / 349;
}

export function exitScale(f: number) {
  return (lerpKeys(EXIT, f) - 11) / 349;
}

// 第二字相对底线晚展开，退场时不再收一次。
export function secondScale(f: number) {
  return lerpKeys([[1,.55],[3,.69],[5,.79],[8,.88],[11,.94],[15,.975],[21,1]], f);
}

// 斜带中心与字面中线的交点，以标题中心为原点。首尾放到字面外。
export function shineX(f: number) {
  return lerpKeys([[47,73],[52,138],[55,177],[58,217],[61,258],[64,299],[67,338],
    [70,377],[73,416],[76,452],[79,487],[82,519],[85,556],[87,580]], f) - 318;
}

export function descriptionSpans(body: string) {
  return body.split(/("[^"\n]+")/).filter(Boolean).map(text => ({
    text, color: text.length > 2 && text.startsWith('"') && text.endsWith('"') ? '#FFDB45' : '#FFFFFF',
  }));
}

// 主字面高 79，空说明时将含侧壁的整个字块居中。多行说明给描边和阴影留出间隔。
export function inscription(depth: number, height: number) {
  const drop = depth * 2.83;
  const titleY = height > 0 ? 20 : drop / 2;
  const detailY = Math.max(57.5, 39.5 + drop + 7 + height / 2 - titleY);
  const top = -titleY - 56;
  const bottom = height ? detailY + height / 2 + 14 : 56 + drop - titleY;
  return { titleY, detailY, top, bottom, drop };
}
