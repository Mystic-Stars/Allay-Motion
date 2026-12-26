import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@allay/ui/components/button';
import { CaretDown, CaretUp } from '@phosphor-icons/react';
import { usePrefs } from '../prefs';
import { Wall, wallCopy } from '../activate/Wall';

export function SupporterCredits() {
  const { t } = useTranslation();
  const { language } = usePrefs();
  const [open, setOpen] = useState(false);
  const copy = wallCopy[language];
  return (
    <section aria-label={t('site.open.supporters')} className="mt-7 border-t border-site-line pt-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="t-h3">{t('site.open.supporters')}</h3>
        <a href="./activate/#profile" className="link-focus text-[14px] text-primary-text hover:underline">{copy.center}</a>
      </div>
      <Button
        type="button" data-testid="show-credits" variant="secondary" size="lg"
        className="mt-4 h-10 w-full text-[14px]" aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {copy.show}
        {open ? <CaretUp size={16} /> : <CaretDown size={16} />}
      </Button>
      {open && <Wall />}
    </section>
  );
}
