// C118 字块弹簧。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { SEG, pose, exitScale } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);

    const row0=extrudedTitle(ctx,{
      text:str(p.headline,''),font:fontOf(p.headlineFont),width:340,height:58,depth:17,
      top:rgbOf(p.headlineTop,'#FFADDF'),bottom:rgbOf(p.headlineBottom,'#CC00DE'),side:rgbOf(p.headlineSide,'#44004D'),
      outline:'#78006F',rim:2,
    });
    row0.group.position.set(-2,12,0);
    for (const {object,center} of row0.letters) {
      for (const part of object.children) {
        part.matrixAutoUpdate=false;
        part.matrix.elements[4]=-center*.00062;
      }
    }
    root.add(row0.group);
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(3,'sound','volume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        root.visible=t>win.in.start&&t<win.out.end;
        root.scale.setScalar(k*exitScale(f));
        row0.letters.forEach(({object},i)=>{
          const a=pose(f,i,row0.letters.length,num(p.stagger,.067),num(p.bounce,28));
          object.position.y=a.y;
          object.scale.setScalar(a.spring);
          object.visible=a.spring>0;
        });
      },
      dispose(){row0.dispose();},
    };
  },
};
export default template;
