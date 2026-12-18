import type { SetupContext } from '@allay/template-sdk';

type Model = InstanceType<SetupContext['THREE']['Object3D']> | undefined;
// 原片在长柄模型上有青色辉光和白环高光。保留原版贴图，只叠加随时间移动的局部光。
export function tridentPhaseAtTime(time: number, shaftY: number) {
  return ((shaftY * 5.5 - time * .32) % 1 + 1) % 1;
}

export function tridentFinish(ctx: SetupContext, model: Model, id: string) {
  const time = { value: 0 };
  const active = { value: 0 };
  if (id !== 'minecraft:trident' || !model) return { time, active };
  const { THREE } = ctx;
  model.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshBasicMaterial)) return;
    const material = object.material;
    const previousCompile = material.onBeforeCompile;
    const previousKey = material.customProgramCacheKey.bind(material);
    material.customProgramCacheKey = () => `${previousKey()}|edge-legend-trident`;
    material.onBeforeCompile = (shader, renderer) => {
      previousCompile(shader, renderer);
      shader.uniforms.edgeLegendTime = time;
      shader.uniforms.edgeLegendActive = active;
      shader.vertexShader = `varying vec3 edgeLegendPoint;\n${shader.vertexShader}`.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nedgeLegendPoint=position;',
      );
      shader.fragmentShader = `varying vec3 edgeLegendPoint;\nuniform float edgeLegendTime;\nuniform float edgeLegendActive;\n${shader.fragmentShader}`.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
          float shaftY=clamp(edgeLegendPoint.y+.5,0.,1.);
          float ringPhase=fract(shaftY*5.5-edgeLegendTime*.32);
          float ring=1.-smoothstep(.035,.105,abs(ringPhase-.5));
          float sweep=exp(-abs(fract(shaftY-edgeLegendTime*.18)-.5)*8.);
          vec3 glow=vec3(.05,.55,.58)*(.12*sweep);
          diffuseColor.rgb += edgeLegendActive*(glow + vec3(.46,.51,.48)*ring*.14);
        `,
      );
    };
  });
  return { time, active };
}
