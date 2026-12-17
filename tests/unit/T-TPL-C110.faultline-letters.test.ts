import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import { extrudedTitle } from '../../packages/templates/_lib/src/extruded-title';
import { describe, expect, it } from 'vitest';
import { defaultParams, parseManifest, sanitizeParams } from '../../packages/template-sdk/src/index';
import { refDurations, refFrameAt, timeAtRef } from '../../packages/templates/_lib/src/ref-track';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { SEG, pose, exitScale } from '../../packages/templates/faultline-letters/src/layout';

const parsed = parseManifest(JSON.parse(readFileSync(new URL('../../packages/templates/faultline-letters/manifest.json', import.meta.url), 'utf8')));
if (!parsed.ok) throw new Error(JSON.stringify(parsed));
const manifest = parsed.manifest;
const defs = manifest.params!;

describe('T-TPL-C110 裂隙铸字', () => {
  it('T-TPL-C110-3 双语默认参数、时间段与第二套预设均合法', () => {
    expect(manifest.category).toBe('title');
    for (const locale of ['zh-CN', 'en'] as const) {
      const p = defaultParams(defs, { locale });
      expect(p).toMatchObject(refDurations(SEG));
      for (const preset of manifest.presets!) {
        const values = { ...p, ...preset.params };
        expect(sanitizeParams(defs, values)).toEqual(values);
      }
    }
    expect(manifest.presets![1]!.params).toEqual({'splitGap': 0, 'depth': 18});
  });
  it('T-TPL-C110-4 默认时间轴的事件和前后帧可按原片帧号逆向定位', () => {
    const d = refDurations(SEG);
    const win = overlayWindows(60, d.inDuration, d.hold, d.outDuration);
    for (const event of [16, 40, 58, 327, 342].reverse()) {
      for (const frame of [event + 1, event - 1, event]) {
        const index = frame + 1 - SEG.inStart;
        expect(timeAtRef(frame, win, SEG) * 60).toBeCloseTo(index);
        expect(refFrameAt(index / 60, win, SEG)).toBeCloseTo(frame);
      }
    }
  });
  it('改变时长后仍按原片节拍换算', () => {
    const win = overlayWindows(30, 0.35, 2, 0.25);
    for (const frame of [SEG.inStart, SEG.inEnd, (SEG.inEnd + SEG.outStart) / 2, SEG.outStart, SEG.outEnd]) {
      expect(refFrameAt(timeAtRef(frame, win, SEG), win, SEG)).toBeCloseTo(frame);
    }
  });
  it('T-TPL-C110-1/2 零裂缝逐格还原字面，单像素细笔画和独立点都保留', async () => {
    const path = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve('three');
    const moduleUrl = new URL('./three.module.js', pathToFileURL(path));
    const THREE = await import(moduleUrl.href) as SetupContext['THREE'];
    const mask = ['010', '000', '010', '010', '111'];
    const ctx = {
      THREE,
      text: { rasterize: () => ({ width: 3, height: 5, data: Uint8Array.from(mask.join(''), Number) }) },
      random: () => ({ range: () => .25 }),
    } as unknown as SetupContext;
    const title = extrudedTitle(ctx, {
      text: 'i', font: { family: 'test' }, width: 3, height: 5, depth: 18, gap: 0, rim: .8,
      top: '#FFFFFF', bottom: '#FFFFFF', side: '#666666', outline: '#111111',
    });
    try {
      const mesh = title.letters[0]!.object.children[0];
      if (!(mesh instanceof THREE.Mesh)) throw new Error('细字未生成几何体');
      const pos = mesh.geometry.getAttribute('position');
      const cells: string[] = [];
      // 字面的四个角都在 z=0，剔除背面、侧壁和描边。
      for (let i = 0; i < pos.count; i += 4) {
        if ([0, 1, 2, 3].every(k => pos.getZ(i + k) === 0)) {
          cells.push(`${pos.getX(i) + 1.5},${2.5 - pos.getY(i)}`);
        }
      }
      expect(cells.sort()).toEqual(['0,4', '1,0', '1,2', '1,3', '1,4', '2,4']);
    } finally {
      title.dispose();
    }
  });
  it('逐帧轨迹、阅读段和收尾余量', () => {
    expect(pose(1,5,6).scale).toBe(0);
    expect(pose(1,0,6).rise).toBe(-82);
    expect(pose(9,0,6).rise).toBe(-9);
    expect(pose(27,5,6).scale).toBe(1);
    expect(pose(40,0,6).jolt).toBe(1);
    expect(exitScale(342)).toBeCloseTo(.31);
    expect(exitScale(SEG.outEnd)).toBe(0);
  });
});
