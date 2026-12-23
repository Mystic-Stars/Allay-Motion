// .bbmodel 的读取、Molang 和动作求值（docs/model-editor.md 9，T-MDL-1 至 T-MDL-4）
import { describe, expect, it } from 'vitest';
import { compileMolang, createModelAnimator, ModelDataSchema, ModelFileError, MODEL_LIMITS, MolangError, parseBbmodel, rotateZyx, type ModelData } from '../../packages/assets/src/index';
import { REFERENCE, referenceModel, robotModel, type BbFile } from './helpers/bbmodel-fixtures';

type V3 = [number, number, number];
const read = (m: unknown) => parseBbmodel(JSON.stringify(m));
const failure = (text: string) => {
  try {
    parseBbmodel(text);
  } catch (error) {
    if (error instanceof ModelFileError) return `${error.code}|${error.detail}`;
    throw error;
  }
  return 'ok';
};

/** 每个元素的顶点：[x, y, z, u, v]，按动作的那一秒摆好 */
function vertices(data: ModelData, time: number | null): number[][] {
  const pose = time === null ? null : createModelAnimator(data).pose('wave', time);
  return data.parts.flatMap((p) => p.faces.flatMap((f) => f.points.map((q, i) => {
    let at = rotateZyx(q.map((v, k) => v * p.scale[k]!) as V3, p.rotation).map((v, k) => v + p.origin[k]!) as V3;
    for (let b = p.bone; b >= 0; b = data.bones[b]!.parent) {
      const bone = data.bones[b]!;
      const m = pose?.get(b) ?? { rotation: [0, 0, 0], position: [0, 0, 0], scale: [1, 1, 1] };
      at = rotateZyx(at.map((v, k) => v * m.scale[k]!) as V3, bone.rotation.map((v, k) => v + m.rotation[k]!) as V3).map((v, k) => v + bone.origin[k]! + m.position[k]!) as V3;
    }
    return [...at, ...f.uv[i]!];
  })));
}

describe('T-MDL-1 读 .bbmodel', () => {
  it('顶点位置和 UV 同 Blockbench：静止，和动作里的五个时刻', () => {
    const { data, issues } = read(referenceModel());
    expect(issues).toEqual([]);
    expect(data.bones.map((b) => [b.name, b.parent])).toEqual([['body', -1], ['arm', 0]]);
    for (const [when, expected] of Object.entries(REFERENCE)) {
      const mine = vertices(data, when === 'rest' ? null : Number(when));
      for (const want of expected) {
        const off = Math.min(...mine.map((v) => Math.max(...v.map((x, i) => Math.abs(x - want[i]!)))));
        expect(off, `${when} ${want.join(',')}`).toBeLessThan(2e-4);
      }
    }
  });

  it('旧格式：4.x 的骨骼写在 outliner 里，5.0 以前位移的 x、旋转的 x 和 y 存反号', () => {
    const now = referenceModel();
    const old = structuredClone(now) as BbFile;
    old.meta.format_version = '4.10';
    const [body, arm] = old.groups!;
    old.outliner = [{ ...body, children: [{ ...arm, children: ['b', 'c'] }, 'a', 'm'] }];
    delete old.groups;
    const a = read(now).data;
    const b = read(old).data;
    expect(vertices(b, null)).toEqual(vertices(a, null));
    const at = (d: ModelData) => createModelAnimator(d).pose('wave', 1).get(0)!.position;
    expect(at(b)).toEqual([-at(a)[0], at(a)[1], at(a)[2]]);
  });

  it('坏文件说清楚错在哪里', () => {
    const edit = (fn: (m: BbFile) => void) => {
      const m = robotModel();
      fn(m);
      return failure(JSON.stringify(m));
    };
    expect(failure('{')).toBe('not-json|');
    expect(failure('[]')).toMatch(/^not-model/);
    expect(failure('{"elements":[]}')).toMatch(/^not-model/);
    expect(edit((m) => { m.meta.format_version = '6.0'; })).toMatch(/^too-new\|.*6/);
    expect(edit((m) => { m.elements[0]!.from = [0, 'x', 0]; })).toMatch(/^invalid\|.*elements/);
    expect(edit((m) => { m.textures[0]!.source = 'data:image/png;base64,AAAA'; })).toMatch(/^bad-texture\|.*body\.png/);
    expect(edit((m) => { m.elements = Array.from({ length: MODEL_LIMITS.elements + 1 }, () => m.elements[0]!); })).toMatch(/^limit\|elements 4097/);
  });

  it('不支持的内容列出来，不静默丢掉', () => {
    const m = robotModel();
    m.elements.push({ type: 'locator', uuid: 'hook', name: 'hook', position: [0, 0, 0] });
    m.textures[1]!.render_mode = 'layered';
    (m.animations![0]!.animators as Record<string, unknown>).effects = { type: 'effect', name: 'effects', keyframes: [{ channel: 'sound', time: 0, data_points: [{ effect: 'x' }] }] };
    (m.elements[0]!.faces as Record<string, { texture: number | null }>).north!.texture = 7;
    const codes = read(m).issues.map((i) => i.code);
    expect(codes).toEqual(expect.arrayContaining(['element', 'texture-layered', 'animator', 'untextured']));
    expect(read(m).issues.find((i) => i.code === 'element')).toMatchObject({ count: 1, names: ['locator'] });
  });

  it('读出来的样子能再过一遍引擎的校验', () => {
    const { data, images } = read(robotModel());
    expect(ModelDataSchema.parse(structuredClone(data))).toEqual(data);
    expect(images).toHaveLength(2);
    expect(data.textures.map((t) => t.mode)).toEqual(['default', 'emissive']);
    expect(data.bounds).toEqual({ min: [-7, 0, -4.1], max: [7, 26, 4] });
  });
});

describe('T-MDL-2 Molang 是受限的求值', () => {
  it('算术、比较、三元、角度制的数学函数、动作时间', () => {
    const at = (s: string, t = 0) => compileMolang(s).evaluate(t);
    expect(at('1 + 2 * 3 - 4 / 2')).toBe(5);
    expect(at('math.sin(90) + Math.COS(0)')).toBeCloseTo(2);
    expect(at('query.anim_time * 10', 1.5)).toBe(15);
    expect(at('q.anim_time > 1 ? 7 : -7', 2)).toBe(7);
    expect(at('math.clamp(12, 0, 10)')).toBe(10);
    expect(at('1 / 0')).toBe(0);
  });

  it('随机数、变量和没见过的名字按 0 算并记下来；写不通的、太长太深的报错；够不到任何全局对象', () => {
    for (const s of ['math.random(0, 10)', 'variable.speed', 'query.ground_speed', 'constructor', 'globalThis', 'this.x']) {
      const e = compileMolang(s);
      expect(e.evaluate(1), s).toBe(0);
      expect(e.unsupported.length, s).toBeGreaterThan(0);
    }
    for (const s of ['1 +', '(1', 'a = 2', "'text'", 'x[0]', '`1`', '('.repeat(200) + '1' + ')'.repeat(200), '1+'.repeat(600) + '1']) expect(() => compileMolang(s), s.slice(0, 20)).toThrow(MolangError);
  });
});

describe('T-MDL-3 动作的时间', () => {
  const animator = createModelAnimator(read(robotModel()).data);
  it('循环取余，播放一次播完回到静止，停在最后；可以另外指定', () => {
    expect(animator.names).toEqual(['walk', 'wave']);
    expect(animator.clock('walk', 2.25)).toBeCloseTo(0.25);
    expect(animator.clock('wave', 1.5)).toBe(1.5);
    expect(animator.clock('wave', 1.6)).toBeNull();
    expect(animator.clock('wave', 1.6, 'hold')).toBe(1.5);
    expect(animator.clock('wave', 1.75, 'loop')).toBeCloseTo(0.25);
    expect(animator.clock('walk', -0.1)).toBeNull();
    expect(animator.clock('nope', 1)).toBeNull();
  });

  it('同一时刻总是同一姿势，和取的先后无关', () => {
    const at = (t: number) => JSON.stringify([...animator.pose('walk', t)]);
    const first = [0.1, 0.5, 0.9].map(at);
    expect([0.9, 0.1, 0.5].map(at)).toEqual([first[2], first[0], first[1]]);
  });
});
