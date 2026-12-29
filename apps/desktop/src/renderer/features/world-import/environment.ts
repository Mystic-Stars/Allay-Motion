// 导入时的光影建议。只有用户勾选同步才写工程，默认只在结构文件中保留群系着色。
import { BIOME_CLIMATES, biomePreset, type BiomePreset } from '@allay/assets';
import type { ShaderDimension, ShaderSettings } from '@allay/template-sdk';
import type { WorldSave, WorldSummary } from '../../../shared/worlds';

export function knownDimension(name: string): ShaderDimension | undefined {
  if (name === 'minecraft:overworld') return 'overworld';
  if (name === 'minecraft:the_nether') return 'the_nether';
  if (name === 'minecraft:the_end') return 'the_end';
  return undefined;
}

export function worldClimate(save: WorldSave, dimension: string, summary: Pick<WorldSummary, 'biomes'>, tint?: BiomePreset): Pick<ShaderSettings, 'dimension' | 'worldTime' | 'climate'> | null {
  const place = knownDimension(dimension);
  if (!place) return null;
  const biome = tint ?? biomePreset(summary.biomes?.[0]?.name ?? '');
  const snow = biome && BIOME_CLIMATES[biome].temperature < 0.15;
  const weather = place !== 'overworld' ? 'clear' : save.weather === 'rain' && snow ? 'snow' : save.weather ?? 'animation';
  return {
    dimension: place,
    climate: { ...(biome ? { biome } : {}), weather, strength: 1 },
    ...(save.dayTime !== undefined ? { worldTime: { start: save.dayTime, speed: 0 } } : {}),
  };
}
