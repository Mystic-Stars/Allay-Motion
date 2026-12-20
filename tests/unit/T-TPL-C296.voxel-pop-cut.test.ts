import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { chipCount, chips } from '../../packages/templates/voxel-pop-cut/src/chips';
import { layers, puffAt, puffStyle, puffs } from '../../packages/templates/voxel-pop-cut/src/puffs';
import { blockPose, chipScale, crest, CUT, RELEASE, SEG, SMOKE, singleAt, smoke, speckStart } from '../../packages/templates/voxel-pop-cut/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/voxel-pop-cut/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C296 方爆跳切', () => {
  it('T-TPL-C296-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('transition');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'particles': 4, 'radius': 60});
  });
  it('T-TPL-C296-4 不同帧率下，三段独立伸缩，剪辑点前后一帧仍处于满幕段', () => {
    for (const fps of [24, 30, 60]) {
      const win = transitionWindows(fps, 0.2, 0.11, 2.4, (CUT - SEG.inEnd) / (SEG.outStart - SEG.inEnd));
      expect(timeAtRef(CUT, win, SEG)).toBeCloseTo(win.cutTime);
      expect(refFrameAt(win.cutTime - 1 / fps, win, SEG)).toBeGreaterThanOrEqual(SEG.inEnd - 1e-6);
      expect(refFrameAt(win.cutTime + 1 / fps, win, SEG)).toBeLessThanOrEqual(SEG.outStart + 1e-6);
    }
  });
  it('T-TPL-C296-1/2 四颗粒子预设仍保留连续满幕，尾粒分散在两侧',()=>{
    expect(defaultParams(defs, { locale: 'en' }).back).toBe('#0B0B0B');
    for(let f=19;f<=23;f+=.125)expect(smoke(f).alpha).toBe(1);
    const xs = SMOKE.singles.map((_,i) => singleAt(i, 73)).filter(g => g.size > 0).map(g => g.x);
    expect(Math.min(...xs)).toBe(25);
    expect(Math.max(...xs)).toBe(419);
  });
  it('T-TPL-C296-1 起始方块压缩时至少保留七成宽度，回弹后淡出', () => {
    const params = defaultParams(defs, { locale: 'en' });
    expect(params.showBlock).toBe(false);
    expect(sanitizeParams(defs, { ...params, showBlock: true }).showBlock).toBe(true);
    expect(blockPose(0).opacity).toBe(0);
    for (let f = 0; f <= 10; f += .125) expect(blockPose(f).scale).toBeGreaterThanOrEqual(.7);
    expect(blockPose(RELEASE)).toEqual({ scale: .72, opacity: 1 });
    expect(blockPose(1).scale).toBeGreaterThan(blockPose(RELEASE).scale);
    expect(blockPose(6).scale).toBeGreaterThan(1);
    expect(blockPose(8).opacity).toBeGreaterThan(0);
    for (const f of [CUT, 11, 10]) expect(blockPose(f).opacity).toBe(0);
  });
  it('主弧按寿命依次消失，第 43 帧仅余左上月牙', () => {
    const live = (f: number) => puffs.filter(({ path }) => f >= path[0]![0] && f < path.at(-1)![0]);
    expect(live(31)).toHaveLength(8);
    expect(live(37)).toHaveLength(6);
    expect(live(40)).toHaveLength(3);
    expect(live(43)).toEqual([puffs[7]]);
    expect(live(44)).toHaveLength(0);
    for (let n = 4; n <= 36; n++) {
      const selected = layers(n);
      expect(selected).toContain(puffs[4]);
      expect(selected).toContain(puffs[5]);
      expect(selected.length).toBe(Math.min(n - 2, 10));
      expect(chipCount(n)).toBe(Math.min(n * 3, 48));
    }
  });
  it('第 19 帧白烟的内孔偏左上，第 28 帧后右下灰弧继续扩张', () => {
    expect(puffAt(puffs[5]!, 19)).toMatchObject({ x:176, y:226, r:130, cx:152, cy:181, hole:43 });
    const lower = puffs[3]!, middle = puffs[4]!;
    for (let f = 25; f <= 31; f += .25) {
      expect(puffAt(lower, f).r).toBeGreaterThan(puffAt(lower, f - .25).r);
      expect(Math.abs(puffAt(middle, f).r - puffAt(middle, f - 1).r)).toBeLessThan(6);
    }
    expect(puffAt(middle, 28).r).toBe(120);
    expect(puffAt(lower, 28).r).toBeGreaterThan(240);
  });
  it('各层逐段插值，倒序和跨段跳帧不改变圆心和半径', () => {
    for (const puff of puffs) {
      const frames = puff.path.map(([f]) => f);
      for (const f of [...frames].reverse()) {
        const [x,y,r,cx,cy,hole] = puff.path[frames.indexOf(f)]!.slice(1);
        expect(puffAt(puff, f)).toEqual({ x,y,r,cx,cy,hole });
      }
      for (let i=1; i<frames.length; i++) expect(frames[i]).toBeGreaterThan(frames[i-1]!);
    }
  });
  it('第 73 帧左侧三处方粒的中心偏差小于一像素', () => {
    const live = chips.filter(chip => chip[6] >= 73);
    expect(live).toHaveLength(3);
    for (const [i, [,,x,y,vx,vy]] of live.entries()) {
      const [u,v] = [[160,216],[194,194],[216,208]][i]!;
      expect(Math.abs(x+18*vx-u!)).toBeLessThan(1);
      expect(Math.abs(y+18*vy-v!)).toBeLessThan(1);
    }
  });
  it('初段按实测质心偏移，主弧阶段归位，方粒按簇消失', () => {
    expect(smoke(1)).toMatchObject({x:12,y:-23,size:159});
    expect(smoke(26)).toMatchObject({x:0,y:0});
    expect(chips.filter(g=>g[6]>86)).toHaveLength(0);
    expect(singleAt(4,91).size).toBe(4);
    expect(singleAt(4,94)).toMatchObject({ x:263, y:182, size:1.5 });
    expect(singleAt(4,93).size).toBe(4);
    expect(singleAt(3,86)).toMatchObject({ x:12, y:82, size:4 });
    expect(singleAt(2,80)).toMatchObject({ x:329, y:222.5 });
    for (const i of SMOKE.singles.keys()) expect(singleAt(i,95).size).toBe(0);
  });
  it('起爆第一帧保留暗孔，第三帧合上，补底和烟心不叠加',()=>{
    expect(smoke(1).hole).toBe(33);
    expect(smoke(3).hole).toBe(0);
    for(let f=0;f<99;f+=.25)expect(smoke(f).weight*smoke(f).alpha).toBe(0);
    expect(singleAt(4,73).size).toBeLessThan(singleAt(4,55).size);
  });
  it('T-TPL-C296-5 右上两排行进亮格保留清晰的外缘，末段左上弧转灰', () => {
    expect(defaultParams(defs, { locale: 'zh-CN' }).motionBlur).toBe(false);
    for (const [f, right, y] of [[1,394,176],[7,483,125],[10,528.5,96],[14,589,54],[15,604,42.5]] as const) {
      expect(crest(f)).toMatchObject({ right, y });
    }
    expect(puffStyle(puffs[7]!, 40).shade).toBeCloseTo(.624);
    expect(puffStyle(puffs[7]!, 40).cell).toBeGreaterThan(10);
    expect(puffAt(puffs[4]!, 40)).toEqual(puffAt(puffs[4]!, 41));
    expect(puffAt(puffs[5]!, 37)).toEqual(puffAt(puffs[5]!, 38));
    expect(puffs[5]!.path.at(-1)![0]).toBe(40);
  });
  it('T-TPL-C296-6 画框两角的飞粒按时离场，三处小方粒不提前缩没', () => {
    expect(singleAt(7,40).y + singleAt(7,40).size / 2).toBeCloseTo(346.5);
    expect(singleAt(7,42).size).toBe(0);
    expect(singleAt(8,43).x + singleAt(8,43).size / 2).toBe(636);
    expect(singleAt(8,46).size).toBe(0);
    for (const [i, path] of SMOKE.singles.entries()) expect(speckStart(i)).toBeLessThan(path[0]![0]);
    for (let f = 62; f <= 73; f++) expect(singleAt(0,f).size).toBeGreaterThanOrEqual(4);
    for (let f = 76; f <= 80; f++) expect(singleAt(2,f).size).toBeGreaterThanOrEqual(4);
    expect(singleAt(3,93)).toMatchObject({ y:69, size:3 });
  });
  it('烟团增长、满幕余量和尾粒寿命', () => {
    expect(smoke(14).size).toBeGreaterThan(smoke(7).size);
    expect(smoke(19).alpha).toBe(1);
    expect(smoke(23).alpha).toBe(1);
    expect(smoke(14).alpha).toBe(0);
    expect(smoke(27).alpha).toBe(0);
    expect(smoke(38).alpha).toBe(0);
    expect(singleAt(4,98).size).toBe(0);
    expect(singleAt(4,99).size).toBe(0);
  });
});

it('T-TPL-C296-7 原片第 1 帧起爆，第 21 帧切镜，尾粒缩小后保留空帧', () => {
  const p = defaultParams(defs, { locale: 'en' });
  const win = transitionWindows(60, Number(p.inDuration), Number(p.hold), Number(p.outDuration));
  expect(Math.round(win.duration * 60) + 1).toBe(105);
  expect(win.cutTime * 60).toBeCloseTo(21);
  for (const f of [1, 3, 19, 21, 23, 27, 43, 47, 73, 94, 104]) {
    expect(refFrameAt(f / 60, win, SEG)).toBeCloseTo(f);
    expect(timeAtRef(f, win, SEG) * 60).toBeCloseTo(f);
  }
  expect(smoke(1)).toMatchObject({ core: 56, coreY: -7, weight: 1 });
  expect(smoke(5).coreY).toBe(5);
  expect(chipScale(55)).toBe(1);
  expect(chipScale(73)).toBeCloseTo(.76);
  expect(singleAt(4, 94).size).toBe(1.5);
  for (let f = 95; f <= 104; f++) for (const i of SMOKE.singles.keys()) expect(singleAt(i, f).size).toBe(0);
});
