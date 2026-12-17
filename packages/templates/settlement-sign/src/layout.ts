import { lerpKeys } from '../../_lib/src/ref-track';

// 参考片 239，60 fps，左上角为原点，按 640 × 360 量。
export const SEG = { inStart: 0, inEnd: 41, outStart: 102, outEnd: 121 };

export function exitScale(f:number) {return lerpKeys([[102, 1], [108, 0.98], [111, 0.93], [114, 0.85], [117, 0.69], [119, 0.47], [120, 0.3], [121, 0]],f);}

export function pose(f:number,i:number,count:number){
  const age=f-i*11/Math.max(count-1,1);
  return {width:lerpKeys([[0,0],[6,.54],[11,.85],[16,1.08],[22,1.03],[31,1]],f),
    tilt:lerpKeys([[0,-.74],[5,.18],[10,0]],age),
    size:lerpKeys([[0,0],[3,1.15],[10,1]],age),
    lower:lerpKeys([[14,0],[18,.67],[25,1.27],[34,1.1],[41,1]],age)};
}

// 短名保留全高。超过单行的最小字宽时，按完整字素均分两行。
export function signRows(name:string){
  const chars=Array.from(new Intl.Segmenter('en',{granularity:'grapheme'}).segment(name),g=>g.segment);
  const mid=Math.ceil(chars.length/2);
  return chars.length>16 ? [chars.slice(0,mid).join(''),chars.slice(mid).join('')] : [name];
}

// 两侧柱头之间留给副标的净宽固定，柱宽不拉伸文字。
export function lintel(width:number) {
  const inner=107;
  return {inner, outer:inner+width, cap:inner+width+4};
}
