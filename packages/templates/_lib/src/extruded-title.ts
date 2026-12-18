// 只读公开光栅。每格正面一四边形，只在与空白相邻的边建侧墙，避免串字内部的共面闪烁。
import type { FontStyle, SetupContext } from '@allay/template-sdk';

type Point = [number,number,number];
export interface LetterStyle {
  text: string;
  font: FontStyle;
  width: number;
  height: number;
  depth: number;
  top: string;
  bottom: string;
  side: string;
  outline: string;
  rim: number;
  gap?: number;
  flecks?: number;
}

export function extrudedTitle(ctx: SetupContext, style: LetterStyle) {
  const { THREE }=ctx;
  const group=new THREE.Group();
  const rng=ctx.random('letter-'+style.text);
  const glyphs=Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(style.text), ({ segment: text }) => {
    const bmp=ctx.text.rasterize({text,size:2,cells:2,font:{...style.font,shadow:false}});
    let l=bmp.width,r=-1,t=bmp.height,b=-1;
    for(let y=0;y<bmp.height;y++) for(let x=0;x<bmp.width;x++) if(bmp.data[y*bmp.width+x]){
      l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    }
    return {bmp,l,t,w:r<0?6:r-l+1,h:b<0?0:b-t+1};
  });
  const lines=Math.max(1,...glyphs.map(g=>g.h));
  const dx=style.width/Math.max(1,glyphs.reduce((s,g)=>s+g.w+1,0)-1);
  const dy=style.height/lines;
  const front=new THREE.Color(style.top),base=new THREE.Color(style.bottom);
  const shade=new THREE.Color(style.side),edge=new THREE.Color(style.outline);
  const material=new THREE.MeshBasicMaterial({vertexColors:true,side:THREE.DoubleSide});
  const geometries: InstanceType<typeof THREE.BufferGeometry>[]=[];
  let offset=-style.width/2;
  const letters=glyphs.map(({bmp,l,t,w,h})=>{
    const object=new THREE.Group();group.add(object);
    const center=offset+w*dx/2;
    offset+=(w+1)*dx;
    const vertices:number[]=[],colors:number[]=[],indices:number[]=[];
    function face(a:Point,b:Point,c:Point,d:Point,color:InstanceType<typeof THREE.Color>,v=1){
      const start=vertices.length/3;
      vertices.push(...a,...b,...c,...d);
      for(let i=0;i<4;i++)colors.push(color.r*v,color.g*v,color.b*v);
      indices.push(start,start+1,start+2,start,start+2,start+3);
    }
    const ink=(x:number,y:number)=>x>=0&&x<w&&y>=0&&y<h&&bmp.data[(y+t)*bmp.width+x+l]===1;
    const fault=Array.from({length:w},(_,x)=>Math.round(h*(.52+.13*Math.sin(x*.74)))+Math.floor(rng.range(-1,1)));
    const gap=style.gap??0;
    const upper=(x:number,y:number)=>y<fault[x]!;
    for(let y=0;y<h;y++) for(let x=0;x<w;x++) {
      if(!ink(x,y))continue;
      const empty=(a:number,b:number)=>!ink(a,b)||(gap>0&&upper(x,y)!==upper(a,b));
      const x0=(x-w/2)*dx,x1=x0+dx;
      const y0=(h-y-lines/2)*dy+(upper(x,y)?gap:-gap)/2,y1=y0-dy;
      const z=-style.depth, r=style.rim;
      const a:Point=[x0,y0,0],b:Point=[x1,y0,0],c:Point=[x1,y1,0],d:Point=[x0,y1,0];
      const aa:Point=[x0*.94-center*.055,y0-.79*style.depth,z],bb:Point=[x1*.94-center*.055,aa[1],z];
      const cc:Point=[bb[0],y1-.79*style.depth,z],dd:Point=[aa[0],cc[1],z];
      const tint=front.clone().lerp(base,(y+.5)/lines);
      const fleck=rng.range(0,1)<(style.flecks??0);
      if(fleck)tint.lerp(new THREE.Color('#FFFFFF'),.22);
      face(a,b,c,d,tint,empty(x,y-1)?1.17:1);
      face(aa,bb,cc,dd,shade,.6);
      if(empty(x-1,y))face(a,d,dd,aa,shade,1.12);
      if(empty(x+1,y))face(b,c,cc,bb,shade,.75);
      if(empty(x,y-1))face(a,b,bb,aa,shade,1.28);
      if(empty(x,y+1))face(c,d,dd,cc,shade);
      if(r>0){
        face([x0-r,y0+r,-.08],[x1+r,y0+r,-.08],[x1+r,y1-r,-.08],[x0-r,y1-r,-.08],edge);
        face([aa[0]-r,aa[1]+r,z-.08],[bb[0]+r,bb[1]+r,z-.08],[cc[0]+r,cc[1]-r,z-.08],[dd[0]-r,dd[1]-r,z-.08],edge);
      }
    }
    if(vertices.length){
      const geo=new THREE.BufferGeometry();geometries.push(geo);
      geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(vertices),3));
      geo.setAttribute('color',new THREE.BufferAttribute(new Float32Array(colors),3));
      geo.setIndex(indices);
      object.add(new THREE.Mesh(geo,material));
    }
    object.position.x=center;
    return {object,center};
  });
  return {group,letters,dispose(){for(const geo of geometries)geo.dispose();material.dispose();}};
}
