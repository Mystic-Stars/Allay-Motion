import type { ItemHandle, SetupContext } from '@allay/template-sdk';

// 保留物品的挤出网格、贴图透明度和原来的面明暗。以源贴图的暖色与中性纹素区分弓臂、弓弦和金属件。
export function polishedBow(ctx: SetupContext, item: ItemHandle, own: { dispose(): void }[]): ItemHandle {
  const { THREE } = ctx;
  return {
    kind: item.kind,
    single(options) {
      const model = item.single(options);
      model.traverse(node => {
        if (!(node instanceof THREE.Mesh)) return;
        const source = node.material;
        if (!(source instanceof THREE.MeshBasicMaterial) || !source.map || !node.geometry.getAttribute('color')) return;
        const material = new THREE.ShaderMaterial({
          uniforms: { image: { value: source.map } },
          side: source.side, vertexColors: true, transparent: true,
          vertexShader: `
            varying vec2 tex;
            varying vec3 shade;
            void main(){
              tex=uv;
              shade=color.rgb;
              gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
            }`,
          fragmentShader: `
            uniform sampler2D image;
            varying vec2 tex;
            varying vec3 shade;
            void main(){
              vec4 sampleColor=texture2D(image,tex);
              if(sampleColor.a<.1) discard;
              vec3 c=sampleColor.rgb;
              float wood=smoothstep(.005,.024,c.r-c.b);
              vec3 indigo=vec3(.006,.005,.026)+vec3(.26,.167,.38)*c.r;
              vec3 steel=min(vec3(.92),vec3(.218,.195,.239)+1.23*c.g);
              gl_FragColor=vec4(mix(steel,indigo,wood)*shade,sampleColor.a);
              #include <colorspace_fragment>
            }`,
        });
        node.material = material;
        own.push(material);
      });
      return model;
    },
  };
}
