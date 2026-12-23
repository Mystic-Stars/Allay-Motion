import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COLOR_FRAGMENT, patchVertexColorAlpha } from '../../packages/engine/src/vertex-color';

const ROOT = resolve(import.meta.dirname, '../..');
/** 引擎实际用的那一份 Three */
const { ShaderChunk } = createRequire(join(ROOT, 'packages/engine/package.json'))('three') as { ShaderChunk: { color_fragment: string } };

describe('T-ENG-VERTEX-COLOR 只有 RGB 的顶点颜色不碰 alpha', () => {
  it('认得当前版本 Three 的 color_fragment，改完只在顶点颜色带 alpha 时才乘 alpha；重复调用不变', () => {
    const chunks = { color_fragment: ShaderChunk.color_fragment };
    patchVertexColorAlpha(chunks);
    expect(chunks.color_fragment).toBe(COLOR_FRAGMENT);
    patchVertexColorAlpha(chunks);
    expect(chunks.color_fragment).toBe(COLOR_FRAGMENT);
    const rgbOnly = COLOR_FRAGMENT.slice(COLOR_FRAGMENT.indexOf('#elif defined( USE_COLOR )'));
    expect(rgbOnly).toContain('diffuseColor.rgb *= vColor.rgb;');
    expect(rgbOnly).not.toMatch(/diffuseColor \*=/);
  });

  it('Three 换了写法时抛错', () => {
    expect(() => patchVertexColorAlpha({ color_fragment: 'diffuseColor = vColor;' })).toThrow(/has changed/);
  });
});
