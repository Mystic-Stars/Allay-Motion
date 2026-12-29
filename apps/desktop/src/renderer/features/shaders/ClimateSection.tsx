// 光影控制的是整个工程。结构里的草木和水按存档自己的格子着色，与光影使用的镜头环境分开。
import { BIOME_PRESETS, biomePreset, type BiomePreset } from '@allay/assets';
import { shaderClimateSchema, shaderDimensionSchema, type ShaderSettings } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../stores/projectStore';
import { useThrottledWrite } from './throttle';

type Climate = NonNullable<ShaderSettings['climate']>;
const DEFAULT_CLIMATE: Climate = { weather: 'animation', strength: 1 };

export function BiomeField({ value, label, fallback, testId, onChange }: {
  value?: BiomePreset;
  label: string;
  fallback: string;
  testId: string;
  onChange(value: BiomePreset | undefined): void;
}) {
  const { t } = useTranslation();
  return (
    <EnumField value={value ?? 'auto'} label={label} testId={testId}
      options={[{ value: 'auto', label: fallback }, ...BIOME_PRESETS.map((id) => ({ value: id, label: t(`worldFlow.biome.${id}`) }))]}
      onChange={(choice) => onChange(biomePreset(choice))} />
  );
}

export function ClimateSection({ shader }: { shader: ShaderSettings }) {
  const { t } = useTranslation();
  const dimension = shader.dimension ?? 'overworld';
  const patch = useProjectStore((s) => s.patchShader);
  const [climate, set, flush] = useThrottledWrite(shader.climate ?? DEFAULT_CLIMATE, (next) => patch({ climate: next }));
  const commit = (next: Climate) => { set(next); flush(); };
  const weather = t('worldFlow.weatherLabel');
  const biome = t('worldFlow.biomeLabel');
  const world = t('worldFlow.dimensionLabel');
  return (
    <section className="flex flex-col gap-2 border-t border-divider pt-2" aria-labelledby="shader-environment-title" data-testid="shader-environment">
      <div className="flex items-center gap-2">
        <h3 id="shader-environment-title" className="flex-1 font-medium">{t('worldFlow.environment')}</h3>
        {(shader.dimension || shader.climate) && (
          <Button variant="ghost" size="sm" data-testid="shader-environment-reset" onClick={() => { flush(); patch({ dimension: undefined, climate: undefined }); }}>
            {t('worldFlow.reset')}
          </Button>
        )}
      </div>
      <div className="grid grid-cols-[minmax(4rem,28%)_1fr] items-center gap-x-3 gap-y-1.5">
        <span className="text-fg-muted">{world}</span>
        <EnumField label={world} value={dimension} testId="shader-dimension"
          options={shaderDimensionSchema.options.map((v) => ({ value: v, label: t(`worldFlow.dimension.${v}`) }))}
          onChange={(v) => {
            const next = shaderDimensionSchema.safeParse(v);
            if (!next.success) return;
            flush();
            patch({ dimension: next.data, climate: { ...climate, biome: undefined } });
          }} />
        <span className="text-fg-muted">{biome}</span>
        <BiomeField value={biomePreset(climate.biome ?? '')} label={biome} fallback={t('worldFlow.autoBiome')}
          testId="shader-biome" onChange={(value) => commit({ ...climate, biome: value })} />
        {dimension === 'overworld' && (
          <>
            <span className="text-fg-muted">{weather}</span>
            <EnumField label={weather} value={climate.weather} testId="shader-weather"
              options={shaderClimateSchema.shape.weather.options.map((v) => ({ value: v, label: t(`worldFlow.weather.${v}`) }))}
              onChange={(v) => {
                const next = shaderClimateSchema.shape.weather.safeParse(v);
                if (next.success) commit({ ...climate, weather: next.data });
              }} />
            {climate.weather !== 'clear' && (
              <>
                <span className="text-fg-muted">{t('worldFlow.strength')}</span>
                <ScrubNumberField label={t('worldFlow.strength')} testId="shader-weather-strength" unit="%" min={0} max={100} step={1}
                  value={Math.round(100 * climate.strength)} onChange={(v) => set({ ...climate, strength: v / 100 })} />
              </>
            )}
          </>
        )}
      </div>
      <p className="text-xs leading-relaxed text-fg-subtle">{t(dimension === 'overworld' ? 'worldFlow.climateTip' : 'worldFlow.otherTip')}</p>
    </section>
  );
}
