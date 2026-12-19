import { Button } from '@allay/ui/components/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@allay/ui/components/popover';
import { ICON, ICON_WEIGHT } from '@allay/ui/lib/icons';
import { SunHorizon, Warning } from '@phosphor-icons/react';
import { cn } from '@allay/ui/lib/utils';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePreviewStore } from '../../stores/previewStore';
import { useProjectStore } from '../../stores/projectStore';
import { useShaderStore } from '../../stores/shaderStore';
import { ShaderIssue } from './ShaderIssue';
import { ShaderPanel } from './ShaderPanel';
import { missingShaderPack } from './state';

// 顶栏的光影按钮（2026-12-15）：紧挨素材按钮。开着时显示光影包的名字、图标实心并用强调色；
// 工程用的光影包本机找不到时换成警告图标。点开是光影面板（shadcn Popover）。

export function ShaderButton() {
  const { t } = useTranslation();
  const shader = useProjectStore((s) => s.shader);
  const packs = useShaderStore((s) => s.packs);
  const [open, setOpen] = useState(false);
  const missing = missingShaderPack(shader, packs);
  const warning = usePreviewStore(s => s.shaderIssue);
  const ready = usePreviewStore(s => s.status.kind === 'ready');
  const on = !!shader?.enabled && ready && !missing && !warning;
  const short = shader?.enabled ? shader.name : t('shaders.buttonOff');
  const state = !shader?.packId ? t('shaders.buttonNone') : missing ? t('shaders.buttonMissing', { name: shader.name }) : shader.enabled ? shader.name : t('shaders.buttonDisabled', { name: shader.name });
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            className="app-no-drag h-[30px] max-w-48 gap-[7px] rounded-lg px-2.5 font-normal"
            data-testid="shaders-button"
            data-state-on={on || undefined}
            aria-label={`${t('shaders.title')}: ${state}`}
          />
        }
      >
        {missing || warning ? (
          <Warning size={ICON.md} className="text-warning" />
        ) : (
          <SunHorizon size={ICON.md} weight={on ? ICON_WEIGHT.active : ICON_WEIGHT.normal} className={cn(on && 'text-primary-text')} />
        )}
        <span className={cn('truncate', !shader?.enabled && 'text-fg-muted')}>{short}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[420px] max-h-[min(78vh,720px)] overflow-y-auto" data-testid="shaders-popover" aria-label={t('shaders.title')}>
        <PopoverTitle className="mb-2 text-base font-semibold">{t('shaders.title')}</PopoverTitle>
        {warning && !missing && <ShaderIssue issue={warning} />}
        <ShaderPanel />
      </PopoverContent>
    </Popover>
  );
}
