import { BIOME_CLIMATES, biomePreset, type BiomePreset } from '@allay/assets';
import { Switch } from '@allay/ui/components/switch';
import { useTranslation } from 'react-i18next';
import type { WorldSave, WorldSummary } from '../../../shared/worlds';
import { BiomeField } from '../shaders/ClimateSection';
import { tickClock } from '../shaders/state';
import { worldClimate } from './environment';

interface Props {
  save: WorldSave;
  dimension: string;
  summary: WorldSummary;
  tint?: BiomePreset;
  sync: boolean;
  onTint(tint: BiomePreset | undefined): void;
  onSync(sync: boolean): void;
}

export function WorldEnvironment({ save, dimension, summary, tint, sync, onTint, onSync }: Props) {
  const { t } = useTranslation();
  const climate = worldClimate(save, dimension, summary, tint);
  const biomes = summary.biomes ?? [];
  const main = biomes[0]?.name;
  const dominant = biomePreset(main ?? '');
  const colors = BIOME_CLIMATES[tint ?? dominant ?? 'plains'].colors;
  const label = t('worldFlow.tint');
  const conditions = [
    climate?.dimension && t(`worldFlow.dimension.${climate.dimension}`),
    climate?.worldTime && tickClock(climate.worldTime.start),
    climate?.climate && t(`worldFlow.weather.${climate.climate.weather}`),
  ].filter(Boolean).join(' · ');
  return (
    <section aria-label={t('worldFlow.environment')} className="grid gap-1.5 border-b border-divider pb-2" data-testid="world-environment">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium">{label}</span>
        <span className="flex gap-1">
          {(['grass', 'foliage', 'water'] as const).map((kind) => (
            <span key={kind} title={t(`worldFlow.${kind}`)} className="size-3.5 rounded-sm"
              style={{ backgroundColor: `rgb(${colors[kind].map((v) => Math.round(255 * v)).join(' ')})` }} />
          ))}
        </span>
      </div>
      <BiomeField value={tint} label={label} fallback={t(main ? 'worldFlow.fromWorld' : 'worldFlow.defaultTint')} testId="world-tint" onChange={onTint} />
      {main ? (
        <details>
          <summary className="cursor-pointer text-fg-muted">{t('worldFlow.dominant', { name: dominant ? t(`worldFlow.biome.${dominant}`) : main, count: biomes.length })}</summary>
          <ul className="mt-1 grid gap-0.5">
            {biomes.map(({ name, count }) => <li key={name} className="flex justify-between gap-2">
              <span className="truncate" title={name}>{name}</span><span className="num">{count.toLocaleString()}</span>
            </li>)}
          </ul>
        </details>
      ) : <p className="text-fg-subtle">{t('worldFlow.noBiomes')}</p>}
      <p className="leading-relaxed text-fg-subtle">{t('worldFlow.tintTip')}</p>
      {climate ? (
        <>
          <div className="flex items-center justify-between gap-2">
            <span id="world-sync-title" className="font-medium">{t('worldFlow.sync')}</span>
            <Switch checked={sync} onCheckedChange={onSync} aria-labelledby="world-sync-title" aria-describedby="world-sync-info" data-testid="world-sync" />
          </div>
          <p id="world-sync-info" className="leading-relaxed text-fg-muted">{conditions}{sync && <span className="block text-fg-subtle">{t('worldFlow.syncTip')}</span>}</p>
        </>
      ) : <p className="text-fg-muted">{t('worldFlow.unknownDimension')}</p>}
    </section>
  );
}
