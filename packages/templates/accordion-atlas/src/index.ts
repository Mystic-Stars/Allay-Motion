// C182 手风琴折图，舞台按 640 × 360 保持比例。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { timber, paper } from './timber';
import { island } from '../../_lib/src/island';
import { coverUv, loadImage } from '../../_lib/src/channel-image';
import { boardAt, pageAt, SEG, pose, route, flap } from './layout';

const template: TemplateModule={
  async setup(ctx){
    const {params:p,stage}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const unit=Math.min(stage.width/640,stage.height/360);
    const image=await loadImage(ctx,p.map);
    const terrain=image ? null : island(ctx);
    const wood=str(p.wood,'').trim();
    const plank=wood ? await ctx.resources.texture(wood,{optional:true}) : null;
    const vector=()=>({value:new ctx.THREE.Vector2()});
    const board={uMap:{value:plank},uLoaded:{value:!!plank},uEdge:{value:0},uOrigin:vector(),uPeriod:{value:305},uAngle:{value:0}};
    const u={
      uImage:{value:image?.texture ?? terrain},uTerrain:{value:!!terrain},
      uCrop:{value:coverUv(image?.aspect ?? 1,486/278)},
      uUnit:{value:unit},uCorner:{value:false},uTop:vector(),uInside:vector(),uBottom:vector(),
      uCenter:vector(),uTilt:{value:0},uScale:{value:1},uFold:{value:0},uCount:{value:num(p.folds,4)},
    };
    const back=shaderQuad(ctx,{fragment:timber,uniforms:board,renderOrder:-610});
    const sheet=shaderQuad(ctx,{fragment:paper,uniforms:u,renderOrder:-600});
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
    return {
      duration:win.duration, cutTime:null,
      update(t){
        const f=refFrameAt(t,win,SEG);
        const a=pose(f);
        const panel=boardAt(f,a), page=pageAt(f,a);
        const active=t>win.in.start && t<win.out.end;
        back.mesh.visible=active && panel.visible;
        sheet.mesh.visible=gui.root.visible=active && page.visible;
        board.uEdge.value=panel.edge;
        board.uOrigin.value.set(panel.originX,panel.seam);
        board.uPeriod.value=panel.period;
        board.uAngle.value=panel.angle;
        // 折页离场后不让纸角或标记留在竖屏下方。
        const dy=extra*Math.sign(page.y)*Math.max(0,(Math.abs(page.y)-45)/280);
        const paperY=page.y+dy;
        u.uCorner.value=f<105;
        if(u.uCorner.value){
          const v=flap(f);
          u.uTop.value.set(v.top[0]!,v.top[1]!+dy);
          u.uInside.value.set(v.inside[0]!,v.inside[1]!+dy);
          u.uBottom.value.set(v.bottom[0]!,v.bottom[1]!+dy);
        }
        u.uCenter.value.set(page.x,paperY);
        u.uScale.value=page.magnification;
        u.uTilt.value=page.tilt;
        u.uFold.value=a.fold;
        gui.root.position.set(unit*page.x,-unit*paperY,0);
        gui.root.scale.setScalar(unit*page.magnification);
        gui.root.rotation.z=page.tilt;
        let j=0;
        function rect(x:number,y:number,w:number,h:number,color:string){
          markers?.rect(j,x-w/2,y-h/2,w,h);markers?.color(j++,color);
        }
        if(markers && a.fold===0){
          for(const point of path) rect(point.x,point.y,3,3,'#FAD887');
          rect(x,y,14,14,'#34180D');rect(x,y,10,10,pin);rect(x,y,4,4,'#FFF3C6');
        }
        if(markers)while(j<512)markers.hide(j++);
        markers?.commit();
      },
      dispose(){terrain?.dispose();markers?.dispose();sheet.dispose();back.dispose();},
    };
  },
};
export default template;
