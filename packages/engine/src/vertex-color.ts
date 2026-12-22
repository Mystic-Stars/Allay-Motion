// 顶点颜色不碰 alpha（docs/02-engine.md 2.6；docs/decisions.md 2026-12-22“同一帧画两次不一样”）。
//
// Three 的 color_fragment 是 `diffuseColor *= vColor`，连 alpha 一起乘。顶点颜色只有 RGB 时 vColor.a 在每个顶点上都是 1，
// 但它是按透视插值的 varying，三角形内部插出来可能比 1 少一个末位，存进半浮点就是 0.99951。少不少取决于显卡驱动
// 当时用的是哪一版机器码：NVIDIA 会在后台重新优化着色器，同一帧先后两次画出来的 alpha 就不一样，半透明边缘和 8 位取整随之差 1。
// 方块材质早先单独改过（blocks.ts 的 patchBlockShader）；这里改公用的片段，物品、文字和模板自己建的材质都一样。
// 顶点颜色真的带 alpha（4 个分量）或者用了 BatchedMesh 的颜色时，照旧乘上去。
import { ShaderChunk } from 'three';

const ORIGINAL = /^\s*#if defined\( USE_COLOR \) \|\| defined\( USE_COLOR_ALPHA \)\s+diffuseColor \*= vColor;\s+#endif\s*$/;

export const COLOR_FRAGMENT = /* glsl */ `
#if defined( USE_COLOR_ALPHA )

	diffuseColor *= vColor;

#elif defined( USE_COLOR )

	diffuseColor.rgb *= vColor.rgb;

#endif
`;

/** 装载引擎时调用，重复调用没有影响。Three 换了写法时抛错，免得悄悄不起作用 */
export function patchVertexColorAlpha(chunks: { color_fragment: string } = ShaderChunk): void {
  if (chunks.color_fragment === COLOR_FRAGMENT) return;
  if (!ORIGINAL.test(chunks.color_fragment)) throw new Error('three color_fragment has changed; update packages/engine/src/vertex-color.ts');
  chunks.color_fragment = COLOR_FRAGMENT;
}
