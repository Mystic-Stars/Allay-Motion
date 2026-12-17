import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { SetupContext } from '../../packages/template-sdk/src/index';
import template from '../../packages/templates/quest-standard/src/index';
import { heading } from '../../packages/templates/quest-standard/src/lettering';
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { applyPreset, sanitizeParams, TemplateManifestSchema } from '../../packages/template-sdk/src/index';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { timeAtRef, refFrameAt } from '../../packages/templates/_lib/src/ref-track';
import { CUES, SEG, pose } from '../../packages/templates/quest-standard/src/layout';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(new URL('../../packages/templates/quest-standard/manifest.json', import.meta.url), 'utf8')));
it('T-TPL-C180-1 人数后于旗帜显现，旗面停留上下浮动 13.26 像素', () => {
  expect(pose(15).count).toBeLessThan(pose(15).opacity);
  expect(pose(122).dy - pose(45).dy).toBeCloseTo(13.26);
  expect(pose(122, 0).dy).toBe(0);
});
it('T-TPL-C180-2 收尾继续上移并消隐', () => {
  expect(pose(222).dy).toBeLessThan(pose(216).dy);
  expect(pose(230).opacity).toBe(0);
});
it('T-TPL-C180-6 人数淡入较晚，浮动仅作用于停留段，退场末帧持续加速', () => {
  expect(pose(5).opacity).toBe(0);
  expect(pose(6).opacity).toBeGreaterThan(0);
  expect(pose(9).count).toBe(0);
  expect(pose(10).count).toBeGreaterThan(0);
  expect(pose(228).count).toBeGreaterThan(0);
  expect(pose(229).count).toBe(0);
  for (const [f, dy] of [[10, 45.29], [15, 26.62], [24, 9.88], [45, 0], [80, 6.63], [118, 13.26], [124, 13.26], [160, 8.11], [199, 0], [220, -13.24], [228, -41.51]] as const) {
    expect(pose(f).dy).toBeCloseTo(dy);
    expect(pose(f, 0).dy).toBeCloseTo(f < 45 || f > 199 ? dy : 0);
  }
  for (let f = 221; f <= 228; f++) expect(pose(f).dy - pose(f - 1).dy).toBeLessThan(pose(f - 1).dy - pose(f - 2).dy);
});

it('T-TPL-C180-7 数字的收笔、名称的字腔和 A 的横杠与第 45 帧吻合', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  for (const kind of ['two', 'name'] as const) {
    const text = heading({ THREE } as SetupContext, kind, '#FAFAFA');
    const attr = text.object.geometry.getAttribute('position')!;
    const covers = (x: number, y: number) => {
      for (let i = 0; i < attr.count; i += 3) {
        const edge = [0, 1, 2].map(j => {
          const u = i + j, v = i + (j + 1) % 3;
          return (attr.getX(v) - attr.getX(u)) * ((kind === 'two' ? 76 : 119) - y - attr.getY(u))
            - (attr.getY(v) - attr.getY(u)) * (x - 320 - attr.getX(u));
        });
        if (edge.every(e => e >= 0) || edge.every(e => e <= 0)) return true;
      }
      return false;
    };
    if (kind === 'two') {
      expect(covers(324, 71)).toBe(true);
      expect(covers(319.5, 71)).toBe(false);
      expect(covers(319.5, 85.5)).toBe(true);
      expect(covers(319.5, 88)).toBe(false);
    } else {
      expect(covers(277, 118)).toBe(true);
      expect(covers(284, 118)).toBe(false);
      expect(covers(338, 119)).toBe(false);
      expect(covers(338, 122.5)).toBe(true);
      expect(covers(357, 118)).toBe(false);
      expect(covers(364, 118)).toBe(true);
    }
    text.dispose();
  }
});

it('T-TPL-C180-3 双语预设可往返，默认总帧数和参考片一致', () => {
  for (const locale of ['zh-CN', 'en']) {
    const values = manifest.presets!.map(p => applyPreset(manifest.params!, p, {
      locale
    }));
    expect(values[0]).toMatchObject({ portrait: '', name: 'DRYAD', label: 'PLAYERS LEFT' });
    expect(values[0]).not.toHaveProperty('item');
    expect(values[0]).not.toEqual(values[1]);
    for (const p of values) {
      expect(sanitizeParams(manifest.params!, JSON.parse(JSON.stringify(p)), {
        locale
      })).toEqual(p);
      expect(Math.round((Number(p.inDuration) + Number(p.hold) + Number(p.outDuration)) * 60)).toBe(236);
    }
  }
});
it('T-TPL-C180-4 拉长停留后音画仍同步，倒序跳帧得到相同姿态', () => {
  const win = overlayWindows(30, .7, 8, .4);
  const frames = CUES.flatMap(f => [f - 1, f, f + 1]);
  for (const f of frames) expect(refFrameAt(timeAtRef(f, win, SEG), win, SEG)).toBeCloseTo(f);
  expect(frames.map(f => pose(f))).toEqual([...frames].reverse().map(f => pose(f)).reverse());
});

it('T-TPL-C180-5 空旗面和缺图保留透明槽，横图居中裁切，回取漂浮位置一致', async () => {
  const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
  const THREE = (await import(pathToFileURL(resolve('three')).href)) as SetupContext['THREE'];
  const defaults = applyPreset(manifest.params!, manifest.presets![0]!, { locale: 'en' });
  for (const mode of ['', 'missing', 'image']) {
    const scene = new THREE.Scene();
    const texture = new THREE.DataTexture(new Uint8Array(8), 2, 1);
    const ids: string[] = [];
    const instance = await template.setup({
      THREE, scene, stage: { width: 640, height: 360, fps: 60 }, audio: { cue() {} },
      params: mode ? { ...defaults, portrait: mode } : defaults,
      resources: { texture: async (id: string, options: { optional: boolean }) => {
        expect(options.optional).toBe(true);
        ids.push(id);
        return id === 'missing' ? null : texture;
      } },
      text: {
        create: () => ({ object: new THREE.Group(), width: 16, setOpacity() {} }),
        rasterize: () => ({ width: 2, height: 1, data: new Uint8Array([0, 1]) })
      }
    } as unknown as SetupContext);
    expect(ids).toEqual(mode ? Array(1).fill(mode) : []);
    const flags: number[] = [];
    const drift: number[] = [];
    for (const f of [45, 122, 45]) {
      instance.update(f / 60);
      scene.traverse(o => {
        if (!(o instanceof THREE.Mesh) || !(o.material instanceof THREE.ShaderMaterial)) return;
        const u = o.material.uniforms;
        if (!u.photo) return;
        flags.push(u.photo.value);
        drift.push(u.drift!.value);
        expect(u.image!.value).toBe(mode === 'image' ? texture : null);
        if (mode === 'image') {
          expect(u.extent!.value.x).toBeCloseTo(86 / 302);
          expect(u.offset!.value.x).toBeCloseTo((1 - 86 / 302) / 2);
          expect(u.offset!.value.y).toBe(0);
        }
      });
    }
    expect(flags).toEqual(Array(3).fill(mode === 'image' ? 1 : 0));
    expect(drift[1]! - drift[0]!).toBeCloseTo(13.26);
    expect(drift[2]).toBeCloseTo(drift[0]!);
    instance.dispose?.();
    texture.dispose();
  }
});
