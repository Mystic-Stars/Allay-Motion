// 这些控件只改普通图层，与画布、右栏、保存和撤销使用同一份文档。复杂的轨道、参数绑定仍然交给检查器。
import { MAX_TEXTURE_SIZE } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { ColorField, EnumField, ItemPicker, ScrubNumberField, SkinField, TextField, useEditor } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowsLeftRight, Eye, EyeSlash, ImageSquare, LockSimple, X } from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { BACKDROPS } from '../../../shared/animation/cover-catalog';
import { backgroundSlot, cropOf, frameImage, isBackground, setPicture, type Picture } from '../../../shared/animation/cover-framing';
import { POSE_KEYS, changePose, poseOf, staticPose } from '../../../shared/animation/cover-poses';
import { PROP_DEFAULTS, type AnimProp, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { useResourceStore } from '../../stores/resourceStore';
import { patchLayer } from '../animation/InspectorFields';
import { editDoc } from '../animation/source';
import { useAnimationUi } from '../animation/uiState';
import { CoverTypeFields } from './CoverLettering';
import { CoverPoseGallery } from './CoverPoseGallery';
import { CoverVersions } from './CoverVersions';

function modify(id: string, change: (layer: Layer) => void) {
  const doc = useProjectStore.getState().template?.animation?.doc;
  if (!doc?.cover || !doc.layers.some((l) => l.id === id && !l.locked)) return;
  withOrigin({ source: 'ui', labelKey: 'anim.history.layer' }, () =>
    editDoc((draft) => {
      const layer = draft.layers.find((l) => l.id === id);
      if (layer) change(layer);
    }));
}

function Row({ name, children }: { name: string; children: ReactNode }) {
  return <div className="grid grid-cols-[minmax(48px,28%)_minmax(0,1fr)] items-center gap-1.5">
    <span className="text-xs leading-tight text-fg-subtle">{name}</span>
    {children}
  </div>;
}

function Section({ layer, children }: { layer: Layer; children?: ReactNode }) {
  const { t } = useTranslation();
  const selected = useAnimationUi((s) => s.layer === layer.id);
  const toggle = t(layer.hidden ? 'anim.layers.show' : 'anim.layers.hide');
  return <section className="flex flex-col gap-2 py-2.5" data-testid={`cover-edit-${layer.id}`}>
    <div className="flex items-center gap-1">
      <button type="button" className={`min-w-0 flex-1 truncate rounded-sm text-left font-semibold hover:text-primary-text ${selected ? 'text-primary-text' : 'text-foreground'}`}
        title={layer.name} onClick={() => useAnimationUi.getState().select({ layer: layer.id, key: null })}>{layer.name}</button>
      {layer.locked && <LockSimple size={ICON.sm} aria-label={t('anim.layers.lock')} />}
      <Button size="icon-xs" variant="ghost" aria-label={`${toggle} · ${layer.name}`} title={toggle} data-testid={`cover-visible-${layer.id}`}
        onClick={() => trigger('animSetLayerFlags', { layer: layer.id, hidden: !layer.hidden })}>
        {layer.hidden ? <EyeSlash size={ICON.md} /> : <Eye size={ICON.md} />}
      </Button>
    </div>
    {!layer.hidden && !layer.locked && children}
  </section>;
}

function Value({ layer, prop, min, max, step = 1, name }: { layer: Layer; prop: AnimProp; min: number; max: number; step?: number; name: string }) {
  const v = layer.props[prop] ?? PROP_DEFAULTS[prop];
  if (typeof v !== 'number' || layer.links?.[prop]) return null;
  return <Row name={name}>
    <ScrubNumberField label={name} value={v} min={min} max={max} step={step} testId={`cover-${layer.id}-${prop}`}
      onChange={(n) => trigger('animSetPropValues', { layer: layer.id, values: { [prop]: n }, record: false })} />
  </Row>;
}

function Backdrops({ current, onPick }: { current: string | undefined; onPick(value: string): void }) {
  const { t } = useTranslation();
  const { texturePreview } = useEditor();
  const [open, setOpen] = useState(false);
  const [photos, setPhotos] = useState<(string | null)[]>([]);
  const stamp = useResourceStore((s) => s.state?.stamp);
  useEffect(() => {
    if (!open) return;
    let active = true;
    void Promise.all(BACKDROPS.map((key) => texturePreview('cover:scene/' + key).catch(() => null)))
      .then((items) => { if (active) setPhotos(items); });
    return () => { active = false; };
  }, [open, stamp, texturePreview]);
  return <details className="text-xs" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer text-fg-muted hover:text-foreground" data-testid="cover-backdrops">{t('cover.quick.backdrops')}</summary>
    {open && <div className="mt-2 grid grid-cols-3 gap-1.5">
      {BACKDROPS.map((key, index) => {
        const value = 'cover:scene/' + key;
        const name = t(`cover.backdrops.${key}`);
        const src = photos[index];
        return <button key={key} className="aspect-video overflow-hidden rounded-sm bg-well hover:ring-1 hover:ring-fg-muted aria-pressed:ring-2 aria-pressed:ring-primary"
          type="button" data-testid={`cover-backdrop-${key}`} title={name} aria-label={name} aria-pressed={current === value} onClick={() => onPick(value)}>
          {src ? <img className="size-full object-cover" src={src} alt="" draggable={false} /> : name}
        </button>;
      })}
    </div>}
  </details>;
}

function ImageControls({ layer, doc }: { layer?: Picture; doc: AnimationDoc }) {
  const { t } = useTranslation();
  const editor = useEditor();
  const [loading, setLoading] = useState(false);
  const output = useProjectStore((s) => s.output);
  const background = !layer || isBackground(layer);
  const id = layer?.id ?? 'background';
  const slot = backgroundSlot(id, doc);
  const scenery = doc.layers.find((l) => l.id === (slot === 'right' ? 'environment-b' : 'environment') && l.type === 'group' && l.scene3d);
  const crop = layer && background ? cropOf(output, slot, layer) : null;
  const room = !layer || (typeof layer.width === 'number' && typeof layer.height === 'number' && typeof layer.image === 'string');
  const applyPhoto = (image: string, width: number, height: number, hideScenery: boolean) => {
    // 场景在图片前面；换截图和收起对应的布景算同一步，随时可以把布景单独打开。
    withOrigin({ source: 'ui', labelKey: 'cover.quick.changeBackground' }, () => editDoc((draft) => {
      const l = draft.layers.find((row) => row.id === id);
      if (!layer && !l) {
        draft.layers.unshift({ id, name: t('cover.layers.background'), type: 'image', image, width, height, pixelSize: 8, ...frameImage(output, slot, { width, height }) });
      } else if (l?.type === 'image' && !l.locked) {
        setPicture(l, output, slot, image, { width, height });
      } else return;
      const set = draft.layers.find((row) => row.id === scenery?.id);
      if (hideScenery && set && !set.locked) set.hidden = true;
    }));
  };
  const replace = async () => {
    const before = useProjectStore.getState();
    setLoading(true);
    try {
      const picked = await editor.pickImage();
      if (!picked) return;
      const url = await editor.texturePreview(picked.value);
      if (!url) throw new Error('image unavailable');
      const img = new Image();
      img.src = url;
      await img.decode();
      const width = img.naturalWidth, height = img.naturalHeight;
      if (!width || !height || Math.max(width, height) > MAX_TEXTURE_SIZE) throw new Error('invalid dimensions');
      const current = useProjectStore.getState();
      if (before.epoch !== current.epoch || before.revision !== current.revision) {
        notify('error', t('cover.library.blocked'));
        return;
      }
      if (background) applyPhoto(picked.value, width, height, true);
      else if (layer && typeof layer.width === 'number' && typeof layer.height === 'number') {
        const fit = Math.min(layer.width / width, layer.height / height);
        patchLayer(id, { image: picked.value, width: Math.max(1, width * fit), height: Math.max(1, height * fit) });
      }
    } catch {
      notify('error', t('cover.quick.badImage', { max: MAX_TEXTURE_SIZE }));
    } finally { setLoading(false); }
  };
  if (!room || (layer && background && !crop)) return null;
  return <>
    <Button size="sm" variant="secondary" className="w-full" disabled={loading || !!(background && scenery?.locked && !scenery.hidden)} data-testid={`cover-change-${id}`} onClick={() => void replace()}>
      <ImageSquare size={ICON.sm} />{t(background ? 'cover.quick.changeBackground' : 'cover.quick.changeImage')}
    </Button>
    {background && <Backdrops current={typeof layer?.image === 'string' ? layer.image : undefined} onPick={(image) => applyPhoto(image, 1920, 1080, false)} />}
    {layer && crop && <details className="text-xs">
      <summary className="cursor-pointer text-fg-muted hover:text-foreground">{t('cover.quick.crop')}</summary>
      <div className="mt-2 flex flex-col gap-2">
        {(['zoom', 'x', 'y'] as const).map((key) => {
          const label = t(`cover.quick.${key}`);
          return <Row key={key} name={label}><ScrubNumberField label={label} value={crop[key]} min={key === 'zoom' ? 1 : -100} max={key === 'zoom' ? 6 : 100}
            step={key === 'zoom' ? 0.01 : 1} unit={key === 'zoom' ? '×' : '%'} testId={`cover-${id}-${key}`}
            onChange={(n) => modify(id, (l) => {
              if (l.type !== 'image' || typeof l.width !== 'number' || typeof l.height !== 'number') return;
              const frame = frameImage(output, slot, { width: l.width, height: l.height }, { ...crop, [key]: n });
              Object.assign(l.props, frame.props);
              if ('mask' in frame) l.mask = frame.mask;
            })} /></Row>;
        })}
        <Button variant="ghost" size="sm" onClick={() => modify(id, (l) => {
          if (l.type === 'image' && typeof l.width === 'number' && typeof l.height === 'number' && typeof l.image === 'string') setPicture(l, output, slot, l.image, { width: l.width, height: l.height });
        })}>{t('cover.quick.fit')}</Button>
      </div>
    </details>}
    {scenery && background && <Button variant="ghost" size="sm" className="w-full justify-start px-1 text-fg-muted" disabled={scenery.locked}
      data-testid={`cover-scene-${id}`} onClick={() => trigger('animSetLayerFlags', { layer: scenery.id, hidden: !scenery.hidden })}>
      {scenery.hidden ? <EyeSlash size={ICON.md} /> : <Eye size={ICON.md} />}
      {t(scenery.hidden ? 'cover.quick.showSet' : 'cover.quick.hideSet')}
    </Button>}
  </>;
}

function Placement({ layer }: { layer: Layer }) {
  const { t } = useTranslation();
  return <details className="text-xs">
    <summary className="cursor-pointer text-fg-muted hover:text-foreground">{t('cover.quick.placement')}</summary>
    <div className="mt-2 flex flex-col gap-2">
      {!layer.path && <>
        <Value layer={layer} prop="x" min={-64000} max={64000} name={t('cover.quick.positionX')} />
        <Value layer={layer} prop="y" min={-64000} max={64000} name={t('cover.quick.positionY')} />
      </>}
      <Value layer={layer} prop="scale" min={0.01} max={10} step={0.01} name={t('cover.quick.zoom')} />
      <Value layer={layer} prop="rotZ" min={-180} max={180} name={t('cover.quick.rotation')} />
    </div>
  </details>;
}

function PlayerControls({ layer }: { layer: Extract<Layer, { type: 'player' }> }) {
  const { t } = useTranslation();
  const id = layer.id;
  const patch = (fields: Record<string, unknown>) => patchLayer(id, fields);
  const pose = poseOf(layer);
  const epoch = useProjectStore((s) => s.epoch);
  const revision = useProjectStore((s) => s.revision);
  return <>
    {'source' in layer.skin && <SkinField value={layer.skin} label={t('anim.props.skin')} testId={`cover-skin-${id}`}
      onChange={(skin) => {
        const current = useProjectStore.getState();
        if (epoch === current.epoch && revision === current.revision) patch({ skin });
        else notify('error', t('cover.library.blocked'));
      }} />}
    {staticPose(layer) && <Row name={t('cover.quick.pose')}>
      <EnumField value={pose ?? 'custom'} label={t('cover.quick.pose')} testId={`cover-pose-${id}`}
        options={[...(!pose ? ['custom'] : []), ...POSE_KEYS, 'rest'].map((value) => ({ value, label: t(`cover.poses.${value}`) }))}
        onChange={(v) => {
          const known = v === 'rest' ? 'rest' : POSE_KEYS.find((k) => k === v);
          if (known) modify(id, (l) => { if (l.type === 'player') changePose(l, known); });
        }} />
    </Row>}
    <CoverPoseGallery layer={layer} />
    <Value layer={layer} prop="rotY" min={-180} max={180} name={t('cover.quick.yaw')} />
    <Placement layer={layer} />
    <details className="text-xs">
      <summary className="cursor-pointer text-fg-muted hover:text-foreground">{t('cover.quick.gear')}</summary>
      <div className="mt-2 flex flex-col gap-2">
        <Button variant="secondary" size="sm" disabled={!layer.items?.mainHand && !layer.items?.offHand} data-testid={`cover-swap-${id}`}
          onClick={() => patch({ items: { ...(layer.items?.mainHand && { offHand: layer.items.mainHand }), ...(layer.items?.offHand && { mainHand: layer.items.offHand }) } })}>
          <ArrowsLeftRight size={ICON.sm} />{t('cover.quick.swap')}
        </Button>
        {(['mainHand', 'offHand'] as const).map((hand) => {
          const item = layer.items?.[hand];
          const name = t(`anim.role.${hand}`);
          const change = (v?: string) => {
            const items = { ...layer.items };
            if (v) items[hand] = v;
            else delete items[hand];
            patch({ items: Object.keys(items).length ? items : undefined });
          };
          return <Row name={name} key={hand}><div className="flex min-w-0 items-center gap-1">
            <div className="min-w-0 flex-1"><ItemPicker value={typeof item === 'string' ? item : item?.id ?? ''} label={name} testId={`cover-${id}-${hand}`} onChange={change} /></div>
            {item && <Button variant="ghost" size="icon-xs" aria-label={t('anim.role.clear', { label: name })} onClick={() => change()}><X /></Button>}
          </div></Row>;
        })}
        <Row name={t('cover.quick.armor')}>
          <EnumField label={t('cover.quick.armor')} testId={`cover-armor-${id}`}
            value={uniformArmor(layer)} options={['none', 'iron', 'gold', 'diamond', 'netherite', ...(uniformArmor(layer) === 'custom' ? ['custom'] : [])]
              .map((value) => ({ value, label: t(`cover.quick.gears.${value}`) }))}
            onChange={(v) => { if (v !== 'custom') patch({ armor: v === 'none' ? undefined : { head: v, chest: v, legs: v, feet: v } }); }} />
        </Row>
        <Row name={t('cover.quick.cape')}>
          <div className="flex min-w-0 items-center gap-1">
            {layer.cape && <ColorField value={layer.cape.color} label={t('cover.quick.cape')} onChange={(color) => patch({ cape: { ...layer.cape, color } })} />}
            <Button variant="secondary" size="sm" onClick={() => patch({ cape: layer.cape ? undefined : { color: '#D72531' } })}>{t(layer.cape ? 'cover.quick.takeOff' : 'cover.quick.wear')}</Button>
          </div>
        </Row>
      </div>
    </details>
  </>;
}

function uniformArmor(layer: Extract<Layer, { type: 'player' }>) {
  const a = layer.armor;
  if (!a || !Object.keys(a).length) return 'none';
  return typeof a.head === 'string' && a.head === a.chest && a.head === a.legs && a.head === a.feet
    && ['iron', 'gold', 'diamond', 'netherite'].includes(a.head) ? a.head : 'custom';
}

export function CoverEdit() {
  const { t } = useTranslation();
  const doc = useProjectStore((s) => s.template?.animation?.doc);
  if (!doc?.cover) return null;
  const backgrounds = doc.layers.filter(isBackground);
  const grade = doc.layers.find((l) => l.type === 'adjust' && l.id === 'grade');
  const players = doc.layers.filter((l) => l.type === 'player').sort((a, b) => Number(b.id === 'hero') - Number(a.id === 'hero'));
  return (
    <div className="min-h-0 flex-1 divide-y divide-divider overflow-y-auto px-3 pb-4 text-sm text-fg-muted" data-testid="cover-edit">
      <CoverVersions doc={doc} />
      {!doc.layers.some((l) => l.id === 'background') && <ImageControls doc={doc} />}
      {backgrounds.map((l) => <Section key={l.id} layer={l}><ImageControls doc={doc} layer={l} /></Section>)}
      {grade && !grade.locked && !grade.hidden && <details className="py-2.5 text-xs">
        <summary className="cursor-pointer hover:text-foreground">{grade.name}</summary>
        <div className="mt-2 flex flex-col gap-2">
          <Value layer={grade} prop="brightness" min={-1} max={1} step={0.01} name={t('cover.quick.brightness')} />
          <Value layer={grade} prop="saturation" min={-1} max={2} step={0.01} name={t('cover.quick.saturation')} />
          <Value layer={grade} prop="blur" min={0} max={80} name={t('cover.quick.blur')} />
        </div>
      </details>}
      {players.map((l) => <Section key={l.id} layer={l}><PlayerControls layer={l} /></Section>)}
      {doc.layers.filter((l) => l.type === 'text').map((l) => <Section key={l.id} layer={l}>
        {typeof l.text === 'string' && <TextField value={l.text} label={l.name} testId={`cover-text-${l.id}`} maxLength={500} onChange={(v) => v.trim() && patchLayer(l.id, { text: v })} />}
        <div className="grid grid-cols-2 gap-1">
          {typeof l.color === 'string' && <ColorField value={l.color} label={t('cover.quick.color')} onChange={(color) => patchLayer(l.id, { color })} />}
          {typeof l.size === 'number' && <ScrubNumberField label={t('anim.props.size')} lead={t('anim.props.size')} value={l.size} min={0.5} max={100} step={0.5} onChange={(size) => patchLayer(l.id, { size })} />}
        </div>
        <CoverTypeFields layer={l} />
        <Placement layer={l} />
      </Section>)}
      {doc.layers.filter((l) => !l.id.startsWith('environment-') && (l.type === 'image' || l.type === 'shape' || l.type === 'item' || l.type === 'entity' || l.type === 'light' || l.type === 'fx')).map((l) => {
        if (isBackground(l)) return null;
        return <Section key={l.id} layer={l}>
          {l.type === 'image' && <ImageControls layer={l} doc={doc} />}
          {l.type === 'item' && typeof l.item === 'string' && <ItemPicker value={l.item} onChange={(item) => patchLayer(l.id, { item })} label={l.name} />}
          {(l.type === 'shape' || l.type === 'light') && typeof l.color === 'string' && <ColorField value={l.color} label={l.name} onChange={(color) => patchLayer(l.id, { color })} />}
          {l.type === 'light' && <Value layer={l} prop="intensity" min={0} max={6} step={0.05} name={t('cover.quick.intensity')} />}
        </Section>;
      })}
    </div>
  );
}
