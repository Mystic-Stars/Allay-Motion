// D015 物品详情 allay.builtin.dungeons-item-details 的验收测试（docs/template-catalog-dungeons.md 2.3、6.3）。
// 这里测 manifest、纯函数和场景状态，实际像素由 test:engine 的 T-TPL-3、4、5 检查。
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import template from '../../packages/templates/dungeons-item-details/src/index';
import { PAD, panelBlock, parseBars } from '../../packages/templates/dungeons-item-details/src/layout';
import { barSegments, PANEL, parseSlot, parseStat } from '../../packages/templates/_lib/src/dungeons/item-panel';
import { diamondSd, ENCHANT_SLOT, ENCHANT_SYMBOLS, parseEnchant, symbolSd } from '../../packages/templates/_lib/src/dungeons/enchant';
import { slotStyle } from '../../packages/templates/_lib/src/dungeons/item-slot';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import { applyPreset, defaultParams, parseManifest, sanitizeParams, type ParamValues, type SetupContext, type TextOptions } from '../../packages/template-sdk/src/index';

const manifest = (() => {
  const r = parseManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../../packages/templates/dungeons-item-details/manifest.json'), 'utf8')));
  if (!r.ok) throw new Error(`manifest invalid: ${JSON.stringify(r)}`);
  return r.manifest;
})();
const defs = manifest.params ?? [];
const STAGES = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];

async function replay(params: ParamValues, fps = 60) {
  const stage = { ...STAGES[0]!, fps };
  const scene = new THREE.Scene();
  const reads: string[] = [];
  const art = new THREE.Group();
  const labels = new Map<string, { object: InstanceType<typeof THREE.Group>; height: number }>();
  const ctx = {
    THREE, scene, stage, params,
    resources: {
      async item(id: string, options: unknown) {
        reads.push(id);
        expect(options).toEqual({ optional: true });
        return { single: () => art };
      },
    },
    text: {
      create({ text, size, maxWidth, font }: TextOptions) {
        const object = new THREE.Group();
        const rows = String(text).split('\n');
        const widths = rows.map(row => row.length * size * 7);
        const width = Math.min(maxWidth ?? Infinity, Math.max(...widths));
        const lines = widths.reduce((n, w) => n + Math.max(1, Math.ceil(w / (maxWidth ?? Infinity))), 0);
        // 强制 Unicode 模拟 8 个字体像素的字身和 1 个像素的行间距。
        const uniform = typeof font === 'object' && font.family === 'embedded:uniform';
        const height = (9 * lines - (uniform ? 1 : 0)) * size;
        labels.set(String(text), { object, height });
        return { object, width, height, setOpacity(a: number) { object.userData.alpha = a; } };
      },
    },
    audio: { cue() {} },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  const win = overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));
  const k = panelBlock(stage, String(params.position), Number(params.scale)).k;
  // 按贴图中心定位三个槽，空框、花瓣和已学图标都要随各自的槽淡入。
  const slots = PANEL.enchant.cx.map((): InstanceType<typeof THREE.MeshBasicMaterial>[] => []);
  scene.traverse((node) => {
    if (!(node instanceof THREE.Mesh) || !(node.material instanceof THREE.MeshBasicMaterial) || !node.material.map) return;
    const p = node.geometry.getAttribute('position');
    const x = (p.getX(0) + p.getX(2)) / (2 * k);
    const y = -(p.getY(0) + p.getY(2)) / (2 * k);
    if (Math.abs(y - PANEL.enchant.cy) < ENCHANT_SLOT.half) {
      const index = PANEL.enchant.cx.findIndex((cx) => Math.abs(x - cx) < ENCHANT_SLOT.half);
      slots[index]?.push(node.material);
    }
  });
  function take(t: number) {
    instance.update(t);
    return slots.map((slot) => Math.min(...slot.map((m) => m.opacity)));
  }
  function bounds(text: string) {
    const { object, height } = labels.get(text)!;
    expect(object.parent).not.toBeNull();
    expect(object.scale.x).toBeCloseTo(object.scale.y);
    const center = -object.position.y / k;
    const half = height * object.scale.y / (2 * k);
    return { top: center - half, bottom: center + half, scale: object.scale.y, alpha: object.userData.alpha as number };
  }
  return { instance, win, take, art, reads, bounds };
}

describe('T-TPL-D015 物品详情', () => {
  it('T-TPL-D015-1 manifest 合法：叠加、第一个标签是 dungeons、默认参数清洗后不变、名字不带游戏名、预设能套上', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-item-details');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    for (const locale of ['zh-CN', 'en'] as const) {
      const d = defaultParams(defs, { locale });
      expect(sanitizeParams(defs, d)).toEqual(d);
    }
    expect(JSON.stringify(manifest.name)).not.toMatch(/地下城|Dungeons/);
    const presets = manifest.presets ?? [];
    expect(presets.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const p of presets) {
      const applied = applyPreset(defs, p, { locale: 'zh-CN' });
      expect(sanitizeParams(defs, applied)).toEqual(applied);
      if (p.key === 'force-unicode') {
        expect(applied.titleFont).toMatchObject({ family: 'embedded:uniform', bold: true });
        expect(applied.bodyFont).toMatchObject({ family: 'embedded:uniform' });
      }
    }
  });

  it('T-TPL-D015-6 时间轴三段同时拉到上限时仍在 30 秒以内', () => {
    const limits = manifest.timeline?.segments.map(({ param }) => {
      const def = defs.find((d) => d.key === param);
      if (def?.type !== 'duration') throw new Error(param);
      return def.max;
    });
    expect(limits).toEqual([3, 24, 3]);
    expect(limits?.reduce((total, seconds) => total + seconds, 0)).toBeLessThanOrEqual(30);
  });

  it('T-TPL-D015-2 解析：属性行、属性条、附魔槽（空、候选、已附魔）', () => {
    expect(parseStat('bolt,快速攻击')).toEqual({ symbol: 'bolt', text: '快速攻击' });
    expect(parseStat('近战伤害 10-23')).toEqual({ symbol: 'sword', text: '近战伤害 10-23' });
    expect(parseBars('力量,0.2,0.3\n速度,2,-5\n\n范围\n多余,1')).toEqual([
      { label: '力量', value: 0.2, delta: 0.3 },
      { label: '速度', value: 1, delta: -1 },
      { label: '范围', value: 0, delta: 0 },
    ]);
    expect(parseSlot('')).toEqual({ kind: 'empty' });
    expect(parseSlot('frost,2,冰冻')).toEqual({ kind: 'chosen', entry: { symbol: 'frost', level: 2, name: '冰冻' } });
    const o = parseSlot('spiral|flame|bolt|star');
    expect(o.kind).toBe('options');
    if (o.kind === 'options') expect(o.options.map((e) => e?.symbol)).toEqual(['spiral', 'flame', 'bolt']);
    expect(parseSlot(' - | | - |star')).toEqual({ kind: 'empty' });
    expect(parseSlot(' |frost,2,冰冻|-')).toEqual(parseSlot('frost,2,冰冻'));
    expect(parseSlot('flame||star')).toMatchObject({ kind: 'options', options: [{ symbol: 'flame' }, null, { symbol: 'star' }] });
    expect(parseEnchant('nope,9', 1)).toEqual({ symbol: ENCHANT_SYMBOLS[1], level: 3, name: '' });
  });

  it('T-TPL-D015-3 属性条：白段是本身的值，差为正接一段绿、为负接一段红，不超出条；u = 0 时全空', () => {
    const w = PANEL.bars.w;
    expect(barSegments({ label: '', value: 0.5, delta: 0.8 }, w, 1)).toEqual({ value: 84, deltaStart: 84, delta: 84, up: true });
    expect(barSegments({ label: '', value: 0.2, delta: -0.3 }, w, 1).up).toBe(false);
    const z = barSegments({ label: '', value: 0.5, delta: 0.3 }, w, 0);
    expect(z.value + z.delta).toBe(0);
  });

  it('T-TPL-D015-4 版式：面板在三种画幅、两种位置下不出画；16:9 大小 1 时面板左沿在截图量的 1300 列附近', () => {
    for (const stage of STAGES)
      for (const pos of ['game', 'center'])
        for (const scale of [1, 1.2, 2]) {
          const b = panelBlock(stage, pos, scale);
          expect(b.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
          expect(b.x(b.width)).toBeLessThanOrEqual(stage.width / 2 + 1e-6);
          expect(b.y(0)).toBeLessThanOrEqual(stage.height / 2 + 1e-6);
          expect(b.y(b.height)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
        }
    const b = panelBlock(STAGES[0]!, 'game', 1);
    expect(Math.abs(b.x(PAD) + 960 - 1300)).toBeLessThan(10);
  });

  it('T-TPL-D015-5 形状：菱形、各附魔符号中心在里面、角上在外面；格子配色按稀有度，镀金是金底', () => {
    expect(diamondSd(50, 50, 50, 50, 40)).toBeLessThan(0);
    expect(diamondSd(5, 5, 50, 50, 40)).toBeGreaterThan(0);
    for (const s of ENCHANT_SYMBOLS) expect(symbolSd(s, 0.98, 0.98)).toBeGreaterThan(0);
    expect(slotStyle('rare', false).frame).not.toBe(slotStyle('unique', false).frame);
    expect(slotStyle('common', true).fillTop).toBe('#fcc935');
  });

  it('T-TPL-D015-7 三段最短时三个槽在淡出前完整显示，五条属性和说明也能放下', async () => {
    const minimum = Object.fromEntries(manifest.timeline!.segments.map(({ param }) => {
      const def = defs.find((d) => d.key === param);
      if (def?.type !== 'duration') throw new Error(param);
      return [param, def.min];
    }));
    expect(minimum).toEqual({ inDuration: 0.05, hold: 0.5, outDuration: 0.05 });
    for (const fps of [24, 60]) {
      for (const stats of [String(defaults.stats), '一\n二\n三\n四\n五']) {
        const r = await replay({ ...defaults, ...minimum, stats }, fps);
        const t = r.win.out.start - 2 / fps;
        expect(r.instance.duration).toBeCloseTo(0.6);
        const partial = r.take(0.35);
        expect(partial[0]).toBeGreaterThan(partial[1]!);
        expect(partial[1]).toBeGreaterThan(partial[2]!);
        expect(r.take(t)).toEqual([1, 1, 1]);
        expect(r.take(r.instance.duration)).toEqual([0, 0, 0]);
        expect(r.take(0)).toEqual([0, 0, 0]);
        expect(r.take(t)).toEqual([1, 1, 1]);
        r.instance.dispose?.();
      }
    }
  });

  it('T-TPL-D015-9 五条属性下保留整段说明，换行后仍与属性条标题分开', async () => {
    const preset = manifest.presets!.find(p => p.key === 'force-unicode')!;
    const params = applyPreset(defs, preset, { locale: 'en' });
    const description = 'AAAA\nBBBB\nCCCC\nMMMMMMMMMM\nMMMMMMMMMM';
    for (const text of [description, 'W'.repeat(160), 'Short']) {
      const r = await replay({ ...params, name: 'A', stats: '一\n二\n三\n四\n五', description: text, bars: 'POWER,1,0' });
      try {
        r.take(2);
        const desc = r.bounds(text);
        expect(desc.top).toBeCloseTo(416.88);
        expect(desc.top).toBeGreaterThan(r.bounds('五').bottom);
        expect(desc.bottom).toBeLessThan(r.bounds('POWER').top);
        expect(r.bounds('POWER').top).toBeCloseTo(PANEL.bars.labelY);
        expect(desc.scale).toBeGreaterThan(0);
        expect(desc.alpha).toBe(1);
        if (text === 'Short') expect(desc.scale).toBe(1);
        else expect(desc.bottom).toBeCloseTo(PANEL.bars.labelY - 6);
        r.take(0);
        expect(r.bounds(text).alpha).toBe(0);
        r.take(2);
        expect(r.bounds(text)).toEqual(desc);
      } finally { r.instance.dispose?.(); }
    }
  });

  it('T-TPL-D015-10 长名字和长属性各自收进分区，关闭属性条后说明可用到附魔标题上方', async () => {
    const name = '甲'.repeat(60), stat = '乙'.repeat(80), description = '说明\n'.repeat(7).trim();
    for (const bars of ['POWER,1,0', '']) {
      const r = await replay({ ...defaults, name, stats: [stat, '二', '三', '四', '五'].join('\n'), description, bars });
      try {
        r.take(2);
        const title = r.bounds(name), first = r.bounds(stat), desc = r.bounds(description);
        expect(title.top).toBeCloseTo(PANEL.name.y);
        expect(title.bottom).toBeLessThan(first.top);
        expect(first.bottom).toBeLessThan(r.bounds('二').top);
        expect(desc.top).toBeGreaterThan(r.bounds('五').bottom);
        const next = r.bounds(bars ? 'POWER' : String(defaults.enchantLabel));
        expect(desc.bottom).toBeCloseTo(next.top - 6);
        expect(desc.bottom).toBeGreaterThan(desc.top);
      } finally { r.instance.dispose?.(); }
    }
  });

  it('T-TPL-D015-8 默认时序仍按原间隔逐槽淡入，大图随面板显隐，关闭时不加载', async () => {
    const r = await replay(defaults);
    expect(r.reads).toEqual([defaults.item]);
    expect(r.art.parent).not.toBeNull();
    r.take(0);
    expect(r.art.visible).toBe(false);
    const opacity = r.take(r.win.in.start + 0.71);
    [0.9, 0.5, 0.1].forEach((a, i) => expect(opacity[i]).toBeCloseTo(a));
    expect(r.art.visible).toBe(true);
    r.take(r.instance.duration);
    expect(r.art.visible).toBe(false);
    r.instance.dispose?.();

    expect(defs.find((d) => d.key === 'item')?.visibleWhen).toEqual({ key: 'art', equals: true });
    const hidden = sanitizeParams(defs, { ...defaults, item: 'minecraft:bow', art: false, slots: 'flame|-|star\nfrost,2,冰冻\n-' });
    expect(hidden.item).toBe('minecraft:bow');
    const off = await replay(hidden);
    expect(off.take(off.win.out.start)).toEqual([1, 1, 1]);
    expect(off.art.parent).toBeNull();
    expect(off.reads).toEqual([]);
    off.instance.dispose?.();
  });
});
