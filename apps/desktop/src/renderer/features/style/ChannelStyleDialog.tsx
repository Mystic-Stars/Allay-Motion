import { defaultParams, FILE_REF_RE, localize, type ParamValues } from '@allay/template-sdk';
import { Button } from '@allay/ui/components/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@allay/ui/components/dialog';
import { Input } from '@allay/ui/components/misc';
import { EditorProvider, useEditor, type EditorServices } from '@allay/ui/editor';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { MAX_CHANNEL_STYLES, type ChannelStyle, type ChannelStyleEntry, type ChannelStyleSummary } from '../../../shared/channel-styles';
import { notify } from '../../stores/noticeStore';
import { useProjectStore, withOrigin } from '../../stores/projectStore';
import { useTransportStore } from '../../stores/transportStore';
import { readTemplate, type TemplateSource } from '../../templates/catalog';
import { previewEngine } from '../preview/previewEngine';
import { askConfirm } from '../project/confirm';
import { keepSkins } from '../skins/clientSkins';
import { useSkinLibrary } from '../skins/skinLibrary';
import { captureStyle, emptyStyle, planStyle, styleBindings } from './channel-style';
import { StyleFields, StyleMapping, StyleSelect } from './StyleFields';
import { VariantEditor } from './VariantEditor';

type WorkingStyle = Omit<ChannelStyleEntry, 'id'> & { id: string | null; dirty: boolean };
// 在风格、工程和导出设置间往返时保留草稿。重启只读主进程明确保存过的风格，不把临时授权写入网页存储。
let remembered: WorkingStyle | null = null;

export function ChannelStyleDialog({ onClose }: { onClose(): void }) {
  const source = useProjectStore((s) => s.template);
  const epoch = useProjectStore((s) => s.epoch);
  useEffect(() => {
    if (!source || source.animation) onClose();
  }, [source, onClose]);
  if (!source || source.animation) return null;
  return <StyleDialogBody key={`${epoch}/${source.ref.id}/${source.ref.version}`} source={source} onClose={onClose} />;
}

function StyleDialogBody({ source, onClose }: { source: TemplateSource; onClose(): void }) {
  const { t, i18n } = useTranslation();
  const locale = i18n.language;
  const original = useProjectStore((s) => s.params);
  const projectNames = useProjectStore((s) => s.fileNames);
  const editor = useEditor();
  const [batch, setBatch] = useState(false);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [styles, setStyles] = useState<ChannelStyleSummary[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [working, setWorking] = useState<WorkingStyle>(() => remembered ?? {
    id: null, style: captureStyle(source, original, emptyStyle(t('styleFlow.defaultName'))), missing: [], dirty: false,
  });
  const { id, style, dirty, missing } = working;
  const [texture, setTexture] = useState<{ id: string; ref: string | null } | null>(null);
  const mounted = useRef(false);
  useEffect(() => {
    let current = true;
    mounted.current = true;
    const start = async () => {
      const list = await window.allay.channelStyles.list();
      if (!current) return;
      setStyles(list);
      if (remembered?.dirty) return;
      const selected = list.find((s) => s.id === remembered?.id) ?? list[0];
      if (!selected) return;
      const entry = await window.allay.channelStyles.read(selected.id);
      if (current && entry) setWorking({ ...entry, dirty: false });
    };
    void start().catch(() => current && setError(t('styleFlow.loadFailed'))).finally(() => current && setBusy(false));
    return () => { current = false; mounted.current = false; };
  }, [t]);
  useEffect(() => {
    if (!busy) remembered = working.id || working.dirty ? working : null;
  }, [working, busy]);
  const skinId = style.skin?.source === 'user' ? style.skin.id : null;
  const skinAvailable = useSkinLibrary((s) => !skinId || !s.loaded || s.list.some((skin) => skin.id === skinId));
  const legacy = skinAvailable && !!skinId && styleBindings(source, style).some(({ def, slot }) => slot === 'skin' && def.type === 'texture');
  useEffect(() => {
    if (!legacy || !skinId) return;
    let active = true;
    void window.allay.channelStyles.skinTexture(skinId).catch(() => null).then((ref) => {
      if (active) setTexture({ id: skinId, ref });
    });
    return () => { active = false; };
  }, [legacy, skinId]);
  const skinFile = texture?.id === skinId ? texture.ref : null;
  const plan = useMemo(() => planStyle(source, original, style, skinFile, skinAvailable), [source, original, style, skinFile, skinAvailable]);
  const styled = useMemo<ParamValues>(() => ({ ...original, ...plan.patch }), [original, plan]);
  const fileNames = {
    ...projectNames,
    ...(style.logo && { [style.logo]: t('styleFlow.slots.logo') }),
    ...(style.avatar && { [style.avatar]: t('styleFlow.slots.avatar') }),
    ...(skinFile && { [skinFile]: t('styleFlow.slots.skin') }),
    ...names,
  };
  // 弹窗里的选择、拖动只改本地数据，避免把主工程的撤销历史暂停或修改其文件名表。
  const services = useMemo<EditorServices>(() => ({
    ...editor,
    gesture: () => undefined,
    async pickImage() {
      const picked = await window.allay.files.pickImage().catch(() => {
        setError(t('styleFlow.imageFailed'));
        return null;
      });
      if (!picked || !mounted.current) return null;
      const value = `file:${picked.ref}`;
      setNames((prior) => ({ ...prior, [value]: picked.name }));
      return { value, name: picked.name };
    },
  }), [editor, t]);
  const change = (next: ChannelStyle) => {
    setError('');
    setWorking({ ...working, style: next, dirty: true, missing: missing.filter((key) => !next[key]) });
  };
  const load = async (key: string | null) => {
    if (!key) {
      setWorking({ id: null, style: captureStyle(source, original, emptyStyle(t('styleFlow.defaultName'))), missing: [], dirty: false });
      return;
    }
    const entry = await window.allay.channelStyles.read(key);
    if (!entry) throw new Error('style missing');
    setWorking({ ...entry, dirty: false });
  };
  const run = async (action: () => Promise<void>, message: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); }
    catch { setError(message); }
    finally { setBusy(false); }
  };
  const choose = (key: string | null) => run(async () => {
    if (dirty && !(await askConfirm({ title: t('styleFlow.discardTitle'), body: t('styleFlow.discardBody'), confirm: t('styleFlow.discard') }))) return;
    await load(key);
  }, t('styleFlow.loadFailed'));
  const remove = () => run(async () => {
    if (!id || !(await askConfirm({ title: t('styleFlow.deleteTitle'), body: t('styleFlow.deleteBody'), confirm: t('styleFlow.delete') }))) return;
    if (!await window.allay.channelStyles.remove(id)) throw new Error('style missing');
    const rest = styles.filter((s) => s.id !== id);
    setStyles(rest);
    await load(rest[0]?.id ?? null);
  }, t('styleFlow.deleteFailed'));
  const save = (copy: boolean) => run(async () => {
    // 同名副本也要能在下拉列表里分辨。
    let name = style.name.trim();
    const taken = new Set(styles.filter((s) => copy || s.id !== id).map((s) => s.name));
    for (let n = 2; taken.has(name); n++) {
      const suffix = ` (${n})`;
      name = style.name.trim().slice(0, 80 - suffix.length) + suffix;
    }
    const entry = await window.allay.channelStyles.save({ id: copy ? null : id, style: { ...style, name } });
    if (skinId) keepSkins([skinId]);
    setStyles((prior) => [{ id: entry.id, name: entry.style.name }, ...prior.filter((s) => s.id !== entry.id)]);
    setWorking({ ...entry, dirty: false });
    notify('info', t('styleFlow.saved', { name: entry.style.name }));
  }, t('styleFlow.saveFailed'));
  const apply = (outro: boolean) => run(async () => {
    const start = useProjectStore.getState();
    if (start.template !== source || start.params !== original) throw new Error('project changed');
    const switchTemplate = outro && style.outro && (style.outro.id !== source.ref.id || style.outro.version !== source.ref.version);
    const target = switchTemplate && style.outro ? await readTemplate(style.outro.id, style.outro.version) : source;
    if (!target) throw new Error('outro unavailable');
    const base = switchTemplate ? defaultParams(target.params, { locale }) : original;
    let result = planStyle(target, base, style, skinFile, skinAvailable);
    if (result.needsSkin && skinId && skinAvailable) result = planStyle(target, base, style, await window.allay.channelStyles.skinTexture(skinId));
    if (result.needsSkin) {
      setError(t('styleFlow.skinMissing'));
      return;
    }
    if (!mounted.current || start.revision !== useProjectStore.getState().revision) throw new Error('project changed');
    withOrigin({ labelKey: 'styleFlow.applyHistory', source: 'ui' }, () => {
      if (switchTemplate) start.setTemplate(target, result.patch, locale);
      else start.setParams(result.patch, locale);
    });
    if (skinId) keepSkins([skinId]);
    for (const value of Object.values(result.patch)) {
      if (typeof value === 'string' && FILE_REF_RE.test(value)) start.setFileName(value, fileNames[value] ?? style.name);
    }
    if (switchTemplate) {
      useTransportStore.getState().setTime(0);
      previewEngine.retry();
    }
    onClose();
  }, t(outro ? 'styleFlow.missingOutro' : 'styleFlow.applyFailed'));
  const full = styles.length >= MAX_CHANNEL_STYLES;
  const changes = Object.keys(plan.patch).length;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="h-[680px] w-[1000px] gap-3" closeLabel={t('common.close')} data-testid="channel-style-dialog">
        <div className="flex items-center gap-4 pr-8">
          <DialogTitle className="shrink-0 pr-0">{t('styleFlow.menu')}</DialogTitle>
          <DialogDescription className="min-w-0 flex-1 truncate">{localize(source.manifest.name, locale)}</DialogDescription>
          <div role="group" aria-label={t('styleFlow.menu')} className="flex gap-1 rounded-lg bg-well p-0.5">
            <Button variant="ghost" aria-pressed={!batch} onClick={() => setBatch(false)} data-testid="style-tab">{t('styleFlow.style')}</Button>
            <Button variant="ghost" aria-pressed={batch} onClick={() => setBatch(true)} data-testid="style-tab-batch">{t('styleFlow.batch')}</Button>
          </div>
        </div>
        <EditorProvider value={services}>
          <div inert={busy} aria-busy={busy} className="flex min-h-0 flex-1 flex-col gap-3">
            <div className="flex items-center gap-2">
              <div className="w-56">
                <StyleSelect label={t('styleFlow.savedStyles')} value={id ?? '-'} onChange={(value) => void choose(value === '-' ? null : value)}
                  testId="style-list" options={[
                    { value: '-', label: t('styleFlow.new') },
                    ...styles.map((entry) => ({ value: entry.id, label: entry.name })),
                  ]} />
              </div>
              <Input value={style.name} className="min-w-0 flex-1" aria-label={t('styleFlow.name')} maxLength={80}
                onChange={(e) => change({ ...style, name: e.currentTarget.value })} data-testid="style-name" />
              {dirty && <span className="text-xs text-fg-muted">{t('styleFlow.unsaved')}</span>}
              <Button variant="secondary" onClick={() => void save(false)} disabled={!style.name.trim() || (!id && full)} data-testid="style-save">{t('styleFlow.save')}</Button>
              {id && <Button variant="secondary" onClick={() => void save(true)} disabled={full || !style.name.trim()} data-testid="style-save-copy">{t('styleFlow.copy')}</Button>}
              {id && <Button variant="ghost" onClick={() => void remove()} data-testid="style-delete">{t('styleFlow.delete')}</Button>}
            </div>
            {(error || missing.length > 0 || full) && <p role="alert" className="text-xs text-danger">
              {error || (missing.length ? t('styleFlow.missing', { fields: missing.map((key) => t(`styleFlow.slots.${key}`)).join(t('templates.listSeparator')) }) : t('styleFlow.full', { max: MAX_CHANNEL_STYLES }))}
            </p>}
            {batch ? (
              <VariantEditor source={source} original={original} styled={styled} needsSkin={plan.needsSkin} fileNames={fileNames} onClose={onClose} />
            ) : (
              <>
                <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,44%)_minmax(0,1fr)] gap-5">
                  <StyleFields source={source} style={style} change={change} original={original} fileNames={fileNames} />
                  <StyleMapping source={source} style={style} change={change} original={original} params={styled} plan={plan} />
                </div>
                <div className="flex items-center justify-end gap-2">
                  <p className="mr-auto text-xs text-fg-muted" role="status">{t(plan.needsSkin ? 'styleFlow.skinMissing' : 'styleFlow.hint')}</p>
                  <Button variant="secondary" size="lg" onClick={onClose}>{t('common.close')}</Button>
                  {style.outro && <Button variant="secondary" size="lg" onClick={() => void apply(true)} data-testid="style-open-outro">{t('styleFlow.openOutro')}</Button>}
                  <Button variant="secondary" size="lg" disabled={changes === 0 || plan.needsSkin} onClick={() => void apply(false)} data-testid="style-apply">{t('styleFlow.apply', { n: changes })}</Button>
                </div>
              </>
            )}
          </div>
        </EditorProvider>
      </DialogContent>
    </Dialog>
  );
}
