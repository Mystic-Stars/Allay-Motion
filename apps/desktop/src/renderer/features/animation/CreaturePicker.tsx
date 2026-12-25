// 生物选择器：可以打字找的列表，中英文名称和编号都能搜。
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@allay/ui/components/command';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { ICON } from '@allay/ui/lib/icons';
import { CaretDown, Check } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { isObject, type Creature } from '../../../shared/animation/creatures';
import { creatureNames } from './creatureLabels';

export function CreaturePicker({ value, onChange }: { value: Creature; onChange(id: Creature): void }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const label = t(isObject(value) ? 'anim.creatures.object' : 'anim.layerTypes.entity');
  const zh = i18n.language.startsWith('zh');
  const shown = useMemo(() => {
    const list = creatureNames().map((c) => ({ ...c, label: zh ? c.nameZh : c.name }));
    return list.sort((a, b) => a.label.localeCompare(b.label, i18n.language));
  }, [zh, i18n.language]);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger data-testid="anim-entity-id" aria-label={label} className="inline-flex h-control w-full min-w-0 items-center justify-between gap-2 rounded-md bg-control px-2 text-sm hover:bg-control-hi">
        <span className="truncate">{shown.find((c) => c.id === value)?.label}</span>
        <CaretDown size={ICON.sm} className="shrink-0 text-fg-subtle" aria-hidden="true" />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-0">
        <Command label={label} defaultValue={value} filter={(_id, search, words) => (words?.some((w) => w.includes(search.trim().toLowerCase())) ? 1 : 0)}>
          <CommandInput autoFocus placeholder={t('anim.creatures.search')} />
          <CommandList className="max-h-72">
            <CommandEmpty>{t('anim.creatures.none')}</CommandEmpty>
            {([false, true] as const).map((object) => <CommandGroup key={String(object)} heading={t(object ? 'anim.creatures.objects' : 'anim.creatures.living')}>{shown.filter((c) => isObject(c.id) === object).map((c) => (
              <CommandItem key={c.id} value={c.id} keywords={[c.name.toLowerCase(), c.nameZh, c.id]} onSelect={() => {
                setOpen(false);
                if (c.id !== value) onChange(c.id);
              }}>
                <span className="min-w-0 flex-1 truncate">{c.label}</span>
                {c.id === value && <Check aria-hidden="true" />}
              </CommandItem>
            ))}</CommandGroup>)}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
