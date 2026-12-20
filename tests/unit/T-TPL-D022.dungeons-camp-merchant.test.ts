import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  applyPreset, defaultParams, sanitizeParams, TemplateManifestSchema,
  type ParamValues, type SetupContext, type TextOptions,
} from '../../packages/template-sdk/src/index';
import { randomParamSets } from '../engine/random-params';
import { overlayWindows } from '../../packages/templates/_lib/src/timing';
import template from '../../packages/templates/dungeons-camp-merchant/src/index';
import { sealPixels } from '../../packages/templates/dungeons-camp-merchant/src/art';
import { CARD, eventTime, merchantLayout, parseProduct, TRADE, tradeFrame, tradePlan } from '../../packages/templates/dungeons-camp-merchant/src/trade';
const manifest = TemplateManifestSchema.parse(JSON.parse(readFileSync(
  new URL('../../packages/templates/dungeons-camp-merchant/manifest.json', import.meta.url), 'utf8',
)));
const resolve = createRequire(new URL('../../packages/engine/package.json', import.meta.url)).resolve;
const THREE = await import(new URL('./three.module.js', pathToFileURL(resolve('three'))).href) as SetupContext['THREE'];
const stages = [{ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, { width: 1080, height: 1080 }];
const defs = manifest.params!;
const defaults = defaultParams(defs, { locale: 'zh-CN' });
const windows = (params: ParamValues, fps = 60) => overlayWindows(fps, Number(params.inDuration), Number(params.hold), Number(params.outDuration));

const catalog = JSON.parse(readFileSync(new URL('../../packages/assets/data/items.json', import.meta.url), 'utf8')) as Record<string, unknown>;

// 只替换宿主的合成、资源、音频和文字接口。矩阵、材质和图形使用引擎依赖的 Three.js。
async function replay(params: ParamValues, stage = stages[0]!, missing = false) {
  const scene = new THREE.Scene();
  const surface = new THREE.Scene();
  const object = new THREE.Group();
  const reads: string[] = [];
  const cues: { id: string; t: number; gain: number }[] = [];
  const icons: { view: string; id: string; node: InstanceType<typeof THREE.Group> }[] = [];
  const image = new THREE.DataTexture(new Uint8Array(8), 1, 2);
  let disposed = false;
  image.addEventListener('dispose', () => { disposed = true; });
  let opacity = 0;
  const ctx = {
    THREE, scene, params, stage: { ...stage, fps: 60 },
    compositions: {
      create(size: { width: number; height: number }) {
        return { ...size, scene: surface, object, setOpacity(a: number) { opacity = a; } };
      },
    },
    resources: {
      async item(id: string, opts: unknown) {
        expect(opts).toEqual({ optional: true });
        reads.push(id);
        if (missing) return null;
        return {
          kind: 'item',
          single({ view }: { view: string }) {
            const node = new THREE.Group();
            icons.push({ id, view, node });
            return node;
          },
        };
      },
      async texture(id: string, opts: unknown) {
        expect(id).toBe(params.sealImage);
        expect(opts).toEqual({ optional: true, filter: 'linear' });
        return missing ? null : image;
      },
    },
    text: {
      create(opts: TextOptions) {
        const node = new THREE.Group();
        node.name = String(opts.text);
        return {
          object: node, width: node.name.length * opts.size * 6, height: opts.size * 9,
          setOpacity(a: number) { node.userData.alpha = a; },
        };
      },
    },
    audio: { cue(id: string, t: number, { gain }: { gain: number }) { cues.push({ id, t, gain }); } },
  };
  const instance = await template.setup(ctx as unknown as SetupContext);
  function take(t: number) {
    instance.update(t);
    surface.updateMatrixWorld(true);
    const pose: number[][] = [];
    const text: string[] = [];
    surface.traverseVisible((node) => {
      if (node.name && node.userData.alpha !== 0) text.push(node.name);
      pose.push([...node.matrixWorld.elements, Number(node.userData.alpha ?? 1)]);
      if (node instanceof THREE.Mesh) {
        for (const key of ['position', 'color']) {
          const attr = node.geometry.getAttribute(key);
          if (attr) pose.push(Array.from(attr.array));
        }
      }
    });
    return { opacity, visible: object.visible, pose, text, items: icons.filter((i) => i.node.parent?.visible).map((i) => i.id) };
  }
  return { instance, icons, cues, take, reads, disposed: () => disposed };
}

describe('T-TPL-D022 营地商人', () => {
  it('T-TPL-D022-1 双语清单与预设通过 SDK 装载，商品和货币在目录中', () => {
    expect(manifest.id).toBe('allay.builtin.dungeons-camp-merchant');
    expect(manifest.category).toBe('overlay');
    expect(manifest.tags?.[0]).toBe('dungeons');
    expect(manifest.presets!.some((p) => p.key === 'force-unicode')).toBe(true);
    for (const field of [manifest.name, manifest.description, ...defs.map((d) => d.label), ...manifest.presets!.map((p) => p.name)]) {
      expect(field).toMatchObject({ 'zh-CN': expect.any(String), en: expect.any(String) });
    }
    for (const locale of ['zh-CN', 'en']) {
      const presets = manifest.presets!.map((p) => applyPreset(defs, p, { locale }));
      for (const params of [defaultParams(defs, { locale }), ...presets]) {
        expect(sanitizeParams(defs, params)).toEqual(params);
        const plan = tradePlan(params);
        expect(plan.selected?.name).toBeTruthy();
        expect(plan.merchantName).toBeTruthy();
        expect(Object.hasOwn(catalog, String(params.currency))).toBe(true);
        for (const item of plan.goods) {
          if (item) expect(Object.hasOwn(catalog, item.id), item.id).toBe(true);
        }
      }
    }
  });

  it('T-TPL-D022-2 空位不挤号，错误价格不触发免费交易，限定六件，允许换图和镀金', () => {
    for (const row of ['-', '', 'minecraft:../x,坏,42', 'file:a,图,20', 'asset:b,图,20', 'bow,弓,-1', 'bow,弓,', 'bow,弓,NaN', 'bow,弓,2.5']) {
      expect(parseProduct(row), row).toBeNull();
    }
    expect(parseProduct('bow，弓，0，unique+，80000')).toEqual({
      name: '弓', price: 0, rarity: 'unique', gilded: true, power: 9999, id: 'minecraft:bow',
    });
    const goods = 'iron_sword,铁剑,10\n-\nbow,弓,0\n\n\n\nbook,书,30';
    expect(tradePlan({ goods, buy: 2 }).selected).toBeNull();
    const p = tradePlan({ goods, buy: 3, emeraldsFrom: 0, replace: true, item: 'minecraft:crossbow', name: '弩', rarity: 'rare' });
    expect(p.goods).toHaveLength(6);
    expect(p.selected).toMatchObject({ price: 0, rarity: 'rare', name: '弩', id: 'minecraft:crossbow' });
    expect(p.accepted).toBe(true);
    expect(p.to).toBe(0);
  });

  it('T-TPL-D022-3 三画幅的架位、详情、按钮与指针轨迹均落在界面内', () => {
    const win = windows(defaults);
    for (const stage of stages) {
      const l = merchantLayout(stage, 'center', 1, 0);
      const { block, detail, button } = l;
      expect(block.x(0)).toBeGreaterThanOrEqual(-stage.width / 2 - 1e-6);
      expect(block.y(block.height)).toBeGreaterThanOrEqual(-stage.height / 2 - 1e-6);
      expect(button.x + button.width / 2).toBeLessThan(block.width);
      expect(button.y - button.height / 2).toBeGreaterThan(detail.y + 805 * detail.scale);
      if (l.stacked) expect(detail.y).toBeGreaterThan(l.cards[5]!.y + CARD.height / 2);
      else expect(detail).toEqual({ x: 1300, y: 80, scale: 1 });
      for (let buy = 1; buy <= 6; buy++) {
        const p = tradePlan({ ...defaults, buy });
        const center = l.cards[buy - 1]!;
        const focus = tradeFrame(eventTime(win, TRADE.select), win, p, l);
        expect(focus.pointer.x).toBeCloseTo(center.x + 24);
        const click = tradeFrame(eventTime(win, TRADE.pay), win, p, l);
        expect(Math.abs(click.pointer.x - button.x)).toBeLessThan(button.width / 2);
        expect(Math.abs(click.pointer.y - button.y)).toBeLessThan(button.height / 2);
        for (let i = 0; i <= 40; i++) {
          const { x, y } = tradeFrame(eventTime(win, i / 40), win, p, l).pointer;
          if (x < 0 || y < 0 || x + 24 >= block.width || y + 37 >= block.height) throw new Error('指针越界');
        }
      }
    }
  });

  it('T-TPL-D022-4 落款闪光、翻牌交接与余额守恒，固定种子 50 组参数和三段上限', () => {
    const limits = manifest.timeline!.segments.map(({ param }) => {
      const d = defs.find((def) => def.key === param);
      if (d?.type !== 'duration') throw new Error(param);
      return d.max;
    });
    expect(limits).toEqual([3, 24, 3]);
    const layout = merchantLayout(stages[0]!, 'center', 1, 0);
    for (const raw of [defaults, ...randomParamSets(defs, 50, 22022)]) {
      const params = sanitizeParams(defs, raw);
      const plan = tradePlan(params);
      const win = windows(params);
      const at = (p: number) => tradeFrame(eventTime(win, p), win, plan, layout);
      expect(win.duration).toBeLessThanOrEqual(30);
      expect(at(TRADE.pay)).toMatchObject({ balance: plan.from, press: 1, priceFlash: plan.accepted ? 1 : 0 });
      expect(at(TRADE.open).balance).toBe(plan.to);
      expect(plan.from - plan.to).toBe(plan.accepted ? plan.selected!.price : 0);
      if (!plan.accepted || !plan.reveal) continue;
      expect(at(TRADE.show - 0.001).revealed).toBe(false);
      expect(at(TRADE.show).revealed).toBe(true);
      expect(at(TRADE.show).itemAngle).toBeCloseTo(Math.PI / 2);
      expect(at(TRADE.open).itemAngle).toBe(0);
      expect(at(TRADE.show).glow).toBeGreaterThan(0);
    }
  });

  it('T-TPL-D022-5 入口回放不提前泄露商品，价格与商人声分别对齐，交易后倒拖可还原', async () => {
    const params: ParamValues = { ...defaults, sealImage: 'custom:seal' };
    const win = windows(params);
    const plan = tradePlan(params);
    const r = await replay(params);
    expect(new Set(r.reads).size).toBe(r.reads.length);
    expect(r.icons.filter((i) => i.view === 'model').map((i) => i.id)).toEqual([plan.selected!.id]);
    expect(r.instance.cutTime).toBeNull();
    expect(r.cues).toEqual([
      { id: params.buySound, t: eventTime(win, TRADE.pay), gain: params.volume },
      { id: params.merchantSound, t: eventTime(win, TRADE.show), gain: params.voiceVolume },
    ]);
    const hidden = r.take(eventTime(win, 0.6));
    expect(hidden.items).not.toContain(plan.selected!.id);
    expect(hidden.text).not.toContain(plan.selected!.name);
    const result = r.take(win.out.start);
    expect(result.text).toContain(plan.selected!.name);
    expect(result.items).toContain(plan.selected!.id);
    expect(result.text).toContain(params.soldLabel);
    for (const t of [0, 1 / 60, win.duration - 1 / 60, win.duration]) expect(r.take(t)).toMatchObject({ opacity: 0, visible: false });
    expect(r.take(eventTime(win, 0.6))).toEqual(hidden);
    expect(r.take(win.out.start)).toEqual(result);
    r.instance.dispose?.();
    expect(r.disposed()).toBe(false);
  });

  it('T-TPL-D022-6 缺资源、余额不足和空货架静音，封面可复现，明牌不触发翻转', async () => {
    expect(sealPixels(48, '#804074')).toEqual(sealPixels(48, '#804074'));
    expect(sealPixels(48, '#804074')).not.toEqual(sealPixels(48, '#856f25'));
    const win = windows(defaults);
    for (const stage of stages) {
      const r = await replay({ ...defaults, emeraldsFrom: 0, sealImage: 'test:missing' }, stage, true);
      expect(r.cues).toEqual([]);
      const failed = r.take(win.out.start);
      expect(failed.pose.flat().every(Number.isFinite)).toBe(true);
      expect(failed.text).toContain(defaults.shortLabel);
      expect(failed.text).toContain(defaults.mysteryLabel);
      r.instance.dispose?.();
    }
    const empty = await replay({ ...defaults, goods: '-' });
    expect(empty.cues).toEqual([]);
    expect(empty.take(win.out.start).text).toContain(defaults.emptyLabel);
    empty.instance.dispose?.();
    const open = await replay({ ...defaults, reveal: false, buySound: null, merchantSound: null });
    expect(open.cues).toEqual([]);
    expect(open.take(win.in.end).items).toContain(tradePlan(defaults).selected!.id);
    open.instance.dispose?.();
  });
});
