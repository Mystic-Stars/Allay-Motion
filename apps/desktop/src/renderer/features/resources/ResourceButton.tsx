import { Button } from '@allay/ui/components/button';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@allay/ui/components/popover';
import { ICON } from '@allay/ui/lib/icons';
import { Stack } from '@phosphor-icons/react';
import { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { useResourceStore } from '../../stores/resourceStore';
import { useUiStore } from '../../stores/uiStore';
import { layerDisplayName, ResourceStackPanel } from './ResourceStackPanel';

// 顶栏的素材按钮（6.4）：显示原版基底的版本，用着资源包时再加上个数（文件名常常又长又难认，留在弹层里看），点开是资源栈弹层。

export function ResourceButton() {
  const { t } = useTranslation();
  const state = useResourceStore((s) => s.state);
  const open = useUiStore((s) => s.resourcesOpen);
  const base = state?.layers.find((l) => l.base === true);
  const packs = state?.layers.filter((l) => l.kind === 'pack' && l.enabled && l.source !== 'imported') ?? [];
  const top = packs.at(-1) ?? base;
  const baseName = base ? layerDisplayName(t, base) : null;
  const short = packs.length === 0 ? (baseName ?? t('resources.buttonNone')) : baseName ? t('resources.buttonWithPacks', { name: baseName, count: packs.length }) : t('resources.buttonPacks', { count: packs.length });
  const icon = useMemo(() => (top?.icon ? URL.createObjectURL(new Blob([top.icon as Uint8Array<ArrayBuffer>], { type: 'image/png' })) : null), [top?.icon]);
  useEffect(() => () => {
    if (icon) URL.revokeObjectURL(icon);
  }, [icon]);

  return (
    <Popover open={open} onOpenChange={(o) => useUiStore.getState().setResourcesOpen(o)}>
      <PopoverTrigger
        render={<Button variant="ghost" className="app-no-drag h-[30px] max-w-64 gap-[7px] rounded-lg px-2.5 font-normal" data-testid="resources-button" data-agent-target="resources" aria-label={`${t('resources.buttonLabel')}: ${short}`} />}
      >
        {icon ? <img src={icon} alt="" className="pixelated size-4 rounded-[3px]" /> : <Stack size={ICON.md} />}
        <span className="truncate">{short}</span>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-[400px] max-h-[min(70vh,600px)]" data-testid="resources-popover" aria-label={t('resources.title')}>
        <PopoverTitle className="mb-2 text-base font-semibold">{t('resources.title')}</PopoverTitle>
        <ResourceStackPanel />
      </PopoverContent>
    </Popover>
  );
}
