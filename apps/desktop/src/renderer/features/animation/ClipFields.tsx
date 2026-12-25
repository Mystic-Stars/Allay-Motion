// 动作片段（docs/animation-editor.md 6.22）：选一个动作，放到播放头；或把这个角色的关键帧存成片段。
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogFooter, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { BooleanField, EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useState, type FormEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { clipDefaults, clipRange, travels } from '../../../shared/animation/clips';
import { isBuiltinClip } from '../../../shared/animation/clip-library';
import type { AnimationDoc, Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { useModelBones } from '../models/modelBones';
import { builtinClips } from './ClipLibrary';
import { Group, Row } from './InspectorFields';
import { useAnimationUi } from './uiState';

const NEUTRAL = { speed: 1, repeat: 1, mirror: false, hold: 0, inPlace: false };

export function ClipFields({ doc, layer }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'player' | 'entity' | 'model' }> }) {
  const { t } = useTranslation();
  const saved = doc.clips ?? [];
  const builtin = builtinClips(layer);
  const [picked, pick] = useState<string>(builtin[0] ?? '');
  const clip = [...saved.map((c) => c.id), ...builtin].includes(picked) ? picked : builtin[0] ?? saved[0]?.id ?? '';
  const [options, setOptions] = useState({ ...NEUTRAL, ...clipDefaults(clip) });
  const [name, setName] = useState<string | null>(null);
  const bones = useModelBones(layer.type === 'model' ? layer.model : '');
  // 选中的关键帧里属于这个角色（或它的骨骼）的
  const mine = new Set(doc.layers.filter((l) => l.id === layer.id || (l.type === 'bone' && l.parent === layer.id)).map((l) => l.id));
  const keys = useAnimationUi((s) => s.keys).filter((k) => mine.has(k.layer));
  const some = new Set(keys.map((k) => k.t)).size > 1;
  const own = saved.find((c) => c.id === clip);
  const set = (patch: Partial<typeof options>) => setOptions({ ...options, ...patch });
  const save = (e: FormEvent) => {
    e.preventDefault();
    if (name?.trim()) trigger('animSaveClip', { layer: layer.id, name: name.trim(), ...(some && { keys }) });
    setName(null);
  };
  const seconds = (key: 'fadeIn' | 'hold' | 'fadeOut', max: number) => (
    <Row label={t(`anim.clips.${key}`)}>
      <ScrubNumberField value={options[key]} min={0} max={max} step={0.05} unit={t('anim.quick.secondsUnit')} label={t(`anim.clips.${key}`)} testId={`anim-clip-${key}`} onChange={(v) => set({ [key]: v })} />
    </Row>
  );
  return (
    <Group id="clips" title={t('anim.clips.title')}>
      {clip && <Row label={t('anim.clips.clip')}>
        <EnumField value={clip} label={t('anim.clips.clip')} testId="anim-clip"
          options={[...saved.map((c) => ({ value: c.id, label: c.name })), ...builtin.map((id) => ({ value: id, label: t(`anim.clips.names.${id}`) }))]}
          onChange={(id) => {
            pick(id);
            set(clipDefaults(id));
          }} />
      </Row>}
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
      <div className="grid grid-cols-2 gap-[5px] py-1">
        <Button variant="secondary" disabled={layer.locked || !clip} data-testid="anim-clip-place" onClick={() => trigger('animPlaceClip', { layer: layer.id, clip, ...options, ...(bones.length > 0 && { bones: bones.map((b) => b.name) }) })}>{t('anim.clips.place')}</Button>
        <Button variant="secondary" disabled={!some && !clipRange(doc, layer.id)} data-testid="anim-clip-save" onClick={() => setName('')}>{t(some ? 'anim.clips.saveKeys' : 'anim.clips.save')}…</Button>
      </div>
      {own && <Button size="sm" variant="ghost" className="text-danger" data-testid="anim-clip-remove" onClick={() => trigger('animRemoveClip', { id: own.id })}>{t('anim.clips.remove')}</Button>}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t(isBuiltinClip(clip) && !own && layer.type === 'model' ? 'anim.clips.modelHint' : 'anim.clips.hint')}</p>
      <Dialog open={name !== null} onOpenChange={(open) => !open && setName(null)}>
        <DialogContent className="w-80" data-testid="anim-clip-dialog">
          <DialogTitle>{t('anim.clips.save')}</DialogTitle>
          <form onSubmit={save} className="flex flex-col gap-3">
            <Input autoFocus value={name ?? ''} maxLength={60} aria-label={t('anim.clips.name')} placeholder={t('anim.clips.name')} onChange={(e) => setName(e.currentTarget.value)} />
            <DialogFooter>
              <Button type="button" variant="ghost" onClick={() => setName(null)}>{t('anim.menu.cancel')}</Button>
              <Button type="submit" disabled={!name?.trim()}>{t('anim.menu.ok')}</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Group>
  );
}
