import { Button } from '@allay/ui/components/button';
import { ToggleGroup, ToggleGroupItem } from '@allay/ui/components/misc';
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@allay/ui/components/popover';
import { ICON } from '@allay/ui/lib/icons';
import { FunnelSimple, X } from '@phosphor-icons/react';
import { useTranslation } from 'react-i18next';
import { useUiStore } from '../../stores/uiStore';
import { CHECK_BATCH, covers, useCoverStore } from './covers';
import { AVAILABILITY, COLLECTIONS, DURATIONS, NO_FILTERS, coverAvailability, libraryView, type GalleryFilters, type LibraryItem } from './library';

const options = { collection: COLLECTIONS, duration: DURATIONS, availability: AVAILABILITY };
const fields = Object.keys(options) as (keyof GalleryFilters)[];
export const hasFilters = (filters: GalleryFilters) => fields.some((key) => filters[key] !== 'all');
export const resetFilters = () => useUiStore.setState({ galleryFilters: NO_FILTERS });

/** 只在打开筛选时统计还可检查的模板。没有画过的不会计入已就绪，用户可以按批补查。 */
function FilterOptions({ items }: { items: readonly LibraryItem[] }) {
  const { t } = useTranslation();
  const filters = useUiStore((s) => s.galleryFilters);
  const tab = useUiStore((s) => s.galleryTab);
  const group = useUiStore((s) => s.galleryGroup);
  const query = useUiStore((s) => s.galleryQuery);
  const favorites = useUiStore((s) => s.settings.editor.favoriteTemplates);
  const recent = useUiStore((s) => s.settings.editor.recentTemplates);
  const checks = useCoverStore((s) => s.checks);
  const checking = useCoverStore((s) => s.checking);
  const candidates = libraryView(items, { tab, group, query, extra: { ...filters, availability: 'all' }, favorites, recent, checks });
  const pending = candidates.sections.flatMap((s) => s.items).filter((item) => coverAvailability(item, checks) === 'unknown');
  return (
    <>
      <div className="flex items-center justify-between">
        <PopoverTitle className="font-semibold">{t('presetFlow.filters.title')}</PopoverTitle>
        <Button variant="ghost" size="sm" disabled={!hasFilters(filters)} onClick={resetFilters} data-testid="gallery-filter-reset">
          {t('presetFlow.filters.reset')}
        </Button>
      </div>
      {fields.map((field) => {
        const label = t(`presetFlow.filters.${field}.label`);
        return (
          <div key={field} className="flex flex-col gap-1">
            <span className="text-xs text-fg-muted">{label}</span>
            <ToggleGroup value={[filters[field]]} aria-label={label} onValueChange={([value]) => {
              if (value && options[field].some((v) => v === value)) useUiStore.setState({ galleryFilters: { ...filters, [field]: value } });
            }}>
              {options[field].map((key) => (
                <ToggleGroupItem className="flex-auto px-1.5 text-xs" key={key} value={key} data-testid={`gallery-filter-${field}-${key}`}>
                  {t(`presetFlow.filters.${field}.${key}`)}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        );
      })}
      <p className="text-xs leading-relaxed text-fg-subtle">{t('presetFlow.filters.scope')}</p>
      <div className="flex items-center justify-between gap-2">
        <span className="num text-xs text-fg-muted" role="status" data-testid="gallery-unchecked">
          {t('presetFlow.filters.unchecked', { n: pending.length })}
        </span>
        {checking > 0 ? (
          <Button variant="secondary" size="sm" onClick={() => covers.stopChecks()} data-testid="gallery-check-stop">{t('presetFlow.filters.stop', { n: checking })}</Button>
        ) : (
          <Button variant="secondary" size="sm" disabled={!pending.length} onClick={() => covers.check(pending.slice(0, CHECK_BATCH).map((i) => i.entry))} data-testid="gallery-check">
            {pending.length > 0 ? t('presetFlow.filters.check', { n: Math.min(CHECK_BATCH, pending.length) }) : t('presetFlow.filters.checked')}
          </Button>
        )}
      </div>
    </>
  );
}

export function GalleryFilterButton({ items }: { items: readonly LibraryItem[] }) {
  const { t } = useTranslation();
  const active = useUiStore((s) => hasFilters(s.galleryFilters));
  const title = t('presetFlow.filters.title');
  return (
    <Popover>
      <PopoverTrigger render={<Button variant={active ? 'secondary' : 'ghost'} size="icon-sm" aria-label={title} title={title} data-testid="gallery-filters" />}>
        <FunnelSimple size={ICON.sm} weight={active ? 'fill' : 'regular'} className={active ? 'text-primary' : 'text-fg-muted'} />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-[312px] flex-col gap-3" aria-label={title} data-testid="gallery-filter-options">
        <FilterOptions items={items} />
      </PopoverContent>
    </Popover>
  );
}

export function GalleryFilterSummary() {
  const { t } = useTranslation();
  const filters = useUiStore((s) => s.galleryFilters);
  if (!hasFilters(filters)) return null;
  const label = fields.filter((k) => filters[k] !== 'all').map((k) => t(`presetFlow.filters.${k}.${filters[k]}`)).join(' · ');
  return (
    <button type="button" className="flex w-full items-center justify-between gap-2 rounded-md bg-control px-2 py-1 text-xs text-fg-muted hover:bg-control-hi hover:text-foreground"
      title={label} aria-label={t('presetFlow.filters.clear', { label })} onClick={resetFilters} data-testid="gallery-filter-summary">
      <span className="truncate">{label}</span><X size={ICON.xs} />
    </button>
  );
}
