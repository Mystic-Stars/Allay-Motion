import { ScrubNumberField } from '@allay/ui/editor';
import type { ComponentProps } from 'react';
import { useTranslation } from 'react-i18next';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { useUiStore } from '../../stores/uiStore';

/** 文档和命令始终用秒，帧数只在读写控件时换算，保留子帧。 */
export function useTimeUnits() {
  const { t } = useTranslation();
  const fps = useProjectStore((s) => s.output.fps);
  const showFrames = useUiStore((s) => s.settings.editor.showFrames);
  const scale = showFrames ? fps : 1;
  const unit = t(showFrames ? 'anim.quick.framesUnit' : 'anim.quick.secondsUnit');
  const format = (seconds: number) => `${Number((seconds * scale).toFixed(5))} ${unit}`;
  return { showFrames, scale, unit, format };
}

export function TimeField({ min, max, value, onChange, onEditStart, ...props }: ComponentProps<typeof ScrubNumberField>) {
  const { showFrames, scale, unit } = useTimeUnits();
  return (
    <ScrubNumberField
      {...props}
      key={scale}
      commitOnBlur
      onEditStart={() => { useTransportStore.getState().setPlaying(false); onEditStart?.(); }}
      unit={unit}
      value={value * scale}
      {...(min !== undefined && { min: min * scale })}
      {...(max !== undefined && { max: max * scale })}
      {...(showFrames && { step: 1, decimals: 4, minDecimals: 0 })}
      onChange={(v) => onChange(v / scale)}
    />
  );
}
