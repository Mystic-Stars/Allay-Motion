// C129 聚落门楣。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { SEG, pose, exitScale, signRows, lintel } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);

    const lines=signRows(str(p.world,'').toUpperCase());
    const rows=lines.map((text,i)=>{
      const two=lines.length===2;
      const row=extrudedTitle(ctx,{
      text,font:fontOf(p.worldFont),width:two?306:317,height:two?39:63,depth:two?13:31,
      top:rgbOf(p.worldTop,'#E000FB'),bottom:rgbOf(p.worldBottom,'#FC41FE'),side:rgbOf(p.worldSide,'#54007B'),
      outline:'#54007B',rim:two?2:5,flecks:.09,
      });
      row.group.position.set(0,two?73-54*i:39,-i*15);
      for(const {object,center} of row.letters)for(const part of object.children){
        part.matrixAutoUpdate=false;
        part.matrix.elements[4]=-center*(two?.00048:.00121);
      }
      root.add(row.group);
      return row;
    });
    const row1=extrudedTitle(ctx,{
      text:str(p.motto,'').toUpperCase(),font:fontOf(p.mottoFont),width:152,height:39,depth:8,
      top:rgbOf(p.mottoTop,'#FFFF42'),bottom:rgbOf(p.mottoBottom,'#FFAF12'),side:rgbOf(p.mottoSide,'#521C06'),
      outline:'#521C06',rim:4,
    });
    row1.group.position.set(0,-55,-35);
    root.add(row1.group);
    const gui=createGui(ctx,1);
    root.add(gui.root);
    const width=num(p.postWidth,24);
    const {inner,outer,cap}=lintel(width);
    const posts=gui.quads(16,null,-48);
    let slot=0;
    function plank(x:number,y:number,w:number,h:number,color:string) {
      posts.rect(slot,x,y,w,h); posts.color(slot++,color);
    }
    plank(-cap,24,cap*2,8,'#350E46');
    plank(-cap,24,cap*2,2,'#AC46A5');
    for (const side of [-1,1]) {
      const x=side<0 ? -outer : inner;
      plank(x,34,width,43,'#381544');
      plank(x+2,36,width-6,39,'#68316C');
      plank(x+3,36,2,39,'#9B538F');
      plank(x-4,30,width+8,8,'#381544');
      plank(x-3,31,width+5,3,'#C37A62');
      plank(x-2,74,width+4,7,'#35143D');
      plank(x-1,74,width+2,3,'#9F5984');
    }
    posts.commit();
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(12,'sound','volume');
    cue(22,'secondSound','secondVolume');
    cue(119,'exitSound','exitVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        root.visible=t>win.in.start&&t<win.out.end;
        root.scale.setScalar(k*exitScale(f));
        for(const row0 of rows)row0.letters.forEach(({object,center},i)=>{
          const a=pose(f,i,row0.letters.length);
          object.scale.set(a.size*(lines.length===1?1.093:1),a.size,a.size);
          object.rotation.z=a.tilt;
          object.position.x=center*a.width;
        });
        row1.letters.forEach(({object},i)=>{
          const a=pose(f,i,row1.letters.length*2);
          object.visible=a.lower>0;
          object.position.y=48*(1-a.lower);
        });
        const arrival=pose(f,0,1);
        gui.root.visible=arrival.lower>0;
        gui.root.scale.set(arrival.width,arrival.lower,1);
        gui.root.position.y=-81*(1-arrival.lower);
      },
      dispose(){posts.dispose(); for(const row of rows)row.dispose(); row1.dispose();},
    };
  },
};
export default template;
