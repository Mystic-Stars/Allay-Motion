// 音素草稿只存在于当前对白窗口。只把确认过的两条口型曲线写进工程。
import type { AudioCue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Textarea } from '@allay/ui/components/misc';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { CaretDown, CaretRight, FileText } from '@phosphor-icons/react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Span } from '../../../../shared/animation/dialogue';
import type { MouthFrame } from '../../../../shared/animation/lip-sync';
import {
  alignPhonemes, decodePhonemes, draftShapes, mapShape, MAX_PHONEME_BYTES, MAX_PHONEMES, MOUTH_SHAPES,
  movePhonemeEdge, parsePhonemes, phonemeText, type MouthShape, type PhonemeClock, type PhonemeResult,
} from '../../../../shared/animation/phonemes';
import { voiceParams } from '../../../audio/schedule';
import { useCaptionDraft, type CaptionGuard } from './captionDraft';
import { Field } from './DialogueFields';

type ErrorInfo = Extract<PhonemeResult, { error: string }>;
interface Draft { raw: string; clip: string | null; clock: PhonemeClock }
const empty: Draft = { raw: '', clock: 'source', clip: null };

export function usePhonemeDraft(guard: CaptionGuard, clip: string | null, cue: AudioCue | null) {
  const [draft, setDraft] = useState(empty);
  const [reading, setReading] = useState(false);
  const [readError, setReadError] = useState<ErrorInfo | null>(null);
  const [open, expand] = useState(false);
  const parsed = useMemo(() => draft.raw.trim() ? parsePhonemes(draft.raw) : null, [draft.raw]);
  const mismatch = !!draft.raw.trim() && draft.clip !== clip;
  const error = readError ?? (parsed && 'error' in parsed ? parsed : null);
  const phonemes = useMemo(() => parsed && 'cues' in parsed && cue && !mismatch ?
    alignPhonemes(parsed.cues, draft.clock, { at: cue.at, offset: cue.offset, rate: voiceParams(cue).rate }) : [], [parsed, draft.clock, cue, mismatch]);
  // 切换页面或关闭时保护输入。音素必须在看过预览后主动应用，不能在离开时直接写回。
  useCaptionDraft(guard, !!draft.raw.trim() || reading, null);
  const update = (raw: string, clock = draft.clock) => {
    setReadError(null);
    setDraft({ raw, clock, clip: raw ? clip : null });
  };
  const load = async (file: File) => {
    setReading(true);
    try {
      const result: PhonemeResult = file.size > MAX_PHONEME_BYTES ? { error: 'size', line: 1 } : decodePhonemes(new Uint8Array(await file.arrayBuffer()));
      if ('error' in result) {
        if (result.editable) update(result.editable);
        else setReadError(result);
      } else update(phonemeText(result.cues));
    } catch {
      setReadError({ error: 'encoding', line: 1 });
    } finally {
      setReading(false);
    }
  };
  const estimate = (frames: readonly MouthFrame[], span: Span) => {
    expand(true);
    const cues = draftShapes(frames, span);
    if (cues.length > MAX_PHONEMES) setReadError({ error: 'limit', line: MAX_PHONEMES + 1 });
    else update(phonemeText(cues), 'timeline');
  };
  return { ...draft, parsed, error, phonemes, reading, mismatch, load, update, estimate, open, expand, blocked: reading || !!error || mismatch };
}

export type PhonemeDraft = ReturnType<typeof usePhonemeDraft>;

export function PhonemeEditor({ state, enabled }: { state: PhonemeDraft; enabled: boolean }) {
  const { t } = useTranslation();
  const { raw, clock, update, parsed, error, mismatch, reading, open, expand } = state;
  const input = useRef<HTMLInputElement>(null);
  const [index, select] = useState(0);
  const cues = parsed && 'cues' in parsed ? parsed.cues : [];
  const i = Math.min(index, cues.length - 1);
  const active = cues[i];
  const disabled = reading || !enabled || mismatch;
  const followCaret = (field: HTMLTextAreaElement) => {
    if (!active || raw.trimStart().startsWith('{')) return;
    const prior = field.value.slice(0, field.selectionStart).split('\n').slice(0, -1);
    select(Math.min(cues.length - 1, prior.filter((line) => /^\s*[\d.]/.test(line)).length));
  };
  const remap = (value: string, all: boolean) => {
    const shape = MOUTH_SHAPES.find((s) => s === value);
    if (active && shape) update(phonemeText(mapShape(cues, i, shape, all)));
  };
  const shapeLabel = (value: MouthShape) => t(`speechFlow.shapes.${value}`);
  return (
    <div className="col-span-2 flex min-w-0 flex-col gap-2" aria-busy={reading}>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="ghost" data-testid="dialogue-phonemes" aria-expanded={open} aria-controls="phoneme-body" onClick={() => expand(!open)}>
          {open ? <CaretDown /> : <CaretRight />}{t('speechFlow.phones.title')}
        </Button>
        {!!cues.length && <span className="num text-xs text-fg-muted">{t('speechFlow.phones.total', { count: cues.length })}</span>}
        {mismatch && <Button size="sm" variant="secondary" disabled={!enabled || reading} onClick={() => update(raw)} data-testid="dialogue-phoneme-rebind">
          {t('speechFlow.phones.rebind')}
        </Button>}
        {(raw || error) && <Button variant="ghost" size="sm" disabled={reading} data-testid="dialogue-phoneme-clear" onClick={() => {
          select(0);
          update('', 'source');
        }}>{t('speechFlow.phones.clear')}</Button>}
      </div>
      {mismatch && <p role="alert" className="text-warning">{t('speechFlow.phones.mismatch')}</p>}
      {error && <p role="alert" className="text-warning" data-testid="dialogue-phoneme-error">
        {t('speechFlow.phones.issue', { line: error.line, reason: t(`speechFlow.phones.errors.${error.error}`) })}
      </p>}
      {reading && <p role="status">{t('speechFlow.phones.reading')}</p>}
      <div id="phoneme-body" hidden={!open}>
        <div className="grid grid-cols-2 gap-5">
          <div className="flex min-w-0 flex-col gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <input ref={input} hidden type="file" accept=".txt,.tsv,.csv,.lab,.json" data-testid="dialogue-phoneme-file" disabled={disabled || !!raw.trim()}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  if (file) { select(0); void state.load(file); }
                  e.currentTarget.value = '';
                }} />
              <Button size="sm" variant="secondary" disabled={disabled || !!raw.trim()} onClick={() => input.current?.click()}>
                <FileText />{t('speechFlow.phones.choose')}
              </Button>
              <span className="text-xs text-fg-subtle">{t('speechFlow.phones.columns')}</span>
            </div>
            <Textarea className="num min-h-28 text-xs" spellCheck={false} value={raw} readOnly={disabled}
              data-testid="dialogue-phoneme-text" aria-label={t('speechFlow.phones.title')} aria-invalid={!!error}
              onClick={(e) => followCaret(e.currentTarget)} onKeyUp={(e) => followCaret(e.currentTarget)}
              placeholder={t('speechFlow.phones.example')} onChange={(e) => update(e.currentTarget.value)} />
            <p className="text-xs leading-snug text-fg-subtle">{t('speechFlow.phones.format')}</p>
          </div>
          <div className="flex min-w-0 flex-col gap-2">
            <Field label={t('speechFlow.phones.clock')}>
              <EnumField value={clock} testId="dialogue-phoneme-clock" label={t('speechFlow.phones.clock')}
                options={(['source', 'clip', 'timeline'] as const).map((value) => ({ value, label: t(`speechFlow.phones.${value}`) }))}
                onChange={(value) => { if (!disabled && (value === 'source' || value === 'clip' || value === 'timeline')) update(raw, value); }} />
            </Field>
            {active && !disabled && <>
              <div className="flex min-w-0 items-center gap-1">
                <Button size="sm" variant="secondary" disabled={!i} onClick={() => select(i - 1)}>{t('speechFlow.phones.prev')}</Button>
                <span className="num min-w-0 flex-1 truncate text-center" title={active.label}>{i + 1} / {cues.length} · {active.label}</span>
                <Button size="sm" variant="secondary" disabled={i >= cues.length - 1} onClick={() => select(i + 1)}>{t('speechFlow.phones.next')}</Button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(['from', 'to'] as const).map((side) => (
                  <ScrubNumberField key={side} value={active[side]} step={0.005} decimals={6} minDecimals={2} min={0} unit="s" commitOnBlur
                    label={t(`speechFlow.${side}`)} lead={t(`speechFlow.${side}`)} testId={'dialogue-phoneme-' + side}
                    onChange={(v) => {
                      const next = movePhonemeEdge(cues, i, side, v);
                      if (next !== cues) update(phonemeText(next));
                    }} />
                ))}
              </div>
              <Field label={t('speechFlow.hint')}>
                <EnumField value={active.shape} label={t('speechFlow.hint')} testId="dialogue-phoneme-shape"
                  options={MOUTH_SHAPES.map((value) => ({ value, label: shapeLabel(value) }))} onChange={(value) => remap(value, false)} />
              </Field>
              <Button size="sm" variant="secondary" className="min-w-0" data-testid="dialogue-phoneme-map" onClick={() => remap(active.shape, true)}>
                <span className="truncate">{t('speechFlow.phones.all', { label: active.label, shape: shapeLabel(active.shape) })}</span>
              </Button>
            </>}
            <p className="text-xs leading-snug text-fg-subtle">{t('speechFlow.phones.help')}</p>
          </div>
        </div>
      </div>
    </div>
  );
}
