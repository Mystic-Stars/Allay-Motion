import type { SetupContext } from '@allay/template-sdk';
import { lerpKeys } from '../../_lib/src/ref-track';

// 以实拍不透明内区为样本，在合成的 sRGB 空间微调。替换成其他物品时保持资源包原色。
export function itemFinish(id: string, shadow: number) {
  switch (id) {
    case 'minecraft:enchanted_book': return { shadow: shadow * 0.54, hue: -9 };
    case 'minecraft:ender_eye': return { shadow, brightness: 0.009, contrast: 0.035, saturation: -0.039 };
    case 'minecraft:emerald': return { shadow, brightness: 0.039, hue: -4.2, saturation: 0.044 };
    case 'minecraft:diamond': return { shadow, brightness: 0.019, hue: -5.8, saturation: -0.05 };
    case 'minecraft:dragon_breath': return { shadow, brightness: -0.02, contrast: 0.038, hue: -4.4, saturation: -0.066 };
    default: return { shadow };
  }
}

// 附魔书蓝紫反光的重心用物品自身坐标表示。原版附魔层继续独立滚动。
export function bookLightAt(f: number) {
  return {
    x: lerpKeys([[7, -0.45], [20, -0.33], [35, -0.07], [52, 0], [62, -0.08], [74, 0.33], [86, 0.5], [99, 0.61]], f),
    y: lerpKeys([[7, 0], [20, 0.03], [35, 0.37], [43, 0.16], [51, -0.22], [58, -0.42], [71, -0.17], [95, 0.02]], f),
    intensity: lerpKeys([[1, 0.45], [9, 0.33], [20, 0.19], [27, 0.26], [36, 0.38],
      [43, 0.49], [49, 0.56], [54, 0.58], [59, 0.54], [65, 0.36], [72, 0.31], [84, 0.22], [95, 0.16], [104, 0.06]], f),
  };
}

export function bookLight(ctx: SetupContext, object: InstanceType<SetupContext['THREE']['Object3D']>) {
  const { THREE } = ctx;
  const light = { value: new THREE.Vector3() };
  const materials: InstanceType<typeof THREE.ShaderMaterial>[] = [];
  object.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const source = node.material;
    if (!(source instanceof THREE.MeshBasicMaterial) || !source.map || !node.geometry.getAttribute('color')) return;
    const material = new THREE.ShaderMaterial({
      uniforms: { image: { value: source.map }, light },
      vertexColors: true, transparent: true, side: source.side,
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
        uniform vec3 light;
        varying vec2 tex;
        varying vec3 shade;
        void main(){
          vec4 texel=texture2D(image,tex);
          if(texel.a<.1) discard;
          vec2 d=vec2(tex.x-.5,.5-tex.y)-light.xy;
          float reflection=light.z*exp(-4.6*dot(d,d));
          vec3 base=sqrt(max(vec3(0.),texel.rgb*shade));
          vec3 lit=min(vec3(1.),base+vec3(.28,.045,1.)*reflection);
          gl_FragColor=vec4(lit*lit,texel.a);
          #include <colorspace_fragment>
        }`,
    });
    node.material = material;
    materials.push(material);
  });
  return {
    update(f: number) {
      const p = bookLightAt(f);
      light.value.set(p.x, p.y, p.intensity);
    },
    dispose() { for (const m of materials) m.dispose(); },
  };
}
