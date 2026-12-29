import { Button } from '@allay/ui/components/button';
import { Textarea } from '@allay/ui/components/misc';
import { BooleanField, EnumField } from '@allay/ui/editor';
import { FileText } from '@phosphor-icons/react';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { addCaptions, decodeSrt, MAX_SRT_BYTES, parseSrt, type SrtResult } from '../../../../shared/animation/dialogue';
import { docDuration } from '../../../../shared/animation/resolve';
import { MAX_ANIMATION_DURATION, MAX_LAYERS } from '../../../../shared/animation/schema';
import { useProjectStore } from '../../../stores/projectStore';
import { useTransportStore } from '../../../stores/transportStore';
import { TimeField, useTimeUnits } from '../TimeField';
import { useAnimationUi } from '../uiState';
import type { SpeechProps } from './actions';
import { useCaptionDraft, type CaptionGuard } from './captionDraft';
import { Field, SpanFields, SpeakerField, VoiceField } from './DialogueFields';

export function CaptionImport({ doc, apply, guard }: SpeechProps & { guard: CaptionGuard }) {
  const { t } = useTranslation();
  const duration = docDuration(doc);
  const output = useProjectStore((s) => s.output);
  const playhead = useTransportStore((s) => s.time);
  const { format } = useTimeUnits();
  const [mode, setMode] = useState('srt');
  const fileInput = useRef<HTMLInputElement>(null);
  const [raw, setRaw] = useState('');
  const [file, setFile] = useState<{ name: string; parsed: SrtResult } | null>(null);
  const [reading, setReading] = useState(false);
  const [manual, setManual] = useState('');
  const [span, setSpan] = useState(() => ({ from: playhead, to: Math.min(MAX_ANIMATION_DURATION, playhead + 2) }));
  const [anchor, setAnchor] = useState('original');
  const [audio, setAudio] = useState(() => String(Math.max(0, doc.sounds.findIndex((s) => s.id === useAnimationUi.getState().sound))));
  const [nudge, setNudge] = useState(0);
  const [speaker, setSpeaker] = useState('_auto');
  const [extend, setExtend] = useState(false);
  const parsed = useMemo((): SrtResult | null => {
    if (mode === 'manual') return manual.trim() ? { cues: [{ ...span, text: manual }] } : null;
    return file?.parsed ?? (raw ? parseSrt(raw) : null);
  }, [mode, raw, manual, file, span]);
  const cues = parsed && 'cues' in parsed ? parsed.cues : [];
  const first = cues[0]?.from ?? 0;
  const target = anchor === 'head' ? playhead : anchor === 'sound' ? doc.sounds[Number(audio)]?.at ?? 0 : first;
  const offset = mode === 'manual' ? 0 : target - first + nudge;
  const end = cues.reduce((n, c) => Math.max(n, c.to + offset), 0);
  const needsTime = end > duration + 1e-8;
  const over = first + offset < -1e-8 || end > MAX_ANIMATION_DURATION + 1e-8;
  const tooMany = doc.layers.length + cues.length > MAX_LAYERS;
  const canAdd = !!cues.length && !over && !tooMany && (!needsTime || (typeof doc.duration === 'number' && extend)) && !reading;
  const save = () => apply('add', addCaptions(doc, cues, { output, offset, extend, speaker: speaker === '_auto' ? undefined : speaker }));
  useCaptionDraft(guard, !!(reading || file || raw || manual), canAdd ? save : null);
  const load = async (input: File) => {
    setReading(true);
    try {
      const result: SrtResult = input.size > MAX_SRT_BYTES ? { error: 'size', line: 1 } : decodeSrt(new Uint8Array(await input.arrayBuffer()));
      setFile({ name: input.name, parsed: result });
    } catch {
      setFile({ name: input.name, parsed: { error: 'encoding', line: 1 } });
    } finally {
      setReading(false);
    }
  };
  return (
    <div className="grid min-w-0 grid-cols-2 gap-5" aria-busy={reading}>
      <div className="flex min-w-0 flex-col gap-2">
        <EnumField label={t('speechFlow.source')} value={mode} testId="dialogue-source" onChange={setMode}
          options={['srt', 'manual'].map((value) => ({ value, label: t(`speechFlow.${value}`) }))} />
        {mode === 'srt' ? (
          <>
            <input ref={fileInput} type="file" hidden accept=".srt,application/x-subrip" data-testid="dialogue-file"
              onChange={(e) => {
                const input = e.currentTarget.files?.[0];
                if (input) void load(input);
                e.currentTarget.value = '';
              }} />
            <div className="flex min-w-0 items-center gap-2">
              <Button variant="secondary" size="sm" disabled={reading} data-testid="dialogue-browse" onClick={() => fileInput.current?.click()}>
                <FileText />{t('speechFlow.choose')}
              </Button>
              {reading ? <span role="status">{t('speechFlow.reading')}</span> : file && <span className="truncate" title={file.name}>{file.name}</span>}
              {file && <Button size="sm" variant="ghost" onClick={() => setFile(null)}>{t('speechFlow.paste')}</Button>}
            </div>
            {!file && <Textarea value={raw} onChange={(e) => setRaw(e.currentTarget.value)} aria-label={t('speechFlow.paste')}
              placeholder={t('speechFlow.example')} className="num min-h-36 resize-y text-xs" data-testid="dialogue-srt" />}
            <p className="text-xs leading-snug text-fg-subtle">{t('speechFlow.importHint')}</p>
            <Field label={t('speechFlow.align')}>
              <EnumField value={anchor} label={t('speechFlow.align')} testId="dialogue-anchor" onChange={setAnchor}
                options={['original', 'head', ...(doc.sounds.length ? ['sound'] : [])].map((value) => ({ value, label: t(`speechFlow.anchor.${value}`) }))} />
            </Field>
            {anchor === 'sound' && <VoiceField doc={doc} value={audio} onChange={setAudio} />}
            <Field label={t('speechFlow.nudge')}>
              <TimeField value={nudge} min={-MAX_ANIMATION_DURATION} max={MAX_ANIMATION_DURATION} step={1 / output.fps} decimals={4}
                label={t('speechFlow.nudge')} testId="dialogue-nudge" onChange={setNudge} />
            </Field>
          </>
        ) : (
          <>
            <Textarea value={manual} onChange={(e) => setManual(e.currentTarget.value)} maxLength={500} aria-label={t('speechFlow.text')}
              placeholder={t('speechFlow.text')} className="min-h-32 resize-y" data-testid="dialogue-manual" />
            <SpanFields value={span} max={MAX_ANIMATION_DURATION} onChange={setSpan} />
          </>
        )}
        <SpeakerField doc={doc} value={speaker} onChange={setSpeaker} extra={[{ value: '_auto', label: t(mode === 'srt' ? 'speechFlow.byName' : 'speechFlow.none') }]} />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <p className="font-medium">{t('speechFlow.preview', { count: cues.length })}</p>
        <div className="flex max-h-64 min-h-36 flex-1 flex-col gap-2 overflow-y-auto rounded-md bg-well p-3">
          {cues.slice(0, 50).map((cue, i) => (
            <div key={i} className="min-w-0">
              <p className="num text-xs text-fg-muted">{format(cue.from + offset)} – {format(cue.to + offset)}</p>
              <p className="break-words whitespace-pre-line">{cue.text}</p>
            </div>
          ))}
          {cues.length > 50 && <p className="text-xs text-fg-subtle">{t('speechFlow.first50')}</p>}
          {!parsed && <p className="text-fg-subtle">{t('speechFlow.emptyImport')}</p>}
          {parsed && 'error' in parsed && <p role="alert" className="text-danger">{t('speechFlow.lineError', { line: parsed.line, detail: t(`speechFlow.errors.${parsed.error}`) })}</p>}
        </div>
        {over || tooMany || (needsTime && typeof doc.duration !== 'number') ? (
          <p role="alert" className="text-warning">{t(`speechFlow.errors.${tooMany ? 'limit' : over ? 'range' : 'duration'}`)}</p>
        ) : needsTime && (
          <div className="flex items-center gap-2">
            <BooleanField value={extend} onChange={setExtend} label={t('speechFlow.extend', { time: format(end) })} testId="dialogue-extend" />
            <span>{t('speechFlow.extend', { time: format(end) })}</span>
          </div>
        )}
        <Button disabled={!canAdd} data-testid="dialogue-add" onClick={save}>{t('speechFlow.add', { count: cues.length })}</Button>
      </div>
    </div>
  );
}
