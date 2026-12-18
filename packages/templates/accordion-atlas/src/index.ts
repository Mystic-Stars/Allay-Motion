// C182 手风琴折图，舞台按 640 × 360 保持比例。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { timber } from './timber';
import { island } from '../../_lib/src/island';
import { mapPaper } from '../../_lib/src/map-paper';
import { SEG, pose, route, flap } from './layout';

const template: TemplateModule={
  async setup(ctx){
    const {params:p,stage}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const {sheet,u,unit}=await mapPaper(ctx,522,308,0,false);
    const terrain=u.uPhoto.value?null:island(ctx);
    if(terrain){
      u.uImage.value=terrain;
      u.uPhoto.value=true;
      u.uZoom.value=.955;
      u.uPan.value.x=6;
    }
    const wood=str(p.wood,'').trim();
    const plank=wood ? await ctx.resources.texture(wood,{optional:true}) : null;
    const board={uMap:{value:plank},uLoaded:{value:!!plank},uEdge:{value:0},uPhase:{value:0},uAngle:{value:0}};
    const corners={uTop:{value:new ctx.THREE.Vector2()},uInside:{value:new ctx.THREE.Vector2()},uBottom:{value:new ctx.THREE.Vector2()}};
    const back=shaderQuad(ctx,{fragment:timber,uniforms:{...board,...corners,uCorner:{value:false}},renderOrder:-610});
    const fold=shaderQuad(ctx,{fragment:timber,uniforms:{...board,...corners,uCorner:{value:true}},renderOrder:-590});
    const gui=createGui(ctx,1);
    gui.root.scale.setScalar(unit);
    const extra=Math.max(0,stage.height/(2*unit)-180);
    const markers=p.showRoute===true ? gui.quads(512,null,1) : null;
    function cue(frame:number,key:string,volume:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(frame,win,SEG),{gain:num(p[volume],.3)});
    }
    cue(35,'sound','volume');
    cue(98,'markSound','markVolume');
    cue(239,'lastSound','lastVolume');
    const x=(num(p.markX,.64)-.5)*480,y=(num(p.markY,.43)-.5)*264;
    const path=markers ? route(x,y) : [];
    const pin=rgbOf(p.pin,'#B72E21');
    u.uCount.value=num(p.folds,4);
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        gui.root.visible=sheet.mesh.visible=t>win.in.start&&t<win.out.end;
        const a=pose(f);
        // 竖屏在纸面上下多出的空间只补到出入画轨迹，静止位置不变。
        const paperY=a.y+extra*Math.sign(a.y)*Math.max(0,(Math.abs(a.y)-45)/280);
        let j=0;
        function rect(x:number,y:number,w:number,h:number,color:string){
          markers?.rect(j,x-w/2,y-h/2,w,h);markers?.color(j++,color);
        }
        back.mesh.visible=gui.root.visible;
        fold.mesh.visible=gui.root.visible && f>77 && f<105;
        if(fold.mesh.visible){
          const v=flap(f);
          const dy=paperY-a.y;
          corners.uTop.value.set(v.top[0]!,v.top[1]!+dy);
          corners.uInside.value.set(v.inside[0]!,v.inside[1]!+dy);
          corners.uBottom.value.set(v.bottom[0]!,v.bottom[1]!+dy);
        }
        board.uEdge.value=a.wood*(1+extra/180);
        board.uPhase.value=a.phase;
        board.uAngle.value=a.swing;
        sheet.mesh.visible=gui.root.visible&&f>77;
        sheet.mesh.position.x=unit*a.x;
        u.uPan.value.y=paperY;u.uFold.value=a.fold*.12;u.uTilt.value=a.tilt;
        gui.root.position.y=-unit*paperY;gui.root.rotation.z=a.tilt;
        if(markers && a.fold===0){
          for(const point of path) rect(point.x,point.y,3,3,'#FAD887');
          rect(x,y,14,14,'#34180D');rect(x,y,10,10,pin);rect(x,y,4,4,'#FFF3C6');
        }
        if(markers)while(j<512)markers.hide(j++);
        markers?.commit();
      },
      dispose(){terrain?.dispose();markers?.dispose();sheet.dispose();back.dispose();fold.dispose();},
    };
  },
};
export default template;
