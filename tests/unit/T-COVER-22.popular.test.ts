import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COVER_GROUPS, COVER_IDS, COVER_LAYOUTS, coverSearchKeys, isPopularCover } from '../../apps/desktop/src/shared/animation/cover-catalog';
import { layoutDoc, type CoverLayoutId } from '../../apps/desktop/src/shared/animation/cover-layouts';
import { coverPart } from '../../apps/desktop/src/shared/animation/cover-merge';
import { coverSkin } from '../../apps/desktop/src/shared/animation/cover-poses';
import { DEFAULT_COVER_SIZE } from '../../apps/desktop/src/shared/cover';
import { resources } from '../../apps/desktop/src/renderer/i18n';
import { checkFiles, COVER_STEVE, ProvenanceSchema, verifyMojang } from '../../scripts/check-provenance';
import { decodePng } from '../../scripts/mascot-bake/png';

const popular = COVER_IDS.filter(isPopularCover);
const make = (id: CoverLayoutId, vanilla = false) => layoutDoc(id, id, DEFAULT_COVER_SIZE, (k) => k.split('.').at(-1)!, { vanilla });
const entries = ProvenanceSchema.parse(JSON.parse(readFileSync('ASSETS_PROVENANCE.json', 'utf8')));

describe('T-COVER-22 热门构图', () => {
  it('每种题材有三张，题材筛选和中英文搜索都能找到', () => {
    expect(popular).toHaveLength(18);
    for (const group of COVER_GROUPS) expect(popular.filter((id) => COVER_LAYOUTS[id].group === group)).toHaveLength(3);
    for (const id of popular) expect(coverSearchKeys(id)).toContain('cover.library.groups.popular');
    for (const lang of ['zh-CN', 'en'] as const) {
      const { library, skins } = resources[lang].translation.cover;
      expect(library.groups.popular).toBeTruthy();
      expect(skins.mystic_stars).toBe('Mystic_Stars');
      expect(skins.steve).toBeTruthy();
      expect(new Set(popular.map((id) => library.names[id])).size).toBe(18);
    }
  });

  it('九格材料与成品各自可改，原版宝箱走有开合属性的方块实体路径', () => {
    const doc = make('secret-recipe', true);
    const ingredients = doc.layers.filter((l) => l.id.startsWith('ingredient-'));
    expect(ingredients).toHaveLength(9);
    expect(ingredients[4]).toMatchObject({ block: 'minecraft:chest', props: { open: 0 } });
    expect(doc.layers.filter((l) => l.parent === 'result').length).toBeGreaterThan(1);
    for (const id of ['castaway', 'sky-chest', 'secret-recipe'] as const) {
      expect(make(id, true).layers.find((l) => l.type === 'block' && l.block === 'minecraft:chest')).toMatchObject({ props: { open: 0 } });
      const offline = make(id).layers.find((l) => l.type === 'block' && l.state?.finish === 'chest');
      expect(offline).toBeDefined();
      expect(offline?.props).not.toHaveProperty('open');
    }
  });

  it('近处人物可分别编辑，远景方阵、深井和左右建筑都能从前景剥离', () => {
    expect(make('six-hunters').layers.filter((l) => l.type === 'player')).toHaveLength(7);
    expect(make('squad').layers.filter((l) => l.type === 'player')).toHaveLength(5);
    for (const id of ['end-prison', 'last-stand', 'ocean-factory'] as const) {
      const doc = make(id);
      const sets = doc.layers.filter((l) => l.type === 'group' && l.scene3d && l.id.startsWith('environment'));
      expect(sets).toHaveLength(id === 'ocean-factory' ? 2 : 1);
      const bg = coverPart(doc, 'background');
      expect(bg.layers.some((l) => l.type === 'block' && l.repeat && !l.hidden)).toBe(true);
      expect(bg.layers.find((l) => l.id === 'hero')?.hidden).toBe(true);
      expect(coverPart(doc, 'foreground').layers.filter((l) => l.id.startsWith('environment') && !l.hidden)).toHaveLength(0);
    }
  });
});

describe('T-COVER-23 内置玩家皮肤', () => {
  it('Steve 例外只认 26.3 宽手臂原图的固定路径、尺寸和字节，不能改用通配符或涂改原图', () => {
    const entry = entries.find((e) => e.origin === 'vanilla-steve')!;
    const bytes = readFileSync(COVER_STEVE);
    expect(decodePng(bytes)).toMatchObject({ width: 64, height: 64 });
    expect(bytes.length).toBe(848);
    expect(createHash('sha256').update(bytes).digest('hex')).toBe('06628f9cef88520da742ab280a01677ce17c99717f964ed89ed791673121094c');
    expect(checkFiles([COVER_STEVE], entries)).toEqual([]);
    expect(checkFiles([COVER_STEVE], entries.filter((e) => e !== entry))).toHaveLength(1);
    expect(ProvenanceSchema.safeParse([{ ...entry, path: '**/steve.png' }]).success).toBe(false);
    expect(ProvenanceSchema.safeParse([{ ...entry, sha256: '0'.repeat(64) }]).success).toBe(false);
    expect(verifyMojang([COVER_STEVE], [entry], () => bytes)).toEqual([]);
    expect(verifyMojang([COVER_STEVE], [entry], () => bytes.subarray(1))).toHaveLength(1);
  });

  it('Mystic_Stars 的授权原稿和随包皮肤逐像素一致，按细手臂使用', () => {
    const path = 'scripts/cover-art/sources/mystic_stars.png';
    const source = readFileSync(path);
    expect(entries.find((e) => e.path === path)).toMatchObject({
      origin: 'third-party', source: 'https://textures.minecraft.net/texture/' + createHash('sha256').update(source).digest('hex'),
    });
    const packed = readFileSync('resources/builtin-pack/assets/cover/textures/skin/mystic_stars.png');
    expect(decodePng(packed)).toEqual(decodePng(source));
    expect(coverSkin('mystic_stars').model).toBe('slim');
    expect(coverSkin('steve').model).toBe('wide');
  });

  it('新旧构图都不默认套用旧演示皮肤或五官贴片，用户皮肤优先，保留单方块的同一人规则', () => {
    const skin = { source: 'user', id: '2'.repeat(64), model: 'wide' } as const;
    for (const id of COVER_IDS) {
      const players = make(id).layers.filter((l) => l.type === 'player');
      for (const layer of players) {
        expect([coverSkin('steve'), coverSkin('mystic_stars')]).toContainEqual(layer.skin);
        expect(layer.expression).toBeUndefined();
      }
      const imported = layoutDoc(id, id, DEFAULT_COVER_SIZE, () => '示例', { skin }).layers.filter((l) => l.type === 'player');
      expect(imported.map((l) => l.skin)).toEqual(players.map((p) => p.id === 'hero' || id === 'one-block' ? skin : p.skin));
    }
    expect(make('sky-chest', true).layers.find((l) => l.id === 'hero')).toMatchObject({ skin: coverSkin('mystic_stars') });
    expect(make('castaway', true).layers.find((l) => l.id === 'hero')).toMatchObject({ skin: { source: 'default', model: 'wide' } });
  });
});
