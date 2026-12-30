import { Switch } from '@allay/ui/components/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { useTranslation } from 'react-i18next';
import { isPartLayer, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { pinnedLayers, sceneOf } from '../../../shared/animation/scene3d';
import { Row, patchLayer } from './InspectorFields';
import { GroupClockFields } from './GroupClockFields';
import { EffectFields } from './EffectFields';
import { SceneCameraFields } from './CameraFields';
import { LookFields } from './LookFields';

/** 不受镜头影响。镜头会动时才有意义；上层已经打开时这里只显示、不能关 */
export function PinnedField({ doc, layer }: { doc: AnimationDoc; layer: Layer }) {
  const { t } = useTranslation();
  const moving = doc.camera.type === 'perspective' && !!doc.camera.motion;
  if (layer.type === 'adjust' || layer.type === 'light' || isPartLayer(layer.type) || (!moving && !layer.pinned) || (layer.type === 'group' && layer.camera) || sceneOf(doc, layer.id) !== null) return null;
  const inherited = !!layer.parent && pinnedLayers(doc).has(layer.parent);
  return (
    <Row label={t('anim.composition.pinned')}>
      <Switch checked={inherited || !!layer.pinned} disabled={inherited} title={t(inherited ? 'anim.composition.pinnedInherited' : 'anim.composition.pinnedHint')} aria-label={t('anim.composition.pinned')} data-testid="anim-layer-pinned" onCheckedChange={(on) => patchLayer(layer.id, { pinned: on || null })} />
    </Row>
  );
}

/** 轨道遮罩按合成内的图层 id 绑定。排除自己与会形成环的来源。 */
export function CompositionFields({ doc, layer, look = true }: { doc: AnimationDoc; layer: Layer; /** 画面处理和效果是不是也列在这里（分页显示时在“画面”页） */ look?: boolean }) {
  const { t } = useTranslation();
  if (layer.type === 'group') return (
    <>
      <Row label={t('anim.composition.composite')}>
        <Switch checked={!!layer.composite} aria-label={t('anim.composition.composite')} data-testid="anim-group-composite" onCheckedChange={(on) => patchLayer(layer.id, on ? { composite: true } : { composite: null, scene3d: null, look: null, camera: null, shots: null, offset: null, length: null, remap: null })} />
      </Row>
      {layer.composite && (
        <Row label={t('anim.scene3d.name')}>
          <Switch checked={!!layer.scene3d} aria-label={t('anim.scene3d.name')} data-testid="anim-group-scene3d" onCheckedChange={(on) => patchLayer(layer.id, on ? { scene3d: true } : { scene3d: null, look: null, camera: null, shots: null })} />
        </Row>
      )}
      {layer.scene3d && <p className="pb-1 text-xs leading-snug text-fg-subtle">{t(!layer.camera && doc.camera.type === 'ortho' ? 'anim.scene3d.hintOrtho' : 'anim.scene3d.hint')}</p>}
      {layer.scene3d && <SceneCameraFields doc={doc} layer={layer} />}
      {look && layer.scene3d && <LookFields doc={doc} layer={layer} />}
      {layer.composite && <GroupClockFields doc={doc} layer={layer} />}
      {look && layer.composite && <EffectFields layer={layer} />}
    </>
  );
  if (layer.type === 'null' || layer.type === 'light' || isPartLayer(layer.type) || sceneOf(doc, layer.id) !== null) return null;
  if (layer.type === 'adjust') return look ? <EffectFields layer={layer} /> : null;
  const byId = new Map(doc.layers.map((l) => [l.id, l]));
  const container = (l: Layer) => {
    for (let p = l.parent; p; p = byId.get(p)?.parent) {
      const parent = byId.get(p);
      if (parent?.type === 'group' && parent.composite) return p;
    }
    return undefined;
  };
  const options = doc.layers.filter((l) => {
    if (l.type === 'group' || l.type === 'null' || l.type === 'adjust' || l.type === 'light' || isPartLayer(l.type) || container(layer) !== container(l)) return false;
    for (let id: string | undefined = l.id; id; id = byId.get(id)?.matte?.source) if (id === layer.id) return false;
    return true;
  });
  if (!options.length) return null;
  const matte = layer.matte;
  return (
    <>
      <Row label={t('anim.mask.matte')}>
        <Select value={matte?.source ?? '__none__'} onValueChange={(v) => patchLayer(layer.id, { matte: v === '__none__' ? null : { source: v, mode: matte?.mode ?? 'alpha' } })}>
          <SelectTrigger className="w-full" aria-label={t('anim.mask.matte')} data-testid="anim-matte-source">
            <SelectValue>{(v: unknown) => byId.get(String(v))?.name ?? t('anim.mask.none')}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__none__">{t('anim.mask.none')}</SelectItem>
            {options.map((l) => <SelectItem key={l.id} value={l.id}>{l.name} · {l.id}</SelectItem>)}
          </SelectContent>
        </Select>
      </Row>
      {matte && <Row label={t('anim.mask.invertMatte')}>
        <Switch checked={matte.mode === 'alphaInverted'} aria-label={t('anim.mask.invertMatte')} data-testid="anim-matte-invert" onCheckedChange={(on) => patchLayer(layer.id, { matte: { ...matte, mode: on ? 'alphaInverted' : 'alpha' } })} />
      </Row>}
    </>
  );
}
