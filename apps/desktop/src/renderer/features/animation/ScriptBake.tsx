// 脚本页右上角的“转成关键帧”：选误差上限，转完在时间轴上手调（docs/animation-editor.md 15.8）。
import { Button } from '@allay/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { Diamond } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DEFAULT_BAKE_TOLERANCE } from '../../../shared/animation/bake';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { bakeCurrentScript } from './bakeCurrent';

export function ScriptBake() {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tolerance, setTolerance] = useState(DEFAULT_BAKE_TOLERANCE);
  const has = useProjectStore((s) => !!s.template?.animation?.doc.script);
  const run = async () => {
    setBusy(true);
    const r = await bakeCurrentScript(tolerance);
    setBusy(false);
    if (r.ok) setOpen(false);
    notify(r.ok ? 'info' : 'error', r.ok ? t('anim.script.baked', { keys: r.keys, layers: r.layers }) : r.text);
  };
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="text-fg-subtle" disabled={!has} aria-label={t('anim.script.bake')} title={t('anim.script.bake')} data-testid="script-bake" />}>
        <Diamond size={ICON.md - 1} />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-2.5 p-3 text-sm" data-testid="script-bake-panel">
        <p className="text-xs leading-snug text-fg-muted">{t('anim.script.bakeHint')}</p>
        <div className="grid grid-cols-[1fr_96px] items-center gap-2.5">
          <span className="text-fg-muted">{t('anim.script.tolerance')}</span>
          <ScrubNumberField value={tolerance} min={0.05} max={20} step={0.05} decimals={2} label={t('anim.script.tolerance')} testId="script-bake-tolerance" onChange={setTolerance} />
        </div>
        <Button disabled={busy} onClick={() => void run()} data-testid="script-bake-run">
          <Diamond size={ICON.sm} />
          {t(busy ? 'anim.script.baking' : 'anim.script.bake')}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
