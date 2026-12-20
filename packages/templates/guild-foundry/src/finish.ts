import type { SetupContext } from '@allay/template-sdk';
import { extrudedTitle, type LetterStyle } from '../../_lib/src/extruded-title';

const faceFragment = `
varying vec3 vPoint,vInk;
uniform vec3 uTop,uBottom;
uniform bool uGlass;
uniform float uHeight,uDepth;
void main(){
  vec3 c=vInk;
  if(vPoint.z>-.05){
    float t=clamp(.5-vPoint.y/uHeight,0.,1.);
    float x=vPoint.x;
    float facet=fract((x-t*34.)/83.+.4);
    float glint=smoothstep(.48,.49,facet)*(1.-smoothstep(.73,.74,facet));
    vec2 cell=floor(vec2(x/8.,t*13.));
    float grain=fract(dot(cell,vec2(.3247,.5639)));
    if(uGlass){
      float blue=smoothstep(.28,1.,t);
      c=mix(uTop,uBottom,blue);
      c.r=mix(uTop.r,uBottom.r,smoothstep(.03,.65,t));
      c.g=mix(uTop.g,uBottom.g,smoothstep(.17,.81,t));
      c=mix(c,vec3(.65,1.,1.),glint*(.11+.19*(1.-t)));
      if(grain>.94)c=mix(c,vec3(1.),.1);
    }else{
      float band=step(.74,t);
      c=mix(uTop,uBottom,.14*t+.86*band);
      c.g*=band;
      c.b*=.69+.31*step(.41,fract(cell.x*.217));
      c.b+=.22*glint;
      c.r*=.91+.09*step(.27,grain);
      if(grain>.935)c=mix(c,vec3(.98,.2,.64),.43);
    }
  }
  if(!uGlass && vPoint.z<=-.05){
    // 正面下沿到挤出底边由酒红压到暗紫，保留参数设定的侧面色。
    float y=clamp((-vPoint.y-uHeight*.5+3.)/max(1.,uDepth*.79+6.),0.,1.);
    c*=mix(vec3(1.13,1.,1.1),vec3(.36,.54,.7),y);
  }
  gl_FragColor=vec4(c,1.);
}`;

export function jewel(ctx:SetupContext, style:LetterStyle, glass:boolean) {
  const row=extrudedTitle(ctx,style), T=ctx.THREE;
  const material=new T.ShaderMaterial({
    vertexColors:true, side:T.DoubleSide,
    uniforms:{uTop:{value:new T.Color(style.top)},uBottom:{value:new T.Color(style.bottom)},
      uHeight:{value:style.height},uDepth:{value:style.depth},uGlass:{value:glass}},
    vertexShader:`varying vec3 vPoint,vInk;
      void main(){vPoint=position; vInk=color; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:faceFragment,
  });
  const owned:{dispose():void}[]=[material];
  for(const {object} of row.letters){
    const face=object.children[0];
    if(!(face instanceof T.Mesh))continue;
    face.material=material;
    const geometry:InstanceType<typeof T.BufferGeometry> = face.geometry;
    const vertices=geometry.getAttribute('position');
    if(!vertices || !('setXY' in vertices) || vertices.itemSize!==3)continue;
    let w=0;
    for(let i=0;i<vertices.count;i++)if(vertices.getZ(i)===0)w=Math.max(w,Math.abs(vertices.getX(i))*2);
    if (!glass) {
      // 将公开字形每个格的前后描边连起来，封住背面收窄后从下方透出的缝。
      const points:number[]=[];
      const triangles:number[]=[];
      const shade=new T.Color(style.side);
      for(let i=0;i+7<vertices.count;i+=4){
        if(Math.abs(vertices.getZ(i)+.08)>.001 || Math.abs(vertices.getZ(i+4)+style.depth+.08)>.001)continue;
        const base=points.length/3;
        for(let j=0;j<8;j++)points.push(vertices.getX(i+j),vertices.getY(i+j),vertices.getZ(i+j));
        for(let j=0;j<4;j++){
          const a=base+j,b=base+(j+1)%4;
          triangles.push(a,b,a+4,b,b+4,a+4);
        }
      }
      const walls=new T.BufferGeometry();
      walls.setAttribute('position',new T.BufferAttribute(new Float32Array(points),3));
      const colors=new T.BufferAttribute(new Float32Array(points.length),3);
      for(let i=0;i<colors.count;i++)colors.setXYZ(i,shade.r,shade.g,shade.b);
      walls.setAttribute('color',colors);
      walls.setIndex(triangles);
      object.add(new T.Mesh(walls,material));
      owned.push(walls);
      // 正面只扩墨，不扩大轮廓，保留字孔。每格四角按本格中心向外推。
      for(let i=0;i+3<vertices.count;i+=4){
        if(vertices.getZ(i)!==0 || vertices.getZ(i+2)!==0)continue;
        const dx=Math.min(1.55,Math.abs(vertices.getX(i+1)-vertices.getX(i))*.2);
        const dy=Math.min(1,Math.abs(vertices.getY(i+2)-vertices.getY(i))*.14);
        for(let j=0;j<4;j++){
          vertices.setXY(i+j,
            vertices.getX(i+j)+(j===0||j===3?-dx:dx),
            vertices.getY(i+j)+(j<2?dy:-dy));
        }
      }
    }
    // 柔影在本字背后，字块未翻开时连同它隐藏。
    const h=style.height+style.depth*.79;
    const mesh=new T.PlaneGeometry(w+40,h+40);
    const shadow=new T.ShaderMaterial({transparent:true,depthWrite:false,
      uniforms:{uSize:{value:new T.Vector2(w,h)}},
      vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 vUv; uniform vec2 uSize;
        void main(){vec2 d=abs(vUv-.5)*(uSize+40.)-uSize*.5;
        float dist=length(max(d,0.))+min(max(d.x,d.y),0.);
        gl_FragColor=vec4(.002,.001,.006,.58*(1.-smoothstep(-2.,20.,dist)));}`,
    });
    const drop=new T.Mesh(mesh,shadow);
    drop.position.set(0,-style.depth*.395,-style.depth-2);
    object.add(drop);
    owned.push(mesh,shadow);
  }
  return {group:row.group, letters:row.letters, dispose(){row.dispose();for(const item of owned)item.dispose();}};
}
