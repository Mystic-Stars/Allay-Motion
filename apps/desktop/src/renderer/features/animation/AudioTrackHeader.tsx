import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { ScrubNumberField } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { CaretDown, FileArrowUp, Headphones, Plus, SpeakerHigh, SpeakerSlash, Trash } from '@phosphor-icons/react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { trackCount } from '../../../shared/animation/audio-tracks';
import { MAX_SOUNDS, type AnimationDoc, type AudioTrack } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { importOnTrack } from './importAudio';

const DEFAULT_SOUND = 'minecraft:ui.button.click';

export function AudioTrackHeader({ doc, track, width }: { doc: AnimationDoc; track: number; width: number }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const data = doc.audioTracks?.[track - 1];
  const label = data?.name ?? t('audioEdit.track', { n: track });
  const edit = (patch: AudioTrack) => trigger('animAudioTrack', { kind: 'update', track, patch });
  const empty = !doc.sounds.some((s) => (s.track ?? 1) === track);
  const full = doc.sounds.length >= MAX_SOUNDS;
  const choose = async () => {
    if (busy) return;
    setBusy(true);
    try {
      await importOnTrack(track);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ width }} className="flex shrink-0 items-center gap-px pr-1 text-xs text-fg-muted">
      <Popover>
        <PopoverTrigger data-testid={`audio-track-settings-${track}`} title={t('audioEdit.trackSettings')}
          className="flex h-6 min-w-0 flex-1 items-center gap-1 rounded-sm pl-1 text-left hover:bg-control hover:text-foreground">
          <span className="min-w-0 truncate">{label}</span><CaretDown size={ICON.xs} className="shrink-0" />
        </PopoverTrigger>
        <PopoverContent align="start" side="top" className="flex w-64 flex-col gap-2.5 p-3 text-sm" onPointerDown={(e) => e.stopPropagation()}>
          <label className="flex flex-col gap-1">
            <span className="text-xs text-fg-muted">{t('audioEdit.trackName')}</span>
            <Input key={data?.name} defaultValue={data?.name ?? ''} placeholder={t('audioEdit.track', { n: track })} maxLength={60}
              data-testid="audio-track-name" onBlur={(e) => {
                const name = e.currentTarget.value.trim();
                if (name !== (data?.name ?? '')) edit({ name });
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') e.currentTarget.value = data?.name ?? '';
              }} />
          </label>
          <div className="grid grid-cols-[1fr_108px] items-center gap-2">
            <span className="text-fg-muted">{t('audioEdit.trackGain')}</span>
            <ScrubNumberField label={t('audioEdit.trackGain')} min={0} max={2} step={0.01} decimals={2} fill value={data?.gain ?? 1}
              testId="audio-track-gain" onChange={(gain) => edit({ gain })} />
          </div>
          <p className="text-xs leading-snug text-fg-subtle">{t('audioEdit.trackHint')}</p>
          {trackCount(doc) > 1 && (
            <div className="flex flex-col gap-1">
              <Button variant="destructive" disabled={!empty} data-testid="audio-track-remove"
                onClick={() => trigger('animAudioTrack', { kind: 'remove', track })}>
                <Trash size={ICON.sm} />{t('audioEdit.removeTrack')}
              </Button>
              {!empty && <p className="text-xs text-fg-subtle">{t('audioEdit.removeHint')}</p>}
            </div>
          )}
        </PopoverContent>
      </Popover>
      <Button variant="ghost" size="icon-xs" aria-pressed={!!data?.muted} title={t('audioEdit.mute')} aria-label={`${label} · ${t('audioEdit.mute')}`}
        data-testid={`audio-track-mute-${track}`} className="aria-pressed:text-danger" onClick={() => edit({ muted: !data?.muted })}>
        {data?.muted ? <SpeakerSlash size={ICON.sm} /> : <SpeakerHigh size={ICON.sm} />}
      </Button>
      <Button variant="ghost" size="icon-xs" aria-pressed={!!data?.solo} title={t('audioEdit.solo')} aria-label={`${label} · ${t('audioEdit.solo')}`}
        data-testid={`audio-track-solo-${track}`} className="aria-pressed:text-primary-text" onClick={() => edit({ solo: !data?.solo })}>
        <Headphones size={ICON.sm} />
      </Button>
      <Button variant="ghost" size="icon-xs" disabled={busy || full} aria-label={t('audioEdit.import')} title={t('audioEdit.import')}
        data-testid={`audio-track-import-${track}`} onClick={() => void choose()}>
        <FileArrowUp size={ICON.sm} />
      </Button>
      <Button variant="ghost" size="icon-xs" disabled={full} aria-label={t('anim.sounds.add')} title={t('anim.sounds.add')}
        data-testid={track === 1 ? 'anim-sound-add' : `anim-sound-add-${track}`} onClick={() => trigger('animAddSound', { sound: DEFAULT_SOUND, track })}>
        <Plus size={ICON.sm} />
      </Button>
    </div>
  );
}
