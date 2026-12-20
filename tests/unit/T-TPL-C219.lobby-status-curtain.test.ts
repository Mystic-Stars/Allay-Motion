import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { frameCount } from '../../packages/engine/src/frames';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { CUT, SEG, lobby, opening, joiningGlyph, pointerPose, readoutPose } from '../../packages/templates/lobby-status-curtain/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/lobby-status-curtain/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C219 大厅状态幕', () => {
  it('T-TPL-C219-1/2 离线状态可单独设置，默认不叠加状态字，倒放同帧不变', () => {
    expect([20,21,102,103,138,139,103].map(f => lobby(f).status)).toEqual([
      null, 'searching', 'searching', 'ready', 'ready', null, 'ready',
    ]);
    for(const locale of ['zh-CN','en'] as const) {
      const defaults=defaultParams(defs,{locale});
      expect(defaults).toMatchObject({searching:'',ready:'',badge:'',useItem:false,server:'Arcade Events',joining:'Joining Event'});
      const custom={...defaults,searching:'Searching',ready:'Ready',useItem:true};
      expect(sanitizeParams(defs,custom)).toEqual(custom);
    }
  });
  it('T-TPL-C219-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'back': '#584438'});
  });
  it('T-TPL-C219-8 默认 233 帧逐一对齐，剪辑点、点击、就绪和退场音不再提前三帧', () => {
    const p = defaultParams(defs, { locale: 'en' });
    const win = transitionWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration),
      (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
    expect(frameCount(win.duration, 60)).toBe(233);
    expect(win.cutTime * 60).toBeCloseTo(105, 8);
    for (let f = 0; f < 233; f++) expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f, 8);
    for (const f of [26,56,105,158,184]) expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f, 8);
    expect([41,42,43,180,181].map(f => lobby(f).entryVisible)).toEqual([false,true,true,true,false]);
    expect(lobby(45).y).toBeCloseTo(73.8);
  });
  it('T-TPL-C219-9 圆心右上移，横屏前沿和三个画幅的满幕边界', () => {
    for (const [f, top] of [[9,319.3],[13,226.4],[17,120.5],[25,4.2]] as const) {
      const arc = opening(f,640,360);
      expect(Math.abs(arc.y - arc.radius - top)).toBeLessThan(.5);
    }
    expect(opening(17,640,360).x).toBeCloseTo(330.5, 0);
    for (const h of [360,640,640 * 16 / 9]) {
      const start = opening(4,640,h), end = opening(57,640,h);
      expect(start.y - start.radius).toBeGreaterThan(h + 1);
      expect(end.radius).toBeGreaterThan(Math.hypot(end.x, end.y) + 1);
    }
  });
  it('T-TPL-C219-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('进度按整帧变化，加入文字先露出首字再收齐至同一基线', () => {
    expect([137,139,143,152,174,177].map(f=>lobby(f).percent)).toEqual([0,1,4,16,86,96]);
    expect(joiningGlyph(143,0,13).opacity).toBe(1);
    expect(joiningGlyph(143,12,13).opacity).toBe(0);
    expect(joiningGlyph(170,12,13).opacity).toBe(1);
    expect(joiningGlyph(170,0,1).y).toBeGreaterThan(80);
  });
  it('第 72 帧落稳，105 帧压下，114 帧弹起，183 帧读满', () => {
    expect(lobby(72).y).toBeCloseTo(173.6);
    expect(lobby(105).width).toBe(174);
    expect(lobby(114).width).toBe(484);
    expect(lobby(170).percent).toBe(61);
    expect(lobby(178).width).toBe(59);
    expect(lobby(181).width).toBe(0);
    expect(lobby(180).percent).toBe(100);
    expect(lobby(183).percent).toBe(100);
    expect(lobby(172).hole).toBe(0);
    expect(lobby(230).hole).toBeGreaterThan(367);
  });
  it('T-TPL-C219-5 点击帧两条边框分开，指针压下再弹起',()=>{
    expect(lobby(110)).toMatchObject({width:304,echoWidth:396,echo:1});
    expect(lobby(109).echo).toBe(0);
    expect(lobby(111).echo).toBe(0);
    expect(pointerPose(80)).toMatchObject({x:593,y:265});
    expect(pointerPose(105).size).toBeLessThan(pointerPose(99).size);
    expect(pointerPose(110).size).toBeGreaterThan(pointerPose(99).size);
    expect(pointerPose(127).alpha).toBe(0);
  });
  it('T-TPL-C219-6 读数停在 24 两帧，首字先落稳，百分号随计数上移',()=>{
    expect([158,159,160,161,162,163,164,165,166,167].map(f=>lobby(f).percent)).toEqual([23,24,24,25,25,25,27,30,35,40]);
    for(let i=137;i<180;i++) expect(lobby(i+1).percent).toBeGreaterThanOrEqual(lobby(i).percent);
    expect(joiningGlyph(159,0,13).y-joiningGlyph(159,12,13).y).toBeGreaterThan(17);
    expect(joiningGlyph(175,0,13).y).toBe(joiningGlyph(175,12,13).y);
    expect(readoutPose(159).percentY).toBeGreaterThan(4);
    expect(readoutPose(170).percentY).toBe(0);
  });
  it('T-TPL-C219-7 中区独立放大，圆孔在卡片合拢时穿过读数',()=>{
    expect(lobby(80).tile).toBeCloseTo(51.25);
    expect(lobby(170).tile).toBeCloseTo(52.81);
    expect(lobby(182).hole).toBe(84);
    expect(lobby(197)).toMatchObject({hole:262,tile:66.6,width:0});
    for(let i=173;i<230;i++) expect(lobby(i+1).hole).toBeGreaterThan(lobby(i).hole);
  });
});
