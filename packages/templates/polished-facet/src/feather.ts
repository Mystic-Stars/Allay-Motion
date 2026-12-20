import type { SetupContext } from '@allay/template-sdk';

// 只改变这次展示的材质。羽轴取自羽毛本身的低亮度纹素，侧壁使用同一张贴图和网格的明暗。
export function dressFeather(ctx: SetupContext, model: InstanceType<SetupContext['THREE']['Object3D']>, blade: number, shaft: string) {
  const { THREE } = ctx;
  const materials: InstanceType<typeof THREE.ShaderMaterial>[] = [];
  const facing = { value: 1 };
  model.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const source = node.material;
    if (!(source instanceof THREE.MeshBasicMaterial) || !source.map || !node.geometry.getAttribute('color')) return;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        image: { value: source.map }, blade: { value: new THREE.Color(blade) },
        shaft: { value: new THREE.Color(shaft) }, facing,
      },
      vertexColors: true, transparent: true, side: source.side,
      vertexShader: `
        varying vec2 tex;
        varying float shade,depth;
        void main(){
          tex=uv;
          shade=color.r;
          depth=position.z;
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `
        uniform sampler2D image;
        uniform vec3 blade,shaft;
        uniform float facing;
        varying vec2 tex;
        varying float shade,depth;
        void main(){
          vec4 sampleColor=texture2D(image,tex);
          float wall=step(.00001,fwidth(depth));
          if(sampleColor.a<.1) discard;
          float level=dot(sampleColor.rgb,vec3(.2126,.7152,.0722));
          // 不描线。跟随资源包里的深色羽轴着色，低亮度外缘保留羽色。
          float spine=smoothstep(.14,.24,level)*(1.-smoothstep(.37,.45,level));
          float tip=smoothstep(.55,1.,(tex.x+tex.y)*.5);
          float faceLight=(.12+.52*level+.34*tip)*(.64+.36*facing);
          vec3 face=mix(blade*faceLight,shaft*(.89+.28*level),spine);
          vec3 side=blade*(.074+.057*shade+.045*tip);
          gl_FragColor=vec4(mix(face,side,wall),sampleColor.a);
          #include <colorspace_fragment>
        }`,
    });
    materials.push(material);
    node.material = material;
  });
  return {
    active: materials.length > 0,
    facing,
    dispose() { for (const material of materials) material.dispose(); },
  };
}
