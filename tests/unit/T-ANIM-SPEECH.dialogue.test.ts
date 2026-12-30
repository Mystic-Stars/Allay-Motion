import { describe, expect, it } from 'vitest';
import { addCaptions, decodeSrt, editCaptions, MAX_SRT_BYTES, parseSrt } from '../../apps/desktop/src/shared/animation/dialogue';
import { duplicateLayers, removeLayer } from '../../apps/desktop/src/shared/animation/layers';
import { AnimationDocSchema, newAnimationDoc, parseAnimation, serializeAnimation } from '../../apps/desktop/src/shared/animation/schema';

const project = () => AnimationDocSchema.parse({
  ...newAnimationDoc('Subtitles'),
  layers: [
    { id: 'actor', name: '甲', type: 'player', props: {} },
    { id: 'caption-1', name: 'Old', type: 'text', text: 'Old', props: {} },
  ],
});
const options = { output: { width: 1920, height: 1080 }, extend: true, offset: 0.5 };

describe('T-ANIM-SPEECH 字幕与对白', () => {
  it('从 UTF-8 文件读多行对白、BOM、重叠、没有序号和乱序的字幕，按原时间或偏移对齐', () => {
    const raw = '\uFEFF2\r\n00:00:01,500 --> 00:00:03,000\r\n<v 乙><b>Bye</b></v>\r\n\r\n00:00:00.12 --> 00:00:02.000\r\n【甲】你好\r\n世界';
    const result = decodeSrt(new TextEncoder().encode(raw));
    if ('error' in result) throw new Error(result.error);
    expect(result.cues).toEqual([{ from: 0.12, to: 2, voice: '甲', text: '【甲】你好\n世界' }, { from: 1.5, to: 3, voice: '乙', text: 'Bye' }]);
    const doc = project();
    const added = addCaptions(doc, result.cues, options);
    if ('error' in added) throw new Error(added.error);
    expect(added.ids).toEqual(['caption-2', 'caption-3']);
    expect(added.doc.duration).toBe(3.5);
    expect(added.doc.layers[2]).toMatchObject({ type: 'text', pinned: true, from: 0.62, to: 2.5, text: '【甲】你好\n世界', dialogue: { speaker: 'actor' } });
    expect(added.doc.layers[3]).toMatchObject({ from: 2, to: 3.5, dialogue: { voice: '乙' } });
    expect(added.doc.layers[3]!.props.y).not.toBe(added.doc.layers[2]!.props.y);
    expect(parseAnimation(serializeAnimation(added.doc))).toMatchObject({ ok: true, doc: added.doc });
    expect(doc.layers.length).toBe(2);
    expect(doc.duration).toBe(2);
  });

  it('拒绝错误编码、超长输入、坏时间、空文本和漏空行，定位错误行', () => {
    expect(decodeSrt(new Uint8Array([255, 255]))).toMatchObject({ error: 'encoding' });
    expect(decodeSrt(new Uint8Array(MAX_SRT_BYTES + 1))).toMatchObject({ error: 'size' });
    expect(parseSrt(' ')).toMatchObject({ error: 'empty' });
    expect(parseSrt('1\n00:00:00,000 --> 00:61:00,000\nx')).toEqual({ error: 'timing', line: 2 });
    expect(parseSrt('00:00:00,001 --> 00:00:00,001\nx')).toMatchObject({ error: 'timing' });
    expect(parseSrt('1\n00:00:00,000 --> 00:00:01,000')).toMatchObject({ error: 'text', line: 3 });
    expect(parseSrt('1\n00:00:00,000 --> 00:00:01,000\n' + 'x'.repeat(501))).toMatchObject({ error: 'text' });
    expect(parseSrt('1\n00:00:00,000 --> 00:00:01,000\na\n2\n00:00:01,000 --> 00:00:02,000\nb')).toMatchObject({ error: 'timing', line: 5 });
  });

  it('超出时长、绑定时长、负时间、超过图层预算时不截断或部分写入', () => {
    const doc = project();
    const cues = [{ from: 0, to: 3, text: 'Hello' }];
    expect(addCaptions(doc, cues, { ...options, extend: false })).toEqual({ error: 'duration' });
    expect(addCaptions({ ...doc, duration: { $param: 'd' } }, cues, options)).toEqual({ error: 'duration' });
    expect(addCaptions(doc, cues, { ...options, offset: -1 })).toEqual({ error: 'range' });
    expect(addCaptions(doc, Array.from({ length: 999 }, () => cues[0]!), options)).toEqual({ error: 'limit' });
  });

  it('批量应用样式、说话人和人工提示，保留其他属性，复制和删除玩家同步引用', () => {
    const doc = project();
    const result = editCaptions(doc, ['caption-1'], {
      speaker: 'actor', hint: 'i', text: '字幕', span: { from: 0.2, to: 1.5 },
      style: { size: 6, color: '#333333', shadow: false, align: 'center', outline: '#FFFFFF' },
    });
    if ('error' in result) throw new Error(result.error);
    expect(result.doc.layers[1]).toMatchObject({ from: 0.2, to: 1.5, text: '字幕', color: '#333333', outline: '#FFFFFF', dialogue: { speaker: 'actor', hint: 'i' } });
    const copy = duplicateLayers(result.doc, ['actor', 'caption-1'], ' copy')!;
    const who = copy.doc.layers.find((l) => l.type === 'player' && l.id !== 'actor')!;
    const subtitle = copy.doc.layers.find((l) => l.type === 'text' && l.id !== 'caption-1')!;
    expect(subtitle).toMatchObject({ dialogue: { speaker: who.id } });
    const removed = removeLayer(copy.doc, 'actor')!;
    expect(removed.layers.find((l) => l.id === 'caption-1')).not.toHaveProperty('dialogue.speaker');
    expect(AnimationDocSchema.safeParse(removed).success).toBe(true);
    expect(AnimationDocSchema.safeParse({ ...result.doc, layers: [result.doc.layers[1]] }).success).toBe(false);
    expect(editCaptions(result.doc, ['caption-1'], { shift: -0.25 })).toEqual({ error: 'range' });
    expect(editCaptions(result.doc, ['caption-1'], { speaker: 'missing' })).toEqual({ error: 'speaker' });
    expect(doc.layers[1]).toMatchObject({ text: 'Old' });
  });

  it('同名不猜玩家，多个重叠段释放空行后可复用，锁定或绑定时整批退出', () => {
    const base = project();
    const duplicate = AnimationDocSchema.parse({ ...base, layers: [...base.layers, { ...base.layers[0], id: 'two' }] });
    const result = addCaptions(duplicate, [
      { from: 0, to: 0.5, text: 'a', voice: '甲' },
      { from: 0.25, to: 1.25, text: 'b' },
      { from: 0.5, to: 1.5, text: 'c' },
    ], options);
    if ('error' in result) throw new Error(result.error);
    const rows = result.doc.layers.slice(-3);
    expect(rows[0]).not.toHaveProperty('dialogue.speaker');
    const corrected = editCaptions(result.doc, [rows[0]!.id], { text: '校正' });
    expect(corrected).toMatchObject({ ids: [rows[0]!.id] });
    if ('error' in corrected) throw new Error(corrected.error);
    expect(corrected.doc.layers.at(-3)).toMatchObject({ text: '校正', name: '校正' });
    rows[0]!.name = '用户自定义名称';
    const custom = editCaptions(result.doc, [rows[0]!.id], { text: '再校正' });
    if ('error' in custom) throw new Error(custom.error);
    expect(custom.doc.layers.at(-3)).toMatchObject({ text: '再校正', name: '用户自定义名称' });
    expect(rows[0]!.props.y).toBe(rows[2]!.props.y);
    expect(rows[1]!.props.y).not.toBe(rows[2]!.props.y);
    const patch = { speaker: 'two', style: { size: 9, color: '#222222', shadow: true, align: 'center' as const } };
    const last = rows[2]!;
    last.locked = true;
    expect(editCaptions(result.doc, result.ids, patch)).toEqual({ error: 'locked' });
    delete last.locked;
    if (last.type !== 'text') throw new Error('not text');
    last.color = { $param: 'ink' };
    expect(editCaptions(result.doc, result.ids, patch)).toEqual({ error: 'bound' });
    expect(rows[0]).toMatchObject({ size: 5, color: '#FFFFFF', dialogue: { voice: '甲' } });
  });
});
