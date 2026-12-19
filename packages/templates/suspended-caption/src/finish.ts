import type { SetupContext } from '@allay/template-sdk';
import { materialCopies } from '../../_lib/src/material-copies';

type Three = SetupContext['THREE'];

// 只改本次实例的色调，保留物品的原网格、贴图坐标、透明度和切面明暗。
export function warmEmerald(three: Three, object: InstanceType<Three['Object3D']>, strength: number) {
  if (strength <= 0) return null;
  return materialCopies(three, object, material => {
    if (!(material instanceof three.MeshBasicMaterial) || !material.map) return;
    const key = material.customProgramCacheKey();
    const before = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => key + '|caption-emerald';
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      shader.uniforms.emeraldTint = { value: strength };
      shader.fragmentShader = 'uniform float emeraldTint;\n' + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
        float unlitGreen = diffuseColor.g;
        #include <color_fragment>
        float light = diffuseColor.g / max(unlitGreen, 0.0001);
        vec3 src = sRGBTransferOETF(diffuseColor).rgb;
        float value = dot(src, vec3(.12, .81, .07));
        vec3 lime = mix(vec3(.16, .34, .055), vec3(.22, .43, .10), smoothstep(.10, .30, value));
        lime = mix(lime, vec3(.31, .81, .085), smoothstep(.30, .47, value));
        lime = mix(lime, vec3(.33, .97, .085), smoothstep(.53, .74, value));
        lime += vec3(.16, .03, .14) * smoothstep(.82, 1., value);
        vec3 wall = vec3(.012, .19, .012) + vec3(.10, .10, .055) * value;
        vec3 toned = mix(wall, lime, smoothstep(.38, .85, light));
        diffuseColor.rgb = mix(diffuseColor.rgb, sRGBTransferEOTF(vec4(toned, 1.)).rgb, emeraldTint);
      `);
    };
  });
}
