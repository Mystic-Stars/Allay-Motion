// 清单与生成器共用一份，用于校验默认资源包全量文件，不给新增目录开检查例外。
import { readFileSync } from 'node:fs';
import { decodePng } from '../mascot-bake/png';
import { OUTFITS, skin } from './cast';
import { impact } from './light';
import { SCENES, scene } from './scenes';
import type { Bitmap } from './blocks';
import { tiles } from './tiles';

const ROOT = 'resources/builtin-pack/assets/cover';
export const COVER_ART_ROOT = ROOT + '/textures';
export function coverModels(): Map<string, string> {
  return new Map([...tiles().metadata].map(([key, data]) => [ROOT + '/' + key, data]));
}
export function coverArt(): Map<string, () => Bitmap> {
  const files = new Map<string, () => Bitmap>();
  for (const [key, tile] of tiles().images) files.set(`${COVER_ART_ROOT}/${key}.png`, tile);
  for (const key of Object.keys(OUTFITS) as (keyof typeof OUTFITS)[]) files.set(`${COVER_ART_ROOT}/skin/${key}.png`, () => skin(key));
  // 玩家授权随包分发的原画。统一转成直通 RGBA，保留细手臂和外层的透明像素。
  files.set(`${COVER_ART_ROOT}/skin/mystic_stars.png`, () => {
    const { width, height, data } = decodePng(readFileSync(new URL('./sources/mystic_stars.png', import.meta.url)));
    if (width !== 64 || height !== 64) throw new Error('Mystic_Stars 皮肤尺寸不符');
    return { width, height, data: new Uint8ClampedArray(data) };
  });
  for (const key of SCENES) files.set(`${COVER_ART_ROOT}/scene/${key}.png`, () => scene(key, 864));
  files.set(`${COVER_ART_ROOT}/art/impact.png`, () => impact(768));
  return files;
}
