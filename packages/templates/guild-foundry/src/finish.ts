import type { SetupContext } from '@allay/template-sdk';
import { extrudedTitle, type LetterStyle } from '../../_lib/src/extruded-title';

const faceFragment = `
varying vec3 vPoint,vInk;
uniform vec3 uTop,uBottom;
uniform bool uGlass;
uniform float uHeight;
void main(){
  vec3 c=vInk;
  if(vPoint.z>-.001){
    float t=clamp(.5-vPoint.y/uHeight,0.,1.);
    float x=vPoint.x;
    float facet=fract((x-t*34.)/83.+.4);
    float glint=smoothstep(.48,.49,facet)*(1.-smoothstep(.73,.74,facet));
    vec2 cell=floor(vec2(x/8.,t*13.));
    float grain=fract(dot(cell,vec2(.3247,.5639)));
    if(uGlass){
      float blue=smoothstep(.28,1.,t);
      c=mix(uTop,uBottom,blue);
      c.r=mix(uTop.r,uBottom.r,smoothstep(.04,.83,t));
      c.g=mix(uTop.g,uBottom.g,smoothstep(.27,.86,t));
      c=mix(c,vec3(.65,1.,1.),glint*(.11+.19*(1.-t)));
      if(grain>.94)c=mix(c,vec3(1.),.1);
    }else{
      float band=step(.74,t);
      c=mix(uTop,uBottom,.41*t+.59*band);
      c.b*=.69+.31*step(.41,fract(cell.x*.217));
      c.b+=.27*glint;
      c.r*=.91+.09*step(.27,grain);
      if(grain>.935)c=mix(c,vec3(.98,.2,.64),.43);
    }
  }
  gl_FragColor=vec4(c,1.);
}`;

export function jewel(ctx:SetupContext, style:LetterStyle, glass:boolean) {
  const row=extrudedTitle(ctx,style), T=ctx.THREE;
  const material=new T.ShaderMaterial({
    vertexColors:true, side:T.DoubleSide,
    uniforms:{uTop:{value:new T.Color(style.top)},uBottom:{value:new T.Color(style.bottom)},
      uHeight:{value:style.height},uGlass:{value:glass}},
    vertexShader:`varying vec3 vPoint,vInk;
      void main(){vPoint=position; vInk=color; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:faceFragment,
  });
  const owned:{dispose():void}[]=[material];
  for(const {object} of row.letters){
    const face=object.children[0];
    if(!(face instanceof T.Mesh))continue;
    face.material=material;
    const vertices=face.geometry.getAttribute('position');
    if(!vertices)continue;
    let w=0;
    for(let i=0;i<vertices.count;i++)if(vertices.getZ(i)===0)w=Math.max(w,Math.abs(vertices.getX(i))*2);
    // 柔影在本字背后，字块未翻开时连同它隐藏。
    const h=style.height+style.depth*.79;
    const mesh=new T.PlaneGeometry(w+40,h+40);
    const shadow=new T.ShaderMaterial({transparent:true,depthWrite:false,
      uniforms:{uSize:{value:new T.Vector2(w,h)}},
      vertexShader:`varying vec2 vUv; void main(){vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 vUv; uniform vec2 uSize;
        void main(){vec2 d=abs(vUv-.5)*(uSize+40.)-uSize*.5;
        float dist=length(max(d,0.))+min(max(d.x,d.y),0.);
        gl_FragColor=vec4(.002,.001,.006,.76*(1.-smoothstep(-5.,19.,dist)));}`,
    });
    const drop=new T.Mesh(mesh,shadow);
    drop.position.set(0,-style.depth*.395,-style.depth-2);
    object.add(drop);
    owned.push(mesh,shadow);
  }
  return {group:row.group, letters:row.letters, dispose(){row.dispose();for(const item of owned)item.dispose();}};
}
