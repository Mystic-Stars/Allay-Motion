// T-GAL-15 组合筛选、画面检查、收藏和最近使用。目录使用很小的一组临时条目。
import { afterEach, describe, expect, it, vi } from 'vitest';
import { parseManifest, resolveScript } from '../../packages/template-sdk/src/index';
import type { TemplateEntry } from '../../apps/desktop/src/shared/templates';
import { defaultUiSettings, EditorPrefsSchema, MAX_FAVORITE_TEMPLATES, MAX_RECENT_TEMPLATES, UiSettingsPatchSchema } from '../../apps/desktop/src/shared/settings';
import { coverAvailability, itemKey, libraryView, matchesDuration, NO_FILTERS, prepareItems, type CoverChecks, type LibraryFilter, type SearchLabels } from '../../apps/desktop/src/renderer/features/gallery/library';
import { startTemplateRecents, toggleFavorite } from '../../apps/desktop/src/renderer/features/gallery/collections';
import { flushEditorSettings, useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import { useTemplateStore } from '../../apps/desktop/src/renderer/stores/templateStore';
import { useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { sourceFromBundle } from '../../apps/desktop/src/renderer/templates/catalog';

const labels: SearchLabels = {
  groups: { blocks: ['方块', 'Blocks'], ui: ['界面', 'UI'], text: [], channel: [], items: [], shader: [], particles: [], seasonal: [], dungeons: [], other: [] },
  categories: { transition: ['转场', 'Transition'], overlay: [], title: [] },
};
function entry(id: string, tag: string, seconds: number): TemplateEntry {
  const parsed = parseManifest({
    id, version: '1.0.0', formatVersion: 1, name: { en: 'Snow', 'zh-CN': '雪花' }, category: 'transition', tags: [tag],
    params: [{ type: 'duration', key: 'hold', label: 'Hold', min: 0.2, max: 10, default: seconds }],
    timeline: { segments: [{ param: 'hold' }] },
  });
  if (!parsed.ok) throw new Error(JSON.stringify(parsed.issues));
  return { id, version: '1.0.0', source: 'builtin', kind: 'script', manifest: parsed.manifest, baseMissing: false, trialWarnings: [], contentHash: '1'.repeat(16) };
}
const a = entry('test.one', 'blocks', 2);
const b = entry('test.two', 'ui', 5);
const c = entry('test.three', 'blocks', 8);
const items = prepareItems([a, b, c], 'en', labels);
const checks: CoverChecks = {
  [itemKey(a)]: { status: 'ready', duration: 2, contentHash: a.contentHash },
  [itemKey(b)]: { status: 'review', duration: 5, contentHash: b.contentHash },
  [itemKey(c)]: { status: 'ready', duration: 8, contentHash: '0'.repeat(16) },
};
const find = (patch: Partial<LibraryFilter>) => libraryView(items, { query: '', group: 'all', tab: 'all', checks, ...patch }).sections.flatMap((s) => s.items.map((i) => i.entry.id));
afterEach(() => {
  flushEditorSettings();
  vi.unstubAllGlobals();
});

describe('T-GAL-15 模板发现', () => {
  it('收藏、时长、双语搜索、类别和分组同时生效，最近使用跨组按时间排', () => {
    expect(find({ query: '雪花 SNOW', tab: 'transition', group: 'blocks', favorites: [b.id, a.id], extra: { collection: 'favorites', duration: 'short', availability: 'ready' } })).toEqual([a.id]);
    expect(find({ recent: [b.id, c.id, a.id], extra: { ...NO_FILTERS, collection: 'recent' } })).toEqual([b.id, c.id, a.id]);
    expect(find({ query: '方块', recent: [b.id, c.id, a.id], extra: { ...NO_FILTERS, collection: 'recent' } })).toEqual([c.id, a.id]);
    expect(find({ extra: { ...NO_FILTERS, duration: 'medium' } })).toEqual([b.id]);
    expect(find({ extra: { ...NO_FILTERS, duration: 'long' } })).toEqual([c.id]);
  });

  it('未画、只有磁盘封面或模板内容已变时都不能显示“已就绪”，基模板缺失需要检查', () => {
    expect(find({ extra: { ...NO_FILTERS, availability: 'ready' } })).toEqual([a.id]);
    expect(find({ extra: { ...NO_FILTERS, availability: 'review' } })).toEqual([b.id]);
    const first = items.find((i) => i.entry === a)!;
    expect(coverAvailability(first)).toBe('unknown');
    expect(coverAvailability({ ...first, entry: { ...a, baseMissing: true } }, checks)).toBe('review');
    expect(coverAvailability(items.find((i) => i.entry === c)!, checks)).toBe('unknown');
  });

  it('时长未知时不猜。派生模板和实际渲染的默认时长优先，2 秒和 5 秒不重叠', () => {
    expect(matchesDuration(null, 'short')).toBe(false);
    expect(matchesDuration(1.1 + 0.2 + 0.7, 'short')).toBe(true);
    expect(matchesDuration(2, 'medium')).toBe(false);
    expect(matchesDuration(2.001, 'medium')).toBe(true);
    expect(matchesDuration(5, 'long')).toBe(false);
    const derived = { ...c, manifest: { ...c.manifest, extends: { id: a.id, version: '^1.0.0' }, overrides: { defaults: { hold: 3 } } } };
    expect(prepareItems([a, derived], 'en', labels).find((i) => i.entry === derived)?.duration).toBe(3);
    expect(find({ checks: { [itemKey(a)]: { contentHash: a.contentHash, duration: 7, status: 'ready' } }, extra: { ...NO_FILTERS, duration: 'short' } })).toEqual([]);
  });

  it('旧设置自动补空列表；IPC 拒绝重复、超量、无效的模板 ID', () => {
    expect(EditorPrefsSchema.parse({ muted: true })).toMatchObject({ muted: true, favoriteTemplates: [], recentTemplates: [] });
    expect(EditorPrefsSchema.parse({ favoriteTemplates: [a.id], recentTemplates: 'invalid' })).toMatchObject({ favoriteTemplates: [a.id], recentTemplates: [] });
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `test.${i}`);
    for (const editor of [{ favoriteTemplates: [a.id, a.id] }, { recentTemplates: ['../x'] },
      { favoriteTemplates: ids(MAX_FAVORITE_TEMPLATES + 1) }, { recentTemplates: ids(MAX_RECENT_TEMPLATES + 1) }]) {
      expect(UiSettingsPatchSchema.safeParse({ editor }).success).toBe(false);
    }
  });

  it('启动时的样例不进最近，反复选择去重，连续收藏不丢设置，关窗前一次写入', () => {
    const save = vi.fn(async () => undefined);
    vi.stubGlobal('window', { allay: { settings: { set: save } } });
    useUiStore.getState().replace(defaultUiSettings());
    useTemplateStore.setState({ entries: [a, b, c] });
    const select = (e: TemplateEntry) => useProjectStore.getState().setTemplate(sourceFromBundle({ entry: e, code: '', resolved: resolveScript(e.manifest) }));
    select(c);
    const stop = startTemplateRecents();
    try {
      select(a);
      select(b);
      select(a);
      toggleFavorite(a.id);
      useUiStore.getState().replace(defaultUiSettings());
      toggleFavorite(b.id);
      toggleFavorite(a.id);
      flushEditorSettings();
      expect(save).toHaveBeenCalledOnce();
      expect(save).toHaveBeenCalledWith({ editor: { favoriteTemplates: [b.id], recentTemplates: [a.id, b.id] } });
      expect(UiSettingsPatchSchema.safeParse(save.mock.calls[0]?.at(0)).success).toBe(true);
    } finally {
      stop();
    }
  });
});
