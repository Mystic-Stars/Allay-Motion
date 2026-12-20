// C145 公会铸牌。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { createGui, fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { jewel } from './finish';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { SEG, pose, exitScale, badgeSize, bevel, glass } from './layout';

const template: TemplateModule = {
  async setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);
    const depth=num(p.depth,9);
    const id=str(p.badge,'').trim();
    const icon=id?await ctx.resources.texture(id,{optional:true}):null;
    const badge=icon?ctx.sprite.create(icon):null;
    if(badge&&icon){
      const image=icon.image;
      const size=image && typeof image==='object' && 'width' in image && 'height' in image &&
        typeof image.width==='number' && typeof image.height==='number'
        ? badgeSize(image.width,image.height) : badgeSize(1,1);
      badge.setSize(size.width,size.height);
      badge.object.position.set(-89,-15,6);
      root.add(badge.object);
    }
    const backing=createGui(ctx,1);
    root.add(backing.root);
    const row0=jewel(ctx,{
      text:str(p.guild,'').toUpperCase(),font:fontOf(p.guildFont),width:466,height:65,depth:depth*3.35,
      top:rgbOf(p.guildTop,'#EF0072'),bottom:rgbOf(p.guildBottom,'#F32C9B'),side:rgbOf(p.guildSide,'#340017'),
      outline:'#340017',rim:6,
    },false);
    row0.group.position.set(0,39,0);
    root.add(row0.group);
    for(const {object,center} of row0.letters)for(const part of object.children){
      part.updateMatrix();
      part.matrixAutoUpdate=false;
      const {slope,back}=bevel(center);
      part.matrix.elements[4]=slope;
      part.matrix.elements[8]=back;
    }
    const row1=jewel(ctx,{
      text:str(p.suffix,'').toUpperCase(),font:fontOf(p.suffixFont),width:214,height:53,depth:depth*.28,
      top:rgbOf(p.suffixTop,'#7FFFFB'),bottom:rgbOf(p.suffixBottom,'#0A36F6'),side:rgbOf(p.suffixSide,'#09152D'),
      outline:'#09152D',rim:1.25,
    },true);
    row1.group.position.set(1,0,-depth*3.35-2);
    const band=backing.quads(row1.letters.length,null,-depth*3.63-6);
    const side=rgbOf(p.suffixSide,'#09152D');
    for(let i=0;i<row1.letters.length;i++)band.color(i,side);
    for(const {object,center} of row1.letters){
      object.scale.x=1.055;
      for(const part of object.children){
        part.updateMatrix();
      part.matrixAutoUpdate=false;
        part.matrix.elements[4]=center*.0024;
      }
    }
    root.add(row1.group);
    const row2=extrudedTitle(ctx,{
      text:str(p.tagline,'').toUpperCase(),font:fontOf(p.taglineFont),width:140,height:15,depth:depth*.36,
      top:rgbOf(p.taglineTop,'#FFFFFF'),bottom:rgbOf(p.taglineBottom,'#E9E9E9'),side:rgbOf(p.taglineSide,'#121212'),
      outline:'#121212',rim:0.5,
    });
    row2.group.position.set(0,-14.5,5);
    root.add(row2.group);
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(11,'sound','volume');
    cue(35,'secondSound','secondVolume');
    cue(171,'exitSound','exitVolume');
    return {
      duration:win.duration,
      update(t){
        const f=Math.round(refFrameAt(t,win,SEG)*1e7)/1e7;
        root.visible=t>win.in.start/2&&t<win.out.end;
        root.scale.setScalar(k*exitScale(f));
        row0.letters.forEach(({object,center},i)=>{
          const a=pose(f,i,row0.letters.length);
          object.visible=a.active;
          const blend=Math.min(1,Math.max(0,(f-18)/5));
          object.position.x=a.unfold*(1-blend)+center*a.span*blend;
          object.position.z=-.1*i;
          object.rotation.z=a.tilt;
          object.scale.x=1.07;
        });
        row1.letters.forEach(({object},i)=>{
          const a=glass(f,i,row1.letters.length);
          object.visible=a.visible;
          object.position.y=180-a.top-26.5;
          // 在每枚蓝字之后补上伸出主行的深色部分。空格没有顶点，不留背景。
          const width=226/row1.letters.length;
          if(a.visible&&a.top>187&&object.children.length)band.rect(i,-112+i*width,10,width+.2,a.top-189);
          else band.hide(i);
        });
        band.commit();
        row2.letters.forEach(({object,center},i)=>{
          const a=pose(f,i,row2.letters.length);
          object.position.x=center+a.captionShift;
          object.rotation.z=a.captionTilt;
          object.scale.setScalar(a.caption);
          object.visible=a.caption>0;
        });
        if(badge)badge.object.visible=f>34;
      },
      dispose(){band.dispose();row0.dispose(); row1.dispose(); row2.dispose();},
    };
  },
};
export default template;
