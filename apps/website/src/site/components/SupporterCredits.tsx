import { useState } from 'react';
import { useTranslation } from 'react-i18next';

export function SupporterCredits() {
  const { t } = useTranslation();
  const [filter, setFilter] = useState('');
  if (!__PUBLIC_CREDITS__.length) return null;
  const rows = [...__PUBLIC_CREDITS__].filter((r) => !filter || r.frame === Number(filter)).sort((a, b) => a.frame - b.frame);
  return (
    <section aria-label={t('site.open.supporters')} className="mt-7">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-semibold">{t('site.open.supporters')}</h3>
        <input
          type="search"
          value={filter}
          inputMode="numeric"
          onChange={(event) => setFilter(event.target.value.replace(/\D/g, '').slice(0, 6))}
          className="w-36 rounded-md border border-site-line bg-control px-3 py-2 text-xs"
          placeholder={t('site.open.findFrame')}
          aria-label={t('site.open.findFrame')}
        />
      </div>
      <ol className="mt-3 max-h-72 overflow-auto">
        {rows.map((row) => (
          <li key={row.frame} className="flex items-baseline gap-5 border-t border-site-line py-2 text-sm">
            <span className="t-mono shrink-0 text-xs text-primary-text">{t('site.open.frame', { n: String(row.frame).padStart(4, '0') })}</span>
            <bdi className="break-all">{row.name ?? t('site.open.anonymous')}</bdi>
          </li>
        ))}
      </ol>
    </section>
  );
}
