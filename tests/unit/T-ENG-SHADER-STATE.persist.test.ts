// 光影第二版（2026-12-16）的保存与打开：全局光影设定跨重启保存在 settings.json（坏了只丢这一项）、
// 启动时放回工程状态且不算改动、改动合并后写回设置；打开工程时旧工程沿用全局设定，带设定的工程覆盖并提示一次，
// 替换、本机缺光影包、素材不同几条提示合成一条同时可见。
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TemplateManifestSchema, type ParamDef, type ShaderPackInfo, type ShaderSettings } from '../../packages/template-sdk/src/index';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const notices = vi.hoisted(() => [] as { kind: string; text: string }[]);
vi.mock('../../apps/desktop/src/renderer/stores/noticeStore', () => ({ notify: (kind: string, text: string) => notices.push({ kind, text }) }));
vi.mock('../../apps/desktop/src/renderer/engine-host/shaders', () => ({
  invalidateShaderCache: vi.fn(),
  shaderOptions: vi.fn(async () => ({ options: [], profiles: {}, sliders: [], screens: {}, lang: {} })),
}));
// 不起预览引擎（单元测试里没有 Worker 和 WebGL）
vi.mock('../../apps/desktop/src/renderer/features/preview/previewEngine', () => ({ previewEngine: { retry: vi.fn() } }));
const readTemplate = vi.hoisted(() => vi.fn());
vi.mock('../../apps/desktop/src/renderer/templates/catalog', async (importOriginal) => ({ ...(await importOriginal<object>()), readTemplate }));

import { createLogger } from '../../apps/desktop/src/main/logger';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { openProject } from '../../apps/desktop/src/renderer/features/project/actions';
import { EMPTY_SHADER, joinNotices, sameShaderSettings, startShaderPersistence } from '../../apps/desktop/src/renderer/features/shaders/state';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, isDirty, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useShaderStore } from '../../apps/desktop/src/renderer/stores/shaderStore';
import { flushShaderSettings, useUiStore } from '../../apps/desktop/src/renderer/stores/uiStore';
import type { TemplateSource } from '../../apps/desktop/src/renderer/templates/catalog';
import { newAnimationDoc } from '../../apps/desktop/src/shared/animation/schema';
import type { ProjectData, ProjectOpenResult } from '../../apps/desktop/src/shared/project';
import { applyUiPatch, defaultUiSettings, migrateSettingsFile, UiSettingsPatchSchema } from '../../apps/desktop/src/shared/settings';

const PACK_A = 'a'.repeat(64);
const PACK_B = 'b'.repeat(64);
const SHADER: ShaderSettings = { packId: PACK_A, name: 'Test Pack', enabled: true, options: { SHADOWS: 'false' }, worldTime: { start: 13000, speed: 20 }, light: { position: [1, 0, -3], level: 12 } };
const OTHER: ShaderSettings = { packId: PACK_B, name: 'Other Pack', enabled: true, options: { BLOOM: '1.0' }, interval: { from: 0.5, to: 1.5 } };
const TEMPLATE_ID = 'user.abc123.demo';

function source(): TemplateSource {
  const manifest = TemplateManifestSchema.parse({ formatVersion: 1, id: TEMPLATE_ID, version: '1.0.0', name: 'demo', category: 'transition', params: [{ key: 'size', type: 'number', label: 'size', default: 0.5, min: 0, max: 1 }] });
  return { ref: { id: manifest.id, version: manifest.version }, manifest, params: manifest.params as ParamDef[], hidden: [], code: 'export default {}', assets: null };
}

const shaderPacks = vi.fn<() => Promise<ShaderPackInfo[]>>();
const settingsSet = vi.fn<(patch: unknown) => Promise<unknown>>(async () => defaultUiSettings());
const projectOpen = vi.fn<() => Promise<ProjectOpenResult>>();
let stop: (() => void) | undefined;

let i18next: Awaited<ReturnType<typeof initI18n>>;
beforeAll(async () => {
  i18next = await initI18n('zh-CN');
  (globalThis as { window?: unknown }).window = {
    allay: {
      resources: { shaderPacks },
      settings: { set: settingsSet },
      project: { open: projectOpen },
      templates: { list: async () => [{ id: TEMPLATE_ID, version: '1.0.0', baseMissing: false }] },
      structures: { list: async () => ({ user: [] }) },
    },
  };
  readTemplate.mockImplementation(async () => source());
});

beforeEach(() => {
  useUiStore.getState().replace(defaultUiSettings());
  useProjectStore.setState({ shader: undefined });
  useProjectStore.getState().reset({ template: source(), name: null, handle: null });
  clearHistory();
  useShaderStore.setState({ packs: null, loading: false, failed: false, options: {} });
  notices.length = 0;
  shaderPacks.mockReset();
  shaderPacks.mockResolvedValue([{ id: PACK_A, name: 'Test Pack' }]);
  settingsSet.mockClear();
});

afterEach(() => {
  stop?.();
  stop = undefined;
  vi.useRealTimers();
});

describe('T-ENG-SHADER-STATE-6 全局光影设定跨重启保存', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'allay-shader-settings-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('设置文件记下光影设定，重启后读回；没有这一项的旧设置文件、坏掉的这一项读成 null，不连累其他设置', async () => {
    const file = join(dir, 'settings.json');
    const store = new SettingsStore(file, createLogger(null, false));
    await store.load();
    expect(store.ui.shader).toBeNull();
    await store.updateUi({ shader: SHADER });
    expect((await new SettingsStore(file, createLogger(null, false)).load()).ui.shader).toEqual(SHADER);
    await store.updateUi({ theme: 'light' });
    expect((await new SettingsStore(file, createLogger(null, false)).load()).ui.shader).toEqual(SHADER);
    await store.updateUi({ shader: null });
    expect((await new SettingsStore(file, createLogger(null, false)).load()).ui.shader).toBeNull();

    expect(migrateSettingsFile({ formatVersion: 1, ui: { theme: 'light' } })?.ui.shader).toBeNull();
    const broken = migrateSettingsFile({ formatVersion: 1, ui: { theme: 'light', shader: { packId: 'nope', enabled: 'yes' } } });
    expect(broken?.ui.shader).toBeNull();
    expect(broken?.ui.theme).toBe('light');
  });

  it('渲染进程发来的修改：整份替换或 null；坏的设定拒绝；没给这一项时不动', () => {
    expect(UiSettingsPatchSchema.safeParse({ shader: SHADER }).success).toBe(true);
    expect(UiSettingsPatchSchema.safeParse({ shader: null }).success).toBe(true);
    expect(UiSettingsPatchSchema.safeParse({ shader: { ...SHADER, packId: 'x' } }).success).toBe(false);
    const ui = { ...defaultUiSettings(), shader: SHADER };
    expect(applyUiPatch(ui, { theme: 'light' }).shader).toEqual(SHADER);
    expect(applyUiPatch(ui, { shader: null }).shader).toBeNull();
    expect(applyUiPatch(ui, { shader: OTHER }).shader).toEqual(OTHER);
  });

  it('启动时放回工程状态，不算改动，初始模板沿用；设置里没有时不动', () => {
    useUiStore.getState().replace({ ...defaultUiSettings(), shader: SHADER });
    const { revision, structureRevision } = useProjectStore.getState();
    stop = startShaderPersistence();
    expect(useProjectStore.getState().shader).toEqual(SHADER);
    expect(useProjectStore.getState().revision).toBe(revision);
    expect(isDirty(useProjectStore.getState())).toBe(false);
    useProjectStore.getState().reset({ template: source(), name: null, handle: null });
    expect(useProjectStore.getState().shader).toEqual(SHADER);
    expect(structureRevision).toBeLessThan(useProjectStore.getState().structureRevision);
    // 放回不触发写设置
    expect(settingsSet).not.toHaveBeenCalled();
    stop();

    useProjectStore.setState({ shader: undefined });
    useUiStore.getState().replace(defaultUiSettings());
    stop = startShaderPersistence();
    expect(useProjectStore.getState().shader).toBeUndefined();
  });

  it('改动合并后写回设置（只写最后一份）；不用光影写 null；值没变不写', () => {
    vi.useFakeTimers();
    stop = startShaderPersistence();
    useProjectStore.getState().setShader(SHADER);
    useProjectStore.getState().patchShader({ worldTime: { start: 1000, speed: 0 } });
    useProjectStore.getState().patchShader({ worldTime: { start: 2000, speed: 0 } });
    expect(settingsSet).not.toHaveBeenCalled();
    vi.advanceTimersByTime(200);
    expect(settingsSet).toHaveBeenCalledTimes(1);
    expect(settingsSet).toHaveBeenLastCalledWith({ shader: { ...SHADER, worldTime: { start: 2000, speed: 0 } } });
    expect(useUiStore.getState().settings.shader).toEqual({ ...SHADER, worldTime: { start: 2000, speed: 0 } });

    // 主进程推来改动之前的设置（别处改了别的项）不影响已经排队的写入
    useProjectStore.getState().setShader(OTHER);
    useUiStore.getState().replace(defaultUiSettings());
    vi.advanceTimersByTime(200);
    expect(settingsSet).toHaveBeenLastCalledWith({ shader: OTHER });
    // 写完后主进程推来新设置
    useUiStore.getState().replace({ ...defaultUiSettings(), shader: OTHER });

    useProjectStore.getState().setShader(undefined);
    // 拖动后立即退出，窗口关闭前交给主进程，定时器不重复提交。
    flushShaderSettings();
    expect(settingsSet).toHaveBeenLastCalledWith({ shader: null });
    const calls = settingsSet.mock.calls.length;
    useProjectStore.getState().setShader(undefined);
    vi.advanceTimersByTime(200);
    expect(settingsSet).toHaveBeenCalledTimes(calls);
  });

  it('比较光影设定与键的顺序无关', () => {
    const reordered = { options: { SHADOWS: 'false' }, light: { level: 12, position: [1, 0, -3] as [number, number, number] }, worldTime: { speed: 20, start: 13000 }, enabled: true, name: 'Test Pack', packId: PACK_A } as ShaderSettings;
    expect(sameShaderSettings(SHADER, reordered)).toBe(true);
    expect(sameShaderSettings(SHADER, { ...SHADER, enabled: false })).toBe(false);
    expect(sameShaderSettings(undefined, null)).toBe(true);
  });
});

describe('T-ENG-SHADER-STATE-7 打开工程：旧工程沿用，带设定的覆盖并提示一次，几条提示同时可见', () => {
  function opened(patch: Partial<ProjectData>, missingFiles: string[] = []): ProjectOpenResult {
    const data: ProjectData = {
      name: 'p',
      template: { id: TEMPLATE_ID, version: '1.0.0' },
      params: {},
      output: { width: 1920, height: 1080, fps: 60 },
      export: { preset: 'prores4444', quality: 'standard', shutterAngle: 180, key: '#00FF00' },
      preview: { background: 'checker' },
      resourceHint: [],
      ...patch,
    };
    return { ok: true, handle: '00000000-0000-4000-8000-000000000000', name: 'p', data, missingFiles, missingSkins: [], missingVideos: [] };
  }

  it('没有光影设定的旧工程沿用全局设定，不扫描光影包、不提示，打开后不算改动', async () => {
    useProjectStore.getState().setShader(SHADER);
    projectOpen.mockResolvedValue(opened({}));
    useProjectStore.getState().markSaved('x', '00000000-0000-4000-8000-000000000001');
    expect(await openProject()).toBe(true);
    expect(useProjectStore.getState().shader).toEqual(SHADER);
    expect(shaderPacks).not.toHaveBeenCalled();
    expect(notices).toEqual([]);
    expect(isDirty(useProjectStore.getState())).toBe(false);
  });

  it('带设定的工程每次打开都提示一次；全局设定跟着变，相同值不重复写入', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    useProjectStore.getState().setShader(SHADER);
    useProjectStore.getState().markSaved('x', '00000000-0000-4000-8000-000000000001');
    stop = startShaderPersistence();
    shaderPacks.mockResolvedValue([{ id: PACK_A, name: 'Test Pack' }, { id: PACK_B, name: 'Other Pack' }]);
    projectOpen.mockResolvedValue(opened({ shader: OTHER }));
    expect(await openProject()).toBe(true);
    expect(useProjectStore.getState().shader).toEqual(OTHER);
    expect(notices).toEqual([{ kind: 'info', text: i18next.t('shaders.projectOverride', { name: 'Other Pack' }) }]);
    vi.advanceTimersByTime(200);
    expect(settingsSet).toHaveBeenCalledWith({ shader: OTHER });

    notices.length = 0;
    settingsSet.mockClear();
    projectOpen.mockResolvedValue(opened({ shader: structuredClone(OTHER) }));
    expect(await openProject()).toBe(true);
    expect(notices).toEqual([{ kind: 'info', text: i18next.t('shaders.projectOverride', { name: 'Other Pack' }) }]);
    vi.advanceTimersByTime(200);
    expect(settingsSet).not.toHaveBeenCalledWith({ shader: OTHER });
  });

  it('自建动画只保存场景设定时也覆盖，提示使用无包名称，不扫描或误报缺包', async () => {
    useProjectStore.getState().reset({ template: source(), name: null, handle: null, shader: SHADER });
    const shader = { ...EMPTY_SHADER, worldTime: { start: 9000, speed: 0 } };
    projectOpen.mockResolvedValue(opened({ shader, animation: newAnimationDoc('demo'), resourceHint: ['vanilla'] }));
    expect(await openProject()).toBe(true);
    expect(useProjectStore.getState().shader).toEqual(shader);
    expect(shaderPacks).not.toHaveBeenCalled();
    const override = i18next.t('shaders.projectOverride', { name: i18next.t('shaders.buttonNone') });
    expect(notices).toEqual([{ kind: 'info', text: joinNotices([override, i18next.t('project.resourceHint')]) }]);
  });

  it('没有全局设定时首次打开带设定的工程也提示一次', async () => {
    projectOpen.mockResolvedValue(opened({ shader: SHADER }));
    expect(await openProject()).toBe(true);
    expect(useProjectStore.getState().shader).toEqual(SHADER);
    expect(notices).toEqual([{ kind: 'info', text: i18next.t('shaders.projectOverride', { name: 'Test Pack' }) }]);
  });

  it('替换、本机缺光影包、素材不同合成一条，都看得见；设定不改', async () => {
    useProjectStore.getState().setShader(SHADER);
    useProjectStore.getState().markSaved('x', '00000000-0000-4000-8000-000000000001');
    projectOpen.mockResolvedValue(opened({ shader: OTHER, resourceHint: ['vanilla'] }));
    expect(await openProject()).toBe(true);
    expect(useProjectStore.getState().shader).toEqual(OTHER);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.kind).toBe('info');
    const text = notices[0]!.text;
    for (const part of [i18next.t('shaders.projectOverride', { name: 'Other Pack' }), i18next.t('shaders.missingOnOpen', { name: 'Other Pack' }), i18next.t('project.resourceHint')]) expect(text).toContain(part);
  });

  it('缺图片时整条按错误显示，缺光影包和素材不同的提示跟在后面', async () => {
    projectOpen.mockResolvedValue(opened({ shader: OTHER, resourceHint: ['vanilla'] }, ['logo']));
    expect(await openProject()).toBe(true);
    expect(notices).toHaveLength(1);
    expect(notices[0]!.kind).toBe('error');
    const text = notices[0]!.text;
    expect(text.startsWith(i18next.t('project.missingFiles', { keys: 'logo' }))).toBe(true);
    expect(text).toContain(i18next.t('shaders.missingOnOpen', { name: 'Other Pack' }));
    expect(text).toContain(i18next.t('project.resourceHint'));
  });

  it('合成时给没有句末标点的一条补上', () => {
    expect(joinNotices(['甲：logo', '乙。'])).toBe('甲：logo。乙。');
    expect(joinNotices(['一。', '二。'])).toBe('一。二。');
  });
});
