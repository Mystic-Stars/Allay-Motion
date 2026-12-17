// D001 任务选择地图 allay.builtin.dungeons-mission-select 的验收测试（docs/template-catalog-dungeons.md 2.1、6.3）。
// 画面本身（首末帧透明、同一时刻两次渲染一致、三种画幅）由 test:engine 的 T-TPL-3、4、5 检查；这里测 manifest 和纯函数。
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cameraAt,
  layerAlpha,
  mapPoint,
  mapSize,
  PAN,
  paintParchment,
  panelAt,
  panelBlock,
  panelOnLeft,
  parseNodes,
  PANEL_H,
  PANEL_W,
  targetIndex,
} from '../../packages/templates/dungeons-mission-select/src/layout';
import { transitionWindows } from '../../packages/templates/_lib/src/timing';
import { applyPreset, defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-mission-select/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];

const STAGES = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const win = transitionWindows(60, 0.8, 3.4, 0.8, 0.7);
const P = { inStart: win.in.start, inEnd: win.in.end, outStart: win.out.start, outEnd: win.out.end };

describe('T-TPL-D001 任务选择地图', () => {
  it('T-TPL-D001-1 manifest 合法：转场、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名、预设能套上', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-mission-select');
    expect(manifest.category).toBe('transition');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    const presets = manifest.presets ?? [];
    expect(presets.length).toBeGreaterThanOrEqual(2);
    expect(presets.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
    }
  });

  it('T-TPL-D001-2 节点解析：中英文状态词、中文逗号、坏行跳过、最多 8 个；默认参数两种语言都是 5 个节点', () => {
    const n = parseNodes('10,20,甲,已通关\n30，40，乙，锁定\nabc,1,坏\n50,60,丙\n70,80,Dee,LOCKED');
    expect(n.map((x) => x.status)).toEqual(['cleared', 'locked', 'new', 'locked']);
    expect(n[0]).toMatchObject({ x: 0.1, y: 0.2, name: '甲' });
    expect(parseNodes(Array.from({ length: 12 }, (_, i) => `${i},${i},n${i}`).join('\n')).length).toBe(8);
    for (const locale of ['zh-CN', 'en'] as const) expect(parseNodes(String(defaultParams(defs, { locale }).nodes)).length).toBe(5);
    expect(targetIndex(3, 5)).toBe(2);
    expect(targetIndex(9, 5)).toBe(4);
    expect(targetIndex(0, 5)).toBe(0);
    expect(targetIndex(1, 0)).toBe(-1);
  });

  it('T-TPL-D001-3 镜头：进入段结束后到退出段结束，地图四边始终盖满舞台（三种画幅、节点在四角也一样）', () => {
    for (const stage of STAGES) {
      const m = mapSize(stage);
      for (const [x, y] of [[0, 0], [1, 1], [0.5, 0.5], [0.05, 0.95]]) {
        const target = mapPoint(stage, x!, y!);
        for (let t = P.inEnd; t <= P.outEnd; t += 0.05) {
          const c = cameraAt(t, P, stage, target, 2.5);
          expect(c.x - (m.w * c.zoom) / 2).toBeLessThanOrEqual(-stage.width / 2 + 1e-6);
          expect(c.x + (m.w * c.zoom) / 2).toBeGreaterThanOrEqual(stage.width / 2 - 1e-6);
          expect(c.y - (m.h * c.zoom) / 2).toBeLessThanOrEqual(-stage.height / 2 + 1e-6);
          expect(c.y + (m.h * c.zoom) / 2).toBeGreaterThanOrEqual(stage.height / 2 - 1e-6);
        }
      }
    }
  });

  it('T-TPL-D001-4 镜头：平移结束时目标节点在画面左侧偏中、放大到 zoom 倍', () => {
    const stage = STAGES[0]!;
    const target = mapPoint(stage, 0.5, 0.6);
    const c = cameraAt(P.inEnd + PAN + 0.01, P, stage, target, 1.7);
    expect(c.zoom).toBeCloseTo(1.7, 5);
    const sx = c.x + target.x * c.zoom;
    expect(sx).toBeLessThan(0);
    expect(sx).toBeGreaterThan(-stage.width / 2);
    expect(Math.abs(c.y + target.y * c.zoom)).toBeLessThan(1);
  });

  it('T-TPL-D001-7 面板放哪边：目标在地图左半时放右边，在地图右边缘时放左边、不盖住节点', () => {
    const stage = STAGES[0]!;
    const at = P.inEnd + PAN + 0.01;
    const l = mapPoint(stage, 0.5, 0.6);
    expect(panelOnLeft(stage, cameraAt(at, P, stage, l, 1.7), l)).toBe(false);
    const r = mapPoint(stage, 0.84, 0.58);
    expect(panelOnLeft(stage, cameraAt(at, P, stage, r, 1.7), r)).toBe(true);
  });

  it('T-TPL-D001-5 透明度：首末帧全透明；剪辑点时地图全不透明、白幕为 0；白幕最浓时地图已撤掉', () => {
    const a0 = layerAlpha(0, P);
    expect(a0.map).toBe(0);
    expect(a0.white).toBe(0);
    const end = layerAlpha(win.duration, P);
    expect(end.map).toBe(0);
    expect(end.white).toBe(0);
    const cut = layerAlpha(win.cutTime, P);
    expect(cut.map).toBe(1);
    expect(cut.white).toBe(0);
    const mid = (P.outStart + P.outEnd) / 2;
    expect(layerAlpha(mid, P).white).toBeCloseTo(1, 5);
    expect(layerAlpha(mid, P).map).toBe(0);
    // 剪辑点前面板已经滑到位
    expect(panelAt(win.cutTime, P).slide).toBeCloseTo(1, 5);
    expect(panelAt(win.cutTime, P).alpha).toBe(1);
    expect(panelAt(win.duration, P).alpha).toBe(0);
  });

  it('T-TPL-D001-6 面板（左右两边）在三种画幅下不出画；默认地图逐字节确定', () => {
    for (const stage of STAGES)
      for (const b of [panelBlock(stage, 1.25), panelBlock(stage, 1.25, true)]) {
      expect(b.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
      expect(b.x(PANEL_W)).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
      expect(b.y(0)).toBeLessThanOrEqual(stage.height / 2 + 1e-6);
      expect(b.y(PANEL_H)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
      }
    const nodes = parseNodes('20,30,a\n60,70,b');
    const a = paintParchment(96, 54, 3, nodes);
    const b = paintParchment(96, 54, 3, nodes);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(Buffer.from(paintParchment(96, 54, 4, nodes)).equals(Buffer.from(a))).toBe(false);
  });
});
