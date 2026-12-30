// 检查器里“模型”图层的内容（docs/model-editor.md）：选模型、导入、换文件、动作、不支持的内容
import { Button } from '@allay/ui/components/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@allay/ui/components/dropdown-menu';
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from '@allay/ui/components/select';
import { EnumField, ScrubNumberField } from '@allay/ui/editor';
import { useEffect, useRef, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { MODEL_LAYER_LOOPS, type AnimationDoc, type Layer } from '../../../shared/animation/schema';
import { trigger } from '../../app/registry';
import { importModel, refreshModels, useModelLibrary } from '../models/modelLibrary';
import { openProjectMedia } from '../project/media';
import { useModelBones } from '../models/modelBones';
import type { FieldName } from './AnimPropsPanel';
import { Row } from './InspectorFields';
import { BoneAimFields } from './LimbFields';
import { SwayFields } from './SwayFields';

const IMPORT = '__import__';
const NONE = '__none__';

interface Props {
  layer: Extract<Layer, { type: 'model' }>;
  resolved: Extract<ResolvedLayer, { type: 'model' }>;
  field(name: FieldName, value: unknown): void;
  bind(name: FieldName, label: string): ReactNode;
  set(patch: Record<string, unknown>): void;
}

export function ModelFields({ layer, resolved: r, field, bind, set }: Props) {
  const { t } = useTranslation();
  const { list, loaded } = useModelLibrary();
  useEffect(() => void refreshModels(), []);
  const info = list.find((m) => m.id === layer.model);
  // 对话框开着时用户可能换了图层：只写回发起导入的那一个
  const latest = useRef(set);
  latest.current = set;
  const id = useRef(layer.id);
  id.current = layer.id;
  // 重连同一份模型时保留动作名。目标模型没有这个动作时下拉仍显示原名，用户可改选。
  const choose = (model: string) => latest.current({ model });
  const pick = (v: string) => {
    if (v !== IMPORT) return v === layer.model ? undefined : choose(v);
    const from = layer.id;
    void importModel().then((model) => model && id.current === from && choose(model));
  };
  const nameOf = (v: string) => (v === '' ? t('anim.model.none') : (list.find((m) => m.id === v)?.name ?? (loaded ? t('anim.model.missing') : '')));
  const clips = [...new Set(info?.animations.map((a) => a.name).filter((n) => n !== ''))];
  const clip = layer.animation;
  const clipLabel = (v: string) => (v === NONE ? t('anim.model.still') : v);
  return (
    <>
      <Row label={t('anim.layerTypes.model')}>
        <div className="flex min-w-0 items-center gap-1.5">
          <Select value={layer.model} onValueChange={(v) => typeof v === 'string' && pick(v)}>
            <SelectTrigger aria-label={t('anim.layerTypes.model')} data-testid="anim-layer-model" className="min-w-0 flex-1">
              <SelectValue>{(v: unknown) => <span className="truncate">{nameOf(String(v))}</span>}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {!info && <SelectItem value={layer.model}>{nameOf(layer.model)}</SelectItem>}
              {list.map((m) => (
                <SelectItem key={m.id} value={m.id}>
                  <span className="truncate">{m.name}</span>
                </SelectItem>
              ))}
              <SelectSeparator />
              <SelectItem value={IMPORT} data-testid="anim-layer-model-import">{t('anim.model.import')}</SelectItem>
            </SelectContent>
          </Select>
          {info && (
            <Button size="sm" variant="secondary" title={t('mediaFlow.compare.modelHint')} disabled={layer.locked} data-testid="anim-layer-model-replace" onClick={() => openProjectMedia({ kind: 'model', id: info.id }, layer.id)}>
              {t('anim.model.replace')}
            </Button>
          )}
        </div>
      </Row>
      {info && !layer.locked && (
        <Button size="sm" variant="secondary" className="w-full" data-testid="anim-edit-model" onClick={() => trigger('animEditModel', { layer: layer.id })}>
          {t('anim.commands.editModel')}…
        </Button>
      )}
      <Row label={t('anim.scene3d.blockSize')} bind={bind('size', t('anim.scene3d.blockSize'))}>
        <ScrubNumberField value={r.size} min={1} max={4000} step={1} label={t('anim.scene3d.blockSize')} testId="anim-model-size" onChange={(v) => field('size', v)} />
      </Row>
      {(clips.length > 0 || clip !== undefined) && (
        <Row label={t('anim.model.animation')}>
          <Select value={clip ?? NONE} onValueChange={(v) => typeof v === 'string' && set({ animation: v === NONE ? undefined : v })}>
            <SelectTrigger aria-label={t('anim.model.animation')} data-testid="anim-model-animation" className="min-w-0">
              <SelectValue>{(v: unknown) => <span className="truncate">{clipLabel(String(v))}</span>}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              {[NONE, ...clips, ...(clip !== undefined && !clips.includes(clip) ? [clip] : [])].map((v) => (
                <SelectItem key={v} value={v}>
                  <span className="truncate">{clipLabel(v)}</span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Row>
      )}
      {info && clip !== undefined && !clips.includes(clip) && <p className="text-xs text-warning">{t('mediaFlow.modelClip', { clip })}</p>}
      {clip !== undefined && (
        <>
          <Row label={t('anim.model.loop')}>
            <EnumField value={layer.loop} label={t('anim.model.loop')} testId="anim-model-loop" options={MODEL_LAYER_LOOPS.map((v) => ({ value: v, label: t(`anim.model.loops.${v}`) }))} onChange={(v) => set({ loop: v })} />
          </Row>
          <Row label={t('anim.model.speed')}>
            <ScrubNumberField value={layer.speed} min={0} max={8} step={0.05} label={t('anim.model.speed')} testId="anim-model-speed" onChange={(v) => set({ speed: v })} />
          </Row>
        </>
      )}
      <BoneRow layer={layer} />
      {info && info.issues.length > 0 && (
        <div className="pt-1 text-xs leading-snug text-fg-subtle" data-testid="anim-model-issues">
          <p>{t('anim.model.issuesTitle')}</p>
          <ul className="list-disc pl-4">
            {info.issues.map((i) => (
              <li key={i.code} className="break-words">
                {t(`anim.model.issues.${i.code}`)}
                {i.names.length > 0 && `: ${i.names.join(', ')}`}
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.model.hint')}</p>
    </>
  );
}

/** 给一块骨骼加骨骼图层；加过的选中它 */
function BoneRow({ layer }: { layer: Props['layer'] }) {
  const { t } = useTranslation();
  const bones = useModelBones(layer.model);
  if (bones.length === 0) return null;
  return (
    <><Button size="sm" variant="secondary" className="w-full" disabled={layer.locked === true} data-testid="anim-pose-model" onClick={() => trigger('animPoseModel', { layer: layer.id })}>
      {t('anim.commands.poseModel')}
    </Button>
    <Row label={t('anim.model.bones')}>
      <DropdownMenu>
        <DropdownMenuTrigger render={<Button size="sm" variant="secondary" className="w-full" data-testid="anim-model-bones" />}>{t('anim.commands.addBone')}</DropdownMenuTrigger>
        <DropdownMenuContent className="max-h-80 overflow-y-auto">
          {bones.map((b) => (
            <DropdownMenuItem key={b.name} style={{ paddingLeft: 10 + b.depth * 12 }} onClick={() => trigger('animAddBone', { layer: layer.id, bone: b.name })}>
              {b.name}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </Row></>
  );
}

/** 骨骼图层的内容：动的是模型的哪一块骨骼 */
export function BoneFields({ doc, layer, set }: { doc: AnimationDoc; layer: Extract<Layer, { type: 'bone' }>; set(patch: Record<string, unknown>): void }) {
  const { t } = useTranslation();
  const model = doc.layers.find((l) => l.id === layer.parent);
  const bones = useModelBones(model?.type === 'model' ? model.model : '');
  const known = bones.some((b) => b.name === layer.bone);
  return (
    <>
      <Row label={t('anim.layerTypes.bone')}>
        <Select value={layer.bone} onValueChange={(v) => typeof v === 'string' && set({ bone: v })}>
          <SelectTrigger aria-label={t('anim.layerTypes.bone')} data-testid="anim-bone-name" className="min-w-0">
            <SelectValue>{(v: unknown) => <span className="truncate">{String(v)}</span>}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            {!known && <SelectItem value={layer.bone}>{layer.bone}</SelectItem>}
            {bones.map((b) => (
              <SelectItem key={b.name} value={b.name}>
                <span className="truncate" style={{ paddingLeft: b.depth * 12 }}>{b.name}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Row>
      {!known && bones.length > 0 && <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.model.boneMissing')}</p>}
      <p className="pt-1 text-xs leading-snug text-fg-subtle">{t('anim.model.boneHint')}</p>
      <BoneAimFields layer={layer} />
      <SwayFields sway={layer.sway} onChange={(sway) => set({ sway })} />
    </>
  );
}
