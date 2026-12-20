// C142 翻板字台。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { finish } from './finish';
import { SEG, goldPose, letterPose } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);

    const row0=finish(ctx,{
      text:str(p.headline,'').toUpperCase(),font:fontOf(p.headlineFont),width:466,height:62,depth:24,
      top:rgbOf(p.headlineTop,'#B5B5B5'),bottom:rgbOf(p.headlineBottom,'#FFFFFF'),side:rgbOf(p.headlineSide,'#181818'),
      outline:'#0D0B0D',rim:1.65,
    },false);
    root.add(row0.group);
    const row1=finish(ctx,{
      text:str(p.subtitle,'').toUpperCase(),font:fontOf(p.subtitleFont),width:544,height:62,depth:29.5,
      top:rgbOf(p.subtitleTop,'#F6A53F'),bottom:rgbOf(p.subtitleBottom,'#FCEE75'),side:rgbOf(p.subtitleSide,'#100C04'),
      outline:'#211504',rim:1.75,
    },true);
    for (const {object} of row1.letters) object.scale.x=1.035;
    root.add(row1.group);
    root.scale.setScalar(k);
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(7,'sound','volume');
    cue(27,'secondSound','secondVolume');
    cue(161,'exitSound','exitVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        root.visible=t>win.in.start&&t<win.out.end;
        const gold=goldPose(f);
        const rebound=num(p.rebound,9);
        row0.letters.forEach(({object,center},i)=>{
          const turn=letterPose(f,i,row0.letters.length,center,rebound);
          object.visible = turn.visible;
          object.position.set(turn.x,turn.y,-i*.35*(1-turn.blend));
          object.rotation.set(turn.pitch,turn.yaw,turn.roll);
          object.scale.set(turn.scale*(1.025+.12*turn.overlap),turn.scale,turn.scale*turn.depth);
        });
        row1.group.visible=gold.visible;
        row1.group.scale.set(gold.width,gold.height,gold.width);
        row1.group.position.set(gold.x,gold.y,3);
      },
      dispose(){row0.dispose(); row1.dispose();},
    };
  },
};
export default template;
