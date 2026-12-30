// 识别只更新当前弹窗的草稿，用户确认后才会写入工程。
import { Button } from '@allay/ui/components/button';
import { Textarea } from '@allay/ui/components/misc';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { describeEvent, type DescriptionResult } from '../../../shared/animation/event-description';
import type { EventPlan } from '../../../shared/animation/event-plan';

export function EventDescription({ start, apply }: { start: number; apply(plan: EventPlan): void }) {
  const { t } = useTranslation();
  const [text, setText] = useState('');
  const [result, setResult] = useState<DescriptionResult>();
  const change = (value: string) => { setText(value); setResult(undefined); };
  const read = () => {
    const parsed = describeEvent(text, start, (ore) => t(`eventsFlow.ores.${ore}`));
    setResult(parsed);
    if (parsed.ok) apply(parsed.plan);
  };
  return (
    <details>
      <summary className="min-h-6 cursor-pointer text-sm text-fg-muted hover:text-foreground" data-testid="event-description-open">{t('eventsFlow.prompt.title')}</summary>
      <div className="space-y-2 rounded-md bg-surface-1 p-2.5">
        <p className="text-xs text-fg-subtle">{t('eventsFlow.prompt.hint')}</p>
        <Textarea rows={2} maxLength={240} className="min-h-12 resize-y" value={text} data-testid="event-description"
          aria-label={t('eventsFlow.prompt.title')} placeholder={t('eventsFlow.prompt.mine')} onChange={(e) => change(e.currentTarget.value)} />
        <div className="flex flex-wrap items-center gap-1.5">
          {(['mine', 'duel'] as const).map((kind) => (
            <Button key={kind} size="sm" variant="ghost" data-testid={'event-example-' + kind}
              onClick={() => change(t(`eventsFlow.prompt.${kind}`))}>{t(`eventsFlow.prompt.example${kind === 'duel' ? 'Duel' : 'Mine'}`)}</Button>
          ))}
          <Button size="sm" variant="secondary" className="ml-auto" data-testid="event-recognize" disabled={!text.trim()} onClick={read}>{t('eventsFlow.prompt.apply')}</Button>
        </div>
        {result && <p className={result.ok ? 'text-xs text-fg-muted' : 'text-xs text-warning'} data-testid="event-recognition" role="status">
          {result.ok
            ? t('eventsFlow.prompt.applied', { terms: result.matched.join(' → ') || t(`eventsFlow.names.${result.plan.kind}`) })
            : t(`eventsFlow.prompt.${result.error}`)}
        </p>}
      </div>
    </details>
  );
}
