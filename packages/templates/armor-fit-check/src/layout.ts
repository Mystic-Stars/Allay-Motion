import { lerpKeys } from '../../_lib/src/ref-track';
import { armorOf, type ArmorSlot } from '../../_lib/src/controls/armor';
import type { ArmorPiece } from '@allay/template-sdk';

// f0 和 f239 是透明端点，退出动画在 f238 留下最后一线背板。
export const SEG = { inStart: 1, inEnd: 75, outStart: 200, outEnd: 238 };
export const CUES = [10,25,55,220];
export const SLOTS = ['head','chest','legs','feet'] as const;
export const KEYS = ['helm','chest','legs','feet'];

export function wearable(id:string, slot:ArmorSlot, dye:string): ArmorPiece | undefined {
  if(id==='minecraft:elytra'&&slot==='chest')return 'elytra';
  const piece=armorOf(id);
  if(!piece || piece.slot!==slot)return;
  const m=piece.material;
  if(m==='leather')return {material:'leather',color:dye};
  if(m==='iron'||m==='gold'||m==='diamond'||m==='netherite'||m==='chainmail'||m==='copper'||m==='turtle_scute')return m;
  return;
}

export function pose(f:number){
  const width=lerpKeys([[7,0],[8,1.5],[10,6],[11,11],[12,16],[13,26],[14,36],[15,48],[16,58],[17,68],[18,76],[20,94],[25,126],[30,152],[35,166],[40,183],[45,190],[55,204],[65,210],[80,212],[150,212],[170,212],[180,211],[190,207],[200,202],[210,192],[215,184],[220,174],[225,157],[230,131],[234,113],[238,98],[239,0]],f);
  const top=lerpKeys([[8,84],[10,80],[15,68],[20,56],[25,49],[30,45],[35,43],[45,40],[60,39],[75,37],[90,34],[105,31],[120,29],[135,30],[150,33],[175,35],[190,37],[200,40],[210,47],[220,61],[230,89],[235,112],[239,123]],f);
  const x=lerpKeys([[8,319],[65,319],[90,320.5],[120,322.5],[150,320.5],[170,319.5],[205,319],[235,320]],f);
  // f236–238 背板下沿保持在 y257 附近，让波浪从上方收口。
  const scale=Math.min(1,lerpKeys([[8,.62],[10,.67],[15,.75],[20,.86],[35,.95],[60,1],[170,1],[180,.99],[190,.975],[200,.95],[210,.903],[220,.818],[225,.743],[230,.618],[235,.516],[236,.497],[238,.478],[239,.44]],f));
  const spread=lerpKeys([[72,0],[75,3],[78,7],[80,18],[82,26],[84,30],[87,33],[90,34],[95,35],[110,36]],f);
  const base=lerpKeys([[89,0],[90,4],[92,12],[94,68],[95,96],[96,116],[98,150],[100,171],[102,186],[105,201],[110,216],[118,223]],f);
  const bottom=lerpKeys([[12,122],[15,122],[16,123],[17,126],[18,130],[19,134],[20,139],[21,148],[22,156],[23,165],[24,175],[25,186],[27,204],[30,230],[35,258],[40,278],[45,293],[50,304],[55,310],[60,316],[62,340]],f);
  const reveal=lerpKeys([[77,320],[78,302],[80,257],[82,216],[84,178],[86,154],[88,140],[90,129],[94,107],[99,91]],f);
  const cut=lerpKeys([[200,-10],[202,40],[205,50],[210,68],[215,92],[220,125],[224,158],[227,189],[230,221],[231,229],[232,236],[233,242],[234,246],[235,249],[236,251],[237,253],[238,255],[239,280]],f);
  const angle=lerpKeys([[15,0],[55,-.004],[90,.008],[120,.026],[150,.006],[170,-.002],[215,0]],f);
  const borderShift=lerpKeys([[8,0],[12,1.6],[22,1],[84,1],[120,2.4],[133,2.4],[150,1.6],[180,.4],[200,0]],f);
  const slide=lerpKeys([[8,0],[90,.3],[112,1.5],[130,1.5],[150,.5],[184,0]],f);
  const slotShift=lerpKeys([[10,0],[35,-1],[65,-1],[100,-.8],[130,-.8],[150,-1.4],[175,-1],[220,0]],f);
  return {width,scale,x,top,spread,base,bottom,reveal,cut,angle,borderShift,slide,slotShift,visible:f>=7.5&&f<SEG.outEnd+.5};
}

export function letter(f:number,index:number,row:number){
  const local=f-19-row*9-index*1.02;
  const settle=row===1?lerpKeys([[28,9],[40,11],[50,8],[60,4],[69,0]],f):0;
  return {opacity:lerpKeys([[0,0],[3,.2],[6,.74],[10,1]],local),drop:settle+lerpKeys([[0,39],[3,29],[6,11],[10,2],[14,0]],local),
    scale:lerpKeys([[19,.62],[25,1.1],[30,1.33],[48,1.34],[55,1.29],[60,1.15],[65,1.075],[76,1]],f)};
}
