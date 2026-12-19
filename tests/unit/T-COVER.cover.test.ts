// T-COVER-1–5：封面制作（docs/cover-maker.md 7）。PNG 编码、封面文档、尺寸预设与 IPC 参数、从当前帧新建封面（文档层）、
// 主进程的保存。界面上的导出（T-COVER-6）和逐像素的引擎核对在端到端测试里（要显卡）。
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { decodePng } from '../../packages/assets/src/png-decode';
import { CoverService, UnknownCoverError } from '../../apps/desktop/src/main/export/cover-service';
import { animationTemplateCode } from '../../apps/desktop/src/shared/animation/compile';
import { COVER_DURATION, coverFromAnimation, coverName, newCoverDoc, snapCoverTime } from '../../apps/desktop/src/shared/animation/cover';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';
import { stageSize } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { COVER_MAX_EDGE, COVER_PRESETS, coverDimension, CoverSaveSchema, DEFAULT_COVER_SIZE, hasCoverHeader } from '../../apps/desktop/src/shared/cover';
import { IPC_ARGS } from '../../apps/desktop/src/shared/ipc-contract';
import { encodePng } from '../../apps/desktop/src/renderer/features/cover/png';
import { pos, runAnimation } from './helpers/anim-runtime';

const inflate = async (z: Uint8Array) => new Uint8Array(inflateSync(z));
const LABELS = { background: 'BG', block: 'Block', title: 'Title', titleText: 'HELLO' };

/** 一张带半透明边缘、渐变和全透明像素的测试图 */
function testImage(width: number, height: number): Uint8Array {
  const px = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      px[i] = (x * 37) & 0xff;
      px[i + 1] = (y * 53) & 0xff;
      px[i + 2] = (x * y) & 0xff;
      px[i + 3] = x === 0 ? 0 : x === 1 ? 1 : (x * 29 + y * 7) & 0xff;
    }
  }
  return px;
}

function chunkTypes(png: Uint8Array): string[] {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const types: string[] = [];
  for (let p = 8; p + 8 <= png.length; ) {
    const len = view.getUint32(p);
    types.push(String.fromCharCode(...png.subarray(p + 4, p + 8)));
    p += 12 + len;
  }
  return types;
}

describe('T-COVER-1 PNG 编码', () => {
  it('直通 alpha（含半透明、全透明）逐字节往返', async () => {
    const px = testImage(37, 23);
    const png = await encodePng(px, 37, 23);
    const back = await decodePng(png, inflate);
    expect(back.width).toBe(37);
    expect(back.height).toBe(23);
    expect(Buffer.from(back.data).equals(Buffer.from(px))).toBe(true);
  });

  it('不透明时写 RGB，颜色不变', async () => {
    const px = testImage(16, 9);
    for (let i = 3; i < px.length; i += 4) px[i] = 255;
    const png = await encodePng(px, 16, 9, { opaque: true });
    expect(png[25]).toBe(2); // 颜色类型 RGB
    const back = await decodePng(png, inflate);
    expect(Buffer.from(back.data).equals(Buffer.from(px))).toBe(true);
  });

  it('有 sRGB 块、没有时间戳，同样的输入同样的字节', async () => {
    const px = testImage(20, 12);
    const a = await encodePng(px, 20, 12);
    const b = await encodePng(new Uint8ClampedArray(px), 20, 12);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(chunkTypes(a)).toEqual(['IHDR', 'sRGB', 'IDAT', 'IEND']);
    expect(hasCoverHeader('png', a)).toBe(true);
  });

  it('尺寸与像素数不符时拒绝', async () => {
    await expect(encodePng(new Uint8Array(15), 2, 2)).rejects.toThrow(RangeError);
    await expect(encodePng(new Uint8Array(0), 0, 0)).rejects.toThrow(RangeError);
  });
});

describe('T-COVER-2 封面文档', () => {
  it('新建封面（示例、空白）合法，cover.t = 0，时长 1 秒，能生成模板代码，文本往返不变', () => {
    for (const blank of [false, true]) {
      const doc = newCoverDoc('Cover', DEFAULT_COVER_SIZE, LABELS, { blank });
      expect(doc.cover).toEqual({ t: 0 });
      expect(doc.duration).toBe(COVER_DURATION);
      expect(doc.layers.length).toBe(blank ? 0 : 3);
      expect(animationTemplateCode(doc)).toContain('export default');
      const parsed = parseAnimation(serializeAnimation(doc));
      expect(parsed.ok && parsed.doc).toEqual(doc);
    }
  });

  it('示例的背景铺满舞台（横版、竖版）', () => {
    for (const size of [DEFAULT_COVER_SIZE, { width: 1080, height: 1920 }]) {
      const doc = newCoverDoc('Cover', size, LABELS);
      const bg = doc.layers[0]!;
      const stage = stageSize(size);
      expect(bg.type).toBe('rect');
      if (bg.type !== 'rect') continue;
      expect(bg.width).toBeGreaterThanOrEqual(stage.width);
      expect(bg.height).toBeGreaterThanOrEqual(stage.height);
    }
  });

  it('cover.t 不能超过时长、不能为负；旧文档没有 cover 字段照常通过', () => {
    const base = newAnimationDoc('A', 'B');
    expect(base.cover).toBeUndefined();
    expect(AnimationDocSchema.safeParse({ ...base, cover: { t: 1.5 } }).success).toBe(true);
    expect(AnimationDocSchema.safeParse({ ...base, cover: { t: 2.5 } }).success).toBe(false);
    expect(AnimationDocSchema.safeParse({ ...base, cover: { t: -1 } }).success).toBe(false);
    expect(AnimationDocSchema.safeParse({ ...base, cover: { t: 0, extra: 1 } }).success).toBe(false);
  });

  it('文字描边：只收 #RRGGBB，原样交给 ctx.text.create；不写时不传', async () => {
    const text = (outline?: unknown) => AnimationDocSchema.safeParse({ ...newAnimationDoc('A', 'B'), layers: [{ id: 't', name: 'T', type: 'text', text: 'Hi', props: {}, ...(outline === undefined ? {} : { outline }) }] });
    expect(text('#112233').success).toBe(true);
    expect(text('red').success).toBe(false);
    expect(text('#12345').success).toBe(false);
    const withOutline = text('#112233');
    const without = text();
    if (!withOutline.success || !without.success) throw new Error('unreachable');
    expect((await runAnimation(withOutline.data)).textOptions.map((o) => o.outline)).toEqual(['#112233']);
    expect((await runAnimation(without.data)).textOptions.every((o) => !('outline' in o))).toBe(true);
  });
});

describe('T-COVER-3 尺寸预设与 IPC 参数', () => {
  it('默认 1280×720；预设都是偶数、在上限内、键不重复', () => {
    expect(DEFAULT_COVER_SIZE).toEqual({ width: 1280, height: 720 });
    expect(new Set(COVER_PRESETS.map((p) => p.key)).size).toBe(COVER_PRESETS.length);
    for (const p of COVER_PRESETS) {
      expect(p.width % 2).toBe(0);
      expect(p.height % 2).toBe(0);
      expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(COVER_MAX_EDGE);
    }
    expect(coverDimension(5001)).toBe(COVER_MAX_EDGE);
    expect(coverDimension(721)).toBe(720);
    expect(coverDimension(Number.NaN)).toBe(64);
  });

  it('cover.save 只收格式、匹配文件头的字节和文件名，不收路径', async () => {
    const png = await encodePng(testImage(4, 4), 4, 4);
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
    const args = IPC_ARGS['cover:save'];
    expect(args.safeParse([{ format: 'png', bytes: png, suggestedName: 'my cover' }]).success).toBe(true);
    expect(args.safeParse([{ format: 'jpg', bytes: jpg, suggestedName: 'x' }]).success).toBe(true);
    const bad = [
      [],
      [{ format: 'png', bytes: jpg, suggestedName: 'x' }],
      [{ format: 'jpg', bytes: png, suggestedName: 'x' }],
      [{ format: 'gif', bytes: png, suggestedName: 'x' }],
      [{ format: 'png', bytes: Array.from(png), suggestedName: 'x' }],
      [{ format: 'png', bytes: png, suggestedName: '' }],
      [{ format: 'png', bytes: png, suggestedName: '..\\..\\Windows\\x' }],
      [{ format: 'png', bytes: png, suggestedName: 'C:/x' }],
      [{ format: 'png', bytes: png, suggestedName: 'x', path: 'C:\\x.png' }],
      [{ format: 'png', bytes: png, suggestedName: 'x' }, 'extra'],
    ];
    for (const b of bad) expect(args.safeParse(b).success, JSON.stringify(b).slice(0, 80)).toBe(false);
    // 超过上限（不真的分配 64 MB：伪造 byteLength）
    const huge = Object.defineProperty(new Uint8Array(png), 'byteLength', { value: 64 * 1024 * 1024 + 1 });
    expect(CoverSaveSchema.safeParse({ format: 'png', bytes: huge, suggestedName: 'x' }).success).toBe(false);
    expect(IPC_ARGS['cover:reveal'].safeParse(['C:\\Windows\\win.ini']).success).toBe(false);
    expect(IPC_ARGS['cover:reveal'].safeParse(['3f2504e0-4f89-41d3-9a0c-0305e82c3301']).success).toBe(true);
  });
});

describe('T-COVER-4 从当前帧新建封面（文档层）', () => {
  it('复制文档、只加 cover；时刻按帧对齐；原文档不动', () => {
    const anim = newAnimationDoc('Intro', 'Block');
    const before = structuredClone(anim);
    const cover = coverFromAnimation(anim, 0.4567, 60, coverName(anim.name, 'cover'));
    expect(anim).toEqual(before);
    expect(cover.cover).toEqual({ t: snapCoverTime(0.4567, 60, 2) });
    expect(cover.cover!.t * 60).toBeCloseTo(Math.round(0.4567 * 60), 6);
    expect({ ...cover, name: anim.name, cover: undefined }).toEqual({ ...anim, cover: undefined });
    expect(snapCoverTime(5, 60, 2)).toBe(2);
    expect(snapCoverTime(-1, 60, 2)).toBe(0);
  });

  it('封面在 cover.t 的画面与原动画同一时刻相同', async () => {
    const anim = newAnimationDoc('Intro', 'Block');
    const cover = coverFromAnimation(anim, 0.3, 60, 'Intro cover');
    const a = await runAnimation(anim);
    const b = await runAnimation(cover);
    a.instance.update(cover.cover!.t);
    b.instance.update(cover.cover!.t);
    const snap = (r: typeof a) => r.drawn.map((d) => ({ what: d.what, visible: d.visible(), opacity: d.opacity(), p: pos(d.matrix()), m: d.matrix().elements.map((v) => Math.round(v * 1e6)) }));
    expect(snap(b)).toEqual(snap(a));
  });

  it('封面名截到 60 个字符', () => {
    expect(coverName('A', 'cover')).toBe('A cover');
    const long = coverName('x'.repeat(60), '封面');
    expect(long.length).toBeLessThanOrEqual(60);
    expect(long.endsWith(' 封面')).toBe(true);
  });
});

describe('T-COVER-5 主进程保存', () => {
  let dir: string;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'allay-cover-'));
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const service = (over: Partial<ConstructorParameters<typeof CoverService>[0]> = {}) => {
    const shown: string[] = [];
    const svc = new CoverService({ testTarget: null, defaultFolder: () => dir, pickPath: async (p) => p, showItem: (p) => void shown.push(p), ...over });
    return { svc, shown };
  };
  const png = () => encodePng(testImage(8, 8), 8, 8);

  it('原子写入，不留 .partial；reveal 只认保存过的 ID', async () => {
    const { svc, shown } = service();
    const bytes = await png();
    const r = await svc.save({ format: 'png', bytes, suggestedName: 'thumb' });
    expect(r).toMatchObject({ ok: true, fileName: 'thumb.png' });
    expect(readdirSync(dir)).toEqual(['thumb.png']);
    expect(Buffer.from(readFileSync(join(dir, 'thumb.png'))).equals(Buffer.from(bytes))).toBe(true);
    if (!('id' in r)) throw new Error('unreachable');
    svc.reveal(r.id);
    expect(shown).toEqual([join(dir, 'thumb.png')]);
    expect(() => svc.reveal('3f2504e0-4f89-41d3-9a0c-0305e82c3301')).toThrow(UnknownCoverError);
  });

  it('对话框缺省放在导出文件夹；取消时什么都不写；去掉扩展名时补上', async () => {
    let asked = '';
    const canceled = service({ pickPath: async (p) => ((asked = p), null) });
    expect(await canceled.svc.save({ format: 'png', bytes: await png(), suggestedName: 'a' })).toEqual({ canceled: true });
    expect(asked).toBe(join(dir, 'a.png'));
    expect(readdirSync(dir)).toEqual([]);
    const noExt = service({ pickPath: async () => join(dir, 'plain') });
    const jpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0xff, 0xd9]);
    expect(await noExt.svc.save({ format: 'jpg', bytes: jpg, suggestedName: 'a' })).toMatchObject({ ok: true, fileName: 'plain.jpg' });
  });

  it('测试开关：不弹对话框，重名加序号', async () => {
    const { svc } = service({ testTarget: dir, pickPath: async () => { throw new Error('dialog'); } });
    writeFileSync(join(dir, 'c.png'), 'old');
    const r = await svc.save({ format: 'png', bytes: await png(), suggestedName: 'c' });
    expect(r).toMatchObject({ ok: true, fileName: 'c (2).png' });
    expect(readFileSync(join(dir, 'c.png'), 'utf8')).toBe('old');
    // 测试目录不存在时先建
    const fresh = service({ testTarget: join(dir, 'new', 'out') });
    expect(await fresh.svc.save({ format: 'png', bytes: await png(), suggestedName: 'd' })).toMatchObject({ ok: true, fileName: 'd.png' });
    expect(readdirSync(join(dir, 'new', 'out'))).toEqual(['d.png']);
  });

  it('写不进去时报 write-failed，不留 .partial', async () => {
    const { svc } = service({ pickPath: async () => join(dir, 'missing', 'x.png') });
    expect(await svc.save({ format: 'png', bytes: await png(), suggestedName: 'x' })).toEqual({ ok: false, error: 'write-failed' });
    expect(readdirSync(dir)).toEqual([]);
  });
});
