// C110 裂隙铸字。字面、轮廓和挤出侧壁在初始化时一次建好。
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
    const depth=num(p.depth,10);
    const row0=extrudedTitle(ctx,{
      text:str(p.headline,'').toUpperCase(),font:fontOf(p.headlineFont),width:265,height:41,depth:depth,
      top:rgbOf(p.headlineTop,'#FFFFFF'),bottom:rgbOf(p.headlineBottom,'#FDFDFD'),side:rgbOf(p.headlineSide,'#656565'),
      outline:'#060407',rim:0.8,gap:num(p.splitGap,6)*.35,
    });
    row0.group.position.set(0,-9,0);
    root.add(row0.group);
    const row1=extrudedTitle(ctx,{
      text:str(p.kicker,'').toUpperCase(),font:fontOf(p.kickerFont),width:132,height:18,depth:depth*.5,
      top:rgbOf(p.kickerTop,'#FF37FE'),bottom:rgbOf(p.kickerBottom,'#CB00C6'),side:rgbOf(p.kickerSide,'#690071'),
      outline:'#060407',rim:0.4,
    });
    row1.group.position.set(0,23,-35);
    root.add(row1.group);
    // 以整行中心作消失点。裂隙为零时两段共享同一个变换。
    for (const row of [row0,row1]) {
      row.group.rotation.x = -.17;
      for (const {object,center} of row.letters) {
        for (const part of object.children) {
          part.matrixAutoUpdate = false;
          part.matrix.elements[4] = -center * .00152;
        }
      }
    }
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(16,'sound','volume');
    cue(40,'secondSound','secondVolume');
    cue(342,'exitSound','exitVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        root.visible=t>win.in.start&&t<win.out.end;
        root.scale.setScalar(k*exitScale(f));
        for(const row of [row0,row1]){
          row.letters.forEach(({object},i)=>{
            const a=pose(f,i,row.letters.length);
            object.position.y=a.rise*(row===row0 ? 1 : .92)+Math.sin(i*7)*a.jolt*2;
            object.rotation.z=a.roll;
            object.scale.set(a.scale*1.065, a.scale, a.scale);
          });
        }
      },
      dispose(){row0.dispose(); row1.dispose();},
    };
  },
};
export default template;
