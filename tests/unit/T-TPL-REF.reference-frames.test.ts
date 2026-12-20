import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { applyPreset, defaultParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { defaultTakes, referenceClips, transparentEnd } from '../engine/reference-frames';

function manifest(slug: string) {
  const file = new URL(`../../packages/templates/${slug}/manifest.json`, import.meta.url);
  return TemplateManifestSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
}

it('T-TPL-REF-1 参考序号连续、模板唯一，默认时间轴覆盖 63,342 个参考帧', () => {
  expect(referenceClips.map(([id]) => id)).toEqual(Array.from({ length: 234 }, (_, i) => `C${i + 101}`));
  expect(defaultTakes.size).toBe(234);
  expect(referenceClips.reduce<number>((sum, [, , n]) => sum + n, 0)).toBe(63_342);
  expect(transparentEnd.size).toBe(26);
  let outputFrames = 0;
  for (const [id, slug, frames] of referenceClips) {
    const m = manifest(slug);
    expect(m.id, id).toBe(`allay.builtin.${slug}`);
    const take = defaultTakes.get(m.id)!;
    expect(m.defaultOutput?.fps, id).toBe(take.fps);
    expect(take.frames, id).toBe(frames + Number(transparentEnd.has(id)));
    for (const locale of ['zh-CN', 'en']) {
      const p = defaultParams(m.params!, { locale });
      // C212–C217 有独立空尾。C329 的三段按播放帧数计，最后一个时刻在空场的帧头。
      const tail = m.params!.some(def => def.type === 'duration' && def.key === 'tail') ? Number(p.tail) : 0;
      const seconds = Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)
        + tail - (id === 'C329' ? 1 / 60 : 0);
      expect(frameCount(seconds, take.fps), `${id} ${slug} ${locale}`).toBe(take.frames);
    }
    outputFrames += take.frames;
  }
  expect(outputFrames).toBe(63_368);
});

it('T-TPL-REF-2 已发布的卡改默认值后升小版本，旧预设里的显式物品、静音、零值和分段保持原值', () => {
  const room = manifest('pocket-find');
  const pickup = manifest('triple-pickup');
  expect(room.version).toBe('2.1.0');
  expect(pickup.version).toBe('1.1.0');
  for (const locale of ['zh-CN', 'en']) {
    const values = { item1: 'minecraft:music_disc_blocks', item3: 'minecraft:music_disc_mall' };
    const explicit = applyPreset(pickup.params!, { params: values }, { locale });
    expect(explicit).toMatchObject({ ...values, item2: 'minecraft:heart_of_the_sea' });
    const saved = { sound: null, volume: 0, inDuration: .467, hold: 2.533, outDuration: .35 };
    expect(applyPreset(room.params!, { params: saved }, { locale })).toMatchObject(saved);
    const reset = applyPreset(room.params!, { params: {} }, { locale });
    expect(reset).toEqual(defaultParams(room.params!, { locale }));
    expect(frameCount(Number(reset.inDuration) + Number(reset.hold) + Number(reset.outDuration), 60)).toBe(226);
  }
});
