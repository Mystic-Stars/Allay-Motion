import type { SetupContext } from '@allay/template-sdk';
import { materialCopies } from '../../_lib/src/material-copies';

type Model = InstanceType<SetupContext['THREE']['Object3D']>;

// 在海洋之心自身的网格和贴图上压边。只向四个相邻的非透明纹素借色，范围限制在实测侧壁内。
// 换资源包时轮廓和表面明暗仍取当前 map，不保留固定图案。
export function coinFinish(ctx: SetupContext, model: Model, diameter: number, color: string) {
  const { THREE } = ctx;
  const tint = new THREE.Color(color);
  return materialCopies(THREE, model, material => {
    if (!(material instanceof THREE.MeshBasicMaterial) || !material.map) return;
    const key = material.customProgramCacheKey();
    const before = material.onBeforeCompile.bind(material);
    material.customProgramCacheKey = () => key + '|pickup-rim';
    material.onBeforeCompile = (shader, renderer) => {
      before(shader, renderer);
      shader.uniforms.coinDiameter = { value: diameter };
      shader.uniforms.coinTint = { value: tint };
      shader.vertexShader = 'uniform float coinDiameter; varying vec2 vCoin;\n' + shader.vertexShader.replace(
        '#include <project_vertex>', /* glsl */ `
          #include <project_vertex>
          vCoin = (modelMatrix * vec4(transformed, 1.)).xy * (14. / coinDiameter);
        `);
      shader.fragmentShader = 'uniform vec3 coinTint; varying vec2 vCoin;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>', /* glsl */ `
        #ifdef USE_MAP
          vec2 texel = 1. / vec2(textureSize(map, 0));
          vec4 center = texture2D(map, vMapUv);
          vec4 l = texture2D(map, vMapUv - vec2(texel.x, 0.));
          vec4 r = texture2D(map, vMapUv + vec2(texel.x, 0.));
          vec4 t = texture2D(map, vMapUv + vec2(0., texel.y));
          vec4 b = texture2D(map, vMapUv - vec2(0., texel.y));
          vec4 source = center;
          if (l.a > source.a) source = l;
          if (r.a > source.a) source = r;
          if (t.a > source.a) source = t;
          if (b.a > source.a) source = b;
          float radius = max(abs(vCoin.x), abs(vCoin.y));
          if (radius > 7. || source.a < .1) discard;
          float luma = dot(sRGBTransferOETF(source).rgb, vec3(.2126, .7152, .0722));
          vec3 dye = sRGBTransferOETF(vec4(coinTint, 1.)).rgb;
          vec2 cell = floor(vCoin) + .5;
          float top = smoothstep(-2., 1., cell.y);
          float rim = max(1. - center.a, step(6., radius));
          float shoulder = max(1. - min(min(l.a, r.a), min(t.a, b.a)), step(5., radius));
          // 正面漫反射、上沿反光、方孔内侧和下沿背光分开，避免把原贴图底部的暗带再次压黑。
          vec3 base = dye * (vec3(.79, .83, .75) + .16 * (luma - .36));
          base.g += top * .055 * dye.r;
          float shine = smoothstep(3.8, 5.6, cell.y) * smoothstep(.8, 3.8, cell.y - .32 * cell.x);
          base = mix(base, vec3(.9, .95, .96), .25 * shine);
          vec3 bevel = dye * mix(vec3(.46, .29, .43), vec3(.65, .62, .6), top);
          base = mix(base, bevel, shoulder * (1. - .32 * shine));
          base = mix(base, dye * vec3(.64, .56, .65), 1. - step(2., radius));
          vec3 edge = dye * mix(vec3(.15, .085, .14), vec3(.48, .36, .46), top);
          diffuseColor *= sRGBTransferEOTF(vec4(mix(base, edge, rim), source.a));
        #endif
        `);
    };
  });
}
