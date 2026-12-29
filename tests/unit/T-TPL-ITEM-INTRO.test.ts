import { randomUUID } from 'node:crypto';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolveScript, TemplateManifestSchema } from '../../packages/template-sdk/src';
import tooltip from '../../packages/templates/item-tooltip/manifest.json';
import specimen from '../../packages/templates/captioned-specimen/manifest.json';
import toast from '../../packages/templates/advancement-toast/manifest.json';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { PresetEntry, TemplateBundle, TemplateEntry } from '../../apps/desktop/src/shared/templates';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { sourceFromBundle } from '../../apps/desktop/src/renderer/templates/catalog';
import { clearHistory, redo, undo, undoInfo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { useTemplateStore } from '../../apps/desktop/src/renderer/stores/templateStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { insertTemplateLayer } from '../../apps/desktop/src/renderer/features/animation/templateLayers';
import type * as Confirm from '../../apps/desktop/src/renderer/features/project/confirm';
import { hasUnsavedWork } from '../../apps/desktop/src/renderer/features/project/unsaved';
import { introEntry, prepareIntro, suggestItem, type IntroFormat } from '../../apps/desktop/src/renderer/features/style/item-intro';
import { createTemplateClip } from '../../apps/desktop/src/renderer/features/templates/pick';

const ask = vi.hoisted(() => vi.fn<() => Promise<string | null>>());
vi.mock('../../apps/desktop/src/renderer/features/project/confirm', async (base) => ({ ...(await base<typeof Confirm>()), askChoice: ask }));
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn(), loadedProjectRevision: -1 } }));
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: vi.fn(), useNoticeStore: { getState: () => ({ show: vi.fn() }) } }));

function fixture(raw: unknown): TemplateBundle {
  const manifest = TemplateManifestSchema.parse(raw);
  const { id, version } = manifest;
  const entry: TemplateEntry = { id, version, manifest, source: 'builtin', kind: 'script', baseMissing: false, trialWarnings: [], contentHash: '0'.repeat(16) };
  return { entry, code: '', resolved: resolveScript(manifest) };
}
const templates = { tooltip: fixture(tooltip), specimen: fixture(specimen), toast: fixture(toast) };
const item = 'my_pack:tools/clock';
const label = '怀表';
const draft = { item, label, format: 'tooltip' as const, description: '查看时间' };
const prepare = (format: IntroFormat, description: string) =>
  prepareIntro(sourceFromBundle(templates[format]), { ...draft, format, description }, 'zh-CN', false);
function clip(format: IntroFormat, description: string): PresetEntry {
  const result = prepare(format, description);
  if (!result.ok) throw new Error(result.reason);
  return result.preset;
}

describe('T-TPL-ITEM-INTRO-1 物品介绍的本机目录和模板参数', () => {
  it('没有游戏素材时优先选择随包图标，有素材时保留用户最近选择', () => {
    const names = { en: 'Clock', 'zh-CN': label };
    const entries = [{ id: item, names, group: 'gear', origin: 'pack' as const }, { id: 'local:icon', group: 'icons', names, origin: 'builtin' as const }];
    expect(suggestItem(entries, [item], false)).toBe('local:icon');
    expect(suggestItem(entries, [item], true)).toBe(item);
    expect(suggestItem([], [], false)).toBe('');
  });
  it('只挑已安装的对应内置脚本版本，不接受用户包冒充和缺失的条目', () => {
    const base = templates.tooltip.entry;
    const second = { ...base, version: '1.10.0' };
    const entries = [{ ...base, version: '2.0.0', baseMissing: true }, second, base, { ...base, version: '3.0.0', source: 'user' as const }];
    expect(introEntry(entries, 'tooltip')).toBe(second);
    expect(introEntry(entries, 'toast')).toBeUndefined();
  });
  it('三种展示均使用同一物品、目录名称和用户说明，不泄漏模板自带例句', () => {
    expect(clip('tooltip', '材料\r\n用法').params).toMatchObject({ item, name: label, lore: '材料\n用法', showItem: true, motion: 'drift' });
    expect(clip('specimen', '照亮洞穴').params).toMatchObject({ item, title: label, first: '照亮洞穴', second: '' });
    expect(clip('toast', '打开背包').params).toMatchObject({ icon: item, header: label, title: '打开背包', sound: null, outSound: null });
    expect(clip('tooltip', '').params.lore).toBe('');
  });
  it('按码点而不是 UTF-16 拆分两行；超过模板的真实长度或换行上限时拒绝，避免截断', () => {
    const line = '🌙'.repeat(40);
    expect(clip('specimen', line + '晨').params).toMatchObject({ first: line, second: '晨' });
    expect(clip('specimen', line + '\n' + line).params).toMatchObject({ first: line, second: line });
    expect(prepare('specimen', line + '月\n星')).toEqual({ ok: false, reason: 'wideLine' });
    expect(prepare('tooltip', 'hi\n'.repeat(13))).toEqual({ ok: false, reason: 'manyLines' });
    expect(prepare('toast', 'hi\nbye')).toEqual({ ok: false, reason: 'manyLines' });
    expect(prepare('toast', '秒'.repeat(61))).toEqual({ ok: false, reason: 'longText' });
    expect(prepare('tooltip', 'x'.repeat(601))).toEqual({ ok: false, reason: 'longText' });
  });
  it('模板或字段失效时不给出错误结果，不解析本机路径和伪造资源 ID', () => {
    const source = sourceFromBundle(templates.tooltip);
    for (const invalid of ['../item.png', 'file:local', 'pack:../icon']) {
      expect(prepareIntro(source, { ...draft, item: invalid }, 'en', true)).toMatchObject({ ok: false, reason: 'invalidItem' });
    }
    expect(prepareIntro({ ...source, hidden: ['item'] }, draft, 'en', true)).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(prepareIntro(sourceFromBundle(templates.toast), draft, 'en', true)).toMatchObject({ ok: false, reason: 'unavailable' });
    expect(prepareIntro(source, { ...draft, label: '🌙'.repeat(61) }, 'en', true)).toMatchObject({ ok: true, shortened: true, preset: { name: '🌙'.repeat(59) + '…' } });
  });
});

describe('T-TPL-ITEM-INTRO-2 换工程保护与图层插入', () => {
  const project = useProjectStore.getState;
  const handle = randomUUID();
  const read = vi.fn<() => Promise<TemplateBundle | null>>();
  const preset = clip('tooltip', '查看时间');
  const output = { width: 320, height: 180, fps: 24 };
  const save = vi.fn(async () => ({ canceled: true as const }));
  beforeAll(() => initI18n('zh-CN'));
  beforeEach(() => {
    vi.stubGlobal('window', { allay: { templates: { read }, project: { save } } });
    vi.stubGlobal('document', { documentElement: { dataset: { reducedMotion: 'true' } } });
    useUiStore.setState({ ...useUiStore.getInitialState(), setEditor: vi.fn(), setAnimLayout: vi.fn() }, true);
    useAnimationUi.setState(useAnimationUi.getInitialState(), true);
    useTemplateStore.setState({ entries: [templates.tooltip.entry], loaded: true });
    read.mockReset().mockResolvedValue(templates.tooltip);
    save.mockClear();
    ask.mockReset();
    project().reset({ template: sourceFromBundle(templates.toast), name: 'original', handle, output });
    clearHistory();
    project().setParams({ title: '尚未保存的说明' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('取消新建原样保留旧稿，确认后独立保存并保留画幅，新说明为未保存状态', async () => {
    const before = project();
    const history = undoInfo();
    ask.mockResolvedValueOnce(null);
    expect(await createTemplateClip(preset, 'zh-CN', false)).toBe(false);
    expect(project()).toBe(before);
    expect(undoInfo()).toEqual(history);
    ask.mockResolvedValueOnce('discard');
    expect(await createTemplateClip(preset, 'zh-CN', false)).toBe(true);
    expect(project()).toMatchObject({ handle: null, name: null, output, params: { item, lore: '查看时间' } });
    expect(hasUnsavedWork(project())).toBe(true);
    expect(undoInfo()).toEqual({ undo: null, redo: null });
  });
  it('读取时原稿被改动，或者模板缺失，不清空原稿', async () => {
    const pending = createTemplateClip(preset, 'zh-CN', false);
    project().setParams({ title: '刚修改' });
    const after = project();
    expect(await pending).toBe(false);
    read.mockResolvedValueOnce(null);
    expect(await createTemplateClip(preset, 'zh-CN', false)).toBe(false);
    expect(project()).toBe(after);
    expect(ask).not.toHaveBeenCalled();
  });
  it('选择先保存但取消文件对话框，保留未保存的内容和原来的撤销记录', async () => {
    const before = project();
    const previous = undoInfo();
    ask.mockResolvedValueOnce('save');
    expect(await createTemplateClip(preset, 'zh-CN', false)).toBe(false);
    expect(save).toHaveBeenCalledOnce();
    expect(project()).toBe(before);
    expect(undoInfo()).toEqual(previous);
    expect(hasUnsavedWork(project())).toBe(true);
  });
  it('插入既有动画生成可编辑的独立模板实例，保留原句柄，一次撤销或重做', async () => {
    const doc = newAnimationDoc('原稿', undefined, { blank: true });
    doc.duration = 8;
    project().reset({ template: sourceFromDoc(draftRef(), doc), name: '原稿', handle, output });
    clearHistory();
    useTransportStore.getState().setTimeline(8, null);
    useTransportStore.getState().setTime(1);
    const before = project();
    expect(await insertTemplateLayer(preset.template, 'zh-CN', { preset })).toBe(true);
    expect(project()).toMatchObject({ epoch: before.epoch, handle });
    expect(project().template?.animation?.doc.layers.at(-1)).toMatchObject({ type: 'template', name: label, from: 1, params: { item, lore: '查看时间' } });
    expect(ask).not.toHaveBeenCalled();
    undo();
    expect(project().template).toBe(before.template);
    redo();
    expect(project().template?.animation?.doc.layers).toHaveLength(1);
  });
});
