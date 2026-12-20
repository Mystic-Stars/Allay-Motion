// T-DGN-P0、T-DGN-P6：地下城模板的自建素材管线（docs/template-catalog-dungeons.md P-D0、P-D6）。
// 生成脚本的确定性、产物与仓库里的文件逐字节相同、产物的格式、内置层能读到、音效的分类、模板引用的 allay: 资源都在内置层里。
// 内置层的素材是项目自有的（生成脚本产出），测试直接读仓库里的真文件（规划 6.3）。
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLogger } from '../../apps/desktop/src/main/logger';
import { DownloadError, type VanillaDownloader } from '../../apps/desktop/src/main/resources/download';
import { ResourceService } from '../../apps/desktop/src/main/resources/service';
import { SettingsStore } from '../../apps/desktop/src/main/settings-store';
import { expandSoundEvent, mergeSoundDefinitions, parseGuiNineSlice, parseSoundsJson, readPngHeader, soundCategory } from '../../packages/assets/src/index';
import { TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { ASSETS_ROOT, buildDungeonsPack, CONTACT_SHEET, PACK_ROOT, packResourceIds } from '../../scripts/dungeons-pack/index';
import { ITEM_NAMES, itemId, itemLangKey } from '../../scripts/dungeons-pack/items';
import { SOUNDS } from '../../scripts/dungeons-pack/sounds';
import { loadFrameTable, TEXTURES } from '../../scripts/dungeons-pack/textures';

const ROOT = join(__dirname, '../..');

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [relative(ROOT, p).replace(/\\/g, '/')];
  });
}

describe('T-DGN-P0 地下城自建素材管线', () => {
  const pack = buildDungeonsPack();

  it('T-DGN-P0-1 生成两次逐字节相同；和仓库里的产物逐字节相同，内置层里不多不少', () => {
    const again = buildDungeonsPack();
    expect([...again.keys()]).toEqual([...pack.keys()]);
    for (const [k, v] of pack) expect(Buffer.from(again.get(k)!).equals(Buffer.from(v)), k).toBe(true);
    for (const [k, v] of pack) expect(readFileSync(join(ROOT, k)).equals(Buffer.from(v)), `${k} 和 pnpm dungeons:gen 的产物不同，重新生成后提交`).toBe(true);
    const inRepo = [...walk(join(ROOT, PACK_ROOT)), ...walk(join(ROOT, 'docs/review/dungeons')).filter((f) => f.endsWith('.png'))].sort();
    expect(inRepo).toEqual([...pack.keys()].sort());
  });

  it('T-DGN-P0-2 产物的格式：PNG 尺寸与定义一致、九宫格 .mcmeta 能解析、WAV 是 16 位单声道 44.1 kHz、sounds.json 能解析', () => {
    for (const def of TEXTURES) {
      const png = pack.get(`${ASSETS_ROOT}/textures/${def.path}.png`)!;
      const frames = def.animation?.frames ?? 1;
      expect(readPngHeader(png), def.path).toMatchObject({ width: def.size[0], height: def.size[1] * frames });
      const meta = pack.get(`${ASSETS_ROOT}/textures/${def.path}.png.mcmeta`);
      if (!def.nineSlice && !def.animation) expect(meta).toBeUndefined();
      if (def.nineSlice) {
        const b = def.nineSlice;
        expect(parseGuiNineSlice(new TextDecoder().decode(meta!))).toEqual({ width: def.size[0], height: def.size[1], border: b, stretchInner: true });
        // 九宫格的边不能比贴图的一半还宽
        expect(b.left + b.right, def.path).toBeLessThanOrEqual(def.size[0]);
        expect(b.top + b.bottom, def.path).toBeLessThanOrEqual(def.size[1]);
      }
    }
    for (const s of SOUNDS) {
      const wav = Buffer.from(pack.get(`${ASSETS_ROOT}/sounds/dungeons/${s.name}.wav`)!);
      expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
      expect(wav.readUInt16LE(22)).toBe(1);
      expect(wav.readUInt32LE(24)).toBe(44100);
      expect(wav.readUInt16LE(34)).toBe(16);
      expect(wav.length).toBeLessThan(200_000);
    }
    const parsed = parseSoundsJson(new TextDecoder().decode(pack.get(`${ASSETS_ROOT}/sounds.json`)!), 'allay');
    const defs = mergeSoundDefinitions([{ kind: 'builtin', parsed }]);
    for (const id of packResourceIds().sounds) expect(expandSoundEvent(defs, id).map((v) => v.file), id).toEqual([`allay:dungeons/${id.slice('allay:dungeons.'.length)}`]);
    expect(readPngHeader(pack.get(CONTACT_SHEET)!)).not.toBeNull();
  });

  it('T-DGN-P0-5 参数表：每件都写了参考（要哪个画面）、取色合法；照参考量过的件必须有参考文件、量的位置和屏幕尺寸；占位的件联络图文件名带 placeholder', () => {
    const color = /^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/;
    for (const t of TEXTURES) {
      expect(t.ref.screen.length, t.path).toBeGreaterThan(0);
      for (const v of Object.values(t.palette)) expect(v, t.path).toMatch(color);
      expect(t.grid).toBeGreaterThanOrEqual(1);
      if (t.status === 'copied') {
        // 界面框逐像素还原（用户 2026-12-01 批准的例外）：要写参考和位置，像素表能读、大小和美术像素的画布一致、每张截图记了 SHA-256
        expect(t.ref.file, t.path).not.toBeNull();
        expect(t.ref.region, t.path).not.toBeNull();
        expect(t.screenSize, t.path).not.toBeNull();
        const table = loadFrameTable(t.copy!);
        expect(table.texture).toBe(t.path);
        expect([table.width, table.height]).toEqual([t.size[0] / t.grid, t.size[1] / t.grid]);
        expect(table.rows.every((r) => r.length === table.width * 6)).toBe(true);
        for (const src of table.sources) expect(src.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(t.path.startsWith('dungeons/hud/')).toBe(true);
      } else if (t.status === 'colorOnly') {
        expect(t.ref.file, t.path).not.toBeNull();
        expect(t.ref.region, t.path).not.toBeNull();
      } else if (t.status === 'measured') {
        expect(t.ref.file, t.path).not.toBeNull();
        expect(t.ref.region, t.path).not.toBeNull();
        expect(t.screenSize, t.path).not.toBeNull();
      } else expect(t.ref.file, `${t.path}：占位的件不该写参考文件`).toBeNull();
    }
    for (const s of SOUNDS) {
      expect(s.ref.screen.length, s.name).toBeGreaterThan(0);
      if (s.status === 'measured') expect(s.ref.file, s.name).not.toBeNull();
    }
    expect(CONTACT_SHEET.includes('placeholder')).toBe(TEXTURES.some((t) => t.status === 'placeholder'));
  });

  it('T-DGN-P0-3 地下城模板 manifest 里引用的 allay: 贴图和音效都在内置层里（覆盖率检查）', () => {
    const ids = packResourceIds();
    const provided = new Set([...ids.textures, ...ids.sounds]);
    // 按 docs/template-catalog-dungeons.md 的 D001–D027 核对，不能用同数量的空目录替代。
    const expected = [
      'mission-select', 'mission-loading', 'mission-title', 'objective-banner', 'mission-complete',
      'portal-warp', 'hud-bar', 'artifact-cooldown', 'soul-gauge', 'emerald-counter', 'boss-health',
      'level-up', 'loot-beam', 'item-unlocked', 'item-details', 'inventory', 'enchant-item',
      'chest-burst', 'rune-found', 'downed-revive', 'coop-players', 'camp-merchant', 'map-overlay',
      'boss-intro', 'world-map', 'inventory-ii', 'mini-inventory',
    ].map(slug => 'dungeons-' + slug);
    const dirs = readdirSync(join(ROOT, 'packages/templates')).filter(n => n.startsWith('dungeons-'));
    expect(dirs.sort()).toEqual(expected.sort());
    const missing: string[] = [];
    for (const d of dirs) {
      const file = join(ROOT, 'packages/templates', d, 'manifest.json');
      const text = readFileSync(file, 'utf8');
      expect(TemplateManifestSchema.parse(JSON.parse(text)).id).toBe('allay.builtin.' + d);
      expect(statSync(join(ROOT, 'packages/templates', d, 'src/index.ts')).isFile(), d).toBe(true);
      for (const m of text.matchAll(/"(allay:[a-z0-9_./-]+)"/g)) if (!provided.has(m[1]!)) missing.push(`${d}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
});

describe('T-DGN-P0-4 内置层在应用里', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'allay-dgn-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  const downloader = {
    findCached: async () => null,
    listCached: async () => [],
    listRemoteVersions: async () => {
      throw new DownloadError('offline in tests', 'network');
    },
    downloadLatest: async () => {
      throw new DownloadError('offline in tests', 'network');
    },
    fetchObject: async () => {
      throw new Error('no network in tests');
    },
    fetchSoundObjects: async (_install: unknown, ids: readonly string[]) => ({ fetched: 0, missing: [...ids] }),
  } as unknown as VanillaDownloader;

  it('读得到贴图和 .mcmeta、音效事件；内置层不算“有素材”（没有原版层时照样显示引导）；音效归“地下城”一类（T-DGN-P6-1）', async () => {
    const log = createLogger(null, false);
    const settings = new SettingsStore(join(dir, 'userData', 'settings.json'), log);
    await settings.load();
    const svc = new ResourceService({
      userDataDir: join(dir, 'userData'),
      builtinDir: join(ROOT, PACK_ROOT),
      settings,
      log,
      gameEnv: { platform: 'win32', appData: join(dir, 'appdata'), home: join(dir, 'appdata') },
      downloader,
      onChanged: () => undefined,
    });
    await svc.init();
    await svc.detectMinecraft();
    const s = svc.state();
    expect(s.layers.map((l) => l.kind)).toEqual(['builtin']);
    expect(s.layers[0]!.empty).toBe(false);
    expect(s.hasAssets).toBe(false);
    const panel = await svc.readTexture('allay:dungeons/hud/bar_panel');
    expect(panel?.mcmeta).toContain('nine_slice');
    const spec = TEXTURES.find((t) => t.path === 'dungeons/hud/bar_panel')!;
    expect(readPngHeader(panel!.png)).toMatchObject({ width: spec.size[0], height: spec.size[1] });
    expect(await svc.readTexture('allay:dungeons/icons/soul')).not.toBeNull();
    expect(await svc.soundVariants('allay:dungeons.artifact_ready')).toEqual([expect.objectContaining({ file: 'allay:dungeons/artifact_ready' })]);
    const lib = await svc.soundLibrary();
    const ours = lib.events.filter((e) => e.id.startsWith('allay:dungeons.'));
    expect(ours.map((e) => e.id).sort()).toEqual(packResourceIds().sounds.sort());
    for (const e of ours) expect(e.category).toBe('dungeons');
    svc.close();
  });

  it('T-DGN-P0-7 默认包是标准资源包：每张自建贴图一个物品（物品定义、模型、两种语言的名字），清单里来源是默认包，没有原版层也有两种语言的名字', async () => {
    const pack = buildDungeonsPack();
    const dec = (k: string) => JSON.parse(new TextDecoder().decode(pack.get(`${PACK_ROOT}/${k}`)!)) as Record<string, unknown>;
    expect(dec('pack.mcmeta')).toMatchObject({ pack: { min_format: 46 } });
    const zh = dec('assets/allay/lang/zh_cn.json');
    const en = dec('assets/allay/lang/en_us.json');
    expect(Object.keys(ITEM_NAMES).sort()).toEqual(TEXTURES.map((t) => t.path).sort());
    for (const t of TEXTURES) {
      expect(dec(`assets/allay/items/${t.path}.json`)).toEqual({ model: { type: 'minecraft:model', model: `allay:item/${t.path}` } });
      expect(dec(`assets/allay/models/item/${t.path}.json`)).toMatchObject({ parent: 'minecraft:builtin/generated', textures: { layer0: `allay:${t.path}` } });
      expect(zh[itemLangKey(t)], t.path).toBe(ITEM_NAMES[t.path]!['zh-CN']);
      expect(en[itemLangKey(t)], t.path).toBe(ITEM_NAMES[t.path]!.en);
    }

    const log = createLogger(null, false);
    const settings = new SettingsStore(join(dir, 'userData', 'settings.json'), log);
    await settings.load();
    const svc = new ResourceService({
      userDataDir: join(dir, 'userData'),
      builtinDir: join(ROOT, PACK_ROOT),
      settings,
      log,
      gameEnv: { platform: 'win32', appData: join(dir, 'appdata'), home: join(dir, 'appdata') },
      downloader,
      onChanged: () => undefined,
    });
    await svc.init();
    await svc.detectMinecraft();
    const catalog = await svc.catalog();
    const ours = catalog.items.filter((e) => e.id.startsWith('allay:'));
    expect(ours.map((e) => e.id).sort()).toEqual(TEXTURES.map(itemId).sort());
    for (const e of ours) expect(e).toMatchObject({ origin: 'builtin', layer: svc.state().layers[0]!.id });
    expect(catalog.blocks).toEqual([]);
    const lang = await svc.gameLang();
    // 默认包的名字放在 packs 里；游戏的语言表仍是 null（没有原版素材，提示框照旧退到应用的名称表）
    expect(lang.zh).toBeNull();
    expect(lang.en).toBeNull();
    expect(lang.packs?.zh?.['item.allay.dungeons.icons.soul']).toBe('灵魂（暗）');
    expect(lang.packs?.en?.['item.allay.dungeons.icons.enchant_point']).toBe('Enchantment Point');
    svc.close();
  });

  it('T-DGN-P6-2 分类规则：allay:dungeons.* 归 dungeons，别的照旧', () => {
    expect(soundCategory('allay:dungeons.souls_full')).toBe('dungeons');
    expect(soundCategory('minecraft:entity.player.hurt')).toBe('entity');
    expect(soundCategory('allay:whoosh')).toBe('other');
  });
});
