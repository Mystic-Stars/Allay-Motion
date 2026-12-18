import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 573，60 fps。白色标语在第 48 帧才显全，随后还有约两像素的回摆。
export const SEG = { inStart: 0, inEnd: 55, outStart: 138, outEnd: 177 };

export function exitScale(f:number) {
  return lerpKeys([[138,1],[140,1.006],[144,1.037],[148,1.082],[152,1.098],[155,1.1],
    [159,1.082],[161,1.068],[163,1.042],[165,1.004],[166,.982],[167,.953],[168,.92],
    [169,.88],[170,.833],[171,.775],[172,.702],[173,.61],[174,.48],[175,.314],[176,.16],[177,0]],f);
}

// 主行由左至右翻开，尚未出现的字留在右端的暗面之后。
export function pose(f:number,i:number,count:number) {
  const progress = count > 1 ? i/(count-1) : .5;
  const age = f + 3 - 21*progress;
  const left = lerpKeys([[0,242],[3,231],[6,203],[9,172],[12,140],[15,110],[18,86],
    [20,75],[23,68],[25,68],[28,70],[32,75],[36,78],[42,78],[55,77]],f);
  const right = lerpKeys([[0,342],[2,349],[3,371],[5,381],[7,398],[8,401],[9,439],[11,451],
    [12,475],[14,488],[16,511],[17,515],[18,529],[19,548],[20,556],[22,566],[25,572],
    [29,569],[33,565],[36,562],[40,561],[55,562]],f);
  const active = Math.min(count, 1+Math.floor((f+3.5)*(count-1)/21));
  const span = Math.min(1.04,(right-left)/485);
  const opening = Math.min(1,(f+3)/21);
  const unit = 485/Math.max(1,count);
  const start = left+unit/2-320;
  const end = right-unit/2-320;
  const unfold = start+(end-start)*Math.min(1,progress/Math.max(opening,.01));
  const captionAge = f-26-21*progress;
  const captionLeft = lerpKeys([[26,288],[31,281],[35,272],[40,260],[45,250],[51,247],[55,250]],f);
  return {
    span, active: i<active, unfold,
    tilt:lerpKeys([[-1,.42],[0,.28],[3,.16],[7,-.045],[11,0]],age),
    caption:lerpKeys([[-.5,0],[0,.78],[1,1.09],[3,1]],captionAge),
    captionTilt:lerpKeys([[-.5,.44],[1,.2],[3,-.04],[6,0]],captionAge),
    captionShift:captionLeft-250,
  };
}

// 下排以三个字块的上边缘采样。第一字先露出，末字到第 29 帧才到达最低点。
const fronts = [
  [[15,147],[16,169],[17,184],[18,199],[19,213],[20,223],[21,230],[22,234],[24,237],[26,234],[29,227],[32,220],[37,215],[42,215],[48,218],[55,218]],
  [[17,147],[18,177],[19,194],[20,201],[21,210],[22,220],[23,228],[24,233],[26,237],[28,236],[31,230],[35,221],[41,216],[48,218],[55,218]],
  [[19,147],[20,163],[21,179],[22,193],[23,205],[24,211],[25,221],[26,229],[27,233],[29,237],[32,234],[35,227],[39,219],[44,215],[49,216],[55,218]],
] as const;

export function glass(f:number,i:number,count:number) {
  const rank=count>1 ? 2*i/(count-1) : 1;
  const a=Math.min(1,Math.floor(rank)), t=rank-a;
  const top=(1-t)*lerpKeys(fronts[a]!,f)+t*lerpKeys(fronts[a+1]!,f);
  return { top, visible:f>=15.5+rank*2 };
}

export function badgeSize(width:number,height:number) {
  const scale=22/Math.max(width,height,1);
  return {width:width*scale,height:height*scale};
}

export function bevel(center:number) {
  const slope=-center*.00156;
  return {slope,back:-slope*.79};
}
