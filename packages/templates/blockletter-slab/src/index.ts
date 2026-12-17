// C309 厚体字坯。字面、轮廓和挤出侧壁在初始化时一次建好。
import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { extrudedTitle } from '../../_lib/src/extruded-title';
import { SEG, pose, exitScale, faceAngle } from './layout';

const template: TemplateModule = {
  setup(ctx){
    const {params:p,stage,THREE}=ctx;
    const d=refDurations(SEG);
    const win=overlayWindows(stage.fps,num(p.inDuration,d.inDuration),num(p.hold,d.hold),num(p.outDuration,d.outDuration));
    const root=new THREE.Group();ctx.scene.add(root);
    const k=Math.min(stage.width/640,stage.height/360);

    const row0=extrudedTitle(ctx,{
      text:str(p.line,''),font:fontOf(p.lineFont),width:337,height:50,depth:num(p.depth,18)*.56,
      top:rgbOf(p.lineTop,'#EB23E4'),bottom:rgbOf(p.lineBottom,'#EB07D2'),side:rgbOf(p.lineSide,'#550447'),
      outline:rgbOf(p.lineSide,'#550447'),rim:0.65,
    });
    row0.group.position.set(0,7,0);
    root.add(row0.group);
    const tilt=num(p.tilt,10);
    // 共用几何，逐字保留独立的不透明度。只改变侧墙背端，字孔仍沿原墨迹。
    const faces=row0.letters.map(({object})=>{
      const material=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,side:THREE.DoubleSide});
      for(const part of object.children){
        if(part instanceof THREE.Mesh)part.material=material;
        part.matrixAutoUpdate=false;
      }
      return material;
    });
    function cue(f:number,key:string,gain:string){
      const id=p[key];
      if(typeof id==='string')ctx.audio.cue(id,timeAtRef(f,win,SEG),{gain:num(p[gain],.32)});
    }
    cue(12,'sound','volume');
    cue(31,'secondSound','secondVolume');
    cue(223,'exitSound','exitVolume');
    return {
      duration:win.duration,
      update(t){
        const f=refFrameAt(t,win,SEG);
        root.visible=t>win.in.start&&t<win.out.end;
        root.scale.setScalar(k*exitScale(f));
        row0.group.rotation.x=faceAngle(f,tilt);
        row0.letters.forEach(({object,center},i)=>{
          const a=pose(f,i,row0.letters.length);
          object.position.set(center*a.stretch,a.y,0);
          object.visible=a.opacity>0;
          object.scale.set(a.size,a.size*a.height,a.size);
          faces[i]!.opacity=a.opacity;
          for(const part of object.children){
            part.matrix.elements[9]=-.79*(1-a.depth);
            part.matrix.elements[10]=a.depth;
          }
        });
      },
      dispose(){for(const face of faces)face.dispose();row0.dispose();},
    };
  },
};
export default template;
