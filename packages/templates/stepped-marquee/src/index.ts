// C109 阶面题牌。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { cast } from './cast';
import { SEG, bevelGain, highlight, pose } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);
    const depth=num(p.depth,12);
    const row0=cast(ctx,{
      text:str(p.headline,'').toUpperCase(),font:fontOf(p.headlineFont),width:280,height:42,depth,flecks:.04,
      top:rgbOf(p.headlineTop,'#B7A59E'),bottom:rgbOf(p.headlineBottom,'#BEA9A2'),side:rgbOf(p.headlineSide,'#171619'),
      outline:'#101013',rim:3,
    });
    root.add(row0.group);
    const row1=cast(ctx,{
      text:str(p.kicker,'').toUpperCase(),font:fontOf(p.kickerFont),width:296,height:48,depth,
      top:rgbOf(p.kickerTop,'#D60000'),bottom:rgbOf(p.kickerBottom,'#FF0000'),side:rgbOf(p.kickerSide,'#161819'),
      outline:'#141517',rim:2.55,
    });
    // 下排在前，横穿时遮住后排字脚。最厚预设也保留层间空隙。
    row1.group.position.z=depth*1.25+2;
    root.add(row1.group);
    root.scale.setScalar(k);
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(16,'sound','volume');
    cue(251,'secondSound','secondVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        const a=pose(f);
        root.visible=t>win.in.start&&t<win.out.end&&a.visible;
        row0.place(a.headline, highlight(f, false), p.motionBlur === false ? 1 : bevelGain(f, false));
        row1.group.visible=a.showKicker;
        row1.place(a.kicker, highlight(f, true), p.motionBlur === false ? 1 : bevelGain(f, true));
      },
      dispose(){row0.dispose(); row1.dispose();},
    };
  },
};
export default template;
