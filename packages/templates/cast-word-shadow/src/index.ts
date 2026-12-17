// C122 侧铸浮字。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { SEG, pose, exitScale, sideDepth } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);

    const slant=num(p.slant,14);
    const row0=extrudedTitle(ctx,{
      text:str(p.headline,'').toUpperCase(),font:fontOf(p.headlineFont),width:439,height:66,depth:sideDepth(num(p.depth,15),slant),
      top:rgbOf(p.headlineTop,'#E8FF9C'),bottom:rgbOf(p.headlineBottom,'#60FF13'),side:rgbOf(p.headlineSide,'#294F0B'),
      outline:'#060407',rim:3.4,
    });
    row0.group.position.set(-3,16,0);
    row0.group.rotation.x=-slant*Math.PI/180;
    for (const {object,center} of row0.letters) {
      for (const part of object.children) {
        part.matrixAutoUpdate=false;
        part.matrix.elements[4]=-center*.00043;
      }
    }
    root.add(row0.group);
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(6,'sound','volume');
    cue(123,'secondSound','secondVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        root.visible=t>win.in.start&&t<win.out.end;
        root.scale.setScalar(k*exitScale(f));
        row0.letters.forEach(({object,center},i)=>{
          const a=pose(f,i,row0.letters.length);
          object.position.set(center*a.width,a.y,0);
          object.scale.set(a.size*1.065,a.size,a.size);
          object.visible=a.size>0;
        });
      },
      dispose(){row0.dispose();},
    };
  },
};
export default template;
