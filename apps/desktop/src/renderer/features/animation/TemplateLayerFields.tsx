// 模板层仍使用模板库的参数控件、分组、显隐和逐项重置。参数写回这一层，绑定的值写回动画参数表。
import { defaultParams, sanitizeParams, sanitizeValue, type ParamDef, type ParamValue } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Input } from '@allay/ui/components/misc';
import { Popover, PopoverContent, PopoverTrigger } from '@allay/ui/components/popover';
import { EditorProvider, ParamRow, BooleanField, isVisible, useEditor, type ParamPanelProps } from '@allay/ui/editor';
import { ICON } from '@allay/ui/lib/icons';
import { ArrowClockwise, CaretDown } from '@phosphor-icons/react';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { BindTarget } from '../../../shared/animation/params';
import type { ResolvedLayer } from '../../../shared/animation/resolve';
import { AnimParamSchema, isParamRef } from '../../../shared/animation/schema';
import { templateBindingKind, TemplateParamValueSchema, type TemplateLayer } from '../../../shared/animation/template-layer';
import type { TemplateEntry } from '../../../shared/templates';
import { trigger } from '../../app/registry';
import { notify } from '../../stores/noticeStore';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTemplateStore } from '../../stores/templateStore';
import { localized, readTemplate, type TemplateSource } from '../../templates/catalog';
import { texturePreview } from '../params/editorServices';
import { Group, InspectorQuery, patchLayer, Row } from './InspectorFields';
import { currentAnimation, editDoc } from './source';
import { installedLayerTemplate, refKey, templateDuration, templateFields } from './templateLayers';
import { isCurrentFocus, useTemplateFocus } from './templateInspector';
import { TimeField } from './TimeField';

interface Props {
  layer: TemplateLayer;
  resolved: Extract<ResolvedLayer, { type: 'template' }>;
  duration: number;
  bind(target: BindTarget, label: string, canExpose: boolean): ReactNode;
}

/** 等属性页和异步读取的参数都挂载后再定位。分组都收起时展开第一个，模板失联时定位到重新选择按钮。 */
function useInspectorFocus(layer: TemplateLayer, waiting: boolean) {
  const root = useRef<HTMLDivElement>(null);
  const request = useTemplateFocus((s) => s.request?.layer === layer.id ? s.request : null);
  useLayoutEffect(() => {
    if (!request || waiting) return;
    let frame: number;
    const focus = (expand: boolean) => {
      const panel = root.current;
      if (!panel || !isCurrentFocus(request)) return;
      const params = panel.querySelector<HTMLElement>('[data-template-controls]');
      const row = params && Array.from(params.querySelectorAll<HTMLElement>('[data-template-control]')).find((r) => r.getClientRects().length && !r.closest('[hidden], [inert]'));
      const closed = (params ?? panel).querySelector<HTMLButtonElement>('button[aria-expanded="false"]:not([aria-haspopup])');
      if (expand && !row && closed) {
        closed.click();
        frame = requestAnimationFrame(() => focus(false));
        return;
      }
      const input = row?.querySelector<HTMLElement>('textarea, input:not([type="hidden"]):not(:disabled), [role="switch"], [role="combobox"], [role="slider"]');
      const field = input ?? row?.querySelector<HTMLElement>('[data-dim] > :last-child button:not(:disabled)') ?? row ??
        panel.querySelector<HTMLElement>('button[aria-haspopup="dialog"]') ?? closed ?? panel;
      field.focus({ preventScroll: true });
      if (row && !row.contains(document.activeElement)) row.focus({ preventScroll: true });
      (row ?? field).scrollIntoView({ block: 'center', inline: 'nearest' });
      useTemplateFocus.setState({ request: null });
    };
    frame = requestAnimationFrame(() => focus(true));
    return () => cancelAnimationFrame(frame);
  }, [request, waiting]);
  return root;
}

/** 保留时段、变换、父子关系及可兼容的同名参数。切换异步时不能覆盖刚刚改过的工程。 */
function ReplaceTemplate({ layer, entries, name }: { layer: TemplateLayer; entries: TemplateEntry[]; name: string }) {
  const { t, i18n } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const title = (entry: TemplateEntry) => localized(entry.manifest.name, i18n.language);
  const choose = async (entry: TemplateEntry) => {
    setOpen(false);
    const before = useProjectStore.getState();
    const source = await installedLayerTemplate(entry);
    if (!source) return;
    const current = useProjectStore.getState();
    if (current.epoch !== before.epoch || current.revision !== before.revision) return;
    const fields = templateFields(source, i18n.language, undefined, layer);
    withOrigin({ labelKey: 'layersFlow.replace', source: 'ui' }, () => editDoc((doc) => {
      const l = doc.layers.find((x) => x.id === layer.id);
      if (l?.type !== 'template' || l.locked || refKey(l.template) !== refKey(layer.template)) return;
      Object.assign(l, fields);
      if (l.name === name || l.name === layer.template.id) l.name = title(entry).slice(0, 60);
    }));
  };
  const q = query.trim().toLowerCase();
  const list = open ? entries.filter((e) => !e.baseMissing && !e.manifest.templateLayers?.length && refKey(e) !== refKey(layer.template) &&
    (!q || `${title(e)} ${refKey(e)}`.toLowerCase().includes(q)))
    .sort((a, b) => Number(b.id === layer.template.id) - Number(a.id === layer.template.id)) : [];
  return (
    <Popover open={open} onOpenChange={(v) => { setOpen(v); if (!v) setQuery(''); }}>
      <PopoverTrigger render={<Button size="sm" variant="secondary" className="w-full min-w-0 justify-between" aria-label={t('layersFlow.replace')} title={refKey(layer.template)} data-testid="layer-template-picker" />}>
        <span className="truncate">{name}</span>
        <CaretDown size={ICON.xs} className="shrink-0" />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-2">
        <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('layersFlow.find')} aria-label={t('layersFlow.find')} data-testid="layer-template-filter" />
        <p className="text-xs text-fg-subtle">{t('layersFlow.keep')}</p>
        <div className="max-h-64 min-h-0 overflow-y-auto">
          {list.map((entry) => (
            <button type="button" key={refKey(entry)} onClick={() => void choose(entry)} title={refKey(entry)} data-testid={`layer-replace-${refKey(entry)}`}
              className="flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left hover:bg-control">
              <span className="min-w-0 flex-1 truncate">{title(entry)}</span>
              <span className="num shrink-0 text-xs text-fg-subtle">{entry.version}</span>
            </button>
          ))}
          {!list.length && <p className="text-sm text-fg-muted">{t('anim.tabs.noMatch')}</p>}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** 例如尚未选择的音效可以绑定现有参数，但没有可用于新建参数的默认值。 */
function canExpose(def: ParamDef, value: ParamValue) {
  const type = templateBindingKind(def.type);
  if (!type) return false;
  if (type === 'number') return typeof value === 'number';
  if (type === 'duration') return typeof value === 'number' && value >= 0.1 && value <= 300;
  return AnimParamSchema.safeParse({ key: def.key, label: def.label, type, default: value }).success;
}

/** 包内贴图按选中的子模板版本显示缩略图。当前工程打包的本机参数图仍归外层模板。 */
function LayerParams({ layer, source, revision, resolved, bind }: Omit<Props, 'duration'> & { source: TemplateSource; revision: string }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const query = useContext(InspectorQuery);
  const editor = useEditor();
  const fileNames = useProjectStore((s) => s.fileNames);
  const service = useMemo(() => ({
    ...editor, texturePreview: (value: string) => value.startsWith('asset:') && !value.startsWith('asset:layer-image-')
      ? texturePreview(value, source.ref, revision) : editor.texturePreview(value),
  }), [editor, revision, source.ref]);
  const defaults = useMemo(() => defaultParams(source.params, { locale }), [source, locale]);
  const values = sanitizeParams(source.params, resolved.params, { locale });
  const clipboard = useMemo<ParamPanelProps['clipboard']>(() => {
    let held: { type: ParamDef['type']; value: ParamValue } | undefined;
    return {
      copy(def, value) { held = { type: def.type, value: structuredClone(value) }; },
      paste(def) { return held?.type === def.type ? sanitizeValue(def, held.value, { locale }) : undefined; },
    };
  }, [locale]);
  const epoch = useProjectStore((s) => s.epoch);
  const change = (key: string, value: ParamValue) => {
    const def = source.params.find((p) => p.key === key);
    const l = currentAnimation()?.doc.layers.find((x) => x.id === layer.id);
    if (!def || l?.type !== 'template' || l.locked || epoch !== useProjectStore.getState().epoch || refKey(l.template) !== refKey(source.ref)) return;
    const cleaned = sanitizeValue(def, value, { locale });
    const raw = l.params[key];
    if (isParamRef(raw)) {
      if (!canExpose(def, cleaned)) {
        notify('info', t('layersFlow.unbindFirst'));
        return;
      }
      trigger('animUpdateParam', { key: raw.$param, patch: { default: cleaned } });
      return;
    }
    const parsed = TemplateParamValueSchema.safeParse(cleaned);
    if (!parsed.success) {
      notify('error', t('layersFlow.invalid'));
      return;
    }
    withOrigin({ labelKey: 'anim.history.params', source: 'ui' }, () => editDoc((doc) => {
      const target = doc.layers.find((x) => x.id === layer.id);
      if (target?.type !== 'template') return;
      target.paramTypes[key] = def.type;
      target.params[key] = parsed.data;
    }));
  };
  const shown = source.params.filter((d) => !source.hidden.includes(d.key) && isVisible(d, values) && (d.type !== 'video' || editor.VideoField));
  const group = (key: string, title: string, defs: ParamDef[], collapsed = false) => {
    const rows = query && !title.toLowerCase().includes(query) ? defs.filter((p) => localized(p.label, locale).toLowerCase().includes(query) || p.key.toLowerCase().includes(query)) : defs;
    if (!rows.length) return null;
    return (
      <Group key={key} id={`template-${key}`} title={title} startCollapsed={collapsed}>
        {rows.map((def) => {
          const value = values[def.key] ?? null;
          const label = `${layer.name} · ${localized(def.label, locale)}`.slice(0, 60);
          return (
            <div data-row="" className="flex min-w-0 items-center gap-1" key={def.key}>
              <div className="min-w-0 flex-1" tabIndex={-1} data-template-control={def.key}>
                <ParamRow def={def} value={value} defaultValue={defaults[def.key] ?? null} onChange={change} clipboard={clipboard} fileNames={fileNames} />
              </div>
              {templateBindingKind(def.type) && layer.paramTypes[def.key] === def.type && bind({ kind: 'template', layer: layer.id, key: def.key, type: def.type }, label, canExpose(def, value))}
            </div>
          );
        })}
      </Group>
    );
  };
  return (
    <EditorProvider value={service}>
      {group('loose', t('layersFlow.params'), shown.filter((p) => !p.group))}
      {source.manifest.groups?.map((g) => group(`group-${g.key}`, localized(g.label, locale), shown.filter((p) => p.group === g.key), g.collapsed))}
    </EditorProvider>
  );
}

export function TemplateLayerFields({ layer, resolved, duration, bind }: Props) {
  const { t, i18n } = useTranslation();
  const { id, version } = layer.template;
  const entries = useTemplateStore((s) => s.entries);
  const entry = entries.find((e) => e.id === id && e.version === version && !e.baseMissing);
  const [source, setSource] = useState<TemplateSource | null>();
  const inspector = useInspectorFocus(layer, !!entry && source === undefined);
  const fps = useProjectStore((s) => s.output.fps);
  const from = layer.from ?? 0;
  const limit = Math.max(0, duration - from);
  const length = Math.min(limit, (layer.to ?? duration) - from);
  const changeLength = (v: number) => trigger('animSetLayerInterval', { layer: layer.id, to: Math.min(duration, from + v) });
  const restore = async () => {
    if (!source) return;
    const before = useProjectStore.getState();
    const params = sanitizeParams(source.params, resolved.params, { locale: i18n.language });
    try {
      const value = await templateDuration(source, params, i18n.language);
      const next = useProjectStore.getState();
      if (before.epoch !== next.epoch || before.revision !== next.revision) return;
      const [a, b] = layer.sourceRange ?? [0, 1];
      changeLength(value * (b - a));
      if (value * (b - a) > limit + 1e-6) notify('info', t('layersFlow.shortened', { name: layer.name }));
    } catch {
      notify('error', t('layersFlow.failed', { ref: refKey(layer.template) }));
    }
  };
  const hash = entry?.contentHash;
  useEffect(() => {
    if (!hash) return;
    let active = true;
    void readTemplate(id, version).catch(() => null).then((next) => {
      if (active) setSource(next);
    });
    return () => { active = false; };
  }, [id, version, hash]);
  const name = entry ? localized(entry.manifest.name, i18n.language) : id;
  return (
    <div ref={inspector} data-testid="layer-template-params" data-template-instance={layer.id} role="group" aria-label={t('layersFlow.params')} tabIndex={-1}>
      <Group id="template-source" title={t('anim.layerTypes.template')} extra={version}>
        <Row label={t('layersFlow.source')}>
          <ReplaceTemplate layer={layer} entries={entries} name={name} />
        </Row>
        {(!entry || source === null || !!source?.manifest.templateLayers?.length) && (
          <p role="alert" className="my-1 text-xs break-words text-warning" data-testid="layer-template-missing">
            {source?.manifest.templateLayers?.length ? t('layersFlow.nested') : t('layersFlow.missing', { ref: refKey(layer.template) })}
          </p>
        )}
        {length > 0 && <Row label={t('layersFlow.length')}>
          <div className="flex min-w-0 items-center gap-1">
            <div className="min-w-0 flex-1">
              <TimeField value={length} min={Math.min(limit, 1 / fps)} max={limit} step={1 / fps} decimals={4} minDecimals={2}
                label={t('layersFlow.length')} testId="layer-template-duration" onChange={changeLength} />
            </div>
            <Button variant="ghost" size="icon-xs" disabled={!entry || !source} title={t('layersFlow.native')} aria-label={t('layersFlow.native')} data-testid="layer-template-native" onClick={() => void restore()}>
              <ArrowClockwise size={ICON.xs} />
            </Button>
          </div>
        </Row>}
        <Row label={t('layersFlow.sound')}>
          <BooleanField value={!layer.muted} label={t('layersFlow.sound')} testId="layer-template-sound" onChange={(on) => patchLayer(layer.id, { muted: on ? undefined : true })} />
        </Row>
        {layer.sourceRange && <Button variant="ghost" size="sm" onClick={() => patchLayer(layer.id, { sourceRange: undefined })}>{t('layersFlow.full')}</Button>}
      </Group>
      {entry && source && !source.manifest.templateLayers?.length && (
        <div data-template-controls="">
          <LayerParams layer={layer} source={source} revision={entry.contentHash} resolved={resolved} bind={bind} />
        </div>
      )}
    </div>
  );
}
