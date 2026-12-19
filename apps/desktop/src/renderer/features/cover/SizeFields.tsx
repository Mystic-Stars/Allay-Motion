// 封面尺寸：预设下拉 + 宽高输入 + 交换（新建封面和导出封面共用）
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { EnumField } from '@allay/ui/editor';
import { ArrowsLeftRight } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { COVER_MAX_EDGE, COVER_PRESETS } from '../../../shared/cover';
import { MIN_DIMENSION } from '../../../shared/export';

export function validCoverSize(width: string, height: string): boolean {
  return [width, height].every((v) => Number.isInteger(Number(v)) && Number(v) >= MIN_DIMENSION && Number(v) <= COVER_MAX_EDGE && Number(v) % 2 === 0);
}

export function CoverSizeFields({ width, height, onChange, idPrefix }: { width: string; height: string; onChange(width: string, height: string): void; idPrefix: string }) {
  const { t } = useTranslation();
  const [custom, setCustom] = useState(false);
  const preset = COVER_PRESETS.find((p) => p.width === Number(width) && p.height === Number(height));
  const sizeProps = { type: 'number', min: MIN_DIMENSION, max: COVER_MAX_EDGE, step: 2, required: true, className: 'num min-w-0' };
  return (
    <>
      <span>{t('cover.size')}</span>
      <EnumField
        label={t('cover.size')}
        testId={`${idPrefix}-preset`}
        value={custom ? 'custom' : (preset?.key ?? 'custom')}
        options={[...COVER_PRESETS.map((p) => ({ value: p.key, label: t(`cover.presets.${p.key}`, { width: p.width, height: p.height }) })), { value: 'custom', label: t('cover.presets.custom') }]}
        onChange={(key) => {
          const p = COVER_PRESETS.find((item) => item.key === key);
          setCustom(!p);
          if (p) onChange(String(p.width), String(p.height));
        }}
      />
      <span>{t('cover.dimensions')}</span>
      <div className="flex items-center gap-2">
        <Input {...sizeProps} id={`${idPrefix}-width`} aria-label={t('export.width')} value={width} onChange={(e) => onChange(e.target.value, height)} />
        <Button variant="ghost" type="button" size="icon-sm" title={t('anim.composition.swap')} aria-label={t('anim.composition.swap')} data-testid={`${idPrefix}-swap`} onClick={() => onChange(height, width)}>
          <ArrowsLeftRight />
        </Button>
        <Input {...sizeProps} id={`${idPrefix}-height`} aria-label={t('export.height')} value={height} onChange={(e) => onChange(width, e.target.value)} />
      </div>
      {!validCoverSize(width, height) && <p className="col-start-2 text-warning">{t('cover.sizeHint', { min: MIN_DIMENSION, max: COVER_MAX_EDGE })}</p>}
    </>
  );
}
