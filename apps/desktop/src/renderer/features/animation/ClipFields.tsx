// 动作片段（docs/animation-editor.md 6.22）：选一个动作，放到播放头；或把这个角色的关键帧存成片段。
import { Button } from '@allay/ui/components/button';
import { BooleanField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { clipDefaults, clipOf, clipRange, travels } from '../../../shared/animation/clips';
import { isBuiltinClip } from '../../../shared/animation/clip-library';
import { OVERLAY_SLOTS } from '../../../shared/animation/roles';
import { MAX_MOTION_CLIPS, OVERLAY_POSE, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useModelBones } from '../models/modelBones';
import { builtinClips, figureOf } from './ClipLibrary';
import { Group, Row } from './InspectorFields';
import { MotionDialog } from './MotionDialog';
import { loadMotions, useMotionLibrary } from './motionLibrary';
import { MotionPreview } from './MotionPreview';
import { MotionClipFields } from './MotionClipFields';
import { motionNameKey } from './motionActions';
import { useAnimationUi } from './uiState';

const NEUTRAL = { speed: 1, repeat: 1, mirror: false, hold: 0, inPlace: false };

export function ClipFields({ doc, layer }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'player' | 'entity' | 'model' }> }) {
  const { t } = useTranslation();
  const saved = doc.clips ?? [];
  const motions = useMotionLibrary((s) => s.list);
  const builtin = builtinClips(layer);
  const [picked, pick] = useState<string>(builtin[0] ?? '');
  const clip = [...saved, ...motions].some((c) => c.id === picked) || builtin.includes(picked) ? picked : builtin[0] ?? saved[0]?.id ?? motions[0]?.id ?? '';
  const content = motions.find((m) => m.id === clip) ?? clipOf(doc, clip);
  const [options, setOptions] = useState({ ...NEUTRAL, ...clipDefaults(clip) });
  const [saving, setSaving] = useState(false);
  const [playing, play] = useState(false);
  useEffect(() => void loadMotions(), []);
  const bones = useModelBones(layer.type === 'model' ? layer.model : '');
  // 选中的关键帧里属于这个角色（或它的骨骼）的
  const mine = new Set(doc.layers.filter((l) => l.id === layer.id || (l.type === 'bone' && l.parent === layer.id)).map((l) => l.id));
  const keys = useAnimationUi((s) => s.keys).filter((k) => mine.has(k.layer));
  const some = new Set(keys.map((k) => k.t)).size > 1;
  const own = saved.find((c) => c.id === clip);
  const clipName = own?.name ?? motions.find((m) => m.id === clip)?.name ?? (clip ? t(motionNameKey(clip)) : '');
  const set = (patch: Partial<typeof options>) => setOptions({ ...options, ...patch });
  const seconds = (key: 'fadeIn' | 'hold' | 'fadeOut', max: number) => (
    <Row label={t(`anim.clips.${key}`)}>
      <ScrubNumberField value={options[key]} min={0} max={max} step={0.05} unit={t('anim.quick.secondsUnit')} label={t(`anim.clips.${key}`)} testId={`anim-clip-${key}`} onChange={(v) => set({ [key]: v })} />
    </Row>
  );
  return (
    <>
    <Group id="clips" title={t('anim.clips.title')}>
      {clip && <Row label={t('anim.clips.clip')}>
        <EnumField value={clip} label={t('anim.clips.clip')} testId="anim-clip"
          options={[...saved.map((c) => ({ value: c.id, label: c.name })), ...motions.map((c) => ({ value: c.id, label: c.category ? `${c.category} · ${c.name}` : c.name })), ...builtin.map((id) => ({ value: id, label: t(motionNameKey(id)) }))]}
          onChange={(id) => {
            pick(id);
            set(clipDefaults(id));
          }} />
      </Row>}
      {content && (
        <div className="flex justify-center rounded-md bg-control py-1" title={t('anim.motions.previewHint')} onPointerEnter={() => play(true)} onPointerLeave={() => play(false)}>
          <MotionPreview clip={content} kind={figureOf(clip, layer)} playing={playing} size={112} />
        </div>
      )}
      <Row label={t('anim.role.speed')}>
        <ScrubNumberField value={options.speed} min={0.1} max={10} step={0.05} unit="×" label={t('anim.role.speed')} testId="anim-clip-speed" onChange={(speed) => set({ speed })} />
      </Row>
      <Row label={t('anim.clips.repeat')}>
        <ScrubNumberField value={options.repeat} min={1} max={100} step={1} decimals={0} label={t('anim.clips.repeat')} testId="anim-clip-repeat" onChange={(v) => set({ repeat: Math.round(v) })} />
      </Row>
      <Row label={t('anim.clips.mirror')}>
        <BooleanField value={options.mirror} label={t('anim.clips.mirror')} testId="anim-clip-mirror" onChange={(mirror) => set({ mirror })} />
      </Row>
      {travels(clip) && !own && <Row label={t('anim.clips.inPlace')}>
        <BooleanField value={options.inPlace} label={t('anim.clips.inPlace')} testId="anim-clip-in-place" onChange={(inPlace) => set({ inPlace })} />
      </Row>}
      {seconds('fadeIn', 10)}
      {seconds('hold', 300)}
      {seconds('fadeOut', 10)}
      {layer.type !== 'model' && <Button variant="secondary" className="mt-1 w-full" data-testid="motion-insert" disabled={layer.locked || !content || (layer.motionClips?.length ?? 0) >= MAX_MOTION_CLIPS}
        title={t('clipsFlow.insertHint')} onClick={() => trigger('animInsertMotionClip', { layer: layer.id, clip, name: clipName, ...options })}>{t('clipsFlow.insert')}</Button>}
      <div className="grid grid-cols-2 gap-[5px] py-1">
        <Button variant="secondary" disabled={layer.locked || !clip} data-testid="anim-clip-place" onClick={() => trigger('animPlaceClip', { layer: layer.id, clip, ...options, ...(bones.length > 0 && { bones: bones.map((b) => b.name) }) })}>{t('anim.clips.place')}</Button>
        <Button variant="secondary" disabled={!some && !clipRange(doc, layer.id)} data-testid="anim-clip-save" onClick={() => setSaving(true)}>{t(some ? 'anim.clips.saveKeys' : 'anim.clips.save')}…</Button>
      </div>
      {layer.type !== 'model' && <Button variant="secondary" className="w-full" disabled={layer.locked || !content || !OVERLAY_POSE.some((p) => content.tracks[p]) || (layer.overlays?.length ?? 0) >= OVERLAY_SLOTS} title={t('anim.overlays.addHint')} data-testid="anim-overlay-add"
        onClick={() => trigger('animAddOverlay', { layer: layer.id, clip, name: clipName, speed: options.speed, repeat: options.repeat, mirror: options.mirror, fadeIn: options.fadeIn, hold: options.hold, fadeOut: options.fadeOut })}>{t('anim.overlays.add')}</Button>}
      {own && <Button size="sm" variant="ghost" className="text-danger" data-testid="anim-clip-remove" onClick={() => trigger('animRemoveClip', { id: own.id })}>{t('anim.clips.remove')}</Button>}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t(isBuiltinClip(clip) && !own && layer.type === 'model' ? 'anim.clips.modelHint' : 'anim.clips.hint')}</p>
      {saving && <MotionDialog edit={{ kind: 'keys', layer: layer.id, ...(some && { keys }) }} onClose={() => setSaving(false)} />}
    </Group>
    {layer.type !== 'model' && <MotionClipFields doc={doc} role={layer} />}
    </>
  );
}
