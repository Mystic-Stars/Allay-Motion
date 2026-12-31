// T-ANIM-EVENTS：双人战斗和采矿事件，时间、资产、替换保护、文档往返与一次撤销。
import { beforeAll, describe, expect, it } from 'vitest';
import { dispatch, registerCommand } from '../../apps/desktop/src/renderer/app/registry';
import { EVENT_COMMANDS } from '../../apps/desktop/src/renderer/features/animation/commands-events';
import { easeEval } from '../../apps/desktop/src/renderer/features/animation/easeEval';
import { draftRef, sourceFromDoc } from '../../apps/desktop/src/renderer/features/animation/source';
import { useAnimationUi } from '../../apps/desktop/src/renderer/features/animation/uiState';
import { initI18n } from '../../apps/desktop/src/renderer/i18n';
import { clearHistory, projectRevision, redo, undo, useProjectStore } from '../../apps/desktop/src/renderer/stores/projectStore';
import { useTransportStore } from '../../apps/desktop/src/renderer/stores/transportStore';
import { cameraViewAt } from '../../apps/desktop/src/shared/animation/camera-math';
import { basis, cameraPlane } from '../../apps/desktop/src/shared/animation/camera-plane';
import { propValue } from '../../apps/desktop/src/shared/animation/edit';
import { gripAt } from '../../apps/desktop/src/shared/animation/limbs';
import { resolveDoc } from '../../apps/desktop/src/shared/animation/resolve';
import { cuePreviewTime, duelTimes, eventCues, eventEnd, eventTime, miningTimes } from '../../apps/desktop/src/shared/animation/event-cues';
import { defaultDuel, defaultMining, EventInputSchema, type EventPlan } from '../../apps/desktop/src/shared/animation/event-plan';
import { arrangeEvent, canReviseEvent, previewEvent } from '../../apps/desktop/src/shared/animation/event-sequence';
import { layerFrames } from '../../apps/desktop/src/shared/animation/stage-geometry';
import { AnimationDocSchema, isKeyed, LayerSchema, MAX_LAYERS, MAX_SOUNDS, newAnimationDoc, parseAnimation, serializeAnimation, type AnimationDoc, type AnimProp } from '../../apps/desktop/src/shared/animation/schema';

const base = () => newAnimationDoc('Film', 'Block', { duration: 2 });
const lead = { source: 'default', model: 'wide' } as const;
const rival = { source: 'default', model: 'slim' } as const;
const canvas = { width: 1920, height: 1080 };
const name = (k: string) => k;
const mine = () => defaultMining(0.32, 'Blue treasure');
const duel = () => defaultDuel(0.12);
const request = (plan: EventPlan) => ({ plan, lead, ...(plan.kind === 'duel' && { rival }) });
const make = (plan: EventPlan, doc: AnimationDoc = base(), replace?: string) => {
  const result = arrangeEvent(doc, { ...request(plan), replace }, canvas, 'en', name);
  if ('error' in result) throw new Error(result.error);
  return AnimationDocSchema.parse(result.doc);
};
const keys = (doc: AnimationDoc, id: string, prop: AnimProp) => {
  const value = doc.layers.find((l) => l.id === 'event-1-' + id)?.props[prop];
  if (!isKeyed(value)) throw new Error(id + ' ' + prop);
  return value.keys;
};

describe('T-ANIM-EVENTS 事件时序', () => {
  it('T-ANIM-207 编排出的动画到末帧仍有画面：场景和角色都还在', () => {
    for (const plan of [duel(), mine()]) {
      const doc = previewEvent(base(), request(plan), canvas, 'en', name)!;
      expect(doc.duration).toBe(eventEnd(plan));
      const visible = (t: number) => layerFrames(resolveDoc(doc), t, easeEval, 1080, true).filter((f) => f.visible).map((f) => f.id);
      expect(visible(eventEnd(plan))).toEqual(visible(eventEnd(plan) - 1 / 60));
      expect(visible(eventEnd(plan))).toContain('event-1-lead');
    }
  });

  it('两人迎面冲刺、拔剑、同步格挡击退，翻滚后一人反击。位置、镜头、角色外观和效果可以单独编辑', () => {
    const src = base();
    const before = serializeAnimation(src);
    const plan = duel();
    const t = duelTimes(plan);
    const doc = make(plan, src);
    expect(serializeAnimation(src)).toEqual(before);
    expect(doc.layers.slice(0, src.layers.length)).toEqual(src.layers);
    expect(doc.camera).toEqual(src.camera);
    expect(doc.duration).toBe(eventEnd(plan));
    expect(doc.layers.find((l) => l.id === 'event-1-scene')).toMatchObject({ scene3d: true, camera: { type: 'perspective' } });
    expect(doc.layers.find((l) => l.id === 'event-1-lead')).toMatchObject({ skin: lead, props: { rotY: 90 }, items: { mainHand: plan.weapon } });
    expect(doc.layers.find((l) => l.id === 'event-1-rival')).toMatchObject({ skin: rival, props: { rotY: -90 }, items: { mainHand: plan.rivalWeapon, offHand: 'minecraft:shield' } });
    expect(keys(doc, 'lead', 'x')[0]!.v).toBe(-plan.distance / 2 * 180);
    expect(keys(doc, 'lead', 'mainHandScale')[0]!.v).toBeLessThan(0.01);
    expect(keys(doc, 'rival', 'rotX').some((k) => Number(k.v) >= 360)).toBe(true);
    expect(keys(doc, 'rival', 'hurt')).toContainEqual(expect.objectContaining({ t: eventTime(plan, t.shove), v: plan.hurt }));
    expect(keys(doc, 'lead', 'hurt')).toContainEqual(expect.objectContaining({ t: eventTime(plan, t.counter), v: plan.hurt }));
    for (const key of ['guard', 'counter']) {
      const at = doc.markers?.find((m) => m.id === 'event-1-' + key)?.t;
      expect(doc.sounds.find((s) => s.id === 'event-1-' + key)?.at).toBe(at);
      expect(doc.layers.find((l) => l.id === 'event-1-' + key + '-fx')?.from).toBe(at);
    }
  });

  it('裂纹结束与碎裂、掉落、举起、成就依次衔接，八次敲击在加速后仍跟声音同帧', () => {
    const plan = { ...mine(), speed: 1.8, swings: 8 };
    const t = miningTimes(plan);
    const doc = make(plan);
    const layer = (key: string) => doc.layers.find((l) => l.id === 'event-1-' + key);
    const fracture = eventTime(plan, t.fracture);
    expect(keys(doc, 'ore', 'crack').at(-1)!.v).toBe(1);
    expect(layer('ore')).toMatchObject({ to: fracture, block: plan.block });
    expect(layer('fragments')).toMatchObject({ from: fracture, shatter: { at: 0, pieces: plan.pieces } });
    expect(layer('loot')).toMatchObject({ from: fracture, item: plan.loot, to: eventTime(plan, t.pickup) });
    expect(layer('held')).toMatchObject({ attach: 'rightHand', from: layer('loot')!.to, parent: 'event-1-lead' });
    expect(layer('title')).toMatchObject({ text: plan.achievement });
    expect(layer('card')).toMatchObject({ pinned: true, from: eventTime(plan, t.reward) });
    for (const strike of t.strikes) {
      const at = eventTime(plan, strike);
      expect(keys(doc, 'lead', 'rightArmX').some((k) => k.t === at)).toBe(true);
      expect(doc.sounds.some((s) => s.at === at)).toBe(true);
    }
    expect(doc.markers!.map((m) => m.t)).toEqual(eventCues(plan).map((c) => c.at));
  });

  it.each([duel(), mine()])('保存重开再调 $kind，没改过的事件只换自己，手改关键帧后拒绝原位覆盖', (plan) => {
    const saved = parseAnimation(serializeAnimation(make(plan)));
    if (!saved.ok) throw new Error('round trip');
    expect(canReviseEvent(saved.doc, 'event-1', name)).toBe(true);
    const changed = make({ ...plan, sound: false, markers: false, particles: false, speed: 2 }, saved.doc, 'event-1');
    expect(changed.sounds).toHaveLength(0);
    expect(changed.markers ?? []).toHaveLength(0);
    expect(changed.layers.some((l) => l.type === 'fx')).toBe(false);
    expect(changed.layers.filter((l) => l.id === 'event-1')).toHaveLength(1);
    keys(changed, 'lead', 'x')[0]!.v = 100;
    expect(canReviseEvent(changed, 'event-1', name)).toBe(false);
    expect(arrangeEvent(changed, { ...request(plan), replace: 'event-1' }, canvas, 'en', name)).toEqual({ error: 'edited' });
    const copy = make(plan, changed);
    expect(keys(copy, 'lead', 'x')[0]!.v).toBe(100);
    expect(copy.layers.some((l) => l.id === 'event-2')).toBe(true);
  });

  it('复制玩家外观，不复制路径或父级，失效或表单越界时整条拒绝', () => {
    const doc = base();
    const skin = { source: 'user', model: 'slim', id: 'a'.repeat(64) };
    doc.layers.push(LayerSchema.parse({ type: 'player', id: 'hero', name: 'Hero', skin, armor: { chest: 'iron' }, locked: true, props: { x: 789 } }));
    const input = { plan: duel(), lead: { layer: 'hero' }, rival };
    const result = arrangeEvent(doc, input, canvas, 'en', name);
    if ('error' in result) throw new Error(result.error);
    const actor = result.doc.layers.find((l) => l.id === 'event-1-lead')!;
    expect(actor).toMatchObject({ skin, armor: { chest: 'iron' } });
    expect(actor.locked).toBeUndefined();
    expect(doc.layers.at(-1)).toMatchObject({ locked: true, props: { x: 789 } });
    expect(arrangeEvent(base(), input, canvas, 'en', name)).toEqual({ error: 'missing' });
    for (const bad of [{ ...duel(), distance: 0 }, { ...mine(), swings: 200 }, { ...mine(), loot: '../bad' }, { ...duel(), target: 'unknown' }]) {
      expect(EventInputSchema.safeParse({ ...input, plan: bad }).success).toBe(false);
    }
  });

  it('时长绑定不拆、够用就保留，图层、音效、标记、同屏合成、总秒数都有可操作反馈', () => {
    const src = base();
    const test = (doc: AnimationDoc, plan: EventPlan = duel()) => arrangeEvent(doc, request(plan), canvas, 'en', name);
    const bound = AnimationDocSchema.parse({ ...src, duration: { $param: 'len' }, params: [{ key: 'len', label: { en: 'Length', 'zh-CN': '长度' }, type: 'duration', min: 1, max: 20, default: 2 }] });
    expect(test(bound)).toEqual({ error: 'bound' });
    const longer = { ...bound, params: [{ ...bound.params[0]!, default: 20 }] };
    expect(test(AnimationDocSchema.parse(longer))).toMatchObject({ doc: { duration: { $param: 'len' } } });
    expect(test(src, defaultDuel(299))).toEqual({ error: 'length' });
    expect(test({ ...src, layers: Array.from({ length: MAX_LAYERS }, (_, i) => ({ ...src.layers[0]!, id: 'b-' + i })) })).toEqual({ error: 'layers' });
    expect(test({ ...src, sounds: Array.from({ length: MAX_SOUNDS }, (_, i) => ({ id: 'sound-' + i, at: 0, sound: 'x:y', gain: 1 })) })).toEqual({ error: 'sounds' });
    expect(test({ ...src, markers: Array.from({ length: 64 }, (_, i) => ({ id: 'm-' + i, t: i / 64 })) })).toEqual({ error: 'markers' });
    expect(test({ ...src, layers: Array.from({ length: 14 }, (_, i) => LayerSchema.parse({ type: 'group', id: 'g-' + i, name: 'G', composite: true })) })).toEqual({ error: 'capacity' });
  });

  it('预览只含编排组与必要的皮肤参数，既不带原工程脚本、音效和图层，也不修改原工程', () => {
    const plan = duel();
    const src = AnimationDocSchema.parse({
      ...base(), script: { code: 'return {}' }, sounds: [{ id: 'event-1-test', at: 0, sound: 'x:y' }],
      params: [{ key: 'hero', label: { en: 'Hero', 'zh-CN': '主角' }, type: 'skin', default: lead },
        { key: 'other', label: { en: 'Other', 'zh-CN': '其他' }, type: 'skin', default: rival }],
      layers: [{ id: 'old', name: 'Old', type: 'player', skin: { $param: 'hero' } }],
    });
    const before = serializeAnimation(src);
    const input = { plan, lead: { layer: 'old' }, rival };
    const preview = previewEvent(src, input, canvas, 'en', name)!;
    expect(serializeAnimation(src)).toEqual(before);
    expect(preview.script).toBeUndefined();
    expect(preview.sounds).toEqual([]);
    expect(preview.params).toEqual([src.params[0]]);
    expect(previewEvent(src, { ...input, replace: 'x'.repeat(32) }, canvas, 'en', name)).toBeNull();
    const added = arrangeEvent(src, input, canvas, 'en', name);
    if ('error' in added) throw new Error(added.error);
    expect(added.id).toBe('event-2');
    expect(preview.layers).toEqual(added.doc.layers.slice(1));
    expect(added.doc.sounds[0]).toEqual(src.sounds[0]);
  });

  it('不同收尾动作、极宽与极窄画幅、最高速度、极限帧均可重开', () => {
    for (const ending of ['counter', 'roll', 'rollCounter'] as const) {
      for (const dimensions of [{ width: 4096, height: 64 }, { width: 64, height: 4096 }]) {
        const plan = { ...duel(), ending, at: 291, speed: 2, distance: 12, impact: 0.85, knockback: 3.5, shield: false, hurt: 0 };
        const added = arrangeEvent(base(), request(plan), dimensions, 'en', name);
        if ('error' in added) throw new Error(added.error);
        const doc = AnimationDocSchema.parse(added.doc);
        expect(canReviseEvent(doc, added.id, name)).toBe(true);
        expect(doc.sounds.some((s) => s.id === 'event-1-roll')).toBe(ending !== 'counter');
        expect(doc.sounds.some((s) => s.id === 'event-1-counter')).toBe(ending !== 'roll');
        expect(doc.layers.filter((l) => l.type === 'player').every((l) => !l.props.hurt)).toBe(true);
      }
    }
  });

  it('横屏、竖屏和方幅的运镜过程中，双方从头到脚都在取景框里', () => {
    for (const aspect of [16 / 9, 9 / 16, 1]) {
      const width = 1080 * Math.max(1, aspect);
      const height = 1080 / Math.min(1, aspect);
      const plans: EventPlan[] = [
        duel(), { ...duel(), distance: 12, impact: 0.85, knockback: 3.5 },
        { ...duel(), distance: 3, impact: 2.5, knockback: 0.75 }, mine(),
        { ...duel(), distance: 12, impact: 0.85, knockback: 3.5, shield: false,
          pairing: { attack: 'thrust', reverse: true, reach: 1.35, rivalReach: 1.35 },
          stepSpeeds: { dash: 0.5, draw: 1.5, slash: 0.5, guard: 1.5, shove: 0.5, roll: 1.5 } },
        { ...defaultMining(0.25, 'Diamond'), hotbar: { slot: 9, travel: 1.3 }, stepSpeeds: { pickup: 1.5, reward: 0.5, fly: 1.5 } },
      ];
      for (const plan of plans) {
        const doc = resolveDoc(previewEvent(base(), request(plan), { width, height }, 'en', name)!);
        const scene = doc.layers.find((l) => l.type === 'group' && l.scene3d);
        if (scene?.type !== 'group' || !scene.camera?.motion) throw new Error('missing camera');
        const camera = { ...scene.camera, motion: scene.camera.motion };
        for (const player of doc.layers.filter((l) => l.type === 'player')) {
          let worst = { size: 0, at: 0 };
          for (let at = plan.at; at < doc.duration; at += 1 / 30) {
            const view = cameraViewAt(camera, at, height, 0, 0, 0, {});
            const atKey = (p: AnimProp) => propValue(player, p, at, easeEval);
            const angle = (p: AnimProp) => atKey(p) * Math.PI / 180;
            const plane = cameraPlane(view, basis(undefined, { x: atKey('x'), y: atKey('y'), z: atKey('z') }, angle('rotX'), angle('rotY'), angle('rotZ'), player.size));
            for (const x of [-0.24, 0.24]) for (const y of [-1, 0, 1]) {
              const seen = plane.project(x, y);
              const size = Math.max(Math.abs(seen.x) * 2 / width, Math.abs(seen.y) * 2 / height);
              if (size > worst.size) worst = { size, at };
            }
          }
          expect(worst.size, JSON.stringify({ aspect, player: player.id, plan, at: worst.at })).toBeLessThan(1);
        }
      }
    }
  });

  it('已有同前缀的用户图层、手改音效和标记、外加子图层均保留', () => {
    const src = base();
    src.layers[0]!.id = 'event-1-lead';
    const doc = make(duel(), src);
    expect(doc.layers[0]).toEqual(src.layers[0]);
    expect(canReviseEvent(doc, 'event-2', name)).toBe(true);
    const edits = [
      { ...doc, sounds: doc.sounds.map((s) => ({ ...s, at: s.at + 0.15 })) },
      { ...doc, markers: doc.markers?.slice(1) },
      { ...doc, layers: [...doc.layers, LayerSchema.parse({ type: 'null', id: 'outside', name: 'Outside', parent: 'event-2' })] },
    ];
    for (const draft of edits) expect(canReviseEvent(draft, 'event-2', name)).toBe(false);
  });

  it('精确保留半开区间的第一帧，预览在相应动作已经显现时取样', () => {
    for (const plan of [defaultDuel(2 / 30), defaultMining(2 / 30, 'Mine')]) {
      const doc = make(plan);
      expect(doc.layers.find((l) => l.id === 'event-1')?.from).toBe(2 / 30);
      for (const cue of eventCues(plan)) {
        const sample = cuePreviewTime(plan, cue);
        expect(sample).toBeGreaterThanOrEqual(cue.at);
        expect(sample).toBeLessThan(eventEnd(plan));
      }
    }
  });

  it('事件音效可替换或单独静音，标记与动作不受影响，同一类敲击继承编辑', () => {
    const plan = { ...duel(), soundOverrides: { dash: 'demo:run', slash: 'demo:slash', guard: null } };
    const doc = make(plan);
    expect(doc.sounds.find((s) => s.id === 'event-1-dash')).toMatchObject({ sound: 'demo:run' });
    expect(doc.sounds.find((s) => s.id === 'event-1-slash')).toMatchObject({ sound: 'demo:slash' });
    expect(doc.sounds.find((s) => s.id === 'event-1-guard')).toBeUndefined();
    expect(doc.markers?.some((m) => m.id === 'event-1-guard')).toBe(true);
    expect(canReviseEvent(doc, 'event-1', name)).toBe(true);
    const mined = make({ ...mine(), soundOverrides: { tap: 'demo:hit', reward: null } });
    expect(mined.sounds.filter((s) => s.sound === 'demo:hit')).toHaveLength(2);
    expect(mined.sounds.some((s) => s.id === 'event-1-reward')).toBe(false);
    expect(EventInputSchema.safeParse(request({ ...plan, soundOverrides: { draw: 'file:private' } })).success).toBe(false);
    expect(EventInputSchema.safeParse({ ...request(plan), plan: { ...plan, soundOverrides: { typo: 'demo:x' } } }).success).toBe(false);
  });

  it('不改参数直接更新时，保留后来添加的同名音效的声明顺序和工程原文', () => {
    const plan = duel();
    const doc = make(plan);
    doc.sounds.push({ ...doc.sounds[0]!, id: 'extra', at: 3.1 });
    const before = serializeAnimation(doc);
    expect(serializeAnimation(make(plan, doc, 'event-1')) === before).toBe(true);
  });

  it.each(['high', 'middle', 'low'] as const)('格挡时盾牌握点位于两人之间，贴近命中高度 %s', (target) => {
    const plan = { ...duel(), target };
    const doc = resolveDoc(make(plan));
    const hit = doc.layers.find((l) => l.id === 'event-1-guard-fx')!;
    const [left, right] = doc.layers.filter((l) => l.type === 'player');
    const at = hit.from!;
    const point = [Number(hit.props.x), Number(hit.props.y), Number(hit.props.z)] as const;
    for (const model of ['wide', 'slim'] as const) {
      const skin = { source: 'default' as const, model };
      const blade = gripAt({ ...left!, skin }, 'mainHand', at, easeEval);
      const shield = gripAt({ ...right!, skin }, 'offHand', at, easeEval);
      const details = JSON.stringify({ point, model, blade, shield });
      expect(Math.hypot(...shield.map((x, i) => x - point[i]!)), details).toBeLessThan(right!.size * 0.1);
      expect(blade[0], details).toBeLessThan(shield[0]);
      expect(Math.abs(blade[1] - point[1]), details).toBeLessThan(left!.size * 0.12);
    }
  });
});

describe('T-ANIM-EVENTS 命令和历史', () => {
  beforeAll(async () => {
    await initI18n('en');
    for (const c of EVENT_COMMANDS) registerCommand(c);
  });
  it('从命令写入，一步撤销、重做，过期对话框不覆盖', async () => {
    const original = base();
    useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), original), name: null, handle: null });
    useAnimationUi.getState().setInside(null);
    clearHistory();
    const revision = projectRevision();
    const current = () => useProjectStore.getState().template!.animation!.doc;
    const input = { ...request(duel()), revision };
    expect(await dispatch('animArrangeEvent', input)).toEqual({ id: 'event-1' });
    const built = current();
    expect(useAnimationUi.getState().layer).toBe('event-1');
    expect(await dispatch('animArrangeEvent', input)).toEqual({ error: 'changed' });
    expect(current()).toEqual(built);
    undo();
    expect(current()).toEqual(original);
    redo();
    expect(current()).toEqual(built);
  });
  it('在原合成之后插入，整段移除同时处理标记和声音，保留其他内容与时长，并可撤销', async () => {
    const original = base();
    original.markers = [{ id: 'intro', t: 0.1 }];
    original.sounds = [{ id: 'lamp', sound: 'test:lamp', gain: 0.5, at: 0.2 }];
    useProjectStore.getState().reset({ template: sourceFromDoc(draftRef(), original), name: null, handle: null });
    useAnimationUi.getState().setInside(null);
    clearHistory();
    const current = () => useProjectStore.getState().template!.animation!.doc;
    expect(await dispatch('animArrangeEvent', request(defaultDuel(5)))).toEqual({ id: 'event-1' });
    const built = current();
    expect(useTransportStore.getState().time).toBe(5);
    expect(await dispatch('animRemoveEvent', { id: 'event-1', revision: projectRevision() })).toEqual({ id: 'event-1' });
    expect(current()).toEqual({ ...original, duration: built.duration });
    undo();
    expect(current()).toEqual(built);
  });
});
