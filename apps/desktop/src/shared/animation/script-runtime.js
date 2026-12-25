// 动画脚本在引擎 Worker 里的宿主（docs/animation-editor.md 第 15 节）。原文嵌进生成的 template.js，和 formula.js 一样去掉 export。
// 这里只管脚本看得见的那些名字；图层怎么读写由 runtime.template.js 经 env 给出。

/** 顶层代码、每一帧各自最多循环和调用这么多次。按次数停，所以在哪台机器上都停在同一处 */
export const SCRIPT_TICKS = 2_000_000;
/** 玩家、生物的副本最多几份 */
export const SCRIPT_MAX_CLONES = 64;
const SCRIPT_LOGS = 50;
const SCRIPT_CAMERA_PROPS = ['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'fov'];

/** 顶层声明的东西冻住：onFrame 里改它们就会记着上一帧 */
function freezeScriptState(values) {
  // 脚本把 Array 这类自带的东西存进变量时不能冻：引擎也在用
  const builtins = [Array, Object, Map, Set, JSON, Number, String, Boolean, Symbol, BigInt, RegExp, Error, TypeError, RangeError, Float32Array, Float64Array, Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array, Int32Array, Uint32Array];
  const seen = new Set(builtins.flatMap((b) => (b.prototype ? [b, b.prototype] : [b])));
  const refuse = () => {
    throw new TypeError('values declared outside onFrame cannot be changed inside it, because every frame must depend only on t; create a new one inside onFrame instead');
  };
  const visit = (v) => {
    if ((typeof v !== 'object' && typeof v !== 'function') || v === null || seen.has(v) || ArrayBuffer.isView(v)) return;
    seen.add(v);
    if (v instanceof Map || v instanceof Set) {
      for (const [k, x] of v.entries()) {
        visit(k);
        visit(x);
      }
      for (const name of ['set', 'add', 'delete', 'clear']) if (name in v) Object.defineProperty(v, name, { value: refuse });
    }
    if (Object.isFrozen(v) && !Array.isArray(v)) return;
    Object.freeze(v);
    for (const key of Reflect.ownKeys(v)) {
      const d = Object.getOwnPropertyDescriptor(v, key);
      if (d && 'value' in d) visit(d.value);
    }
  };
  for (const v of values) visit(v);
}

/** 键相同结果就相同的随机：[0, 1)。数按它的两个 32 位取，不同机器结果一致 */
const hashFloat = new Float64Array(1);
const hashInts = new Uint32Array(hashFloat.buffer);
function scriptRandom(seed, keys) {
  let h = seed ^ 0x9e3779b9;
  const mix = (n) => {
    h = Math.imul(h ^ n, 0x85ebca6b);
    h ^= h >>> 13;
  };
  for (const key of keys) {
    if (typeof key === 'number') {
      hashFloat[0] = key + 0;
      mix(hashInts[0]);
      mix(hashInts[1]);
    } else {
      const s = String(key);
      for (let i = 0; i < s.length; i++) mix(s.charCodeAt(i));
      mix(s.length + 0x10000);
    }
  }
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

export function createScriptHost(factory, env) {
  const logs = [];
  const frames = [];
  /** setup：顶层代码；frame：onFrame 里 */
  let phase = 'setup';
  const show = (v) => {
    if (typeof v === 'string') return v;
    if (typeof v === 'number') return String(Math.round(v * 1e4) / 1e4);
    try {
      return JSON.stringify(v) ?? String(v);
    } catch {
      return String(v);
    }
  };
  const number = (v, what) => {
    if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`${what} must be a finite number, got ${show(v)}`);
    return v;
  };
  const onlyInFrame = (what) => {
    if (phase !== 'frame') throw new Error(`${what} can only be set inside onFrame`);
  };
  const onlyAtTop = (what) => {
    if (phase !== 'setup') throw new Error(`${what} must be called at the top of the script, not inside onFrame`);
  };

  // 一组相同的属性共用一个原型：4096 份副本也只建一次读写函数
  const LAYER = Symbol('layer');
  const COPY = Symbol('copy');
  const prototypes = new Map();
  function prototypeOf(props) {
    const id = props.join();
    let proto = prototypes.get(id);
    if (proto) return proto;
    const known = new Set(props);
    const check = (prop) => {
      if (!known.has(prop)) throw new TypeError(`this layer has no property "${String(prop)}" to animate; it has ${props.join(', ')}`);
    };
    proto = {
      at(prop, t) {
        check(prop);
        return env.readAt(this[LAYER], prop, number(t, 'time'));
      },
      set(values) {
        for (const key of Object.keys(values)) {
          check(key);
          this[key] = values[key];
        }
        return this;
      },
    };
    for (const prop of props) {
      Object.defineProperty(proto, prop, {
        enumerable: true,
        get() {
          return phase === 'setup' ? env.readAt(this[LAYER], prop, 0) : env.read(this[LAYER], prop, this[COPY]);
        },
        set(v) {
          onlyInFrame(prop);
          env.write(this[LAYER], prop, this[COPY], number(v, `${this.id}.${prop}`));
        },
      });
    }
    prototypes.set(id, proto);
    return proto;
  }

  const cameras = new Map();
  function cameraOf(layer) {
    let handle = cameras.get(layer);
    if (handle) return handle;
    const lens = env.camera(layer);
    if (!lens) throw new Error(layer < 0 ? 'this animation has a flat camera; switch it to perspective to move it from the script' : 'this layer has no camera of its own');
    handle = {
      lookAt(x, y, z) {
        onlyInFrame('the camera');
        if (typeof x === 'object' && x !== null && x[LAYER] !== undefined) lens.lookAtLayer(x[LAYER], x[COPY]);
        else lens.lookAt(number(x, 'x'), number(y, 'y'), number(z ?? 0, 'z'));
      },
      set(values) {
        for (const key of Object.keys(values)) {
          if (!SCRIPT_CAMERA_PROPS.includes(key)) throw new TypeError(`the camera has no property "${key}"; it has ${SCRIPT_CAMERA_PROPS.join(', ')}`);
          handle[key] = values[key];
        }
        return handle;
      },
    };
    for (const prop of SCRIPT_CAMERA_PROPS) {
      Object.defineProperty(handle, prop, {
        enumerable: true,
        get: () => lens.read(prop),
        set: (v) => {
          onlyInFrame('the camera');
          lens.write(prop, number(v, `camera.${prop}`));
        },
      });
    }
    cameras.set(layer, Object.freeze(handle));
    return handle;
  }

  function handleOf(layer, copy, index, count, info, props) {
    const h = Object.create(prototypeOf(props));
    h[LAYER] = layer;
    h[COPY] = copy;
    h.id = info.id;
    h.name = info.name;
    h.index = index;
    h.count = count;
    if (copy < 0) Object.defineProperty(h, 'camera', { get: () => cameraOf(layer) });
    return Object.freeze(h);
  }
  const single = env.layers.map((l, i) => handleOf(i, -1, 0, 1, l, l.props));
  const byKey = new Map();
  // 同名时取第一个，编号优先于名字
  env.layers.forEach((l, i) => {
    if (!byKey.has(l.name)) byKey.set(l.name, i);
  });
  env.layers.forEach((l, i) => byKey.set(l.id, i));
  const indexOf = (key) => {
    if (typeof key === 'object' && key !== null && key[LAYER] !== undefined) return key[LAYER];
    const i = byKey.get(key);
    if (i === undefined) throw new Error(`there is no layer "${String(key)}"; layers: ${env.layers.slice(0, 20).map((l) => l.id).join(', ')}${env.layers.length > 20 ? ', …' : ''}`);
    return i;
  };
  const globs = new Map();
  const glob = (pattern) => {
    let re = globs.get(pattern);
    if (!re) globs.set(pattern, (re = new RegExp(`^${String(pattern).replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`)));
    return re;
  };

  const copied = new Set();
  function copies(key, count, options = {}) {
    onlyAtTop('copies()');
    const layer = indexOf(key);
    const info = env.layers[layer];
    if (copied.has(layer)) throw new Error(`copies("${info.id}") is already used in this script`);
    if (count !== undefined && (!Number.isInteger(count) || count < 1)) throw new TypeError(`the number of copies must be a whole number from 1, got ${show(count)}`);
    const extra = Object.keys(options).find((k) => k !== 'delay' && k !== 'blocks');
    if (extra) throw new TypeError(`copies() has no option "${extra}"; it takes delay and blocks`);
    const { delay, blocks } = options;
    if (blocks !== undefined && (!Array.isArray(blocks) || blocks.length === 0 || blocks.length > 64 || !blocks.every((b) => typeof b === 'string'))) throw new TypeError('blocks must be a list of 1 to 64 block ids');
    const delayOf = (n) =>
      delay === undefined ? null : Array.from({ length: n }, (_, i) => {
        const d = number(typeof delay === 'function' ? delay(i) : delay * i, 'delay');
        if (d < 0) throw new RangeError('delay must not be negative');
        return d;
      });
    const made = env.copies(layer, count, { delays: count === undefined ? null : delayOf(count), blocks: blocks ? blocks.map(String) : null });
    if (count === undefined && delay !== undefined) throw new TypeError('delay needs the number of copies');
    copied.add(layer);
    return made.map((c, i) => handleOf(c.layer, c.copy, i, made.length, info, c.props));
  }

  const declared = new Map();
  function param(key, fallback, options = {}) {
    onlyAtTop('param()');
    if (declared.has(key)) return declared.get(key);
    let v = env.values[key];
    if (typeof v !== typeof fallback) v = fallback;
    if (typeof v === 'number') v = Math.min(options.max ?? Infinity, Math.max(options.min ?? -Infinity, v));
    if (options.options && !options.options.includes(v)) v = fallback;
    declared.set(key, v);
    return v;
  }

  const clamp = (v, min = 0, max = 1) => Math.min(Math.max(min, max), Math.max(Math.min(min, max), v));
  const math = Object.create(null);
  for (const key of Object.getOwnPropertyNames(Math)) math[key] = Math[key];
  math.random = () => {
    throw new Error('Math.random() gives different values on every render; use random(key) instead');
  };
  const eased = (e) => (e === undefined ? null : typeof e === 'function' ? e : env.ease.from(e));
  const names = {
    layer: (key) => single[indexOf(key)],
    layers: (pattern = '*') => single.filter((h) => glob(pattern).test(h.id) || glob(pattern).test(h.name)),
    copies,
    onFrame(fn) {
      onlyAtTop('onFrame()');
      if (typeof fn !== 'function') throw new TypeError('onFrame() needs a function, for example onFrame((t) => { … })');
      if (frames.length >= 16) throw new Error('a script can use onFrame() at most 16 times');
      frames.push(fn);
    },
    param,
    params: env.params,
    random: (...keys) => scriptRandom(env.seed, keys),
    randomRange: (min, max, ...keys) => min + (max - min) * scriptRandom(env.seed, keys),
    noise: (x, y = 0, key = '') => env.noise(x, y, key),
    ease: env.ease,
    segment(t, from, to, easing) {
      const p = to === from ? Number(t >= to) : clamp((t - from) / (to - from));
      const f = eased(easing);
      return f ? f(p) : p;
    },
    clamp,
    lerp: (a, b, p) => a + (b - a) * p,
    remap: (v, a, b, c, d) => (b === a ? c : c + ((v - a) / (b - a)) * (d - c)),
    smoothstep(from, to, v) {
      const p = to === from ? Number(v >= to) : clamp((v - from) / (to - from));
      return p * p * (3 - 2 * p);
    },
    duration: env.duration,
    cutTime: env.cutTime,
    stage: Object.freeze({ width: env.stage.width, height: env.stage.height }),
    log(...values) {
      if (logs.length < SCRIPT_LOGS) logs.push(values.map(show).join(' ').slice(0, 500));
    },
    Math: Object.freeze(math),
  };
  // 只在脚本真的用到镜头时才要求透视
  Object.defineProperty(names, 'camera', {
    get: () => new Proxy({}, { get: (_o, k) => cameraOf(-1)[k], set: (_o, k, v) => Reflect.set(cameraOf(-1), k, v) }),
  });

  const program = factory({
    names,
    none: {},
    stop(line) {
      throw new Error(`stopped after ${SCRIPT_TICKS} steps at line ${line}: a loop does not end, or does too much work for one frame`);
    },
    freeze: freezeScriptState,
  });
  const { refill, run } = program;
  refill(SCRIPT_TICKS);
  run();
  phase = 'frame';
  return {
    logs,
    frame(t) {
      refill(SCRIPT_TICKS);
      for (const fn of frames) fn(t);
    },
  };
}
