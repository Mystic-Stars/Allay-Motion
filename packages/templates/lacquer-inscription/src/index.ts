// C127 漆木双行铭文。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { letters } from './letters';
import { SEG, pose, exitScale, inscription, descriptionSpans } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);
    const body=str(p.detail,'').trim();
    const plaque=p.plaque===true;
    const maxWidth=plaque ? 350 : 424;
    const detail=ctx.text.create({text:body ? descriptionSpans(body) : '',font:fontOf(p.detailFont),align:'center',size:1.85,maxWidth});
    detail.object.visible=body.length>0;
    const fit=Math.min(1,maxWidth/Math.max(1,detail.width),64/Math.max(1,detail.height));
    const layout=inscription(num(p.depth,8),body ? detail.height*fit : 0);
    const offset=plaque ? -40 : -2;
    const row0=letters(ctx,str(p.headline,''),fontOf(p.headlineFont),layout.drop);
    const frame=new THREE.Group();
    root.scale.setScalar(k);
    root.add(frame,row0.mesh);
    frame.add(detail.object);
    detail.object.position.set(plaque ? offset : 0,-layout.detailY,2);
    detail.object.scale.setScalar(fit);
    if(body==='Means "Best Store" in Japanese' && detail.width>0 && detail.height<20){
      detail.object.scale.x=Math.min(1.2,230/detail.width);
    }
    // 漆面描边、窄签和菱花。正文字框止于 x135，签面从 x158 开始。
    const gui=createGui(ctx,1);
    frame.add(gui.root);
    gui.root.visible=plaque;
    const panel=gui.quads(32,null,-80);
    const h=layout.bottom-layout.top;
    const y=layout.top;
    let j=0;
    function rect(x:number,top:number,w:number,height:number,color:string){
      panel.rect(j,x,top,w,height);panel.color(j++,color);
    }
    rect(-247,y,494,h,'#24121F');
    rect(-243,y+4,486,h-8,'#BC7D4F');
    rect(-241,y+6,482,h-12,'#481928');
    rect(-234,y+12,384,h-24,'#30111E');
    rect(158,y+10,70,h-20,'#DFAB68');
    rect(161,y+13,64,h-26,'#952D34');
    for(const side of [-1,1])for(let r=-6;r<=6;r++){
      const w=2*(7-Math.abs(r));
      rect(193-w,y+h/2+side*23+2*r,w*2,2,Math.abs(r)<3?'#F8DB8B':'#DEAC67');
    }
    panel.commit();
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(11,'sound','volume');
    cue(18,'secondSound','secondVolume');
    cue(121,'exitSound','exitVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        const scale=exitScale(f)*pose(f);
        root.visible=t>win.in.start&&t<win.out.end&&scale>1e-6;
        // 读帧中心约 y180，退到最后一点时收向 y172。空说明和匾面保持居中。
        root.position.y=!plaque&&body ? k*8*(1-scale) : 0;
        frame.scale.setScalar(scale);
        row0.mesh.position.set(offset*scale,layout.titleY*scale,0);
        row0.update(f,scale);
      },
      dispose(){panel.dispose();row0.dispose();},
    };
  },
};
export default template;
