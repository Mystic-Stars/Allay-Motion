import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bakeBlockStates, bakedTextures } from '../../packages/assets/src/index';
import { SkinValueSchema } from '../../packages/template-sdk/src/index';
import en from '../../apps/desktop/src/renderer/i18n/locales/studio/en.json';
import zh from '../../apps/desktop/src/renderer/i18n/locales/studio/zh-CN.json';
import { COVER_PRESETS, DEFAULT_COVER_SIZE } from '../../apps/desktop/src/shared/cover';
import { backgroundSlot, cropOf, frameImage, isBackground, setPicture } from '../../apps/desktop/src/shared/animation/cover-framing';
import { BACKDROPS, coverSearchKeys } from '../../apps/desktop/src/shared/animation/cover-catalog';
import { COVER_GROUPS, COVER_IDS, COVER_LAYOUTS, CoverLayoutIdSchema, layoutDoc } from '../../apps/desktop/src/shared/animation/cover-layouts';
import { COVER_SKINS } from '../../apps/desktop/src/shared/animation/cover-poses';
import { coverPart, coverParts } from '../../apps/desktop/src/shared/animation/cover-merge';
import { AnimationDocSchema, MAX_ANIMATION_CHARS, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { stageSize } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { coverArt, coverModels, COVER_ART_ROOT } from '../../scripts/cover-art';
import { COVER_STEVE } from '../../scripts/check-provenance';
import { decodePng } from '../../scripts/mascot-bake/png';

function translator(messages: object) {
  return (key: string) => {
    const result = key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], messages);
    if (typeof result !== 'string' || !result.trim()) throw new Error(key);
    return result;
  };
}
const cn = translator(zh);
const output = DEFAULT_COVER_SIZE;

describe('T-COVER-9 封面模板是普通、可编辑且能保存的动画文档', () => {
  it('六组各七张，文案和标签两种语言都齐，不能以任意文件名载入', () => {
    expect(COVER_IDS).toHaveLength(42);
    for (const g of COVER_GROUPS) expect(COVER_IDS.filter((id) => COVER_LAYOUTS[id].group === g)).toHaveLength(7);
    expect(CoverLayoutIdSchema.safeParse('../template').success).toBe(false);
    for (const lang of [en, zh]) {
      const t = translator(lang);
      for (const id of COVER_IDS) {
        const doc = layoutDoc(id, t('cover.library.names.' + id), output, t, { vanilla: true });
        for (const key of coverSearchKeys(id)) t(key);
        expect(doc.cover).toEqual({ t: 0, layout: { id, vanilla: true } });
        expect(doc.script).toBeUndefined();
        expect(doc.layers).toContainEqual(expect.objectContaining({ id: 'hero', type: 'player', parent: 'cast', action: 'still' }));
        expect(doc.layers).toContainEqual(expect.objectContaining({ id: 'title', type: 'text', titleStyle: expect.any(Object) }));
        expect(doc.layers.some((l) => l.id === 'grade' && l.type === 'adjust')).toBe(true);
        const text = serializeAnimation(doc);
        expect(text.length).toBeLessThan(MAX_ANIMATION_CHARS);
        const parsed = parseAnimation(text);
        expect(parsed.ok && serializeAnimation(parsed.doc)).toBe(text);
        expect(serializeAnimation(layoutDoc(id, doc.name, output, t, { vanilla: true }))).toBe(text);
      }
    }
  });

  it('所有预设与极端自定义画幅都能生成合法文档，双图的分割线占满舞台', () => {
    for (const size of [...COVER_PRESETS, { width: 64, height: 3840 }, { width: 3840, height: 64 }]) {
      for (const id of COVER_IDS) {
        const doc = layoutDoc(id, id, size, cn, { vanilla: true });
        const pics = doc.layers.filter(isBackground);
        expect(pics.length).toBe('second' in COVER_LAYOUTS[id] ? 2 : 1);
        if (pics.length === 1) continue;
        const split = doc.layers.find((l) => l.id === 'split');
        expect(split?.props.scaleY).toBeCloseTo(stageSize(size).height / 1080);
      }
    }
  });
});

describe('T-COVER-10 皮肤、原版物品和离线素材', () => {
  it('自制积木的每个状态都能用默认包独立烘焙，模型不跨命名空间读取素材', async () => {
    const models = coverModels();
    const textures = coverArt();
    for (const [file, bytes] of models) expect(readFileSync(file, 'utf8').trimEnd()).toBe(bytes.trimEnd());
    const states = JSON.parse(models.get('resources/builtin-pack/assets/cover/blockstates/stage.json')!) as { variants: object };
    const palette = ['cover:stage', ...Object.keys(states.variants).map((key) => 'cover:stage[' + key + ']')];
    const baked = await bakeBlockStates(palette, async (path) => {
      const raw = models.get('resources/builtin-pack/' + path);
      return raw ? JSON.parse(raw) as unknown : null;
    });
    expect(baked.warnings).toEqual([]);
    for (const b of baked.blocks) {
      if (!b || b.fallback) throw new Error('布景模型烘焙失败');
      for (const id of bakedTextures(b)) expect(textures.has(id.replace('cover:', COVER_ART_ROOT + '/') + '.png')).toBe(true);
    }
  });

  it('离线图片都在生成清单或单独登记的原图中，未启用原版层也有可操作的角色', () => {
    const files = coverArt();
    const available = new Set([...files.keys(), COVER_STEVE]);
    for (const key of BACKDROPS) {
      expect(files.has(COVER_ART_ROOT + '/scene/' + key + '.png')).toBe(true);
      expect(zh.cover.backdrops[key] && en.cover.backdrops[key]).toBeTruthy();
    }
    for (const id of COVER_IDS) {
      const doc = layoutDoc(id, id, output, cn);
      expect(JSON.stringify(doc)).not.toContain('minecraft:');
      expect(doc.layers.some((l) => l.type === 'player')).toBe(true);
      expect(doc.layers.some((l) => (l.type === 'player' || l.type === 'block') && !l.hidden)).toBe(true);
      for (const l of doc.layers) {
        const key = l.type === 'image' ? l.image : l.type === 'player' && 'source' in l.skin && l.skin.source === 'preset' ? l.skin.texture : null;
        if (key != null) expect(available.has(String(key).replace('cover:', COVER_ART_ROOT + '/') + '.png'), String(key)).toBe(true);
      }
    }
    for (const id of COVER_SKINS) {
      const skin = id === 'steve' ? decodePng(readFileSync(COVER_STEVE)) : files.get(COVER_ART_ROOT + '/skin/' + id + '.png')!();
      expect(skin).toMatchObject({ width: 64, height: 64 });
    }
    expect(SkinValueSchema.safeParse({ source: 'preset', texture: 'cover:skin/../../secret', model: 'wide' }).success).toBe(false);
  });

  it('同一个人的前后造型共用自己的皮肤，两侧动作和原版装备各自独立', () => {
    const skin = { source: 'user', id: 'b'.repeat(64), model: 'slim' } as const;
    const doc = layoutDoc('one-block', 'A', output, cn, { vanilla: true, skin });
    const players = doc.layers.filter((l) => l.type === 'player');
    expect(players.map((l) => l.skin)).toEqual([skin, skin]);
    expect(players[0]!.items).toEqual({ mainHand: 'minecraft:wooden_pickaxe' });
    expect(players[1]!.items).toEqual({ mainHand: 'minecraft:diamond_pickaxe', offHand: 'minecraft:shield' });
    expect(players[0]!.props).not.toBe(players[1]!.props);
    expect(players[1]!.armor?.head).toBe('diamond');
    expect(players[1]!.cape).toBeDefined();
  });
});

describe('T-COVER-11 自定义背景取景', () => {
  it('换图不清掉取景以外的轨道和设置', () => {
    const pic = layoutDoc('one-block', 'A', output, cn).layers.filter(isBackground)[1]!;
    const track = { keys: [{ t: 0, v: 1 }, { t: 0.4, v: 0.5 }] };
    Object.assign(pic.props, { rotZ: 3, opacity: track });
    setPicture(pic, output, 'right', 'cover:scene/sunset', { width: 800, height: 800 });
    expect(pic.props).toMatchObject({ rotZ: 3, opacity: track, x: 480, y: 0, scale: 1.35 });
    expect(pic.image).toBe('cover:scene/sunset');
  });

  it('缩放和平移按每侧的可移动范围往返，不拉伸，移动到极限也不留白', () => {
    for (const size of COVER_PRESETS) {
      const doc = layoutDoc('one-block', 'A', size, cn);
      const stage = stageSize(size);
      for (const l of doc.layers.filter(isBackground)) {
        const slot = backgroundSlot(l.id, doc);
        const target = { zoom: 1.7, x: slot === 'left' ? -100 : 100, y: 23 };
        const image = { width: 1280, height: 1360 };
        const framed = { ...l, ...image, ...frameImage(size, slot, image, target) };
        const crop = cropOf(size, slot, framed)!;
        expect(crop.zoom).toBeCloseTo(target.zoom);
        expect(crop.x).toBe(target.x);
        expect(crop.y).toBe(target.y);
        const { x, scale } = framed.props;
        expect((framed.mask!.width / 100) * scale * image.width).toBeCloseTo(stage.width / 2);
        expect(x + framed.mask!.x * scale * image.width / 100).toBeCloseTo((slot === 'left' ? -1 : 1) * stage.width / 4);
        expect(cropOf(size, slot, { ...framed, parent: 'group' })).toBeNull();
      }
    }
  });
});

describe('T-COVER-20 导出封面各部分', () => {
  it('可见角色单独导出时沿用相机和灯光，保留背景或前景时不误带另一侧，原工程不变', () => {
    const doc = layoutDoc('one-block', 'A', output, cn, { vanilla: true });
    const before = serializeAnimation(doc);
    expect(coverParts(doc)).toEqual(['all', 'foreground', 'background', 'players']);
    expect(coverPart(doc, 'all')).toBe(doc);
    const ids = (part: 'foreground' | 'background' | 'players') =>
      AnimationDocSchema.parse(coverPart(doc, part)).layers.filter((l) => !l.hidden).map((l) => l.id);
    expect(ids('players')).toEqual(expect.arrayContaining(['cast', 'fill', 'key', 'hero', 'rival-1']));
    expect(ids('players')).not.toContain('background');
    expect(ids('players')).not.toContain('environment-b');
    expect(ids('players')).not.toContain('title');
    expect(ids('foreground')).toContain('island');
    expect(ids('foreground')).not.toContain('grade');
    expect(ids('foreground')).not.toContain('environment-b');
    expect(ids('background')).toEqual(expect.arrayContaining(['background', 'background-b', 'environment-b', 'split', 'grade']));
    expect(ids('background')).not.toContain('cast');
    expect(serializeAnimation(doc)).toBe(before);
    doc.layers[0]!.solo = true;
    expect(coverParts(doc)).toEqual(['all']);
    expect(coverParts(layoutDoc('village', 'A', output, cn, { vanilla: true }))).toEqual(['all']);
  });

  it('玩家所在场景开了天空和微粒时，透明玩家图仍然只带角色和灯光', () => {
    const doc = layoutDoc('duel', 'A', output, cn);
    const cast = doc.layers.find((l) => l.id === 'cast');
    if (cast?.type !== 'group') throw new Error('找不到人物场景');
    const withSky = AnimationDocSchema.parse({ ...doc, layers: doc.layers.map((l) => l === cast ?
      { ...cast, look: { ...cast.look, sky: {}, motes: {} } } : l) });
    const players = coverPart(withSky, 'players');
    const scene = players.layers.find((l) => l.id === 'cast');
    expect(scene).not.toHaveProperty('look.sky');
    expect(scene).not.toHaveProperty('look.motes');
    expect(scene).toHaveProperty('look.bloom');
    expect(withSky.layers.find((l) => l.id === 'cast')).toHaveProperty('look.sky');
  });
});
