import { describe, expect, it } from 'vitest';
import { TitleStyleSchema } from '../../packages/template-sdk/src/index';
import { resolveStyle, titleObject } from '../../packages/engine/src/text';
import { titleResolution, titleRgba } from '../../packages/engine/src/title-raster';
import en from '../../apps/desktop/src/renderer/i18n/locales/studio/en.json';
import zh from '../../apps/desktop/src/renderer/i18n/locales/studio/zh-CN.json';
import { addType, LETTERING_IDS, lettering, matchLettering, STACK_IDS } from '../../apps/desktop/src/shared/animation/cover-type';
import { LayerSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { runAnimation } from './helpers/anim-runtime';

function square(pad = 3) {
  const W = pad * 2 + 14, H = W;
  const data = new Uint8Array(W * H * 4);
  for (let y = pad; y < pad + 14; y++) {
    for (let x = pad; x < pad + 14; x++) data[(y * W + x) * 4 + 3] = 255;
  }
  return { W, H, data };
}

describe('T-COVER-12 标题材质和组合排版', () => {
  it('中英文样张都是可独立编辑的文字图层，套用时不共享样式对象', () => {
    for (const lang of [zh, en]) {
      const t = (key: string) => String(key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)[k], lang));
      const doc = newAnimationDoc('A', '', { blank: true });
      for (const id of [...LETTERING_IDS, ...STACK_IDS]) {
        const start = doc.layers.length;
        const first = addType(doc, 1920, id, t);
        expect(first).toBe(doc.layers[start]!.id);
        expect(t('cover.type.names.' + id)).not.toBe('undefined');
        for (const layer of doc.layers.slice(start)) {
          if (layer.type !== 'text') throw new Error('unexpected layer type');
          expect(layer.text).not.toBe('undefined');
          expect(matchLettering(layer)).toBeDefined();
          expect(layer.titleStyle!.fit).toBeGreaterThan(0);
        }
      }
      const title = addType(doc, 1080, 'treasure', t, '30 DAYS');
      expect(doc.layers.at(-1)).toMatchObject({ id: title, text: '30 DAYS', titleStyle: { fit: 918 } });
      expect(parseAnimation(serializeAnimation(doc)).ok).toBe(true);
      expect(lettering('treasure').titleStyle).not.toBe(lettering('treasure').titleStyle);
    }
  });

  it('只接受范围内的颜色和几何。文件、模板和运行时都保留各个样式字段', async () => {
    const style = lettering('ice', 560);
    const text = LayerSchema.parse({ type: 'text', id: 'title', name: 'A', text: 'Hi', size: 12, props: {}, ...style });
    for (const patch of [{ depth: -1 }, { slant: 26 }, { fit: 0 }, { fit: Infinity }, { side: 'red' }, { unknown: true }]) {
      const titleStyle = { ...style.titleStyle, ...patch };
      expect(TitleStyleSchema.safeParse(titleStyle).success).toBe(false);
      expect(LayerSchema.safeParse({ ...text, titleStyle }).success).toBe(false);
      expect(() => resolveStyle({ text: 'A', size: 1, titleStyle })).toThrow();
    }
    const doc = newAnimationDoc('A', '', { blank: true });
    doc.layers.push(text);
    expect((await runAnimation(doc)).textOptions[0]).toMatchObject({ titleStyle: style.titleStyle });
    expect(resolveStyle({ text: 'A', size: 1, titleStyle: style.titleStyle }).style.titleStyle).toEqual(style.titleStyle);
    expect(resolveStyle({ text: 'A', size: 1, titleStyle: style.titleStyle, depth: 1 }).style.titleStyle).toBeUndefined();
  });

  it('按墨迹裁切、向下挤出，亮面与侧面颜色分开，四周保留透明，空白不画色块', () => {
    const style = { ...lettering('treasure').titleStyle, weight: 0, bevel: 0, gloss: 0, shade: 0, bottom: '#0000FF', side: '#00FF00', depth: 2 };
    const draw = (img: ReturnType<typeof square>) => titleRgba(img, 4, [255, 0, 0], [0, 0, 0], 0.5, style);
    const { data, W, H } = draw(square());
    expect(Buffer.from(draw(square(25)).data).equals(Buffer.from(data))).toBe(true);
    expect(H - W).toBe(8);
    const pixel = (x: number, y: number) => [...data.slice((y * W + x) * 4, (y * W + x + 1) * 4)];
    expect(pixel(0, 0)).toEqual([0, 0, 0, 0]);
    expect(pixel(11, 4)).toEqual([255, 0, 0, 255]);
    expect(pixel(11, 17)).toEqual([0, 0, 255, 255]);
    expect(pixel(11, 23)[1]).toBeGreaterThan(100);
    expect(pixel(11, 26)).toEqual([0, 0, 0, 255]);
    expect(pixel(11, H - 1)[3]).toBe(0);
    const blank = square();
    blank.data.fill(0);
    expect(draw(blank)).toEqual({ W: 1, H: 1, data: new Uint8Array(4) });
  });

  it('投影从挤出和描边外缘逐渐消散，不给浅色背景留一圈硬灰边', () => {
    const style = { ...lettering('snow').titleStyle, weight: 0, depth: 1, shade: 0.8 };
    const { data, W, H } = titleRgba(square(), 12, [255, 255, 255], [0, 0, 0], 0.5, style);
    const column = Array.from({ length: H }, (_, y) => data[(y * W + Math.floor(W / 2)) * 4 + 3]!);
    const tail = column.slice(column.lastIndexOf(255) + 1);
    expect(column.at(-1)).toBe(0);
    expect(new Set(tail).size).toBeGreaterThan(6);
    expect(tail).toEqual([...tail].sort((a, b) => b - a));
  });

  it('倾斜后仍然限宽，包括像素字的厚度、投影和外框。长标题控制纹理预算', () => {
    const opts = { text: 'A', size: 64, ...lettering('coin', 116) };
    opts.titleStyle.slant = 17;
    const { style } = resolveStyle(opts);
    const owned: Parameters<typeof titleObject>[6] = [];
    const output = titleObject(square(), 4, 64, 'center', opts.color, style, owned);
    expect(output.width).toBeCloseTo(116);
    expect(owned).toHaveLength(1);
    for (const tex of owned) tex.dispose();
    expect(titleResolution(100000, 90, 30, opts.titleStyle, 16)).toBeLessThan(4096 / 100000);
    expect(titleResolution(1000, 1000, 35, opts.titleStyle, 16)).toBeLessThan(2);
  });
});
