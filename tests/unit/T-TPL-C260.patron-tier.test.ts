import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { SEG, pose, tierRays, benefits, columns, CUES } from '../../packages/templates/patron-tier/src/layout';

const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/patron-tier/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C260-1 级别改变放射纹密度，卡先出水后回落', () => {
  expect(tierRays(1)).toBe(16);
  expect(tierRays(5)).toBe(32);
  expect(pose(105).top).toBeLessThan(pose(160).top);
  expect(pose(8).top).toBe(298);
  expect(pose(146)).toMatchObject({ tilt: 0.104, top: 98, view: 1, shore: 262, crossbar: 129 });
  expect(pose(16)).toMatchObject({ headerInk: 0.445, raysOpacity: 0, sideInk: 0 });
  expect(pose(146)).toMatchObject({ headerInk: 1, raysOpacity: 0.59, sideInk: 0.78 });
  expect(pose(250).sideInk).toBe(0);
  expect(pose(60).tagWidth).toBe(57);
  expect(pose(80).shore).toBe(265);
  expect(pose(250).view).toBeCloseTo(0.969);
  expect(columns('一二\n三四')).toEqual([['一','二'], ['三','四']]);
  expect(pose(16).radius).toBeCloseTo(148.95);
  expect(pose(96).top).toBe(90);
  expect(pose(146).water).toBeCloseTo(311.38);
  expect(pose(264).water).toBeCloseTo(307.7);
  expect(pose(264).radius).toBe(257);
  expect(pose(263.76).radius).toBe(pose(264.24).radius);
  expect(pose(263.76).water).not.toBe(pose(264.24).water);
  expect(pose(40).halfWidth).toBe(106);
  expect(pose(264).apertureY).toBe(300);
});
it('T-TPL-C260-2 空权益没有单独的标点和行位', () => {
  expect(benefits('  \n ')).toEqual([]);
  expect(benefits(' A\nB ')).toEqual(['A', 'B']);
  expect(pose(280).radius).toBeCloseTo(36);
});

it('T-TPL-C260-3 两种语言加载两组预设，参数可保存，292 帧内容后另留一帧透明', () => {
  for (const locale of ['zh-CN', 'en']) {
    const [a, b] = manifest.presets!.map(p => applyPreset(manifest.params!, p, { locale }));
    expect(a).not.toEqual(b);
    expect(a).toMatchObject({ levelLabel: 'レベル', tier: 3 });
    expect(sanitizeParams(manifest.params!, { ...a, levelLabel: '等级' }, { locale }).levelLabel).toBe('等级');
    expect(a).toMatchObject({"cardHeader": "Studio Membership card", "narrow": "クールな特典ステージ"});
    expect(a).toMatchObject({"name": "メンバー", "label": "TIER", "tag": "ティア", "price": "$29.99", "vertical": "最も価値な購入\nダイヤな特典", "side": "完全に価値あるデザイン・アニメーション", "benefit": "Tier 1 + Tier 2 + the following\nPlay with me during streams\nVideo shoutout (shorts/reels)\nDiscounted merchandise", "sky": "#55D0E7"});
    // 每个图窗可以单独选文件，两组预设均不夹带默认相片。
    for (const preset of [a, b]) expect(preset).toMatchObject({ mark: '' });
    const photos = { mark: 'file:00000000-0000-4000-8000-000000000001' };
    expect(sanitizeParams(manifest.params!, { ...a, ...photos }, { locale })).toMatchObject(photos);
    expect(b).toMatchObject({"tier": 1});
    for (const p of [a!, b!]) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), { locale })).toEqual(p);
    }
    expect(Math.round((Number(a!.inDuration) + Number(a!.hold) + Number(a!.outDuration)) * 60)).toBe(292);
  }
});

it('T-TPL-C260-4 变速后三段事件和相邻帧仍可乱序取样', () => {
  const win = overlayWindows(30, 0.25, 7, 0.9);
  const standard = overlayWindows(60, SEG.inEnd / 60, (SEG.outStart - SEG.inEnd) / 60, (SEG.outEnd - SEG.outStart + 1) / 60);
  for (const f of CUES) {
    expect(timeAtRef(f, standard, SEG) * 60).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG)).toBeGreaterThan(0);
    expect(timeAtRef(f, win, SEG)).toBeLessThan(win.duration);
  }
  const frames = [8, 16, 24, 32, 45, 60, 75, 96, 146, 210, 250, 264, 272, 280, ...CUES, SEG.inEnd, SEG.outStart].flatMap(f => [f - 1, f, f + 1]);
  const sample = (f: number) => pose(f);
  const poses = frames.map(sample);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect([...frames].reverse().map(sample).reverse()).toEqual(poses);
});

it('T-TPL-C260-5 物品独立过冲，太阳与角标用各自的屏幕坐标', () => {
  expect(pose(24).tokenSize).toBe(49);
  expect(pose(60)).toMatchObject({ tokenSize: 80, rankLeft: 89.1, rankTop: 7 });
  expect(pose(76)).toMatchObject({ tokenSize: 82.6, sunX: 545.5, sunY: 54.2 });
  expect(pose(76).tokenSize).toBeGreaterThan(pose(105).tokenSize);
  expect(pose(146)).toMatchObject({ tokenSize: 71, rankWidth: 74.6 });
  expect(pose(60.5).tokenSize).toBeCloseTo(80.125);
});

it('T-TPL-C260-6 收口逐帧保持，最后一个可见圆窗仍有直径', () => {
  expect(pose(268)).toMatchObject({ apertureX: 311, radius: 177 });
  expect(pose(274)).toMatchObject({ apertureX: 311, radius: 88 });
  expect(pose(289.8)).toMatchObject({ radius: 2.6, visible: true });
  expect(pose(291)).toMatchObject({ radius: 1.32, visible: true });
  expect(pose(292)).toMatchObject({ radius: 0, visible: false });
  expect(pose(0)).toMatchObject({ radius: 0, visible: false });
});

it('T-TPL-C260-7 水孔和钻石各自定位，末端快门不提前清空', () => {
  expect(pose(32).lipWidth).toBeGreaterThan(102);
  expect(pose(146)).toMatchObject({ lipWidth: 92.4, lipX: 310.5, tokenX: 1.57, tokenY: 94.05 });
  expect(pose(244).lipX - pose(244).lipWidth).toBeCloseTo(220.7);
  expect(pose(291.24).visible).toBe(true);
  expect(pose(291.76).visible).toBe(false);
  expect(pose(.24).visible).toBe(false);
  expect(pose(290).radius).toBeGreaterThan(pose(291).radius);
});
