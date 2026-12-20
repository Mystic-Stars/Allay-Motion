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
      text:str(p.line,''),font:fontOf(p.lineFont),width:338.6,height:50,depth:num(p.depth,18)*.56,
      top:rgbOf(p.lineTop,'#EB37EE'),bottom:rgbOf(p.lineBottom,'#E805D0'),side:rgbOf(p.lineSide,'#58044D'),
      outline:rgbOf(p.lineSide,'#58044D'),rim:0.5,
    });
    row0.group.position.set(0,7.6,0);
    root.add(row0.group);
    const tilt=num(p.tilt,10);
    // 共用几何，逐字保留独立的不透明度。只改变侧墙背端，字孔仍沿原墨迹。
    const faces=row0.letters.map(({object})=>{
      let capHeight=0;
      const material=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,side:THREE.DoubleSide});
      for(const part of object.children){
        part.matrixAutoUpdate=false;
        if(!(part instanceof THREE.Mesh))continue;
        part.material=material;
        // 只提亮正面上沿的顶点，保留字孔、下沿与原本的侧墙颜色。
        const geometry=part.geometry as InstanceType<typeof THREE.BufferGeometry>;
        const xyz=geometry.getAttribute('position'),rgb=geometry.getAttribute('color');
        if(xyz instanceof THREE.BufferAttribute && rgb instanceof THREE.BufferAttribute){
          const top=new Map<number,number>();
          for(let j=0;j<xyz.count;j+=4){
            if(xyz.getZ(j)!==0 || xyz.getZ(j+2)!==0)continue;
            const x=xyz.getX(j);
            capHeight=Math.max(capHeight,xyz.getY(j)+25);
            top.set(x,Math.max(top.get(x)??-Infinity,xyz.getY(j)));
          }
          for(let j=0;j<xyz.count;j+=4){
            if(xyz.getZ(j)!==0 || xyz.getZ(j+2)!==0 || top.get(xyz.getX(j))!==xyz.getY(j))continue;
            for(const v of [j,j+1]){
              rgb.setXYZ(v,.3+.7*rgb.getX(v),.3+.7*rgb.getY(v),.3+.7*rgb.getZ(v));
            }
          }
        }
      }
      return {material,capHeight};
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
        root.visible=t>win.in.start&&t<win.out.end&&f<228;
        root.scale.setScalar(k*exitScale(f));
        row0.group.rotation.x=faceAngle(f,tilt);
        row0.letters.forEach(({object,center},i)=>{
          const a=pose(f,i,row0.letters.length);
          const face=faces[i]!;
          // 小写首字的墨高只有约五格，起跳时保持轮廓高度，避免重复压扁。
          const compact=i===0 && face.capHeight>0 && face.capHeight<40;
          const lift=compact ? Math.max(0,Math.min(1,(12-f)/4)) : 0;
          object.position.set(center*a.stretch,a.y+7*lift,0);
          object.visible=a.opacity>0;
          object.scale.set(a.size,a.size*(compact?1:a.height),a.size);
          face.material.opacity=a.opacity;
          for(const part of object.children){
            part.matrix.elements[9]=-.79*(1-a.depth);
            part.matrix.elements[10]=a.depth;
          }
        });
      },
      dispose(){for(const face of faces)face.material.dispose();row0.dispose();},
    };
  },
};
export default template;
