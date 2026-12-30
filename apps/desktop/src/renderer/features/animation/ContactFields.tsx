import { Button } from '@allay/ui/components/button';
import { BooleanField, EnumField, ScrubNumberField, SoundField } from '@allay/ui/editor';
import { CaretDown } from '@phosphor-icons/react';
import { useContext, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { compositionPath } from '../../../shared/animation/composition-time';
import { contactHash, staleContacts, type ContactRange } from '../../../shared/animation/contact-tracks';
import { carryProps } from '../../../shared/animation/hand-contact';
import { docDuration } from '../../../shared/animation/resolve';
import { MAX_AUDIO_TRACKS, type AnimationDoc } from '../../../shared/animation/schema';
import { dispatch } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useProjectStore } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { InspectorQuery, Row } from './InspectorFields';

type Hand = 'leftHand' | 'rightHand';
type ContactProps = { layer: string; hand?: Hand };

/** 数字用所在合成里的时刻。工作区和播放头属于主时间轴，取用时换算。 */
function RangeFields({ bounds, range, set, work, offset, hand }: {
  bounds: ContactRange; range: ContactRange; set(r: ContactRange): void;
  work: ContactRange | undefined; offset: number | null; hand: boolean;
}) {
  const { t } = useTranslation();
  const prefix = hand ? 'hand' : 'foot';
  const clamp = (n: number) => Math.max(bounds.from, Math.min(bounds.to, n));
  const area = offset !== null && work ? { from: clamp(work.from - offset), to: clamp(work.to - offset) } : undefined;
  return <>
    <Row label={t('contactsFlow.range')}>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" variant="secondary" onClick={() => set(bounds)} data-testid={`anim-${prefix}-all`}>{t('contactsFlow.all')}</Button>
        {area && area.to > area.from && <Button size="sm" variant="secondary" onClick={() => set(area)} data-testid={`anim-${prefix}-work`}>{t('contactsFlow.work')}</Button>}
      </div>
    </Row>
    {(['from', 'to'] as const).map((key) => {
      const label = t(`contactsFlow.${key}`);
      return <Row key={key} label={label}>
        <div className="flex gap-1">
          <ScrubNumberField className="min-w-0 flex-1" value={range[key]} min={bounds.from} max={bounds.to} step={0.01} decimals={4} unit="s"
            label={label} testId={`anim-${prefix}-${key}`} onChange={(v) => set({ ...range, [key]: v })} />
          {offset !== null && <Button variant="secondary" size="sm" aria-label={t('contactsFlow.useHead', { label })} data-testid={`anim-${prefix}-${key}-head`}
            onClick={() => set({ ...range, [key]: clamp(useTransportStore.getState().time - offset) })}>{t('contactsFlow.head')}</Button>}
        </div>
      </Row>;
    })}
  </>;
}

function Options({ layer, hand, doc }: ContactProps & { doc: AnimationDoc }) {
  const { t } = useTranslation();
  const role = doc.layers.find((l) => l.id === layer);
  const bake = role && 'contacts' in role ? role.contacts : undefined;
  const path = compositionPath(doc, layer);
  const offset = path.some((g) => g.remap) ? null : path.reduce((v, g) => v + (g.offset ?? 0), 0);
  const end = path.at(-1)?.length ?? docDuration(doc);
  const bounds = { from: role?.from ?? 0, to: Math.min(end, role?.to ?? end) };
  const [chosen, choose] = useState<ContactRange | null>(() => {
    if (!hand || offset === null) return null;
    const from = Math.max(bounds.from, Math.min(bounds.to, useTransportStore.getState().time - offset));
    return { from, to: Math.min(bounds.to, from + 1) };
  });
  const range = chosen ?? bounds;
  const [feet, setFeet] = useState(() => !bake?.spans.length || bake.spans.some((s) => s.kind === 'feet'));
  const [sounds, setSounds] = useState(!!bake?.sounds);
  const [markers, setMarkers] = useState(!!hand || !!bake?.markers);
  const [keep, setKeep] = useState(true);
  // 再次打开面板时从上次未手调的声音事件取回参数，不再在工程里存一份音效引用。
  const [last] = useState(() => {
    const hashes = new Map(bake?.sounds?.map(([id, , hash]) => [id, hash]));
    return doc.sounds.find((s) => s.id && hashes.has(s.id) && hashes.get(s.id) === contactHash(s));
  });
  const [gain, setGain] = useState(last?.gain ?? 0.7);
  const [track, setTrack] = useState(last?.track ?? 1);
  const [sound, setSound] = useState<string | null>(bake?.override && typeof last?.sound === 'string' ? last.sound : null);
  const [prop, setProp] = useState('');
  const [busy, setBusy] = useState(false);
  const props = useMemo(() => hand ? carryProps(doc, layer) : [], [doc, hand, layer]);
  const current = props.find((l) => l.id === prop) ?? props[0];
  const invalid = range.from < bounds.from || range.to > bounds.to || range.to - range.from <= (hand ? 0 : 0.05);
  const remap = offset === null && (!!hand || sounds || markers);
  const run = async () => {
    setBusy(true);
    try {
      if (hand) await dispatch('animHandContact', { layer, limb: hand, prop: current!.id, ...range, markers });
      else await dispatch('animPlantFeet', { layer, ...range, feet, sounds, markers, keep, gain, track, ...(sound && { sound }) });
    } catch {
      notify('error', t('contactsFlow.errors.commit'));
    } finally { setBusy(false); }
  };
  const toggle = (name: string, value: boolean, set: (v: boolean) => void) => {
    const label = t(`contactsFlow.${name}`);
    return <Row label={label}><BooleanField value={value} label={label} onChange={set} testId={`anim-${hand ? 'hand' : 'foot'}-${name}`} /></Row>;
  };
  return <div className="flex flex-col gap-0.5 pb-2">
    <p className="py-1 text-xs leading-relaxed text-fg-muted">{t(hand ? 'contactsFlow.handHint' : 'contactsFlow.footHint')}</p>
    {hand && (current ? <Row label={t('contactsFlow.item')}>
      <EnumField value={current.id} label={t('contactsFlow.item')} testId="anim-hand-item" options={props.map((l) => ({ value: l.id, label: l.name }))}
        onChange={setProp} />
    </Row> : <p className="text-xs text-fg-muted">{t('contactsFlow.errors.unsupported')}</p>)}
    <RangeFields bounds={bounds} range={range} set={choose} work={doc.workArea} offset={offset} hand={!!hand} />
    {!hand && <>
      {toggle('feet', feet, setFeet)}
      {toggle('sounds', sounds, setSounds)}
      {sounds && <>
        <Row label={t('contactsFlow.sound')}>
          <SoundField value={sound} label={t('contactsFlow.sound')} testId="anim-foot-sound" onChange={setSound} />
        </Row>
        <p className="text-xs leading-relaxed text-fg-muted">{t(sound ? 'contactsFlow.override' : 'contactsFlow.auto')}</p>
        <Row label={t('contactsFlow.gain')}>
          <ScrubNumberField value={gain} min={0} max={2} step={0.01} label={t('contactsFlow.gain')} testId="anim-foot-gain" onChange={setGain} />
        </Row>
        <Row label={t('contactsFlow.track')}>
          <ScrubNumberField value={track} min={1} max={MAX_AUDIO_TRACKS} step={1} label={t('contactsFlow.track')} testId="anim-foot-track" onChange={setTrack} />
        </Row>
      </>}
      {toggle('keep', keep, setKeep)}
      {!keep && <p role="status" className="text-xs text-warning">{t('contactsFlow.overwrite')}</p>}
    </>}
    {toggle('markers', markers, setMarkers)}
    {(invalid || remap) && <p role="status" className="text-xs text-warning">{t(remap ? 'contactsFlow.errors.remap' : 'contactsFlow.errors.interval')}</p>}
    <Button variant="secondary" size="sm" className="mt-1" data-testid={hand ? 'anim-hand-apply' : 'anim-foot-apply'}
      disabled={busy || role?.locked || invalid || remap || (hand ? !current : !feet && !markers && !sounds)} onClick={() => void run()}>
      {t(busy ? 'contactsFlow.working' : hand ? 'contactsFlow.carry' : bake ? 'contactsFlow.rebuild' : 'contactsFlow.generate')}
    </Button>
  </div>;
}

export function ContactFields(props: ContactProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const query = useContext(InspectorQuery);
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  const { layer, hand } = props;
  const stale = useMemo(() => doc && !hand ? staleContacts(doc, layer) : [], [doc, hand, layer]);
  const title = t(hand ? 'contactsFlow.hand' : 'contactsFlow.title');
  if (!doc || (query && !title.toLowerCase().includes(query))) return null;
  const expanded = open || !!query;
  return <div data-row="" className="flex flex-col gap-1">
    <Button variant="ghost" size="sm" className="justify-start" data-testid={hand ? 'anim-hand-options' : 'anim-foot-options'}
      aria-expanded={expanded} onClick={() => setOpen(!open)}>
      <CaretDown aria-hidden="true" className={expanded ? '' : '-rotate-90'} />{title}
    </Button>
    {stale.length > 0 && <p className="text-xs leading-relaxed text-warning" role="status" data-testid="anim-foot-stale">
      {t('contactsFlow.stale', { kinds: [...new Set(stale.map((s) => t(`contactsFlow.${s.kind}`)))].join(' · '), from: stale[0]!.from.toFixed(2), to: stale[0]!.to.toFixed(2) })}
    </p>}
    {expanded && <InspectorQuery.Provider value=""><Options {...props} doc={doc} /></InspectorQuery.Provider>}
  </div>;
}
