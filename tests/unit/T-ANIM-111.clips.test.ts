// T-ANIM-111：动作片段——放到轨道上（过渡、停留、回到原姿势、速度、重复、镜像、朝向和大小）、存成片段再用、模型的骨骼、自带动作都合格式。
import { describe, expect, it } from 'vitest';
import { BUILTIN_CLIP_IDS, BUILTIN_CLIPS, builtinClipsFor } from '../../apps/desktop/src/shared/animation/clip-library';
import { insertKey, placeClip, saveClip, type PlaceOptions } from '../../apps/desktop/src/shared/animation/clips';
import { sampleTrack, type EaseEval, type ResolvedTrack } from '../../apps/desktop/src/shared/animation/edit';
import { AnimationDocSchema, ClipSchema, newAnimationDoc, PROP_DEFAULTS, type AnimationDoc, type AnimProp, type ClipKey } from '../../apps/desktop/src/shared/animation/schema';
import { easingFn } from '../../packages/ui/src/editor/easing';

const ease: EaseEval = (e) => (e === undefined || e === 'hold' ? (x) => x : easingFn(e));
const player = (props: object = {}, more: object = {}) => ({ id: 'p', name: 'P', type: 'player', size: 200, props, ...more });
const make = (layers: object[], more: object = {}) => AnimationDocSchema.parse({ ...newAnimationDoc('C', 'B'), duration: 10, layers, ...more });
const val = (doc: AnimationDoc, id: string, prop: AnimProp, t: number) => sampleTrack(doc.layers.find((l) => l.id === id)!.props[prop] as ResolvedTrack | undefined, PROP_DEFAULTS[prop], t, ease);
const place = (doc: AnimationDoc, clip: string, options: PlaceOptions, layer = 'p') => {
  const r = placeClip(doc, layer, clip, options, ease);
  if ('error' in r) throw new Error(r.error);
  return AnimationDocSchema.parse(r.doc);
};
const builtin = (id: keyof typeof BUILTIN_CLIPS, prop: string, t: number) => sampleTrack({ keys: (BUILTIN_CLIPS[id].tracks as Record<string, ClipKey[]>)[prop]! }, 0, t, ease);

describe('T-ANIM-111 动作片段', () => {
  it('自带动作都合格式：键在时长之内；做完回到原位的，每条轨道首尾都是 0；循环的首尾相接，只有往前走的那几条不接', () => {
    expect([...BUILTIN_CLIP_IDS].sort()).toEqual(Object.keys(BUILTIN_CLIPS).sort());
    // 接在别的动作后面、从躺着开始的，开头不是站着
    const from = ['wake', 'getup', 'animal-rise'];
    for (const id of BUILTIN_CLIP_IDS) {
      const { stay, loop, keep, ...clip } = BUILTIN_CLIPS[id];
      expect(ClipSchema.safeParse({ id, name: id, ...clip }).success, id).toBe(true);
      for (const [prop, keys] of Object.entries(clip.tracks)) {
        expect(keys.at(-1)!.t, `${id}.${prop}`).toBeLessThanOrEqual(clip.length);
        if (keep.some((p) => p === prop)) continue;
        if (loop) expect(keys.at(-1)!.v, `${id}.${prop}`).toBeCloseTo(keys[0]!.v, 2);
        else if (!from.includes(id)) expect(keys[0]!.v, `${id}.${prop}`).toBeCloseTo(0);
        if (!stay && !loop) expect(keys.at(-1)!.v, `${id}.${prop}`).toBeCloseTo(0);
      }
    }
  });

  it('放上去：时间里照片段走，之前不动，之后回到原来的姿势；片段没写的属性不动', () => {
    const doc = place(make([player({ rightArmX: 20, headY: { keys: [{ t: 0, v: 0 }, { t: 10, v: 90 }] } })]), 'swing', { at: 2, fadeIn: 0.1 });
    expect(val(doc, 'p', 'rightArmX', 1)).toBe(20);
    expect(val(doc, 'p', 'rightArmX', 2)).toBeCloseTo(20);
    for (const t of [0.12, 0.2, 0.3, 0.45]) expect(val(doc, 'p', 'rightArmX', 2 + t), `${t}`).toBeCloseTo(builtin('swing', 'rightArmX', t), 0);
    expect(val(doc, 'p', 'rightArmX', 2.8)).toBeCloseTo(20);
    expect(val(doc, 'p', 'rightArmX', 9)).toBeCloseTo(20);
    expect(doc.layers[0]!.props.headY).toEqual({ keys: [{ t: 0, v: 0 }, { t: 10, v: 90 }] });
  });

  it('走路往前走，走完留在那里；原地做时不动；一直前倾的姿势渐渐加上、做完撤掉，接缝没有跳变', () => {
    const base = make([player({ rotX: { keys: [{ t: 0, v: 0 }, { t: 9, v: 0 }] } })]);
    const doc = place(base, 'sprint', { at: 2 });
    const end = 2 + BUILTIN_CLIPS.sprint.length * 4;
    expect(val(doc, 'p', 'z', 1.9)).toBeCloseTo(0);
    expect(val(doc, 'p', 'z', end)).toBeGreaterThan(200);
    // 收步时身子退回两脚中间，只差一点
    expect(Math.abs(val(doc, 'p', 'z', 9.5) - val(doc, 'p', 'z', end))).toBeLessThan(20);
    const still = place(base, 'sprint', { at: 2, inPlace: true });
    for (const t of [2, 2.4, 3, 4, 9]) expect(Math.abs(val(still, 'p', 'z', t)), `${t}`).toBeLessThan(25);
    for (const d of [doc, still]) {
      for (const t of [1.9, 9]) expect(val(d, 'p', 'rotX', t), `${t}`).toBeCloseTo(0);
      for (let t = 1.5; t < 5; t += 1 / 240) expect(Math.abs(val(d, 'p', 'rotX', t + 1 / 240) - val(d, 'p', 'rotX', t)), `rotX @${t}`).toBeLessThan(1);
    }
  });

  it('睡醒起身从躺着开始，之前的姿势不提前漂过去；倒地爬起接在倒下后面回到站着', () => {
    const woke = place(make([player({ rotX: { keys: [{ t: 0, v: 0 }, { t: 9, v: 0 }] } })]), 'wake', { at: 2 });
    expect(val(woke, 'p', 'rotX', 1.99)).toBeCloseTo(0);
    expect(val(woke, 'p', 'rotX', 2.01)).toBeCloseTo(-90, 0);
    expect(val(woke, 'p', 'rotX', 9)).toBeCloseTo(0);
    const up = place(place(make([player()]), 'fall', { at: 1 }), 'getup', { at: 2.5 });
    expect(val(up, 'p', 'rotX', 2.4)).toBeCloseTo(-90);
    for (const [prop, near] of [['rotX', 0.5], ['y', 3], ['rightLegX', 0.5], ['headX', 0.5]] as const) expect(Math.abs(val(up, 'p', prop, 8)), prop).toBeLessThan(near);
  });

  it('翻滚整整转一圈，收尾和之后都站着，不往回倒转', () => {
    for (const at of [0.3, 1.1, 2.7]) {
      const doc = place(make([player()]), 'roll', { at });
      for (let t = at + 1.35; t < at + 3; t += 1 / 120) expect(Math.abs(((val(doc, 'p', 'rotX', t) + 540) % 360) - 180), `${at} @${t}`).toBeLessThan(1);
    }
  });

  it('自带动作按角色给：人用人的，四条腿的用动物的，别的只能转头，没有头的没有', () => {
    const ids = (entity: 'minecraft:zombie' | 'minecraft:wolf' | 'minecraft:chicken') => builtinClipsFor({ type: 'entity', entity });
    expect(ids('minecraft:zombie')).toContain('walk');
    expect(ids('minecraft:zombie')).not.toContain('pounce');
    expect(ids('minecraft:wolf')).toEqual(['look', 'pounce', 'shake', 'animal-sit', 'animal-rise', 'paw', 'sniff']);
    expect(ids('minecraft:chicken')).toEqual(['look']);
    // 位移按身高换算：大一倍的狼扑得远一倍
    const far = (size: number) => val(place(make([{ id: 'p', name: 'P', type: 'entity', entity: 'minecraft:wolf', size, props: {} }]), 'pounce', { at: 0 }), 'p', 'z', 5);
    expect(far(100)).toBeGreaterThan(50);
    expect(far(200)).toBeCloseTo(far(100) * 2);
  });

  it('盖住原来的键，之前和之后的曲线不变', () => {
    const keys = [{ t: 0, v: 0, ease: 'cubicInOut' }, { t: 4, v: 100, ease: 'quadIn' }, { t: 8, v: -40 }];
    const before = make([player({ rightArmX: { keys } })]);
    const doc = place(before, 'swing', { at: 2, fadeOut: 0.4 });
    for (const t of [0.5, 1, 1.9, 3.1, 4, 6, 7.5, 9]) expect(Math.abs(val(doc, 'p', 'rightArmX', t) - val(before, 'p', 'rightArmX', t)), `${t}`).toBeLessThan(2);
  });

  it('两段首尾重叠：后一段从前一段当时的姿势接过去，没有跳变', () => {
    const doc = place(place(make([player()]), 'wave', { at: 1 }), 'swing', { at: 1.8, fadeIn: 0.3 });
    for (const prop of ['rightArmZ', 'rightArmX', 'rightElbow'] as const) {
      for (let t = 0; t < 5; t += 1 / 240) expect(Math.abs(val(doc, 'p', prop, t + 1 / 240) - val(doc, 'p', prop, t)), `${prop} @${t}`).toBeLessThan(12);
    }
    expect(val(doc, 'p', 'rightArmX', 2.1)).toBeCloseTo(builtin('swing', 'rightArmX', 0.3), 0);
  });

  it('停在最后的姿势；停留一段再起来；离下一个键还远时不提前漂过去', () => {
    const sat = place(make([player()]), 'sit', { at: 1 });
    expect(val(sat, 'p', 'rightLegX', 9)).toBe(-90);
    expect(val(sat, 'p', 'y', 9)).toBeCloseTo(-122);
    const up = place(make([player({ y: 50 })]), 'sit', { at: 1, hold: 2, fadeOut: 0.5 });
    expect(val(up, 'p', 'rightLegX', 3.5)).toBe(-90);
    expect(val(up, 'p', 'rightLegX', 4.2)).toBe(0);
    expect(val(up, 'p', 'y', 3.5)).toBeCloseTo(50 - 122);
    expect(val(up, 'p', 'y', 4.2)).toBeCloseTo(50);
    const later = place(make([player({ rightLegX: { keys: [{ t: 0, v: 0 }, { t: 9, v: 30 }] } })]), 'sit', { at: 1 });
    expect(val(later, 'p', 'rightLegX', 8.5)).toBe(-90);
    expect(val(later, 'p', 'rightLegX', 9)).toBe(30);
  });

  it('速度和重复；重复的接缝没有多余的跳变', () => {
    const doc = place(make([player()]), 'mine', { at: 1, repeat: 5, speed: 2, fadeIn: 0, fadeOut: 0.2 });
    for (const n of [0, 1, 4]) expect(val(doc, 'p', 'rightArmX', 1 + n * 0.2 + 0.07)).toBeCloseTo(-112, 0);
    expect(val(doc, 'p', 'rightArmX', 2.3)).toBe(0);
  });

  it('镜像：左右对调，左右方向的转角变号', () => {
    const a = place(make([player()]), 'swing', { at: 0 });
    const b = place(make([player()]), 'swing', { at: 0, mirror: true });
    for (const t of [0.1, 0.16, 0.3, 0.5]) {
      expect(val(b, 'p', 'leftArmX', t)).toBeCloseTo(val(a, 'p', 'rightArmX', t));
      expect(val(b, 'p', 'leftArmZ', t)).toBeCloseTo(-val(a, 'p', 'rightArmZ', t));
      expect(val(b, 'p', 'bodyY', t)).toBeCloseTo(-val(a, 'p', 'bodyY', t));
    }
  });

  it('位移按大小和朝向换算，加在原来的移动上', () => {
    // 朝右（rotY 90）往后倒：往左移一格
    const doc = place(make([player({ rotY: 90, x: { keys: [{ t: 0, v: 0 }, { t: 10, v: 1000 }] } }, { size: 100 })]), 'fall', { at: 2 });
    expect(val(doc, 'p', 'x', 1)).toBeCloseTo(100);
    expect(val(doc, 'p', 'x', 2.7)).toBeCloseTo(270 - 100, 0);
    expect(val(doc, 'p', 'x', 10)).toBeCloseTo(1000 - 100);
    expect(val(doc, 'p', 'z', 5)).toBeCloseTo(0);
    expect(val(doc, 'p', 'rotX', 5)).toBe(-90);
  });

  it('循环着的轨道：先摊成普通的键，片段之外和原来一样', () => {
    for (const mode of ['repeat', 'pingpong', 'accumulate'] as const) {
      const keys = [{ t: 0, v: 0, ease: 'cubicIn' }, { t: 0.4, v: 30, ease: 'quadOut' }, { t: 1, v: 10 }];
      const before = make([player({ leftArmX: { keys, loop: { after: mode } } })]);
      const doc = place(before, 'swing', { at: 3.2, fadeOut: 0.2 });
      expect(doc.layers[0]!.props.leftArmX).not.toHaveProperty('loop');
      for (const t of [0.2, 0.7, 1.3, 1.8, 2.55, 3.1, 4.3, 5.7, 8.45]) expect(Math.abs(val(doc, 'p', 'leftArmX', t) - val(before, 'p', 'leftArmX', t)), `${mode} @${t}`).toBeLessThan(0.8);
    }
  });

  it('存成片段再放到别的角色、别的时刻：动作相同，位移按新角色的大小和朝向', () => {
    const doc = make([
      player({ rightArmX: { keys: [{ t: 1, v: 0, ease: 'cubicOut' }, { t: 2, v: -90 }] }, leftElbow: 40, z: { keys: [{ t: 1, v: 500 }, { t: 2, v: 900 }] } }),
      { id: 'z', name: 'Z', type: 'entity', entity: 'minecraft:zombie', size: 100, props: { rotY: 90 } },
    ]);
    const saved = saveClip(doc, 'p', { from: 1, to: 2, name: 'Push' }, ease);
    if ('error' in saved) throw new Error(saved.error);
    expect(saved.doc.clips).toHaveLength(1);
    expect(saved.doc.clips![0]!.tracks.z).toEqual([{ t: 0, v: 0 }, { t: 1, v: 2 }]);
    const out = place(AnimationDocSchema.parse(saved.doc), saved.id, { at: 4, fadeIn: 0, fadeOut: 0 }, 'z');
    for (const t of [0, 0.3, 0.6, 1]) expect(val(out, 'z', 'rightArmX', 4 + t)).toBeCloseTo(val(doc, 'p', 'rightArmX', 1 + t), 1);
    expect(val(out, 'z', 'leftElbow', 4.5)).toBe(40);
    // 朝右的僵尸往前走是往 +x
    expect(val(out, 'z', 'x', 5)).toBeCloseTo(200);
    expect(val(out, 'z', 'z', 5)).toBeCloseTo(0);
  });

  it('模型：骨骼图层一起存、一起放，缺的按名字补；角色动作按骨骼名对应，前后方向一致', () => {
    const model = (id: string) => ({ id, name: id, type: 'model', model: '', size: 400, props: {} });
    const bone = (id: string, parent: string, name: string, props: object = {}) => ({ id, name: id, type: 'bone', bone: name, parent, props });
    const doc = make([model('m'), bone('b1', 'm', 'lid', { rotX: { keys: [{ t: 0, v: 0 }, { t: 1, v: 70 }] } }), model('n')]);
    const saved = saveClip(doc, 'm', { from: 0, to: 1, name: 'Open' }, ease);
    if ('error' in saved) throw new Error(saved.error);
    const out = place(saved.doc, saved.id, { at: 2, fadeOut: 0 }, 'n');
    const added = out.layers.find((l) => l.type === 'bone' && l.parent === 'n')!;
    expect(added).toMatchObject({ bone: 'lid' });
    expect(val(out, added.id, 'rotX', 3)).toBe(70);

    const golem = make([model('g')]);
    expect(placeClip(golem, 'g', 'swing', { at: 0 }, ease)).toEqual({ error: 'target' });
    const swung = place(golem, 'swing', { at: 0, bones: ['Right_Arm', 'body', 'tail'] }, 'g');
    const arm = swung.layers.find((l) => l.type === 'bone' && l.bone === 'Right_Arm')!;
    expect(val(swung, arm.id, 'rotX', 0.3)).toBeCloseTo(-34, 0);
    expect(val(swung, arm.id, 'rotZ', 0.3)).toBeCloseTo(26, 0);
    expect(swung.layers.some((l) => l.type === 'bone' && l.bone === 'tail')).toBe(false);
  });

  it('做不成时说明原因，文档不动', () => {
    const fail = (doc: AnimationDoc, clip: string, options: Partial<PlaceOptions> = {}, layer = 'p') => {
      const before = structuredClone(doc);
      const r = placeClip(doc, layer, clip, { at: 0, ...options }, ease);
      expect(doc).toEqual(before);
      return 'error' in r ? r.error : null;
    };
    expect(fail(make([player()]), 'nope')).toBe('clip');
    expect(fail(make([player({}, { locked: true })]), 'swing')).toBe('locked');
    expect(fail(make([player({}, { id: 'b', type: 'block', block: 'minecraft:stone' })]), 'swing', {}, 'b')).toBe('layer');
    expect(fail(make([player()]), 'wave', { repeat: 100 })).toBe('tooMany');
    const pig = make([{ id: 'p', name: 'P', type: 'entity', entity: 'minecraft:pig', size: 200, props: {} }]);
    expect(fail(pig, 'swing')).toBe('target');
    expect(val(place(pig, 'look', { at: 0 }), 'p', 'headY', 0.6)).toBe(48);
    expect(saveClip(make([player()]), 'p', { from: 0, to: 1, name: 'x' }, ease)).toEqual({ error: 'empty' });
  });

  it('插键不改变曲线（弹跳换成一串直线，误差小）', () => {
    for (const e of [undefined, 'cubicInOut', 'backOut', 'expoIn', [0.2, 0.9, 0.4, 1.3], 'bounceOut'] as ClipKey['ease'][]) {
      const keys: ClipKey[] = [{ t: 0, v: 0, ...(e && { ease: e }) }, { t: 1, v: 100 }];
      const cut = insertKey(keys, 0.37, ease);
      for (let t = 0; t <= 1; t += 0.05) expect(Math.abs(sampleTrack({ keys: cut }, 0, t, ease) - sampleTrack({ keys }, 0, t, ease)), `${String(e)} @${t}`).toBeLessThan(e === 'bounceOut' ? 6 : 3);
    }
  });
});
