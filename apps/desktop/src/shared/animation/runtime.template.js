/* global motionCycleTime, motionChannels, mixMotionValue */
/* global cameraCutIndex */
// 动画文档的解释器（docs/animation-editor.md 第 4 节）。这个文件以文本原样嵌进生成的 template.js（compile.ts），
// 在引擎 Worker 里和任何模板一样运行：只用 ctx 给的公开接口，不 import，不读真实时间，不用 Math.random（硬性规则 2、3、5）。
// update(t) 不分配内存：所有对象在 setup 里建好，每帧只按 t 插值、写矩阵和不透明度。
// 改这里要同时看 schema.ts 的格式和 tests/unit/T-ANIM-1.animation-doc.test.ts（T-ANIM-2 部分）。

/**
 * 把绑定到参数的值换成取值（第 2 版）。规则与 shared/animation/resolve.ts 的 resolveDoc 相同（T-ANIM-11 核对）：
 * {"$param": 键} 换成 ctx.params 里的值（没有就是参数的默认值）；整段时长绑定到 duration 参数时所有时刻等比伸缩。
 * @param {any} doc
 * @param {Record<string, unknown>} values
 */
function resolveAnimation(doc, values) {
  const params = new Map((doc.params || []).map((p) => [p.key, p]));
  const isRef = (x) => typeof x === 'object' && x !== null && !Array.isArray(x) && typeof x.$param === 'string';
  const valueOf = (p) => {
    const v = values[p.key];
    if (p.type === 'video') {
      // null 是显式清空，不能落回非空的默认视频。与 VideoValueSchema 同步。
      if (v === null) return null;
      return typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 4 && typeof v.id === 'string' &&
        /^[0-9a-f]{64}$/.test(v.id) && typeof v.loop === 'boolean' && Number.isFinite(v.offset) && Number.isFinite(v.speed) ? v : p.default;
    }
    if (v === undefined || v === null) return p.default;
    if (p.type === 'number' || p.type === 'duration') return typeof v === 'number' && Number.isFinite(v) ? Math.min(p.max, Math.max(p.min, v)) : p.default;
    if (p.type === 'font') return typeof v === 'object' && !Array.isArray(v) && typeof v.family === 'string' ? v : p.default;
    if (p.type === 'skin') {
      if (typeof v !== 'object' || Array.isArray(v) || (v.model !== 'wide' && v.model !== 'slim')) return p.default;
      const keys = Object.keys(v);
      if (!keys.includes('source') || !keys.includes('model')) return p.default;
      if (v.source === 'default' && keys.length === 2) return v;
      if (v.source === 'preset' && keys.length === 3 && keys.includes('texture') && typeof v.texture === 'string' && /^(?:[a-z][a-z0-9_-]{0,31}:skin\/[a-z][a-z0-9_-]{0,31}|minecraft:entity\/player\/(?:wide|slim)\/[a-z]{1,31})$/.test(v.texture)) return v;
      return v.source === 'user' && keys.length === 3 && keys.includes('id') && typeof v.id === 'string' && /^[0-9a-f]{64}$/.test(v.id) ? v : p.default;
    }
    return typeof v === 'string' && v !== '' ? v : p.default;
  };
  const sub = (x) => {
    if (isRef(x)) {
      const p = params.get(x.$param);
      return p ? valueOf(p) : undefined;
    }
    if (Array.isArray(x)) return x.map(sub);
    if (typeof x === 'object' && x !== null) {
      const o = {};
      for (const k of Object.keys(x)) if (x !== doc || k !== 'params') o[k] = sub(x[k]);
      return o;
    }
    return x;
  };
  const out = sub(doc);
  let scale = 1;
  if (isRef(doc.duration)) {
    const p = params.get(doc.duration.$param);
    if (p && p.type === 'duration' && p.default > 0) scale = out.duration / p.default;
  }
  if (scale !== 1) {
    if (out.cutTime !== null && out.cutTime !== undefined) out.cutTime *= scale;
    for (const s of out.sounds || []) {
      s.at *= scale;
      for (const k of ['duration', 'fadeIn', 'fadeOut']) if (typeof s[k] === 'number') s[k] *= scale;
      for (const key of s.gainKeys || []) key.t *= scale;
    }
    const stretch = (camera) => {
      if (!camera || !camera.motion) return;
      for (const key of camera.motion.keys) key.t *= scale;
      const d = camera.motion.drift;
      if (d) for (const k of ['from', 'to', 'fadeIn', 'fadeOut']) if (d[k] !== undefined) d[k] *= scale;
    };
    stretch(out.camera);
    for (const l of out.layers || []) {
      stretch(l.camera);
      if (l.shots) {
        for (const c of l.shots.cameras) stretch(c.camera);
        for (const cut of l.shots.cuts) cut.t *= scale;
      }
      if (typeof l.from === 'number') l.from *= scale;
      if (typeof l.to === 'number') l.to *= scale;
      if (typeof l.offset === 'number') l.offset *= scale;
      if (typeof l.length === 'number') l.length *= scale;
      if (l.shatter) l.shatter.at *= scale;
      for (const o of l.overlays || []) {
        o.at *= scale;
        o.length *= scale;
        for (const p in o.tracks) for (const k of o.tracks[p]) k.t *= scale;
      }
      for (const o of l.motionClips || []) {
        for (const p of ['at', 'length', 'fadeIn', 'hold', 'fadeOut']) o[p] *= scale;
        for (const p in o.tracks) for (const k of o.tracks[p]) k.t *= scale;
      }
      if (l.remap && Array.isArray(l.remap.keys)) for (const k of l.remap.keys) [k.t, k.v] = [k.t * scale, k.v * scale];
      for (const p of Object.keys(l.props || {})) {
        const tr = l.props[p];
        if (tr && typeof tr === 'object' && Array.isArray(tr.keys)) for (const k of tr.keys) k.t *= scale;
      }
    }
  }
  return out;
}

// 这个文件单独看时 createAnimation 没有被用到：生成的 template.js 在它后面调用它（compile.ts）
/**
 * @param {import('./template-api').SetupContext} ctx
 * @param {any} doc 已按 AnimationDocSchema 校验过的动画文档
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function createAnimation(ctx, source, cameraViewAt, roles, roleDefaults, fx, parseFormula, evalFormula, facingTable, facingAt, scriptFactory, createScriptHost) {
  const { THREE, scene } = ctx;
  const doc = resolveAnimation(source, ctx.params || {});
  const PROPS = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'stretch', 'opacity', 'progress', 'facing', 'draw', 'blur', 'glow', 'brightness', 'contrast', 'hue', 'saturation', 'tint', 'shadow', 'emission', 'intensity', 'colorMix', 'sky', 'skyMix', 'halo', 'haloMix', 'clouds', 'cloudShift', 'fog', 'focus', 'aperture', 'bloom', 'motes', 'ao', 'edge', 'shine', 'reflect', 'lines', 'bevel', 'shafts', 'exposure', 'warmth', 'vignette', 'ik', 'goalX', 'goalY', 'goalZ', 'pole', 'open', 'crack', 'slack', 'amount'];
  const DEFAULTS = { x: 0, y: 0, z: 0, rotX: 0, rotY: 0, rotZ: 0, scale: 1, scaleX: 1, scaleY: 1, scaleZ: 1, stretch: 1, opacity: 1, progress: 0, facing: 1, draw: 1, slack: 0.1, amount: 1, blur: 0, glow: 0, brightness: 0, contrast: 0, hue: 0, saturation: 0, tint: 0, shadow: 0, emission: 0, intensity: 1, colorMix: 0, sky: 1, skyMix: 0, halo: 1, haloMix: 0, clouds: 0.4, cloudShift: 0, fog: 0.8, focus: 0, aperture: 8, bloom: 0.5, motes: 4, ao: 1, edge: 1, shine: 1, reflect: 1, lines: 1, bevel: 1, shafts: 1, exposure: 0, warmth: 0, vignette: 0, ik: 1, goalX: 0, goalY: 0, goalZ: 0, pole: 0, open: 0, crack: 0 };
  const DEG = Math.PI / 180;
  const duration = doc.duration;

  const lens = doc.camera && doc.camera.type === 'perspective' ? ctx.createStageCamera({ fov: doc.camera.fov }) : null;
  if (lens) ctx.setCamera(lens);

  /** 一条轨道变成 { times, values, eases }；常量只有一个值 */
  function compileTrack(track, fallback) {
    if (typeof track === 'number') return { times: [0], values: [track], eases: [null], hold: [false] };
    if (!track || !Array.isArray(track.keys) || track.keys.length === 0) return { times: [0], values: [fallback], eases: [null], hold: [false] };
    const keys = track.keys;
    return {
      times: keys.map((k) => k.t),
      values: keys.map((k) => k.v),
      eases: keys.map((k) => (k.ease === undefined || k.ease === 'hold' ? null : ctx.ease.from(k.ease))),
      hold: keys.map((k) => k.ease === 'hold'),
      loop: track.loop && keys.length > 1 && keys[keys.length - 1].t > keys[0].t ? track.loop : null,
    };
  }

  /** 离一轮的接缝这么近（秒）就算在接缝上（同 edit.ts） */
  const LOOP_SEAM = 2e-4;

  /** 按 t 求一条轨道的值（首键之前取第一个值，末键之后取最后一个值；有 loop 的一侧折回首尾之间，规则同 edit.ts 的 loopPoint） */
  function sample(tr, t) {
    return tr.linked !== undefined ? tr.linked : sampleOwn(tr, t);
  }
  /** 轨道自己的值，不管链接 */
  function sampleOwn(tr, t) {
    const value = sampleBase(tr, t);
    return tr.motions ? mixMotionValue(tr.motions, value, t) : value;
  }
  function sampleBase(tr, t) {
    const n = tr.times.length;
    let add = 0;
    if (tr.loop) {
      const first = tr.times[0];
      const span = tr.times[n - 1] - first;
      const after = t > first + span;
      const mode = after ? tr.loop.after : t < first ? tr.loop.before : undefined;
      if (mode) {
        const turn = after ? Math.ceil((t - first - LOOP_SEAM) / span) - 1 : Math.floor((t - first + LOOP_SEAM) / span);
        const at = Math.min(span, Math.max(0, t - first - turn * span));
        t = first + (mode === 'pingpong' && turn % 2 !== 0 ? span - at : at);
        if (mode === 'accumulate') add = turn * (tr.values[n - 1] - tr.values[0]);
      }
    }
    if (n === 1 || t <= tr.times[0]) return tr.values[0] + add;
    if (t >= tr.times[n - 1]) return tr.values[n - 1] + add;
    let i = 0;
    while (i < n - 2 && t >= tr.times[i + 1]) i++;
    const a = tr.values[i] + add;
    if (tr.hold[i]) return a;
    const p = (t - tr.times[i]) / (tr.times[i + 1] - tr.times[i]);
    const e = tr.eases[i];
    return a + (tr.values[i + 1] - tr.values[i]) * (e ? e(p) : p);
  }

  // ---- 脚本（docs/animation-editor.md 第 15 节）：顶层代码在建图层之前跑，声明的副本先写进文档 ----
  const BONE_PROPS = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'stretch'];
  const BONE_IK = ['ik', 'goalX', 'goalY', 'goalZ', 'pole'];
  const BLOCK_ONLY = ['open', 'crack'];
  const LIGHT_ONLY = ['intensity', 'colorMix'];
  const LOOK_ONLY = ['sky', 'skyMix', 'halo', 'haloMix', 'clouds', 'cloudShift', 'fog', 'focus', 'aperture', 'bloom', 'motes', 'ao', 'edge', 'shine', 'reflect', 'lines', 'bevel', 'shafts', 'exposure', 'warmth', 'vignette'];
  const FACE = ['eyeX', 'eyeY', 'lidRight', 'lidLeft', 'browRight', 'browLeft', 'browTilt', 'mouthOpen', 'mouthWide', 'smile'];
  /** 副本能单独写的属性 */
  const COPY_PROPS = ['x', 'y', 'z', 'rotX', 'rotY', 'rotZ', 'scale', 'scaleX', 'scaleY', 'scaleZ', 'stretch', 'opacity', 'progress', 'draw'];
  const scripted = doc.script && typeof scriptFactory === 'function' ? scriptOf() : null;
  function scriptOf() {
    // 残影是预览另加的图层，和本尊同名，脚本看不见
    const originals = doc.layers.filter((l) => !l.ghost);
    /** 这种图层有哪些属性，和文档的校验一致（T-ANIM-184 核对） */
    const propsOf = (def) => {
      const { type } = def;
      if (type === 'bone') return [...BONE_PROPS, ...BONE_IK];
      if (type === 'cell') return [...BONE_PROPS, 'opacity', ...BLOCK_ONLY];
      const lacks = new Set(BONE_IK);
      for (const [home, only] of [['block', BLOCK_ONLY], ['light', LIGHT_ONLY], ['group', LOOK_ONLY]]) if (type !== home) for (const p of only) lacks.add(p);
      if (type !== 'fx' || def.kind !== 'rope') lacks.add('slack');
      if (type !== 'fx' || (def.kind !== 'rain' && def.kind !== 'snow')) lacks.add('amount');
      const own = PROPS.filter((p) => !lacks.has(p));
      return type === 'player' ? [...own, ...Object.keys(roleDefaults)] : type === 'entity' ? [...own, ...Object.keys(roleDefaults).filter((p) => !FACE.includes(p))] : own;
    };
    const fallback = (prop) => (DEFAULTS[prop] !== undefined ? DEFAULTS[prop] : roleDefaults[prop]);
    const still = (fov) => ({ curve: 'linear', shake: 0, keys: [{ t: 0, x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0, orbit: 0, fov }] });
    // 脚本要移动的镜头本来没有轨道时，给它一条不动的
    if (/\bcamera\b/.test(doc.script.code)) for (const c of [doc.camera, ...originals.map((l) => l.camera)]) if (c && c.type === 'perspective' && !c.motion) c.motion = still(c.fov);
    const s = {
      host: null,
      /** 图层建好以后才有 */
      live: null,
      /** 图层 id → 每一份晚多少秒、按次序排的方块 */
      plans: new Map(),
      /** 复制器的每一份各自的值：图层 id → 属性 → { values, set } */
      columns: new Map(),
      /** 这一帧写过的轨道 */
      touched: [],
      /** 写过哪些属性：编辑器据此标出来 */
      controlled: new Map(),
      cameras: new Map(),
      originals,
    };
    /** 脚本会不会写这个属性：装载时试跑过的几刻里写过，或者代码里提到了 */
    s.uses = (def, prop) => (s.controlled.get(def.id) || new Set()).has(prop) || new RegExp(`\\b${prop}\\b`).test(doc.script.code);
    s.host = createScriptHost(scriptFactory, {
      layers: originals.map((l) => ({ id: l.id, name: l.name, props: propsOf(l) })),
      duration: doc.duration,
      cutTime: doc.cutTime === undefined ? null : doc.cutTime,
      stage: ctx.stage,
      seed: Math.floor(ctx.random('script').next() * 4294967296),
      params: Object.freeze(Object.fromEntries((source.params || []).map((p) => [p.key, ctx.params && ctx.params[p.key] !== undefined && ctx.params[p.key] !== null ? ctx.params[p.key] : p.default]))),
      values: doc.script.values || {},
      ease: ctx.ease,
      noise: ctx.noise2D,
      read: (i, prop, copy) => s.live.read(originals[i], prop, copy),
      readAt: (i, prop, t) => (s.live ? s.live.readAt(originals[i], prop, t) : sampleOwn(compileTrack(originals[i].props && originals[i].props[prop], fallback(prop)), t)),
      write: (i, prop, copy, value) => s.live.write(originals[i], prop, copy, value),
      camera: (i) => {
        const camera = i < 0 ? doc.camera : originals[i].camera;
        return camera && camera.type === 'perspective' ? s.live ? s.live.camera(i < 0 ? null : originals[i]) : { read: () => 0, write: () => undefined, lookAt: () => undefined, lookAtLayer: () => undefined } : null;
      },
      copies(i, count, { delays, blocks }) {
        const def = originals[i];
        if (['group', 'adjust', 'null', 'light', 'fx', 'bone', 'cell'].includes(def.type)) throw new Error(`a ${def.type} layer cannot be copied`);
        if (def.type === 'structure' && doc.layers.some((d) => d.type === 'cell' && d.parent === def.id)) throw new Error(`layer "${def.id}" has blocks that move on their own, so it cannot be copied`);
        if (def.shatter || (def.type === 'text' && def.chars)) throw new Error(`layer "${def.id}" shatters or animates each character, so it cannot be copied`);
        if (blocks && def.type !== 'block') throw new Error('only block layers take blocks');
        const role = def.type === 'player' || def.type === 'entity';
        const most = role ? 64 : def.type === 'block' ? 4096 : 256;
        if (count > most) throw new Error(`a ${def.type} layer can have at most ${most} copies, not ${count}`);
        if (count === undefined) {
          if (!def.repeat) throw new Error(`layer "${def.id}" has no replicator; say how many copies you want, for example copies("${def.id}", 100)`);
          const r = def.repeat;
          count = r.mode === 'grid' ? r.cols * r.rows * (r.layers || 1) : r.count;
        } else if (def.repeat) throw new Error(`layer "${def.id}" already has a replicator; leave out the number to use its copies`);
        else if (role) {
          // 玩家和生物没有实例画法：接在原来那个后面另建图层
          const clones = Array.from({ length: count - 1 }, (_, k) => ({ ...def, id: `${def.id}~${k + 1}` }));
          doc.layers.splice(doc.layers.indexOf(def) + 1, 0, ...clones);
          const all = [def, ...clones];
          return all.map((d, k) => {
            if (delays) s.plans.set(d.id, { delays: [delays[k]] });
            originals.push(d);
            return { layer: originals.length - 1, copy: -1, props: propsOf(d) };
          });
        } else def.repeat = { mode: 'linear', count, spacing: { x: 0, y: 0, z: 0 }, order: 'index', stagger: 0, seed: 1, ...(blocks && { blocks: blocks.map((id) => ({ id, weight: 1 })) }) };
        s.plans.set(def.id, { delays, cycle: !!blocks });
        s.columns.set(def.id, new Map());
        return Array.from({ length: count }, (_, copy) => ({ layer: i, copy, props: COPY_PROPS }));
      },
    });
    return s;
  }

  const position = new THREE.Vector3();
  const euler = new THREE.Euler();
  const quaternion = new THREE.Quaternion();
  const scaleV = new THREE.Vector3();
  /** 三个方向的缩放：scale、各方向的倍数，和体积不变的挤压拉伸（同 stage-geometry.ts 的 stretchOf） */
  function stretched(v, out) {
    const s = v('scale');
    const k = Math.min(100, Math.max(0.01, v('stretch')));
    const w = 1 / Math.sqrt(k);
    return out.set(s * v('scaleX') * w, s * v('scaleY') * k, s * v('scaleZ') * w);
  }
  /** 交给图层对象的矩阵：世界变换 × 图层自己的大小（大小不传给子图层） */
  const matrix = new THREE.Matrix4();
  const unitM = new THREE.Matrix4();
  const disposables = [];
  // 有图层独显时只画独显的图层和它们的子图层（父级的变换照常起作用）
  let anySolo = doc.layers.some((l) => l.solo === true && !l.referenceOnly && l.type !== 'bone' && l.type !== 'cell');

  /** 编辑器在画面上画贴图时按 userData.layer 找到这个图层，也转它来看背面；多包一层，不动物品自己的变换 */
  function paintable(def, object) {
    const pivot = new THREE.Group();
    pivot.userData.layer = def.id;
    pivot.add(object);
    return pivot;
  }

  /** 图层的染色：乘在贴图和面明暗上，和游戏给皮革、草地上色一样。每次取的方块、物品都有自己的材质 */
  function dye(def, object) {
    if (typeof def.color !== 'string') return object;
    const color = new THREE.Color(def.color);
    const [r, g, b] = [16, 8, 0].map((s) => ((parseInt(def.color.slice(1), 16) >> s) & 255) / 255);
    object.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        const tint = m.uniforms && m.uniforms.tint;
        if (tint && tint.value) tint.value.set(tint.value.x * r, tint.value.y * g, tint.value.z * b);
        else if (m.color) m.color.multiply(color);
      }
    });
    return object;
  }

  /** 把对象里的材质换成自己的副本并打开透明，按图层单独改不透明度（不碰引擎缓存里的共享材质） */
  function ownMaterials(object) {
    const mats = [];
    object.traverse((o) => {
      if (!o.isMesh) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const copies = list.map((m) => {
        const c = m.clone();
        c.transparent = true;
        disposables.push(c);
        mats.push({ material: c, base: typeof m.opacity === 'number' ? m.opacity : 1 });
        return c;
      });
      o.material = Array.isArray(o.material) ? copies : copies[0];
    });
    return mats;
  }

  /**
   * 方块排列（第三轮复制器）：网格的每一格放方块列表里的第几项。与模板 block-wipe / block-fall 的 arrangement.ts 规则相同
   * （T-ANIM-26 核对），这里不能 import，只好再写一份。
   */
  function arrangeCells(arrangement, entries, cols, rows, rng, floors = 1) {
    const count = cols * rows * floors;
    const out = new Array(count).fill(0);
    const n = entries.length;
    if (arrangement === 'random') {
      const total = entries.reduce((a, e) => a + e.weight, 0);
      for (let i = 0; i < count; i++) {
        let x = rng.next() * total;
        let k = n - 1;
        for (let j = 0; j < n; j++) {
          x -= entries[j].weight;
          if (x < 0) {
            k = j;
            break;
          }
        }
        out[i] = Math.max(0, k);
      }
      return out;
    }
    if (n <= 1) return out;
    if (arrangement === 'checker') {
      const shift = Math.floor(n / 2);
      for (let i = 0; i < count; i++) out[i] = ((i % cols) + (Math.floor(i / cols) % rows) * shift + Math.floor(i / (cols * rows)) * shift) % n;
      return out;
    }
    const total = entries.reduce((a, e) => a + e.weight, 0);
    const bandEntry = (band) => {
      if (!(total > 0)) return 0;
      let x = (band + 0.5) % total;
      for (let j = 0; j < n; j++) {
        x -= entries[j].weight;
        if (x < 0) return j;
      }
      return n - 1;
    };
    const cc = (cols - 1) / 2;
    const rc = (rows - 1) / 2;
    // 第三个方向：斜向和同心环把层也算进去，按列、按行时每一层相同
    const fc = (floors - 1) / 2;
    for (let i = 0; i < count; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols) % rows;
      const f = Math.floor(i / (cols * rows));
      let band;
      if (arrangement === 'columns') band = c;
      else if (arrangement === 'rows') band = r;
      else if (arrangement === 'diagonal') band = c + r + f;
      else band = Math.floor((floors > 1 ? Math.hypot(c - cc, r - rc, f - fc) : Math.hypot(c - cc, r - rc)) + 1e-9);
      out[i] = bandEntry(band);
    }
    return out;
  }

  /**
   * 一个图层的每一份：相对图层自己的偏移矩阵、晚开始的秒数、方块列表里的第几项。没有复制器时只有一份（单位矩阵、0、0）。
   * 随机都来自 ctx.random('repeat:<id>:<seed>')，按固定的顺序取，同一份文档每次结果相同。
   */
  /** 名次：按序号、倒序、离中心由近到远（同样远的同一名次）、随机；每一份晚 名次 × stagger 秒 */
  function rankCopies(list, order, stagger, rng) {
    const n = list.length;
    let ranks;
    if (order === 'reverse') ranks = list.map((_, i) => n - 1 - i);
    else if (order === 'center') {
      const levels = [...new Set(list.map((p) => Math.round(p.dist * 1000) / 1000))].sort((a, b) => a - b);
      ranks = list.map((p) => levels.indexOf(Math.round(p.dist * 1000) / 1000));
    } else if (order === 'random') {
      const idx = list.map((_, i) => i);
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        const tmp = idx[i];
        idx[i] = idx[j];
        idx[j] = tmp;
      }
      ranks = new Array(n);
      idx.forEach((v, rank) => (ranks[v] = rank));
    } else ranks = list.map((_, i) => i);
    for (let i = 0; i < n; i++) list[i].delay = ranks[i] * stagger;
  }

  function disposeObject(object) {
    object.traverse((o) => {
      if (!o.isMesh) return;
      o.geometry.dispose();
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    });
  }
  const textOptions = (def, text) => ({ text, size: def.size, color: def.color, shadow: def.shadow, align: 'center', ...(def.font ? { font: def.font } : {}), ...(def.outline ? { outline: def.outline } : {}), ...(def.outline && def.outlineWidth ? { outlineWidth: def.outlineWidth } : {}), ...(def.titleStyle ? { titleStyle: def.titleStyle } : {}) });

  /**
   * 逐字动画（第三轮）：每个字（空格除外）一份，摆在它在整段文字里的位置，按名次错开播放图层自己的动画。
   * 字宽用 ctx.text.create 量（量完就释放）：一个字的宽 w、两个字之间的间隔 = 宽("aa") − 2·宽("a")、
   * 空格的步长 = 宽("a a") − 宽("aa")、行距 = 高("a\na") − 高("a")。与整段排出来的位置可能差半个字体像素。最多 256 个字
   */
  function charCopies(def) {
    const cache = new Map();
    const measure = (text) => {
      let m = cache.get(text);
      if (!m) {
        const o = ctx.text.create(textOptions(def, text));
        m = { w: o.width, h: o.height };
        disposeObject(o.object);
        cache.set(text, m);
      }
      return m;
    };
    const lines = def.text.split('\n').map((l) => Array.from(l));
    const probe = lines.flat().find((c) => c.trim() !== '');
    if (!probe) return [];
    const wp = measure(probe).w;
    const gap = measure(probe + probe).w - 2 * wp;
    const spaceStep = measure(probe + ' ' + probe).w - measure(probe + probe).w;
    const lineStep = lines.length > 1 ? measure(probe + '\n' + probe).h - measure(probe).h : 0;
    const list = [];
    const stepsOf = (chars) => chars.map((c) => (c.trim() === '' ? spaceStep : measure(c).w + gap));
    const widthOf = (chars, steps) => steps.reduce((a, b) => a + b, 0) - (chars.length > 0 && chars[chars.length - 1].trim() !== '' ? gap : 0);
    // 整段的宽是最宽的一行；居中时每行相对整段左边的偏移取整到字体像素（同引擎的位图文字）
    const full = Math.max(0, ...lines.map((chars) => widthOf(chars, stepsOf(chars))));
    lines.forEach((chars, li) => {
      const steps = stepsOf(chars);
      const width = widthOf(chars, steps);
      const left = def.align === 'left' ? 0 : def.align === 'right' ? -width : -full / 2 + Math.floor((full - width) / 2 / def.size + 1e-9) * def.size;
      const y = ((lines.length - 1) / 2 - li) * lineStep;
      let x = left;
      chars.forEach((c, k) => {
        if (c.trim() !== '' && list.length < MAX_CHARS) {
          const offset = new THREE.Matrix4().makeTranslation(x + measure(c).w / 2, y, 0);
          list.push({ offset, delay: 0, block: 0, dist: 0, i: list.length, char: c });
        }
        x += steps[k];
      });
    });
    const n = list.length;
    for (const c of list) c.dist = Math.abs(c.i - (n - 1) / 2);
    rankCopies(list, def.chars.order, def.chars.stagger, ctx.random(`chars:${def.id}:${def.chars.seed}`));
    return list;
  }
  const MAX_CHARS = 256;

  function copiesOf(def) {
    if (def.type === 'text' && def.chars) return charCopies(def);
    const rep = def.repeat;
    if (!rep) return [{ offset: new THREE.Matrix4(), delay: 0, block: 0 }];
    // 共用随机的图层用同一个名字和最前面那个图层的种子。z 和 rotY 另取一串，老工程取到的数不变
    const lead = rep.randomGroup ? doc.layers.find((l) => l.repeat && l.repeat.randomGroup === rep.randomGroup) : def;
    const source = `${rep.randomGroup || def.id}:${lead.repeat.seed}`;
    const rng = ctx.random(`repeat:${source}`);
    const depth = ctx.random(`repeat-depth:${source}`);
    const cols = rep.mode === 'grid' ? rep.cols : rep.count;
    const rows = rep.mode === 'grid' ? rep.rows : 1;
    const floors = (rep.mode === 'grid' && rep.layers) || 1;
    const stepZ = rep.spacing.z || 0;
    const n = cols * rows * floors;
    const list = [];
    for (let i = 0; i < n; i++) {
      const c = i % cols;
      const r = Math.floor(i / cols) % rows;
      let x;
      let y;
      let z = 0;
      let rot = 0;
      let rotY = 0;
      let dist;
      if (rep.mode === 'grid') {
        x = (c - (cols - 1) / 2) * rep.spacing.x;
        y = ((rows - 1) / 2 - r) * rep.spacing.y;
        dist = Math.hypot(c - (cols - 1) / 2, r - (rows - 1) / 2);
        if (floors > 1) {
          const f = Math.floor(i / (cols * rows)) - (floors - 1) / 2;
          z = f * stepZ;
          dist = Math.hypot(dist, f);
        }
      } else if (rep.mode === 'linear') {
        x = i * rep.spacing.x;
        y = i * rep.spacing.y;
        z = i * stepZ;
        dist = Math.abs(i - (n - 1) / 2);
      } else {
        // 一圈：整圈时均匀分 n 份；不到整圈时首尾都放一份
        const step = rep.arc >= 360 ? rep.arc / n : n > 1 ? rep.arc / (n - 1) : 0;
        const a = (90 - i * step) * DEG;
        x = Math.cos(a) * rep.radius;
        y = Math.sin(a) * rep.radius;
        rot = rep.orient ? -i * step : 0;
        dist = i;
      }
      let s = 1;
      if (rep.jitter) {
        x += (rng.next() * 2 - 1) * rep.jitter.x;
        y += (rng.next() * 2 - 1) * rep.jitter.y;
        rot += (rng.next() * 2 - 1) * rep.jitter.rot;
        s *= 1 + (rng.next() * 2 - 1) * rep.jitter.scale;
        z += (depth.next() * 2 - 1) * (rep.jitter.z || 0);
        rotY = (depth.next() * 2 - 1) * (rep.jitter.rotY || 0);
      }
      const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), rot * DEG);
      if (rotY !== 0) turn.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY * DEG));
      const offset = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), turn, new THREE.Vector3(s, s, s));
      list.push({ offset, delay: 0, block: 0, dist, i });
    }
    rankCopies(list, rep.order, rep.stagger, rng);
    if (def.type === 'block' && rep.blocks) {
      const cells = arrangeCells(rep.arrangement || 'random', rep.blocks, cols, rows, rng, floors);
      for (let i = 0; i < n; i++) list[i].block = cells[i];
    }
    return list;
  }

  // ---- 形状（第三轮）：圆角矩形、椭圆、线段；纯色或渐变填充、描边；混合方式（docs/animation-editor.md 4.6）----
  function boxPath(path, w, h, r) {
    const x = -w / 2;
    const y = -h / 2;
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    if (r <= 0) {
      path.moveTo(x, y);
      path.lineTo(x + w, y);
      path.lineTo(x + w, y + h);
      path.lineTo(x, y + h);
      path.lineTo(x, y);
      return path;
    }
    const H = Math.PI / 2;
    path.moveTo(x + r, y);
    path.lineTo(x + w - r, y);
    path.absarc(x + w - r, y + r, r, -H, 0, false);
    path.lineTo(x + w, y + h - r);
    path.absarc(x + w - r, y + h - r, r, 0, H, false);
    path.lineTo(x + r, y + h);
    path.absarc(x + r, y + h - r, r, H, 2 * H, false);
    path.lineTo(x, y + r);
    path.absarc(x + r, y + r, r, 2 * H, 3 * H, false);
    return path;
  }
  /** 形状的轮廓，inset 是往里缩多少（描边的内圈）；缩没了返回 null */
  function outline(def, inset, Ctor) {
    const w = def.width - 2 * inset;
    const h = def.height - 2 * inset;
    if (w <= 0 || h <= 0) return null;
    const p = new Ctor();
    if (def.type === 'ellipse') p.absellipse(0, 0, w / 2, h / 2, 0, Math.PI * 2, false, 0);
    else if (def.type === 'line') boxPath(p, w, h, def.cap === 'round' ? h / 2 : 0);
    else boxPath(p, w, h, (def.radius || 0) - inset);
    return p;
  }
  /** ShapeGeometry 的 uv 是顶点坐标，换成外框里的 0–1（渐变贴图按外框铺） */
  function boxUv(geometry, w, h) {
    const pos = geometry.attributes.position;
    const uv = geometry.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
    uv.needsUpdate = true;
  }
  const hexBytes = (hex) => [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  /** 渐变贴图（sRGB，64×64，按外框铺；线性插值在贴图里做） */
  function gradientTexture(g, w, h) {
    const N = 64;
    const data = new Uint8Array(N * N * 4);
    const a = hexBytes(g.from);
    const b = hexBytes(g.to);
    const ang = g.angle * DEG;
    const dx = Math.cos(ang);
    const dy = Math.sin(ang);
    const half = Math.abs((w / 2) * dx) + Math.abs((h / 2) * dy) || 1;
    for (let j = 0; j < N; j++)
      for (let i = 0; i < N; i++) {
        const x = ((i + 0.5) / N - 0.5) * w;
        const y = ((j + 0.5) / N - 0.5) * h;
        let f = g.type === 'radial' ? Math.hypot(x / (w / 2), y / (h / 2)) : ((x * dx + y * dy) / half + 1) / 2;
        f = Math.min(1, Math.max(0, f));
        const o = (j * N + i) * 4;
        for (let c = 0; c < 3; c++) data[o + c] = Math.round(a[c] + (b[c] - a[c]) * f);
        data[o + 3] = 255;
      }
    const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.ClampToEdgeWrapping;
    tex.needsUpdate = true;
    disposables.push(tex);
    return tex;
  }
  /**
   * 混合方式。画面缓冲是线性、预乘 alpha 的，所以材质改成输出预乘的颜色（premultipliedAlpha），颜色按：
   * 相加 src + dst；相乘 src·dst + dst·(1 − a)；滤色 src·(1 − dst) + dst。alpha 一律按普通叠加（a + dst·(1 − a)）。
   */
  function applyBlend(material, mode) {
    if (!mode || mode === 'normal') return;
    material.premultipliedAlpha = true;
    material.blending = THREE.CustomBlending;
    material.blendEquation = THREE.AddEquation;
    material.blendEquationAlpha = THREE.AddEquation;
    material.blendSrcAlpha = THREE.OneFactor;
    material.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
    if (mode === 'add') {
      material.blendSrc = THREE.OneFactor;
      material.blendDst = THREE.OneFactor;
    } else if (mode === 'multiply') {
      material.blendSrc = THREE.DstColorFactor;
      material.blendDst = THREE.OneMinusSrcAlphaFactor;
    } else {
      material.blendSrc = THREE.OneMinusDstColorFactor;
      material.blendDst = THREE.OneFactor;
    }
    material.needsUpdate = true;
  }
  /**
   * 场景外谁盖住谁只看图层顺序。Three.js 不看父级的 renderOrder（Group 除外），顺序相同时按远近排，所以写到每个网格上；
   * 网格原来的先后（填充、描边）留在小数里。平面图层不写深度，也不和方块、物品比深度；方块和物品之间照旧比
   */
  function orderLayer(holder, index, flat) {
    holder.traverse((o) => {
      if (!o.isMesh) return;
      if (o.renderOrder < index) o.renderOrder = index + o.renderOrder / 1000;
      if (flat) for (const m of Array.isArray(o.material) ? o.material : [o.material]) m.depthTest = false;
    });
  }
  function blendObject(object, mode) {
    if (!mode || mode === 'normal') return;
    object.traverse((o) => {
      if (!o.isMesh) return;
      for (const m of Array.isArray(o.material) ? o.material : [o.material]) applyBlend(m, mode);
    });
  }
  // 遮罩按局部顶点位置计算，填充、描边和九宫格共用同一坐标。先乘透明度，再走材质原有的预乘与混合。
  function applyMask(holder, def) {
    const mask = def.mask;
    if (!mask) return;
    const box = new THREE.Vector4(def.width * mask.x / 100, def.height * mask.y / 100, def.width * mask.width / 200, def.height * mask.height / 200);
    holder.traverse((obj) => {
      if (!obj.isMesh) return;
      const material = obj.material;
      material.customProgramCacheKey = () => 'animation-local-mask';
      material.onBeforeCompile = (shader) => {
        shader.uniforms.maskBox = { value: box };
        shader.uniforms.maskShape = { value: mask.shape === 'ellipse' ? 1 : 0 };
        shader.uniforms.maskFeather = { value: mask.feather / 100 };
        shader.uniforms.maskInvert = { value: mask.invert ? 1 : 0 };
        shader.vertexShader = 'varying vec2 maskPoint;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nmaskPoint = position.xy;');
        shader.fragmentShader = `
          varying vec2 maskPoint;
          uniform vec4 maskBox;
          uniform float maskShape, maskFeather, maskInvert;
        ` + shader.fragmentShader.replace('#include <alphamap_fragment>', `
          #include <alphamap_fragment>
          vec2 qMask = abs((maskPoint - maskBox.xy) / maskBox.zw);
          float radiusMask = mix(max(qMask.x, qMask.y), length(qMask), maskShape);
          float edgeMask = max(maskFeather, max(fwidth(radiusMask), 0.00001));
          float insideMask = 1.0 - smoothstep(1.0 - edgeMask, 1.0, radiusMask);
          diffuseColor.a *= mix(insideMask, 1.0 - insideMask, maskInvert);
        `);
      };
    });
  }
  /** 形状：填充一个网格，有描边时再一个（环形，画在填充上面） */
  /** 描边绘制的分段数：按弧长等分轮廓，最后一段按比例插值，画到哪里与帧率无关 */
  const DRAW_SEGMENTS = 256;
  /** 描边沿轮廓（逆时针，起点同 outline）画出 draw 比例的条带几何：外圈、内圈按相同弧长比例配对 */
  function strokeStrip(def, width) {
    const outer = outline(def, 0, THREE.Path).getSpacedPoints(DRAW_SEGMENTS);
    const innerPath = outline(def, width, THREE.Path);
    const inner = innerPath ? innerPath.getSpacedPoints(DRAW_SEGMENTS) : outer.map(() => new THREE.Vector2(0, 0));
    return pairStrip(outer, inner);
  }
  /** 两条各 DRAW_SEGMENTS + 1 个点的边配成条带，set(d) 只画前 d 比例 */
  function pairStrip(outer, inner) {
    const positions = new Float32Array((DRAW_SEGMENTS + 1) * 2 * 3);
    const index = [];
    for (let i = 0; i < DRAW_SEGMENTS; i++) {
      const a = i * 2;
      // 逆时针（正面朝向相机），否则默认的单面材质会剔除
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setIndex(index);
    const put = (v, p) => {
      positions[v * 3] = p.x;
      positions[v * 3 + 1] = p.y;
      positions[v * 3 + 2] = 0;
    };
    const lerp = (a, b, u) => ({ x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u });
    return {
      geometry,
      set(d) {
        const k = Math.min(1, Math.max(0, d)) * DRAW_SEGMENTS;
        const whole = Math.floor(k);
        const part = k - whole;
        for (let i = 0; i <= whole; i++) {
          put(i * 2, outer[i]);
          put(i * 2 + 1, inner[i]);
        }
        let quads = whole;
        if (part > 1e-9 && whole < DRAW_SEGMENTS) {
          put((whole + 1) * 2, lerp(outer[whole], outer[whole + 1], part));
          put((whole + 1) * 2 + 1, lerp(inner[whole], inner[whole + 1], part));
          quads++;
        }
        geometry.setDrawRange(0, quads * 6);
        geometry.attributes.position.needsUpdate = true;
        geometry.computeBoundingSphere();
      },
    };
  }

  // ---- 自由贝塞尔形状：外框与 shared/animation/path.ts 的 shapeHalf 同规则（T-ANIM-64 核对）----
  function shapeHalf(points) {
    let hw = 1;
    let hh = 1;
    for (const q of points)
      for (const h of [null, q.in, q.out]) {
        hw = Math.max(hw, Math.abs(q.x + (h ? h.x : 0)));
        hh = Math.max(hh, Math.abs(q.y + (h ? h.y : 0)));
      }
    return { hw, hh };
  }
  function shapeCurve(def, Ctor) {
    const p = new Ctor();
    p.moveTo(def.points[0].x, def.points[0].y);
    const count = def.closed ? def.points.length : def.points.length - 1;
    for (let i = 0; i < count; i++) {
      const [, b, c, d] = pathSegment(def, i);
      p.bezierCurveTo(b.x, b.y, c.x, c.y, d.x, d.y);
    }
    return p;
  }
  /** 以曲线为中心线、两侧各 width / 2 的条带；拐角按斜接放宽（最多 4 倍），按弧长等分，draw 从第一个点画起 */
  function centerStrip(def, width) {
    const pts = shapeCurve(def, THREE.Path).getSpacedPoints(DRAW_SEGMENTS);
    const n = pts.length;
    const outer = [];
    const inner = [];
    const normal = (a, b) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy);
      return len > 1e-9 ? { x: -dy / len, y: dx / len } : null;
    };
    for (let i = 0; i < n; i++) {
      const prev = i > 0 ? normal(pts[i - 1], pts[i]) : def.closed ? normal(pts[n - 2], pts[0]) : null;
      const next = i < n - 1 ? normal(pts[i], pts[i + 1]) : def.closed ? normal(pts[0], pts[1]) : null;
      const a = prev || next || { x: 0, y: 1 };
      const b = next || prev || a;
      let mx = a.x + b.x;
      let my = a.y + b.y;
      const ml = Math.hypot(mx, my);
      if (ml < 1e-9) {
        mx = b.x;
        my = b.y;
      } else {
        mx /= ml;
        my /= ml;
      }
      const k = width / 2 / Math.max(0.25, mx * b.x + my * b.y);
      outer.push(new THREE.Vector2(pts[i].x + mx * k, pts[i].y + my * k));
      inner.push(new THREE.Vector2(pts[i].x - mx * k, pts[i].y - my * k));
    }
    return pairStrip(outer, inner);
  }
  /** 自由形状：闭合时填充；有描边时再画一条中心线条带（双面，不受点的顺序影响） */
  function freeShapeMeshes(def, index, holder) {
    const mats = [];
    const { hw, hh } = shapeHalf(def.points);
    const box = { width: hw * 2, height: hh * 2 };
    const material = (color, gradient) => {
      const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(gradient ? '#FFFFFF' : color), transparent: true, depthWrite: false, side: THREE.DoubleSide });
      if (gradient) m.map = gradientTexture(gradient, box.width, box.height);
      applyBlend(m, def.blend);
      disposables.push(m);
      mats.push(m);
      return m;
    };
    if (def.closed) {
      const geometry = new THREE.ShapeGeometry(shapeCurve(def, THREE.Shape), 16);
      if (def.gradient) boxUv(geometry, box.width, box.height);
      disposables.push(geometry);
      const mesh = new THREE.Mesh(geometry, material(def.color, def.gradient));
      mesh.renderOrder = index;
      holder.add(mesh);
    }
    let strip = null;
    if (def.stroke) {
      strip = centerStrip(def, def.stroke.width);
      strip.set(1);
      disposables.push(strip.geometry);
      const mesh = new THREE.Mesh(strip.geometry, material(def.stroke.color, null));
      mesh.renderOrder = index + 0.5;
      holder.add(mesh);
    }
    let lastDraw = 1;
    return {
      box,
      opacity: (o) => {
        for (const m of mats) m.opacity = o;
      },
      draw: (d) => {
        d = Math.min(1, Math.max(0, d));
        if (d === lastDraw || !strip) return;
        lastDraw = d;
        strip.set(d);
      },
    };
  }

  function shapeMeshes(def, index, holder) {
    const mats = [];
    const add = (shape, color, gradient, order) => {
      const geometry = new THREE.ShapeGeometry(shape, 16);
      const material = new THREE.MeshBasicMaterial({ color: new THREE.Color(gradient ? '#FFFFFF' : color), transparent: true, depthWrite: false });
      if (gradient) {
        boxUv(geometry, def.width, def.height);
        material.map = gradientTexture(gradient, def.width, def.height);
      }
      applyBlend(material, def.blend);
      disposables.push(geometry, material);
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = order;
      holder.add(mesh);
      mats.push(material);
      return mesh;
    };
    const stroke = def.type === 'line' ? null : def.stroke;
    const body = add(outline(def, 0, THREE.Shape), def.color, def.gradient, index);
    let ring = null;
    if (stroke) {
      const shape = outline(def, 0, THREE.Shape);
      const inner = outline(def, stroke.width, THREE.Path);
      if (inner) shape.holes.push(inner);
      ring = add(shape, stroke.color, null, index + 0.5);
    }
    // 描边绘制（draw < 1）：线从左端画出；矩形、椭圆的描边沿轮廓画出，填充不变。draw = 1 时用原来的整圈几何
    const full = { body: body.geometry, ring: ring ? ring.geometry : null };
    let strip = null;
    let lastDraw = 1;
    const setDraw = (d) => {
      d = Math.min(1, Math.max(0, d));
      if (d === lastDraw) return;
      lastDraw = d;
      if (def.type === 'line') {
        if (body.geometry !== full.body) body.geometry.dispose();
        if (d >= 1) body.geometry = full.body;
        else {
          const w = def.width * d;
          const p = new THREE.Shape();
          if (w > 0) boxPath(p, w, def.height, def.cap === 'round' ? def.height / 2 : 0);
          const g = new THREE.ShapeGeometry(p, 16);
          g.translate((w - def.width) / 2, 0, 0);
          if (def.gradient) boxUv(g, def.width, def.height);
          body.geometry = g;
        }
      } else if (ring) {
        if (d >= 1) ring.geometry = full.ring;
        else {
          if (!strip) {
            strip = strokeStrip(def, stroke.width);
            disposables.push(strip.geometry);
          }
          strip.set(d);
          ring.geometry = strip.geometry;
        }
      }
    };
    disposables.push({ dispose: () => (def.type === 'line' && body.geometry !== full.body ? body.geometry.dispose() : undefined) });
    return {
      opacity: (o) => {
        for (const m of mats) m.opacity = o;
      },
      draw: setDraw,
    };
  }

  const isRole = (def) => def.type === 'player' || def.type === 'entity';
  // 角色的着色器、装备和动态附层由引擎维护。只对最终合成结果做透明度、混合和遮罩。
  /**
   * 一个整体（角色、结构、三维场景里的物品）怎么按不透明度显示：场景外自己压平成一层，调那一层的不透明度；
   * 三维场景里直接画进场景的深度，不透明度和自发光交给 setSurface
   */
  function presenter(def, surface, stage, tracks, object) {
    if (surface) {
      return (visible, opacity) => {
        surface.object.visible = visible;
        surface.setOpacity(visible ? opacity : 0);
      };
    }
    const state = { opacity: 1, emission: 0 };
    return (visible, opacity, t) => {
      if (!visible) return;
      state.opacity = opacity;
      state.emission = Math.max(0, sample(tracks.emission, t));
      stage.setSurface(object, state);
    };
  }
  /**
   * 复制结构、模型：第一份就是 holder 里原来那个物体（选框、画贴图、摆骨骼都认它），其余由 make 建的一组实例画。
   * pose(i) 把物体摆成第 i 份的姿势，不动的不给。场景外整幅按最不透明的那份合成，其余各份按和它的比例抖动。
   */
  function repeated(def, count, surface, stage, tracks, holder, into, make, pose) {
    let copies;
    try {
      copies = make(count);
    } catch (error) {
      throw new Error(`layer ${def.id}: ${error.message}`, { cause: error });
    }
    // 原来那份不在 copies 里；场景外它要变淡时也由 copies 画，所以每一份都留了位置
    copies.object.userData.layer = def.id;
    into.add(copies.object);
    const drawn = Array.from({ length: count }, () => ({ visible: false, opacity: 0, matrix: new THREE.Matrix4(), t: 0 }));
    const own = { opacity: 1, emission: 0 };
    const rest = { opacity: 1, emission: 0 };
    const draws = drawn.map((c) => ({
      apply: (visible, opacity, m, _draw, t) => {
        c.visible = visible;
        c.opacity = opacity;
        c.matrix.copy(m);
        c.t = t;
      },
    }));
    const first = drawn[0];
    const flush = () => {
      let top = 0;
      for (const c of drawn) if (c.visible) top = Math.max(top, c.opacity);
      const whole = stage ? 1 : top || 1;
      const alone = first.visible && (!!stage || first.opacity === top);
      // 倒着来：物体最后停在第一份的姿势上
      for (let i = count - 1; i >= 0; i--) {
        const c = drawn[i];
        if (c.visible && pose) pose(i, c.t);
        const here = c.visible && (i > 0 || !alone);
        copies.set(i, c.matrix, here ? c.opacity / whole : 0);
      }
      copies.commit();
      holder.visible = alone;
      if (alone) {
        holder.matrix.copy(first.matrix);
        holder.matrixWorldNeedsUpdate = true;
      }
      return top;
    };
    const commit = (t) => {
      const top = flush();
      if (surface) {
        surface.object.visible = top > 0;
        surface.setOpacity(top);
        return;
      }
      own.opacity = first.opacity;
      own.emission = rest.emission = Math.max(0, sample(tracks.emission, t));
      if (first.visible) stage.setSurface(holder, own);
      if (top > 0) stage.setSurface(copies.object, rest);
    };
    return { draws, commit, flush };
  }
  /** 开合写在文档里才算：没写的照方块原来的状态 */
  const declares = (def, prop) => def.props[prop] !== undefined || (def.links !== undefined && def.links[prop] !== undefined);
  /** 建图层时用：脚本可能写的也算。脚本声明的副本没有开合和裂纹 */
  const writes = (def, prop) => declares(def, prop) || (scripted !== null && !scripted.plans.has(def.id) && scripted.uses(def, prop));
  /** 画这一帧时用：脚本这一帧没写，就照方块原来的状态 */
  const given = (def, tracks, prop) => declares(def, prop) || tracks[prop].scripted === true;
  /** 方块格图层换成的样子：只换状态时写 [open=true]，引擎接到原来的方块上 */
  const cellState = (def) => (def.block || '') + stateSuffix(def.state);
  /** 十级裂纹的贴图，第一次用到时取 */
  let cracks = null;
  const crackStages = () => (cracks ??= Promise.all(Array.from({ length: 10 }, (_, i) => ctx.resources.texture(`minecraft:block/destroy_stage_${i}`))));
  /**
   * 方块表面的挖掘裂纹：照游戏的做法，按面的朝向把裂纹贴图平铺上去，颜色 × 裂纹 × 2。乘在画好的画面上，不改方块自己的贴图；
   * 盖在每个网格下面，跟着它们显示、隐藏、转动。在 setup 里建，返回 (0–1, 不透明度) => void
   */
  async function crackOn(object, order) {
    const maps = await crackStages();
    const uniforms = { uCrack: { value: maps[0] }, uAlpha: { value: 1 } };
    const material = new THREE.ShaderMaterial({
      uniforms,
      vertexShader: `
    attribute vec2 crackUv;
    varying vec2 vUv;
    void main() {
      vUv = crackUv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
      // 混合是 目标 × 写出的值 × 2。写进线性的画面时，先把倍数换算过去，看起来和在 sRGB 里乘一样
      fragmentShader: `
    uniform sampler2D uCrack;
    uniform float uAlpha;
    varying vec2 vUv;
    void main() {
      vec4 c = textureGrad(uCrack, fract(vUv), dFdx(vUv), dFdy(vUv));
      if (c.a < 0.1) discard;
      vec3 k = mix(vec3(1.0), sRGBTransferOETF(c).rgb * 2.0, uAlpha);
      if (linearToOutputTexel(vec4(0.5)).r < 0.6) k = pow(k, vec3(2.2));
      gl_FragColor = vec4(k * 0.5, 1.0);
    }`,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -10,
      blending: THREE.CustomBlending,
      blendSrc: THREE.DstColorFactor,
      blendDst: THREE.SrcColorFactor,
      blendSrcAlpha: THREE.ZeroFactor,
      blendDstAlpha: THREE.OneFactor,
    });
    disposables.push(material);
    const under = [];
    object.traverse((o) => o.isMesh && under.push(o));
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    const over = under.map((mesh) => {
      const from = mesh.geometry;
      const at = from.attributes.position;
      const uv = new Float32Array(at.count * 2);
      const n = from.index ? from.index.count : at.count;
      for (let i = 0; i + 2 < n; i += 3) {
        const [p, q, r] = [i, i + 1, i + 2].map((k) => (from.index ? from.index.getX(k) : k));
        a.fromBufferAttribute(at, p);
        b.fromBufferAttribute(at, q).sub(a);
        c.fromBufferAttribute(at, r).sub(a);
        b.cross(c);
        const [x, y, z] = [Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)];
        for (const k of [p, q, r]) {
          uv[k * 2] = x > y && x > z ? at.getZ(k) : at.getX(k);
          uv[k * 2 + 1] = y >= x && y >= z ? at.getZ(k) : at.getY(k);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', at);
      g.setAttribute('crackUv', new THREE.BufferAttribute(uv, 2));
      if (from.index) g.setIndex(from.index);
      disposables.push(g);
      const cover = new THREE.Mesh(g, material);
      cover.frustumCulled = false;
      cover.renderOrder = order + 0.0005;
      // 点选时点到的是下面的方块
      cover.raycast = () => undefined;
      cover.visible = false;
      mesh.add(cover);
      return cover;
    });
    return (value, opacity) => {
      const stage = Math.min(10, Math.floor(value * 10 + 1e-6)) - 1;
      const on = stage >= 0 && opacity > 0;
      for (const m of over) m.visible = on;
      if (!on) return;
      uniforms.uCrack.value = maps[stage];
      uniforms.uAlpha.value = opacity;
    };
  }
  /**
   * 结构里单独动的格子：把方块格图层的属性加到各自那一格上。同一格（门的上下两半算一个）可以有几个，按图层顺序叠加：
   * 位置、旋转相加，缩放、不透明度相乘，换样子和开合以后面的为准。只在图层的可见区间里起作用，出了区间回到原样
   */
  async function cellPoser(def, defs, handle, mesh, index) {
    const cells = new Map();
    defs.forEach((d, i) => {
      const cell = mesh.cells[i];
      if (!cell) {
        ctx.warn(`structure layer ${def.id} has no block at ${d.at.join(', ')}`);
        return;
      }
      if (!cells.has(cell)) cells.set(cell, { cell, layers: [], ids: [] });
      cells.get(cell).layers.push(d.id);
    });
    const groups = [...cells.values()];
    // 碎裂时整个结构的网格里也有这些格子：没碎的时候藏起来
    if (def.shatter)
      for (const g of groups)
        for (let i = 0; i < handle.blockCount; i++) {
          const b = handle.block(i);
          if (g.cell.cells.some(([x, y, z]) => b.x === x && b.y === y && b.z === z)) g.ids.push(i);
        }
    // 半透明要用的数据在 setup 里就建好，update 里不建对象
    for (const g of groups)
      if (def.shatter || defs.some((d) => g.layers.includes(d.id) && writes(d, 'opacity'))) {
        g.cell.set({ opacity: 0.5 });
        g.cell.set();
      }
    for (const g of groups) if (defs.some((d) => g.layers.includes(d.id) && writes(d, 'crack'))) g.crack = await crackOn(g.cell.object, index);
    const own = new Map();
    const still = [0, 0, 0];
    return {
      add: (layer) => own.set(layer.def.id, layer),
      pose(flying) {
        for (const g of groups) {
          const o = g.cell.object;
          o.position.set(0, 0, 0);
          euler.set(0, 0, 0, 'YXZ');
          o.scale.set(1, 1, 1);
          const look = { state: '', open: null, opacity: 1 };
          let crack = 0;
          for (const id of g.layers) {
            const b = own.get(id);
            if (!b) continue;
            const e = b.timed ? 1e-9 : 0;
            if (b.def.hidden === true || b.seen < b.from - e || b.seen >= b.to - e) continue;
            const v = (p) => sample(b.tracks[p], b.time);
            o.position.x += v('x');
            o.position.y += v('y');
            o.position.z += v('z');
            euler.x += v('rotX') * DEG;
            euler.y += v('rotY') * DEG;
            euler.z += v('rotZ') * DEG;
            o.scale.multiply(stretched(v, scaleV));
            look.opacity *= Math.min(1, Math.max(0, v('opacity')));
            if (cellState(b.def)) look.state = cellState(b.def);
            if (given(b.def, b.tracks, 'open')) look.open = v('open');
            if (writes(b.def, 'crack')) crack = v('crack');
          }
          o.quaternion.setFromEuler(euler);
          for (const i of g.ids) if (!flying || look.opacity === 0) mesh.setBlock(i, still, 1, 0);
          if (flying) look.opacity = 0;
          g.cell.set(look);
          if (g.crack) g.crack(crack, look.opacity);
        }
        if (def.shatter) mesh.commit();
      },
    };
  }
  /** 所在场景的“净面”（look.clean）：方块和结构的贴图压掉多少碎噪点，skin 是人物皮肤的。只在装载时读，不能打关键帧 */
  function cleanOf(def, skin = false) {
    const box = doc.layers.find((d) => d.id === containerOf(def));
    return box && box.look && box.look.clean ? box.look.clean[skin ? 'skin' : 'amount'] : 0;
  }
  /** 结构：一格 size 设计单位，原点在底面中心。没选、装不上时不画 */
  async function structureDraw(def, index, surface, stage, tracks, layerCopies, into) {
    const cellDefs = doc.layers.filter((d) => d.type === 'cell' && d.parent === def.id);
    let overBudget = false;
    const handle = def.structure ? await ctx.resources.structure(def.structure, {
      optional: true,
      onBudgetExceeded: (kind, limit) => {
        overBudget = true;
        ctx.warn(`structure ${def.structure} exceeds ${kind} limit ${limit} on layer ${def.id}`);
      },
      shading: !(stage && stage.lit), luminance: !!stage, textures: def.textures, clean: cleanOf(def),
      ...(def.shatter ? { cutaway: true } : {}),
      ...(cellDefs.length > 0 ? { movable: cellDefs.map((d) => ({ at: d.at, ...(cellState(d) ? { states: [cellState(d)] } : {}) })) } : {}),
    }) : null;
    if (!handle) {
      if (def.structure && !overBudget) ctx.warn(`structure ${def.structure} is not available`);
      if (surface) surface.object.visible = false;
      return { draws: layerCopies.map(() => ({ apply: () => undefined })), commit: () => undefined, unit: def.size };
    }
    const mesh = handle.mesh();
    mesh.object.position.set(-handle.size[0] / 2, 0, -handle.size[2] / 2);
    const near = (...kinds) => doc.layers.some((d) => d.type === 'fx' && kinds.includes(d.kind) && containerOf(d) === containerOf(def));
    if (stage && !def.repeat && near('rope')) lands.push({ stage, handle, layer: () => layers[index], offset: new THREE.Matrix4().makeTranslation(-handle.size[0] / 2, 0, -handle.size[2] / 2), into: new THREE.Matrix4(), out: new THREE.Matrix4() });
    if (stage && !def.repeat && near('rain', 'snow')) {
      const [width, , depth] = handle.size;
      const texture = new THREE.DataTexture(handle.tops(), width, depth, THREE.RedFormat, THREE.FloatType);
      texture.needsUpdate = true;
      disposables.push(texture);
      roofs.set(def.id, { stage, texture, area: width * depth * def.size * def.size, layer: () => layers[index], offset: new THREE.Matrix4().makeTranslation(-width / 2, 0, -depth / 2) });
    }
    const cells = cellDefs.length > 0 ? await cellPoser(def, cellDefs, handle, mesh, index) : null;
    const holder = new THREE.Object3D();
    holder.matrixAutoUpdate = false;
    holder.add(paintable(def, mesh.object));
    into.add(holder);
    if (def.repeat) return { ...repeated(def, layerCopies.length, surface, stage, tracks, holder, into, mesh.copies), unit: def.size, content: [{ object: holder }] };
    const present = presenter(def, surface, stage, tracks, holder);
    const broken = def.shatter ? shatterBlocks(def, index, handle, mesh) : null;
    if (broken) {
      // 逐方块的数据在 setup 里就建好，update 里不建对象
      if (handle.blockCount > 0) mesh.setBlock(0, [0, 0, 0], 1);
      mesh.commit();
      mesh.object.updateMatrix();
      mesh.object.traverse((o) => (o.frustumCulled = false));
    }
    const apply = (visible, opacity, m, _draw, t) => {
      const flying = broken && visible ? broken(t, mesh.object.matrix) : null;
      if (flying && flying.gone) visible = false;
      if (cells && visible) cells.pose(flying);
      holder.visible = visible;
      if (flying) holder.matrix.multiplyMatrices(fxBase(layers[index], holder.matrix), flying.frozen);
      else holder.matrix.copy(m);
      holder.matrixWorldNeedsUpdate = true;
      present(visible, opacity, t);
    };
    return { draws: [{ apply }], commit: () => undefined, unit: def.size, content: [{ object: holder }], ...(cells ? { addBone: cells.add } : {}) };
  }
  /** 用户的模型：16 个模型像素 size 设计单位，原点是模型文件的原点。动作从图层的入点开始放。没选、装不上时不画 */
  async function modelDraw(def, index, surface, stage, tracks, layerCopies, into) {
    const handle = def.model ? await ctx.resources.model(def.model, { optional: true }) : null;
    if (!handle) {
      if (def.model) ctx.warn(`model ${def.model} is not available`);
      if (surface) surface.object.visible = false;
      return { draws: layerCopies.map(() => ({ apply: () => undefined })), commit: () => undefined, unit: def.size };
    }
    const holder = new THREE.Object3D();
    holder.matrixAutoUpdate = false;
    // 编辑器在画面上画贴图、改形状时按它找到这个图层，也转它来看背面
    const pivot = new THREE.Object3D();
    pivot.userData.layer = def.id;
    pivot.add(handle.object);
    holder.add(pivot);
    into.add(holder);
    const present = presenter(def, surface, stage, tracks, holder);
    const from = typeof def.from === 'number' ? def.from : 0;
    const play = { animation: def.animation, seconds: 0, ...(def.loop && def.loop !== 'file' ? { loop: def.loop } : {}) };
    const speed = typeof def.speed === 'number' ? def.speed : 1;
    // 骨骼图层：属性加在这块骨骼原来的姿势上，同一块骨骼的几个依次叠加
    const bones = [];
    const addBone = (bone) => {
      if (handle.bones.includes(bone.def.bone)) {
        bones.push(bone);
        reaching = reaching || !!bone.def.ik;
        swaying = swaying || (!!bone.def.sway && !def.repeat && !def.shatter);
      }
      else if (bone.def.bone) ctx.warn(`model layer ${def.id} has no bone named ${JSON.stringify(bone.def.bone)}`);
    };
    /** at 不写时是这一帧；写了是模型所在合成的那个时刻 */
    function posed(at) {
      const out = Object.create(null);
      for (const b of bones) {
        const e = b.timed ? 1e-9 : 0;
        const time = at === undefined ? b.time : at;
        const seen = at === undefined ? b.seen : at;
        if (b.def.hidden === true || seen < b.from - e || seen >= b.to - e) continue;
        const v = (p) => (at === undefined ? sample(b.tracks[p], time) : valueAt(b, p, at));
        const p = out[b.def.bone] || (out[b.def.bone] = { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] });
        p.position[0] += v('x');
        p.position[1] += v('y');
        p.position[2] += v('z');
        p.rotation[0] += v('rotX');
        p.rotation[1] += v('rotY');
        p.rotation[2] += v('rotZ');
        stretched(v, scaleV);
        p.scale[0] *= scaleV.x;
        p.scale[1] *= scaleV.y;
        p.scale[2] *= scaleV.z;
      }
      return out;
    }
    let reaching = false;
    let swaying = false;
    /** 晚一点跟上的骨骼：把模型摆成前面各个时刻的样子，量它们的末端在哪里，写进 play.swing。会改 play 和模型的姿势 */
    const flow = (l, at) => {
      const now = at === undefined ? l.time : at;
      delete play.swing;
      delete play.reach;
      const live = new Map();
      for (const b of bones) {
        const e = b.timed ? 1e-9 : 0;
        const seen = at === undefined ? b.seen : at;
        if (b.def.sway && b.def.hidden !== true && seen >= b.from - e && seen < b.to - e) live.set(b.def.bone, b.def.sway);
      }
      if (live.size === 0) return;
      const stand = (t, exact) => {
        play.seconds = (t - from) * speed;
        play.bones = posed(exact ? at : t);
        handle.setPose(play);
      };
      const spot = (bone, where) => new THREE.Vector3().setFromMatrixPosition(handle.anchor(bone, where));
      stand(now, true);
      const rest = [...live].map(([bone, set]) => ({ bone, set, pivot: spot(bone, 'pivot'), end: spot(bone, 'end') }));
      const world = blocksAt(l, now);
      const inverse = world.clone().invert();
      const down = downIn(inverse);
      const groups = new Map();
      for (const r of rest) {
        const key = `${r.set.lag}/${r.set.bounce}`;
        groups.set(key, [...(groups.get(key) || []), r]);
      }
      const swing = {};
      for (const group of groups.values()) {
        const weights = lagWeights(group[0].set.lag, group[0].set.bounce, 24);
        const points = group.map(() => []);
        for (const { back } of weights) {
          stand(now - back);
          const then = blocksAt(l, now - back);
          group.forEach((r, i) => points[i].push(spot(r.bone, 'end').applyMatrix4(then)));
        }
        group.forEach((r, i) => (swing[r.bone] = swingTo(r.pivot, r.end, trail(weights, r.end.clone().applyMatrix4(world), points[i], CUT * sizeOf(world)).applyMatrix4(inverse), r.set, down)));
      }
      play.swing = swing;
    };
    const place = new THREE.Matrix4();
    /**
     * 有手脚目标的骨骼往哪儿够，写进 play。at 不写时是这一帧；写了是模型所在合成的那个时刻，返回的 goals 只有这一帧的才给编辑器用。
     * 复制出来的一份给 world（它自己的变换）：动作晚开始，但目标取它现在的位置
     */
    const reach = (l, at, world, only) => {
      // 目标可能挂在这个模型自己的骨骼上，算它们时会用到下面的 place：先都算好
      const aims = [];
      for (const b of bones) {
        const e = b.timed ? 1e-9 : 0;
        const time = at === undefined ? b.time : at;
        const seen = at === undefined ? b.seen : at;
        if (!b.def.ik || b.def.hidden === true || seen < b.from - e || seen >= b.to - e || (only && !only.includes(b.def.id))) continue;
        aims.push({ b, time, base: goalBase(l, b.def.ik, world ? undefined : at) });
      }
      if (world) place.copy(world);
      else if (at === undefined) place.copy(l.world);
      else chainAt(l, at, place);
      place.multiply(pivotM.makeScale(l.unit, l.unit, l.unit)).invert();
      play.reach = {};
      const goals = {};
      for (const { b, time, base } of aims) {
        const v = (p) => (at === undefined ? sample(b.tracks[p], time) : valueAt(b, p, at));
        goals[b.def.bone] = { layer: b.def.id, base, point: [v('goalX'), v('goalY'), v('goalZ')] };
        play.reach[b.def.bone] = { point: goalIn(place, base, v('goalX'), v('goalY'), v('goalZ')), weight: v('ik'), pole: v('pole'), ...(b.def.ik.tip ? { tip: b.def.ik.tip } : {}) };
      }
      return goals;
    };
    /** 所有图层都摆好以后再算（目标可能排在后面） */
    const aim = (l) => {
      if (!(reaching || swaying) || !holder.visible) return;
      if (swaying) {
        flow(l);
        play.seconds = (l.time - from) * speed;
        play.bones = posed();
      }
      // 编辑器在画面上拖目标时用（packages/engine/src/rig.ts）
      if (reaching) pivot.userData.goals = reach(l);
      handle.setPose(play);
    };
    const setPose = (t) => {
      if (!def.animation && bones.length === 0) return;
      play.seconds = (t - from) * speed;
      if (bones.length > 0) play.bones = posed();
      if (!reaching && !swaying) handle.setPose(play);
    };
    /** 摆成 at 那一刻的姿势，不看这一帧（碎裂用） */
    const poseAt = (at) => {
      if (!def.animation && bones.length === 0) return;
      play.seconds = (at - from) * speed;
      if (bones.length > 0) play.bones = posed(at);
      if (reaching) reach(layers[index], at);
      handle.setPose(play);
    };
    /** 骨骼在哪里（docs/animation-editor.md 6.27）。at 不写时是这一帧；needs 是要先够到的目标 */
    const anchor = (l, bone, at, needs, out) => {
      if (swaying) flow(l, at);
      if (reaching) reach(l, at, undefined, needs);
      play.seconds = ((at === undefined ? l.time : at) - from) * speed;
      if (bones.length > 0) play.bones = posed(at);
      handle.setPose(play);
      return handle.anchor(bone, 'pivot', out);
    };
    /** 量完以后摆回这一帧的姿势 */
    const restore = (l) => {
      if (holder.visible === false && !def.repeat) return;
      setPose(l.time);
      aim(l);
    };
    if (def.shatter) return { ...(await shatterDraw(def, index, into, stage, tracks, { holder, present, setPose, poseAt })), addBone, aim, pivot, anchor, restore };
    if (def.repeat) {
      let last;
      const turned = new THREE.Matrix4();
      /** 每一份按自己晚开始的时刻摆姿势；和上一份同时的不重摆，有手脚目标的每份都不同 */
      const pose = (i, t) => {
        if (!def.animation && bones.length === 0) return;
        const l = layers[index];
        const { delay, offset } = layerCopies[i];
        if (!reaching && t === last) return;
        last = t;
        const at = delay === 0 ? undefined : l.time - delay;
        play.seconds = (t - from) * speed;
        if (bones.length > 0) play.bones = posed(at);
        if (reaching) {
          turned.multiplyMatrices(offset, localAt(l, t, copyLocal));
          if (l.parent >= 0) turned.premultiply(baseOf(l));
          const goals = reach(l, at, turned);
          if (i === 0) pivot.userData.goals = goals;
        }
        handle.setPose(play);
      };
      const { draws, commit, flush } = repeated(def, layerCopies.length, surface, stage, tracks, holder, into, handle.copies, pose);
      return {
        draws,
        commit,
        unit: def.size,
        content: [{ object: holder }],
        addBone,
        pivot,
        // 目标可能排在后面：所有图层都摆好以后再摆一遍
        aim: () => {
          if (reaching) flush();
        },
        anchor,
        restore: () => {
          last = undefined;
          flush();
        },
      };
    }
    const apply = (visible, opacity, m, _draw, t) => {
      holder.visible = visible;
      holder.matrix.copy(m);
      holder.matrixWorldNeedsUpdate = true;
      if (visible) setPose(t);
      present(visible, opacity, t);
    };
    return { draws: [{ apply }], commit: () => undefined, unit: def.size, content: [{ object: holder }], addBone, aim, pivot, anchor, restore };
  }
  const pivotM = new THREE.Matrix4();
  const copyLocal = new THREE.Matrix4();
  const goalAt = new THREE.Vector3();
  /** 手脚的目标点换到 handle.object 所在的坐标里：inverse 是角色这一层的逆矩阵；没有目标图层时从角色的父级算起 */
  function goalBase(l, aim, at) {
    if (at !== undefined) {
      // 过去的时刻：只算到所在的合成，角色那边也是
      const from = aim.target !== undefined && byId.has(aim.target) ? layers[byId.get(aim.target)] : l.parent >= 0 ? layers[l.parent] : null;
      if (from && from === layers[l.parent] && aim.target === undefined && l.def.attach) return baseThen(l, at, new THREE.Matrix4());
      return from && from.def.id !== containerOf(l.def) ? chainAt(from, at, new THREE.Matrix4()) : null;
    }
    return aim.target !== undefined && byId.has(aim.target) ? layers[byId.get(aim.target)].world : baseOf(l);
  }
  function goalIn(inverse, base, x, y, z) {
    goalAt.set(x, y, z);
    if (base) goalAt.applyMatrix4(base);
    return goalAt.applyMatrix4(inverse).toArray();
  }
  /** 几个整数混成一个 32 位整数 */
  function mix(...values) {
    let h = 0x9e3779b9;
    for (const v of values) {
      h = Math.imul(h ^ v, 0x85ebca6b);
      h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
      h ^= h >>> 16;
    }
    return h >>> 0;
  }
  /** 自动眨眼：把时间切成一段段，每段里在种子定的时刻眨一次，偶尔连眨两下。闭得快、睁得慢 */
  function blinkAt(seed, every, t) {
    let shut = 0;
    const slot = Math.floor(t / every);
    for (let k = slot - 1; k <= slot; k++) {
      const start = (k + 0.15 + (0.7 * mix(seed, k)) / 2 ** 32) * every;
      for (const again of every > 1 && mix(seed, k, 1) < 0.15 * 2 ** 32 ? [0, 0.32] : [0]) {
        const u = t - start - again;
        const w = u <= 0 || u >= 0.26 ? 0 : u < 0.08 ? u / 0.08 : u < 0.11 ? 1 : (0.26 - u) / 0.15;
        shut = Math.max(shut, w * w * (3 - 2 * w));
      }
    }
    return shut;
  }
  // ---- 动作叠加层（docs/animation-editor.md 6.22.2，同 overlays.ts 的 poseValue、gaitShare）----
  const BENT = { rightElbow: 'rightArm', leftElbow: 'leftArm', rightKnee: 'rightLeg', leftKnee: 'leftLeg' };
  function overlaysOf(def) {
    return (def.overlays || []).filter((o) => !o.off).map((o) => {
      const own = {};
      const touched = new Set();
      for (const prop in o.tracks) {
        const part = BENT[prop] || prop.slice(0, -1);
        if (o.parts && !o.parts.includes(part)) continue;
        own[prop] = compileTrack({ keys: o.tracks[prop] }, 0);
        touched.add(part);
      }
      return { timing: o, add: o.mode === 'add', weight: 'overlay' + o.slot, tracks: own, touched, w: 0 };
    });
  }
  function overlaid(o, prop, v, t) {
    const tr = o.tracks[prop];
    if (!tr) return v;
    const own = sampleOwn(tr, motionCycleTime(o.timing, t));
    return o.add ? v + own * o.w : v + (own - v) * o.w;
  }
  /** 行走自带的摆动给被换掉的部位让开多少 */
  function gaitShare(overlays, part) {
    let share = 1;
    for (const o of overlays) if (!o.add && o.touched.has(part)) share *= 1 - o.w;
    return share;
  }
  const lensTurn = new THREE.Quaternion();
  const lensAt = new THREE.Vector3();
  const lensScale = new THREE.Vector3();
  /** 每一帧都转过来正对镜头（投掷物、经验球）：镜头摆好以后再转。场景外的图层本来就正对着 */
  function faceLens(holder, stage) {
    if (!stage) return;
    late.push(() => {
      if (!holder.visible) return;
      const { camera } = stage.comp;
      camera.updateMatrixWorld();
      holder.matrix.decompose(lensAt, lensTurn, lensScale);
      holder.matrix.compose(lensAt, lensTurn.setFromRotationMatrix(camera.matrixWorld), lensScale);
      holder.matrixWorldNeedsUpdate = true;
    });
  }
  /** 掉在地上的物品：慢慢转、上下浮，多了叠成几份（ItemEntityRenderer）。给出每帧怎么动；不是掉落物时不动 */
  function dropped(def, id, object, more) {
    if (def.mode !== 'dropped') return { object, move: () => undefined };
    const spin = new THREE.Object3D();
    const size = new THREE.Box3().setFromObject(object).getSize(new THREE.Vector3());
    const thick = size.z > 0.25;
    const rng = ctx.random(`drop:${id}`);
    const start = rng.next() * Math.PI * 2;
    const amount = def.amount || 1;
    const pile = amount > 48 ? 5 : amount > 32 ? 4 : amount > 16 ? 3 : amount > 1 ? 2 : 1;
    for (let i = 0; i < pile; i++) {
      const o = i === 0 ? object : more();
      const jitter = () => (i === 0 ? 0 : (rng.next() * 2 - 1) * (thick ? 0.5 : 0.15));
      const part = new THREE.Object3D();
      part.position.set(jitter(), jitter(), thick ? jitter() : (i - (pile - 1) / 2) * size.z * 1.5);
      part.add(o);
      spin.add(part);
    }
    return {
      object: spin,
      move(t) {
        spin.position.y = Math.sin(t * 2 + start) * 0.2;
        spin.rotation.y = t + start;
      },
    };
  }
  async function roleDraw(def, surface, stage, tracks, into) {
    const player = def.type === 'player';
    const rig = roles[player ? 'player' : def.entity];
    // 弯曲、微调只在文档里写了才加：没写的动画，几何和放法和原来一样
    const has = (name) => def.props[name] !== undefined || tracks[name]?.motions !== undefined || (def.links !== undefined && def.links[name] !== undefined) || (scripted !== null && scripted.uses(def, name));
    const human = player || rig.hands;
    // 动作叠加层：弯肘、弯膝只在叠加层里写了也要加
    const overlays = overlaysOf(def);
    const bendTracks = player || rig.limbs ? ['rightElbow', 'leftElbow', 'rightKnee', 'leftKnee'].filter((name) => has(name) || overlays.some((o) => o.tracks[name])) : [];
    const bends = {};
    const grip = {};
    const gripTracks = [];
    for (const hand of human ? ['mainHand', 'offHand'] : []) {
      for (const [part, key] of [['X', 'x'], ['Y', 'y'], ['Z', 'z'], ['RotX', 'rotX'], ['RotY', 'rotY'], ['RotZ', 'rotZ'], ['Scale', 'scale']]) {
        if (!has(hand + part)) continue;
        if (!grip[hand]) grip[hand] = {};
        gripTracks.push({ to: grip[hand], key, name: hand + part });
      }
    }
    const limbs = (player || rig.reach) && def.ik ? ['rightHand', 'leftHand', 'rightFoot', 'leftFoot'].filter((name) => def.ik[name]) : [];
    // 插入表情动作时允许只驱动眼皮或嘴，不改原皮肤配置，也不凭空添眉毛。
    const { blink, ...looks } = (player && def.expression) || { brows: false };
    const face = player && (def.expression || FACE.some((p) => tracks[p].motions)) ? {} : null;
    const blinkSeed = blink ? (blink.seed !== undefined ? blink.seed : mix(0, ...[...def.id].map((c) => c.charCodeAt(0)))) : 0;
    const opts = { armor: def.armor, items: def.items, textures: def.textures, ...(face ? { face: looks } : {}), ...(player && def.cape ? { cape: def.cape } : {}), ...(player ? { clean: cleanOf(def, true) } : {}), ...(bendTracks.length + limbs.length > 0 ? { bend: true } : {}) };
    const mode = (!player && rig.poses && rig.poses[def.controls?.pose || 0]) || {};
    const handle = player ? await ctx.resources.player(def.skin, opts)
      : await ctx.resources.entity(def.entity, { ...opts, variant: mode.suffix ? (def.variant || rig.variant) + mode.suffix : def.variant, baby: def.baby, color: def.color });
    const holder = new THREE.Object3D();
    holder.matrixAutoUpdate = false;
    const pivot = new THREE.Object3D();
    // 编辑器在画面上画贴图时按它找到这个图层（packages/engine/src/paint.ts），也转它来看背面
    pivot.userData.layer = def.id;
    // 原点在身体中心；飞着的、泡在水里的最低点不在 0
    const box = (def.baby && rig.baby) || (rig.sized && rig.sized[def.variant]) || rig.size;
    pivot.position.y = -(box[3] || 0) - box[1] / 2;
    pivot.add(handle.object);
    holder.add(pivot);
    into.add(holder);
    if (rig.billboard) faceLens(holder, stage);
    const present = presenter(def, surface, stage, tracks, holder);
    const parts = {};
    const joints = Object.entries(rig.parts).map(([name, part]) => {
      const rotation = { x: 0, y: 0, z: 0 };
      parts[part] = rotation;
      return { rotation, axes: [['x', name + 'X'], ['y', name + 'Y'], ['z', name + 'Z']], x: name + 'X', y: name + 'Y', z: name + 'Z' };
    });
    const controls = {};
    for (const [key, value] of Object.entries(def.controls || {})) if (key !== 'pose') controls[key] = Number(value);
    const hits = has('hurt') || has('fall');
    const fallTo = def.fallTo || 'right';
    // 侧着躺时身体的一半宽；仰着、趴着时是一半厚
    const fall = { amount: 0, to: fallTo, half: player ? (fallTo === 'left' || fallTo === 'right' ? 0.47 : 0.22) : (fallTo === 'left' || fallTo === 'right' ? box[0] : Math.min(box[2], box[1])) / 2 };
    const pose = { ...(player ? { parts, crouch: def.crouch, elytraSpread: def.elytraSpread } : { parts, controls }), ...(bendTracks.length > 0 ? { bends } : {}), ...(gripTracks.length > 0 ? { grip } : {}), ...(face ? { face } : {}) };
    // 坐下、睡觉这类姿势完全不动，动作和速度也不起作用（检查器同时禁用这两项）；吃草、打滚这类只是不走
    const action = mode.mode === 'hold' ? 'still' : def.action;
    const walks = player || (rig.gait && mode.mode !== 'act');
    const run = walks && action === 'run';
    const moving = run || (walks && action === 'walk');
    const gait = (!player && rig.gait) || {};
    const [rate, amount] = mode.gait || [gait.rate || 1, gait.amount || 1];
    const nods = rig.nod || gait.kind === 'walk';
    const look = !player && rig.look && !(rig.look === 'adult' && def.baby);
    // 控制量随时间变的写法见 shared/animation/creatures.ts 的 Drive。动画从 0 刻开始才算在播，所以垫一点点
    const from = typeof def.from === 'number' ? def.from : 0;
    const drive = (set, ticks, t) => {
      for (const key in set) {
        const d = set[key];
        if (typeof d === 'number') controls[key] = d;
        else if (d.wave) controls[key] = d.wave[0] + d.wave[1] * Math.sin(ticks * d.wave[2]);
        else if (d.down) controls[key] = d.down - (ticks % d.down);
        else controls[key] = 1e-3 + (d.loop ? ticks % d.loop : d.once ? (action === 'still' ? 0 : Math.max(0, t - from) * def.speed * 20) : ticks * d.every);
      }
    };
    const hasAge = !player && handle.controls.includes('age');
    let phaseAt = 0;
    /** 把 t 时刻的步态、关节写进 pose；v 按名字取那一刻的属性 */
    const fill = (t, v) => {
      const seconds = t * def.speed;
      const age = action === 'still' ? 0 : seconds * 20;
      const phase = seconds * (run ? 1.65 : 1) * Math.PI * 2;
      phaseAt = phase;
      if (hits) {
        pose.hurt = Math.min(1, Math.max(0, v('hurt')));
        fall.amount = Math.min(1.2, Math.max(0, v('fall')));
        pose.fall = fall;
      }
      // 倒下的时候腿不再走
      const stride = moving ? Math.min(1, Math.max(0, v('stride'))) * (run ? 0.9 : 0.55) * Math.max(0, 1 - 2 * fall.amount) : 0;
      for (const j of joints) {
        j.rotation.x = v(j.x);
        j.rotation.y = v(j.y);
        j.rotation.z = v(j.z);
      }
      for (const name of bendTracks) bends[name] = v(name);
      // 叠加层先算进姿势，看向目标、披风、手脚目标都从叠好的姿势算起
      for (const o of overlays) {
        o.w = Math.min(1, Math.max(0, v(o.weight)));
        if (o.w === 0) continue;
        for (const j of joints) for (const [axis, prop] of j.axes) j.rotation[axis] = overlaid(o, prop, j.rotation[axis], t);
        for (const name of bendTracks) bends[name] = overlaid(o, name, bends[name], t);
      }
      for (const g of gripTracks) g.to[g.key] = v(g.name);
      if (face) {
        for (const name of FACE) face[name] = v(name);
        const shut = blink ? blinkAt(blinkSeed, blink.every, t) : 0;
        face.lidRight = Math.max(face.lidRight, shut);
        face.lidLeft = Math.max(face.lidLeft, shut);
      }
      if (player) {
        if (action !== 'still') {
          const idle = handle.idleArms(age);
          parts.rightArm.x += idle.rightArm.x || 0;
          parts.leftArm.x += idle.leftArm.x || 0;
          parts.rightArm.z += idle.rightArm.z || 0;
          parts.leftArm.z += idle.leftArm.z || 0;
        }
        const swing = Math.cos(phase) * stride / DEG;
        parts.rightArm.x -= swing * gaitShare(overlays, 'rightArm');
        parts.leftArm.x += swing * gaitShare(overlays, 'leftArm');
        parts.rightLeg.x += swing * 1.4 * gaitShare(overlays, 'rightLeg');
        parts.leftLeg.x -= swing * 1.4 * gaitShare(overlays, 'leftLeg');
      } else {
        if (hasAge) controls.age = age;
        // 这批模型的 walk 由 cos(0.6662 × walk) 驱动。没有 age 的四足模型用头部的微动待机。
        controls.walk = moving ? (phase / 0.6662) * rate : 0;
        controls.walkAmount = stride * amount;
        drive(rig.always, age, t);
        if (!moving && !(def.controls && def.controls.pose)) drive(rig.waiting, age, t);
        for (const set of [gait.move, gait.run]) for (const key in set) controls[key] = 0;
        if (moving) drive(gait.move, age * (run ? 1.65 : 1), t);
        if (run) drive(gait.run, age, t);
        drive(mode.set, age, t);
        const head = parts[rig.parts.head];
        if (action === 'idle' && nods && !mode.mode && head) head.x += 2 * Math.sin(seconds * Math.PI);
        // 叼物的挂点、端弓端弩的手臂从控制量读取转头角度，模型本身也会应用这两个角度。姿势自己定头的方向时除外
        if (look) {
          controls.headPitch = head.x;
          controls.headYaw = head.y;
          if (!mode.ownHead) {
            head.x = 0;
            head.y = 0;
          }
        }
      }
    };
    const now = (t) => (p) => sample(tracks[p], t);
    const apply = (visible, opacity, m, _draw, t) => {
      holder.visible = visible;
      present(visible, opacity, t);
      holder.matrix.copy(m);
      holder.matrixWorldNeedsUpdate = true;
      fill(t, now(t));
      if (!waits) handle.setPose(pose);
    };
    const place = new THREE.Matrix4();
    /** 这几只手脚往哪儿够。at 不写时是这一帧；写了是角色所在合成的那个时刻 */
    const reach = (l, names, v, at) => {
      // 目标可能挂在这个角色自己手上，算它们时会用到 place：先都算好
      const bases = names.map((name) => goalBase(l, def.ik[name], at));
      if (at === undefined) place.copy(l.world);
      else chainAt(l, at, place);
      place.multiply(pivotM.makeScale(l.unit, l.unit, l.unit)).multiply(pivotM.makeTranslation(0, pivot.position.y, 0)).invert();
      const out = { settle: def.ik.settle === true };
      names.forEach((name, i) => {
        out[name] = { point: goalIn(place, bases[i], v(name + 'GoalX'), v(name + 'GoalY'), v(name + 'GoalZ')), weight: v(name + 'Ik'), pole: v(name + 'Pole') };
      });
      return out;
    };
    // ---- 头看向目标（docs/animation-editor.md 6.28）----
    const headPart = def.gaze && rig.parts.head;
    const head = headPart && parts[headPart];
    const turnKey = player ? 'bodyYaw' : 'yaw';
    const eye = new THREE.Matrix4();
    const faceM = new THREE.Matrix4();
    const goalP = new THREE.Vector3();
    const rayV = new THREE.Vector3();
    /** 看着的点，在角色自己的坐标里（格，脚底是原点）。目标的位置取前一小段时间的平均，所以头跟得晚一点、起停都是软的 */
    const gazeGoal = (l, v, at, delay) => {
      const time = at === undefined ? l.time : at;
      const n = delay > 0 ? 12 : 1;
      const sum = new THREE.Vector3();
      const [x, y, z] = [v('gazeX'), v('gazeY'), v('gazeZ')];
      for (let i = 0; i < n; i++) {
        const back = n === 1 ? 0 : (2 * delay * (i + 0.5)) / n;
        const base = goalBase(l, def.gaze, time - back);
        goalP.set(x, y, z);
        if (base) goalP.applyMatrix4(base);
        sum.addScaledVector(goalP, n === 1 ? 1 : (2 / n) * Math.sin((Math.PI * (i + 0.5)) / n) ** 2);
      }
      chainAt(l, time, place);
      place.multiply(pivotM.makeScale(l.unit, l.unit, l.unit)).multiply(pivotM.makeTranslation(0, pivot.position.y, 0)).invert();
      return sum.applyMatrix4(place);
    };
    /** 转到 a 度：快到限制时慢慢停住；转到身后就不看了，慢慢回正，不会从一边甩到另一边 */
    const within = (a, limit) => {
      const x = Math.abs(a);
      const knee = limit * 0.6;
      const soft = x <= knee || limit <= 0 ? Math.min(x, limit) : knee + (limit - knee) * (1 - Math.exp((knee - x) / (limit - knee)));
      const k = Math.min(1, Math.max(0, (180 - x) / 50));
      return Math.sign(a) * soft * k * k * (3 - 2 * k);
    };
    /** 改写 pose 里头（和身体）的转动。手打的头部转动、低头抬头叠加在上面 */
    const gazeOn = (l, v, at) => {
      const own = [head.x, head.y];
      const w = Math.min(1, Math.max(0, v('gaze')));
      pose[turnKey] = 0;
      if (!(w > 0)) return;
      let goal = gazeGoal(l, v, at, def.gaze.delay);
      head.x = 0;
      head.y = 0;
      const aimAt = () => {
        handle.setPose(pose);
        return handle.anchor(headPart, 'center', eye);
      };
      if (!aimAt()) return;
      // 头不转时脸朝哪：转动从这里算起
      faceM.copy(eye).setPosition(0, 0, 0).invert();
      const angles = () => {
        rayV.setFromMatrixPosition(eye);
        rayV.subVectors(goal, rayV).applyMatrix4(faceM);
        return [Math.atan2(rayV.x, rayV.z) / DEG, Math.atan2(rayV.y, Math.hypot(rayV.x, rayV.z)) / DEG];
      };
      let [yaw, pitch] = angles();
      const body = gazeTurns(l) ? def.gaze.body * within(yaw, 90) : 0;
      if (body) pose[turnKey] = -body * w;
      const down = Math.min(def.gaze.limit, 70);
      const set = () => {
        head.y = -within(yaw - body, def.gaze.limit);
        head.x = -within(pitch, down);
      };
      set();
      // 头一转，眼睛的位置也动了：按转过之后的位置再算一次
      aimAt();
      const near = angles();
      yaw = near[0];
      pitch = near[1];
      set();
      if (face) {
        // 头晚一点才到，眼睛先看过去；头转不动的那一截也由眼珠补
        aimAt();
        goal = gazeGoal(l, v, at, 0);
        const [side, up] = angles();
        const turned = [body + -head.y, -head.x];
        const near1 = (x) => Math.max(-1, Math.min(1, x));
        const seen = Math.min(1, Math.max(0, (150 - Math.abs(side)) / 40));
        face.eyeX = near1(face.eyeX + near1((side - turned[0]) / 35) * w * seen);
        face.eyeY = near1(face.eyeY + near1((up - turned[1]) / 30) * w * seen);
      }
      head.x = own[0] + head.x * w;
      head.y = own[1] + head.y * w;
    };
    // ---- 披风和延迟跟随（docs/animation-editor.md 6.30）----
    const swingers = Object.entries(def.sway || {}).filter(([joint]) => rig.parts[joint]).map(([joint, set]) => ({ part: rig.parts[joint], set, weights: lagWeights(set.lag, set.bounce, 32) }));
    // 披风上面跟得紧，下面拖得久，所以是弯的
    const capeLags = player && def.cape ? [lagWeights(0.1, 0.45, 32), lagWeights(0.2, 0.6, 40)] : [];
    const flows = swingers.length > 0 || capeLags.length > 0;
    /** pose 是这一刻的姿势（还没有够到目标）；写进 pose.swing、pose.cape */
    const flow = (l, v, at) => {
      const time = at === undefined ? l.time : at;
      delete pose.swing;
      if (limbs.length > 0) pose.reach = {};
      handle.setPose(pose);
      const world = blocksAt(l, time);
      const inverse = world.clone().invert();
      const down = downIn(inverse);
      const fast = CUT * sizeOf(world);
      // 整个角色怎么走过来的；部件自己的关键帧不看
      const lagged = (weights, p) => trail(weights, p.clone().applyMatrix4(world), weights.map(({ back }) => p.clone().applyMatrix4(blocksAt(l, time - back))), fast).applyMatrix4(inverse);
      // anchor 的坐标脚底是原点，图层的原点在身体中间
      const lift = new THREE.Vector3(0, pivot.position.y, 0);
      if (swingers.length > 0) {
        const swing = {};
        const spot = (part, where) => new THREE.Vector3().setFromMatrixPosition(handle.anchor(part, where)).add(lift);
        for (const { part, set, weights } of swingers) {
          const end = spot(part, 'end');
          swing[part] = swingTo(spot(part, 'pivot'), end, lagged(weights, end), set, down);
        }
        pose.swing = swing;
      }
      if (capeLags.length > 0) {
        const body = new THREE.Quaternion().setFromRotationMatrix(handle.anchor(rig.parts.body, 'pivot')).invert();
        // 披风中间的一点：转身时它也在动
        const p = new THREE.Vector3(0, 0.8, -0.3).add(lift);
        const pace = moving ? (run ? 5.6 : 4.3) * def.speed * Math.abs(v('stride')) : 0;
        const air = action === 'still' ? 0 : 1;
        const [top, bottom] = capeLags.map((weights, i) => {
          const d = p.clone().sub(lagged(weights, p));
          // 原地走路也当作在往前走
          d.z = Math.max(d.z, pace * weights.reduce((s, o) => s + o.back * o.w, 0));
          const to = down.clone().addScaledVector(d, -def.cape.amount).applyQuaternion(body);
          const back = Math.atan2(Math.max(-to.z, 0) + 0.1 + 0.15 * d.length(), -to.y) / DEG;
          const side = Math.atan2(to.x, Math.hypot(to.y, to.z) + 0.2) / DEG;
          // 走路一步一颠，站着有一点风
          const beat = pace > 0 ? Math.sin(2 * phaseAt - i * 0.9) * Math.min(4, pace) : Math.sin(time * 1.3 - i * 0.8);
          return [Math.min(back, 100 + 50 * Math.tanh((back - 100) / 50)) + air * def.cape.amount * beat, side + air * def.cape.amount * 0.7 * Math.sin(time * 0.9 - i)];
        });
        pose.cape = { top, bottom };
      }
    };
    const waits = limbs.length > 0 || !!head || flows;
    /** 有手脚目标、看着目标时：等所有图层都摆好以后再摆姿势（目标可能排在后面） */
    const aim = (l, t) => {
      if (!waits || !holder.visible) return;
      if (head) {
        fill(t, now(t));
        if (limbs.length > 0) pose.reach = {};
        gazeOn(l, now(t));
      }
      if (flows) flow(l, now(t));
      if (limbs.length > 0) pose.reach = reach(l, limbs, now(t));
      handle.setPose(pose);
    };
    /** 部位在哪里（docs/animation-editor.md 6.27）。at 不写时是这一帧；needs 是要先够到的手脚 */
    const anchor = (l, part, at, needs, out) => {
      const [joint, where] = SOCKETS[part] || [];
      const name = rig.parts[joint];
      if (!name) return null;
      const v = at === undefined ? now(l.time) : (p) => valueAt(l, p, at);
      const hands = needs.filter((n) => n !== 'gaze');
      const goals = hands.length > 0 ? reach(l, hands, v, at) : undefined;
      fill(at === undefined ? l.time : at, v);
      if (limbs.length > 0) pose.reach = {};
      if (head) {
        if (needs.includes('gaze')) gazeOn(l, v, at);
        else pose[turnKey] = 0;
      }
      if (swingers.length > 0) flow(l, v, at);
      if (limbs.length > 0) pose.reach = goals || {};
      handle.setPose(pose);
      const m = handle.anchor(name, where, out);
      if (m) m.elements[13] += pivot.position.y;
      return m;
    };
    /** 量完以后摆回这一帧的姿势 */
    const restore = (l) => {
      if (!holder.visible) return;
      fill(l.time, now(l.time));
      if (waits) aim(l, l.time);
      else handle.setPose(pose);
    };
    return { draws: [{ apply }], commit: () => undefined, unit: Math.max(1, Math.min(4000, def.size)), aim, anchor, restore, pivot };
  }

  // ---- 特效（docs/animation-editor.md 第 13 节）----
  // 第 i 颗粒子的出生时刻只由序号定，出生的地方、速度只由出生时刻和种子定，之后的位置是时间的闭式。
  // 所以从哪一刻看都一样，倒着拖、只画一帧和顺着放相同。出生时的数据存着反复用，存不存不影响结果。

  /** 图层在自己所在合成里、t 时刻的变换（不含合成自己的变换），写进 out。t 是那个合成的时刻，可以不是现在 */
  const chainM = new THREE.Matrix4();
  function linkAt(l, prop, t) {
    const home = containerOf(l.def);
    let outer = null;
    return readAt(l, prop, (from, back) => {
      if (back === 0 && containerOf(from.def) === home) return t;
      // 来源在别的合成里，或者要更早的值：换算成整段动画的时刻再取，和 update 里取的一样
      if (outer === null) outer = outerOf(l, t);
      return clockOf(from, outer - back);
    }, 0);
  }
  /** clockOf 反过来：这一层所在合成的 t 是整段动画的哪一刻。重映射经过这里几次时取第一次，从没经过时取最接近的一头 */
  function outerOf(l, t) {
    for (let p = l.parent >= 0 ? layers[l.parent] : null; p; p = p.parent >= 0 ? layers[p.parent] : null) {
      if (p.def.composite) t = p.remap ? firstAt(p.remap, t) : t + (typeof p.def.offset === 'number' ? p.def.offset : 0);
    }
    return t;
  }
  function firstAt(tr, v) {
    const { times, values, hold } = tr;
    const n = times.length;
    for (let i = 0; i < n; i++) {
      if (values[i] === v) return times[i];
      if (i === n - 1 || hold[i] || (values[i] - v) * (values[i + 1] - v) > 0) continue;
      let a = times[i];
      let b = times[i + 1];
      for (let k = 0; k < 50; k++) {
        const m = (a + b) / 2;
        if ((values[i] - v) * (sampleOwn(tr, m) - v) > 0) a = m;
        else b = m;
      }
      return b;
    }
    return Math.abs(values[0] - v) <= Math.abs(values[n - 1] - v) ? times[0] : times[n - 1];
  }
  const formulas = new Map();
  const reported = new Set();
  /** 一条链接的值。time 是这一层自己的时刻；read(图层, 属性, 几秒以前) 取来源。算式算不出来（除以零、负数开方）时用这条轨道原来的值 */
  function solveLink(l, prop, link, time, read) {
    if (link.formula === undefined) {
      const v = read(layers[byId.get(link.source)], link.prop, 0) * link.factor + link.offset;
      return Number.isFinite(v) ? v : 0;
    }
    if (!formulas.has(link)) formulas.set(link, parseFormula(link.formula, Object.keys(link.inputs)));
    const parsed = formulas.get(link);
    const from = (name, back) => read(layers[byId.get(link.inputs[name].source)], link.inputs[name].prop, back);
    const v = parsed.ok
      ? evalFormula(parsed.root, time, from, (kind) => {
          if (reported.has(link)) return;
          reported.add(link);
          ctx.warn(`the formula on ${l.def.id}.${prop} ${kind === 'zero' ? 'divides by zero' : 'has no result'} at ${time.toFixed(3)} s; its own value is used there`);
        })
      : NaN;
    return Number.isFinite(v) ? v : sampleOwn(l.tracks[prop], time);
  }
  /** back 秒以前的属性值，链接重新算。clock(图层, 几秒以前) 给出那一层自己的时刻 */
  function readAt(l, prop, clock, back) {
    const link = l.def.links && l.def.links[prop];
    const time = clock(l, back);
    return link ? solveLink(l, prop, link, time, (s, p, more) => readAt(s, p, clock, back + more)) : sampleOwn(l.tracks[prop], time);
  }
  /** 整段动画的 outer 时刻，在这一层自己的时钟上是几秒 */
  function clockOf(l, outer) {
    const parent = l.parent >= 0 ? layers[l.parent] : null;
    if (!parent) return outer;
    const t = clockOf(parent, outer);
    if (!parent.def.composite) return t;
    return parent.remap ? sampleOwn(parent.remap, t) : t - (typeof parent.def.offset === 'number' ? parent.def.offset : 0);
  }
  /** 脚本写过这个图层的属性（写了 prop 时只看这一个）。副本 a~1 记在 a 名下 */
  function driven(l, prop) {
    const props = scripted ? scripted.controlled.get(l.def.id.split('~')[0]) : undefined;
    return props !== undefined && (prop === undefined || props.has(prop));
  }
  /** 属性在所在合成 t 时刻的值，脚本写的算在内。脚本自己正在跑时，别的时刻只看关键帧，不然没有头 */
  function valueAt(l, prop, t) {
    if (!driven(l, prop)) return linkAt(l, prop, t);
    if (scriptRunning) return Math.abs(t - l.time) < 1e-9 ? sample(l.tracks[prop], t) : linkAt(l, prop, t);
    const written = scriptThen(outerOf(l, t)).get(l);
    return written && written.has(prop) ? written.get(prop) : linkAt(l, prop, t);
  }
  /** localAt 用的链接值是这一帧的；这里按 t 重新取 */
  function localThen(l, t, out) {
    if (driven(l) && scriptRunning && Math.abs(t - l.time) < 1e-9) return localAt(l, t, out);
    const links = l.def.links ? Object.keys(l.def.links) : [];
    const written = driven(l) && !scriptRunning ? scriptThen(outerOf(l, t)).get(l) : undefined;
    const props = written ? [...new Set([...links, ...written.keys()])] : links;
    const kept = props.map((k) => l.tracks[k].linked);
    const then = props.map((k) => (written && written.has(k) ? written.get(k) : linkAt(l, k, t)));
    props.forEach((k, i) => (l.tracks[k].linked = then[i]));
    localAt(l, t, out);
    props.forEach((k, i) => (l.tracks[k].linked = kept[i]));
    return out;
  }
  function chainAt(l, t, out) {
    out.identity();
    const box = containerOf(l.def);
    for (let p = l; p && p.def.id !== box; p = p.parent >= 0 ? layers[p.parent] : null) {
      out.premultiply(localThen(p, t, chainM));
      const on = p.def.attach && anchorOf(p, t, new THREE.Matrix4());
      if (on) out.premultiply(on);
    }
    return out;
  }

  // ---- 延迟跟随（docs/animation-editor.md 6.30）----
  // 末端停在“它前一小段时间位置的加权平均”那里：权重是弹簧受一下推的反应，所以会跟、会过头、会停。
  // 不从头累积，只看 [t − 一小段, t]，单独算哪一帧都一样。

  /** 往前看的各个时刻和权重（和是 1）。lag 大约晚多少秒，bounce 越大晃得越久 */
  function lagWeights(lag, bounce, most) {
    const zeta = 1 - 0.65 * bounce;
    const w0 = (2 * zeta) / lag;
    const wd = w0 * Math.sqrt(1 - zeta * zeta);
    const span = Math.min(2.5, 5.5 / (zeta * w0));
    const n = Math.min(most, Math.max(8, Math.ceil(span / Math.min(0.04, lag / 4))));
    const out = Array.from({ length: n }, (_, i) => {
      const back = (span * (i + 0.5)) / n;
      return { back, w: Math.exp(-zeta * w0 * back) * (wd > 1e-6 ? Math.sin(wd * back) / wd : back) * Math.cos((Math.PI / 2) * (back / span)) ** 2 };
    });
    const sum = out.reduce((s, o) => s + o.w, 0);
    for (const o of out) o.w /= sum;
    return out;
  }
  /** 加权平均的位置。points 是各个时刻的位置，now 是现在的；比 fast（每秒）还快的算剪接，剪接之前的不看 */
  function trail(weights, now, points, fast) {
    const out = new THREE.Vector3();
    let last = now;
    let seen = 0;
    let cut = false;
    weights.forEach(({ back, w }, i) => {
      if (!cut && points[i].distanceTo(last) > fast * (back - seen)) cut = true;
      if (!cut) last = points[i];
      seen = back;
      out.addScaledVector(last, w);
    });
    return out;
  }
  /** 角色、模型自己的坐标（格）在 t 时刻的矩阵 */
  const blocksAt = (l, t) => chainAt(l, t, new THREE.Matrix4()).multiply(new THREE.Matrix4().makeScale(l.unit, l.unit, l.unit));
  /** 每秒这么多（格）以上算剪接 */
  const CUT = 80;
  const sizeOf = (m) => Math.cbrt(Math.abs(m.determinant())) || 1;
  /** 从 a 转到 b：转轴 × 度数。most 是最多多少度，快到时慢慢停 */
  function turnTo(a, b, most) {
    const angle = a.angleTo(b) / DEG;
    if (!(angle > 1e-4)) return new THREE.Vector3();
    const axis = new THREE.Vector3().crossVectors(a, b);
    if (axis.lengthSq() < 1e-12) axis.set(1, 0, 0);
    return axis.setLength(most === undefined ? angle : most * Math.tanh(angle / most));
  }
  const spin = (v) => new THREE.Quaternion().setFromAxisAngle(v.clone().normalize(), v.length() * DEG);
  /** 从 pivot 指向 end 的一截怎么转：先往正下方（down）垂 hang 这么多，再因为末端落后到 to 而甩开，最多 limit 度 */
  function swingTo(pivotP, endP, to, set, down) {
    const from = endP.clone().sub(pivotP);
    if (from.lengthSq() < 1e-12) return [0, 0, 0];
    const hung = from.clone();
    if (set.hang > 0) hung.applyQuaternion(spin(turnTo(from, down).multiplyScalar(set.hang)));
    const away = turnTo(hung, to.clone().sub(endP).multiplyScalar(set.amount).add(hung), set.limit);
    return turnTo(from, hung.applyQuaternion(spin(away))).toArray();
  }
  const downIn = (inverse) => new THREE.Vector3(0, -1, 0).transformDirection(inverse);

  // ---- 挂在部位上（docs/animation-editor.md 6.27）----
  // 图层的父级是角色或模型、写了 attach 时，变换从那个部位算起：世界 = 父级 · 部位 · 图层自己。
  // 部位在哪里由引擎的 handle.anchor 量：先把角色摆成那一刻的样子（步态、关节、弯肘、要先够到的目标），量完再摆回来。

  /** 部位 → 关节、量关节上的哪一点（同 roles.ts 的 SOCKETS，T-ANIM-200 核对） */
  const SOCKETS = { head: ['head', 'center'], neck: ['head', 'under'], body: ['body', 'center'], rightHand: ['rightArm', 'end'], leftHand: ['leftArm', 'end'], rightFoot: ['rightLeg', 'end'], leftFoot: ['leftLeg', 'end'], tail: ['tail', 'end'], rightWing: ['rightWing', 'end'], leftWing: ['leftWing', 'end'], jaw: ['jaw', 'end'] };
  const anchorM = new THREE.Matrix4();
  const parentOf = (l) => (l.parent >= 0 ? layers[l.parent] : null);
  const targetOf = (aim) => (byId.has(aim.target) ? layers[byId.get(aim.target)] : null);
  /** 部位在哪里由 on 的哪些目标定。手脚只看自己那只；脚够不着时整个身体会沉，所以还要看脚。模型不知道骨骼的上下级，全都算 */
  function aimsOf(on, part) {
    const ik = on.def.ik;
    if (on.def.type === 'model') return on.bones.filter((b) => b.def.ik).map((b) => ({ name: b.def.id, target: targetOf(b.def.ik) }));
    const out = !ik ? [] : ['rightHand', 'leftHand', 'rightFoot', 'leftFoot'].filter((n) => ik[n] && (n === part || (ik.settle === true && n.endsWith('Foot')))).map((name) => ({ name, target: targetOf(ik[name]) }));
    // 头看着目标时，头要转；身体也分担的话，全身都跟着转
    if (on.def.gaze && (part === 'head' || part === 'neck' || gazeTurns(on))) out.push({ name: 'gaze', target: targetOf(on.def.gaze) });
    return out;
  }
  const turning = new Map();
  /** 看目标时身体要不要跟着转。目标自己挂在这个角色身上时不转：转了目标又跑，没有头 */
  function gazeTurns(on) {
    if (!turning.has(on)) {
      turning.set(on, on.def.gaze.body > 0);
      const target = targetOf(on.def.gaze);
      if (target && uses(target, on, 'gaze', new Set())) turning.set(on, false);
    }
    return turning.get(on);
  }
  /** 算 l 的位置要不要先知道 host 的目标 name */
  function uses(l, host, name, seen) {
    for (let p = l; p; p = parentOf(p)) {
      const on = parentOf(p);
      if (!on || !p.def.attach) continue;
      const key = `${on.def.id}/${p.def.attach}`;
      if (seen.has(key)) continue;
      seen.add(key);
      for (const a of aimsOf(on, p.def.attach)) if ((on === host && a.name === name) || (a.target && uses(a.target, host, name, seen))) return true;
    }
    return false;
  }
  const firm = new Map();
  /** 量 on 的这个部位以前要先够到的目标。目标自己又挂在这个部位上的不算，不然没有头 */
  function firmAims(on, part) {
    const key = `${on.def.id}/${part}`;
    if (!firm.has(key)) firm.set(key, aimsOf(on, part).filter((a) => !a.target || !uses(a.target, on, a.name, new Set())));
    return firm.get(key);
  }
  /** l 挂着的部位在它父级坐标里的矩阵（设计单位）；还没装好、没有这个部位时为 null */
  function anchorOf(l, at, out) {
    const on = parentOf(l);
    return on && gripOf(on, l.def.attach, at, out);
  }
  /** on 的一个部位在 on 的坐标里的矩阵 */
  function gripOf(on, part, at, out) {
    if (on.anchor) return partOf(on, part, at, out);
    if (on.load) wanted.add(on);
    return null;
  }
  /** 摆成了别的样子、还没摆回来的 */
  const moved = new Set();
  function partOf(on, part, at, out) {
    const m = on.anchor(on, part, at, firmAims(on, part).map((a) => a.name), out);
    // 这一帧的姿势不用摆回来：有目标的后面还要整个摆一遍（aim）
    if (at !== undefined || on.def.repeat) moved.add(on);
    if (!m) return null;
    const e = m.elements;
    e[12] *= on.unit;
    e[13] *= on.unit;
    e[14] *= on.unit;
    return m;
  }
  /** 量过部位的角色摆回这一帧的姿势 */
  function restorePoses() {
    for (const on of moved) on.restore(on);
    moved.clear();
  }
  /** 图层的变换从哪里算起：父级，挂在部位上的再乘上那个部位。最外层是 null */
  function baseOf(l) {
    return l.parent < 0 ? null : l.def.attach ? l.base : layers[l.parent].world;
  }
  function setBase(l) {
    if (!l.def.attach || l.parent < 0) return;
    l.base.copy(layers[l.parent].world);
    if (anchorOf(l, undefined, anchorM)) l.base.multiply(anchorM);
  }
  /** baseOf 在所在合成 t 时刻的样子 */
  function baseThen(l, t, out) {
    const on = anchorOf(l, t, new THREE.Matrix4());
    if (parentOf(l).def.id === containerOf(l.def)) out.identity();
    else chainAt(parentOf(l), t, out);
    return on ? out.multiply(on) : out;
  }

  const FX_ROWS = 4096;
  const FX_RANDOMS = 10;
  /** 位置 3、速度 3、大小的倍数、寿命、出生时刻；后面是第几批、第几张图、转角、明暗 */
  const FX_BIRTH = 16;
  const fxTextures = (n) => Array.from({ length: n }, (_, i) => `uniform sampler2D uTex${i};`).join('\n');
  const fxSample = (n) => Array.from({ length: n }, (_, i) => `${i > 0 ? 'else ' : ''}if (vFrame == ${i}) c = textureGrad(uTex${i}, uv, dx, dy);`).join('\n  ');
  const fxVertex = (n) => `
    attribute vec4 fxPlace;
    attribute vec4 fxColor;
    attribute vec4 fxLook;
    uniform float uCrop[${n}];
    varying vec2 vUv;
    varying vec4 vColor;
    flat varying int vFrame;
    void main() {
      vUv = fxLook.zw + (position.xy + 0.5) * uCrop[int(fxLook.x + 0.5)];
      vColor = fxColor;
      vFrame = int(fxLook.x + 0.5);
      float c = cos(fxLook.y), s = sin(fxLook.y);
      vec4 at = viewMatrix * vec4(fxPlace.xyz, 1.0);
      at.xy += mat2(c, s, -s, c) * position.xy * fxPlace.w;
      gl_Position = projectionMatrix * at;
    }`;
  const fxFragment = (n) => `
    ${fxTextures(n)}
    uniform vec4 uCells[${n}];
    varying vec2 vUv;
    varying vec4 vColor;
    flat varying int vFrame;
    void main() {
      vec4 cell = uCells[vFrame];
      vec2 uv = cell.xy + vUv * cell.zw;
      vec2 dx = dFdx(uv), dy = dFdy(uv);
      vec4 c = vec4(0.0);
      ${fxSample(n)}
      if (c.a < 0.1) discard;
      gl_FragColor = vec4(c.rgb * vColor.rgb, c.a * vColor.a);
      #include <premultiplied_alpha_fragment>
    }`;
  const BEAM_VERTEX = `
    uniform float uLength, uWidth, uSpin, uScroll;
    varying vec2 vUv;
    void main() {
      float c = cos(uSpin), s = sin(uSpin);
      vec3 p = vec3(mat2(c, s, -s, c) * position.xz * uWidth, position.y * uLength).xzy;
      vUv = vec2(uv.x, p.y / uWidth - uScroll);
      gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
    }`;
  const BEAM_FRAGMENT = `
    uniform sampler2D uTex;
    uniform vec3 uColor;
    uniform float uAlpha;
    varying vec2 vUv;
    void main() {
      vec4 c = textureGrad(uTex, vec2(vUv.x, fract(vUv.y)), dFdx(vUv), dFdy(vUv));
      gl_FragColor = vec4(c.rgb * uColor, c.a * uAlpha);
      #include <premultiplied_alpha_fragment>
    }`;
  /** 三维场景里的特效不投影子：不是场景自己的镜头、也不是它的倒影在画时，一份实例都不画 */
  function fxMesh(geometry, material, count, stage, order) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    applyBlend(material, material.userData.blend);
    if (!stage) material.depthTest = false;
    mesh.onBeforeRender = (_renderer, _scene, cam) => {
      const own = !stage || cam === stage.comp.camera || (!!cam && cam.userData.mirrorOf === stage.comp.camera);
      geometry.instanceCount = own ? count() : 0;
    };
    disposables.push(geometry, material);
    return mesh;
  }
  const ROPE_VERTEX = `
    attribute vec4 fxColor;
    varying vec2 vUv;
    varying vec4 vColor;
    void main() {
      vUv = uv;
      vColor = fxColor;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`;
  const ropeFragment = (textured) => `
    ${textured ? 'uniform sampler2D uTex;' : ''}
    varying vec2 vUv;
    varying vec4 vColor;
    void main() {
      vec4 c = ${textured ? 'textureGrad(uTex, vec2(vUv.x, fract(vUv.y)), dFdx(vUv), dFdy(vUv))' : 'vec4(1.0)'};
      if (c.a < 0.5) discard;
      gl_FragColor = vec4(c.rgb * vColor.rgb, vColor.a);
      #include <premultiplied_alpha_fragment>
    }`;
  /** 绳子分几段画 */
  const ROPE_SEGMENTS = 48;
  /**
   * 挂在两点之间、长 length 的绳子（悬链线）。返回 (从起点数的长度, 位置) => void。
   * 绷直时是直线；两头上下对齐时按几乎对齐的解，水平方向压扁
   */
  function hang(from, to, length) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const straight = Math.hypot(dx, dy, dz);
    const level = Math.hypot(dx, dz);
    const line = (s, out) => out.set(from.x + (dx * s) / length, from.y + (dy * s) / length, from.z + (dz * s) / length);
    if (length <= straight * 1.00001 || length < 1e-6) return line;
    const h = Math.max(level, length * 0.01);
    const ratio = Math.sqrt(Math.max(0, length * length - dy * dy)) / h;
    if (ratio < 1.00001) return line;
    // sinh(x) / x = ratio
    let x = ratio < 3 ? Math.sqrt(6 * (ratio - 1)) : Math.log(2 * ratio) + Math.log(Math.log(2 * ratio));
    for (let i = 0; i < 8; i++) x -= (Math.sinh(x) - ratio * x) / (Math.cosh(x) - ratio);
    const a = h / (2 * x);
    const first = h / 2 - a * Math.asinh(dy / (2 * a * Math.sinh(x)));
    const lowest = Math.sinh(-first / a);
    const top = Math.sqrt(1 + lowest * lowest);
    return (s, out) => {
      const v = lowest + s / a;
      const across = (first + a * Math.asinh(v)) / h;
      return out.set(from.x + dx * across, from.y + a * (Math.sqrt(1 + v * v) - top), from.z + dz * across);
    };
  }
  const fxColor = new THREE.Color();
  /** 有阻力时飞了 s 秒，等于没有阻力时飞了多少秒；往下掉了多少 */
  const fxReach = (k, s) => (k > 1e-4 ? (1 - Math.exp(-k * s)) / k : s);
  const fxFall = (v, s) => (v.drag > 1e-4 ? (v.gravity * (s - fxReach(v.drag, s))) / v.drag : 0.5 * v.gravity * s * s);
  const areaCorners = Array.from({ length: 4 }, () => new THREE.Vector3());
  const areaTo = new THREE.Vector3();
  const areaDir = new THREE.Vector3();
  const areaU = new THREE.Vector3();
  const areaV = new THREE.Vector3();
  const areaSum = new THREE.Vector3();
  /** 面光正对着 p 时照到多少（0–1）：和引擎同一个多边形照度的式子；在发光面背后是 0 */
  function areaForm(light, p) {
    areaDir.fromArray(light.direction).normalize();
    areaTo.fromArray(light.position).sub(p);
    if (areaDir.dot(areaTo) >= 0) return 0;
    areaU.fromArray(light.right).normalize();
    areaV.crossVectors(areaDir, areaU).multiplyScalar(light.height / 2);
    areaU.multiplyScalar(light.width / 2);
    areaCorners.forEach((c, i) => c.copy(areaTo).addScaledVector(areaU, i === 1 || i === 2 ? 1 : -1).addScaledVector(areaV, i > 1 ? 1 : -1).normalize());
    areaSum.set(0, 0, 0);
    for (let i = 0; i < 4; i++) {
      const a = areaCorners[i];
      const b = areaCorners[(i + 1) % 4];
      const x = a.dot(b);
      const y = Math.abs(x);
      const v = (0.8543985 + (0.4965155 + 0.0145206 * y) * y) / (3.417594 + (4.1616724 + y) * y);
      areaSum.addScaledVector(areaV.crossVectors(a, b), x > 0 ? v : 0.5 / Math.sqrt(Math.max(1 - x * x, 1e-7)) - v);
    }
    return areaSum.length();
  }
  /** 三维场景里的灯照在一点上有多亮（线性）：粒子没有朝向，除环境光外都按正对着时的一半算，不看影子 */
  function fxLight(lighting, p, out) {
    out.setRGB(0, 0, 0);
    const add = (light, k) => {
      if (light.intensity <= 0 || k <= 0) return;
      fxColor.setHex(light.color).multiplyScalar(light.intensity * k);
      out.add(fxColor);
    };
    for (const light of lighting.ambient) add(light, 1);
    for (const light of lighting.directional) add(light, 0.5);
    for (const light of lighting.point) {
      const x = Math.hypot(p.x - light.position[0], p.y - light.position[1], p.z - light.position[2]) / light.range;
      if (x < 1) add(light, 0.5 * (1 - x * x) ** 2);
    }
    for (const light of lighting.spot) {
      areaTo.copy(p).sub(areaV.fromArray(light.position));
      const x = areaTo.length() / light.range;
      if (x >= 1) continue;
      const half = (light.angle / 2) * DEG;
      const edge = x > 0 ? areaTo.normalize().dot(areaDir.fromArray(light.direction).normalize()) : 1;
      add(light, 0.5 * (1 - x * x) ** 2 * THREE.MathUtils.smoothstep(edge, Math.cos(half), Math.cos(half * (1 - Math.max(0.01, light.softness)))));
    }
    for (const light of lighting.area) if (light.intensity > 0) add(light, 0.5 * areaForm(light, p));
    return out;
  }
  /** 粒子和光束都画在这个矩阵下：所在合成此刻的变换，固定在画面上的再抵消镜头 */
  function fxBase(self, out) {
    const box = containerOf(self.def);
    if (box === null) out.identity();
    else out.copy(layers[byId.get(box)].world);
    if (self.pinned) out.premultiply(pin);
    return out;
  }
  /** 这一层的画面在哪个镜头下（按远近排序用） */
  function fxCamera(self, stage) {
    if (stage) return stage.comp.camera;
    const box = containerOf(self.def);
    const surface = self.surface || (box === null ? null : surfaces.get(box));
    return surface ? surface.camera : lens || ctx.camera;
  }

  // ---- 天气（docs/animation-editor.md 13.5）----
  /** 挡雨的结构最多认几个（大的优先） */
  const MAX_ROOFS = 4;
  /** 结构图层 → 每一柱多高。结构装好以后才有 */
  const roofs = new Map();
  /** 绳子能搭在上面的结构。结构装好以后才有 */
  const lands = [];
  const landP = new THREE.Vector3();
  const landQ = new THREE.Vector3();
  /** 这一帧摆正着放、看得见的结构，算好换算用的矩阵。matrix 是绳子所在的坐标 */
  function landsUnder(stage, matrix) {
    return lands.filter((land) => {
      const l = land.layer();
      if (land.stage !== stage || !l || !l.visible) return false;
      land.out.copy(matrix).invert().multiply(l.world).scale(scaleV.setScalar(l.unit)).multiply(land.offset);
      const e = land.out.elements;
      if (!(e[5] > 0.999 * Math.hypot(e[4], e[5], e[6]))) return false;
      land.into.copy(land.out).invert();
      return true;
    });
  }
  /**
   * 绳子在 (x, z) 这里最低能到多高；没有东西托着时是 −Infinity。y 是两头连线在这里的高度，从它往下找，头顶的屋顶不算。
   * 连线穿过地上鼓起来的方块时搭到它上面（最多两格）；held 是有一头就固定在方块里面（吊链挂在天花板里），这时改从方块底下找
   */
  function landAt(found, x, y, z, held) {
    let best = -Infinity;
    for (const { handle, into, out } of found) {
      landP.set(x, y, z).applyMatrix4(into);
      let from = landP.y;
      if (handle.solid(landP.x, from, landP.z)) {
        const dir = held ? -1 : 1;
        const cell = Math.floor(from);
        let n = 1;
        while (handle.solid(landP.x, cell + dir * n + 0.5, landP.z)) n++;
        if (!held && n > 2) continue;
        from = held ? cell - n + 0.999 : cell + n;
      }
      const top = handle.surface(landP.x, from, landP.z);
      if (top >= 0) best = Math.max(best, landQ.set(landP.x, top, landP.z).applyMatrix4(out).y);
    }
    return best;
  }
  /** 每个场景这一帧有多阴、闪得多亮；特效图层算完自己的时刻以后、画之前更新 */
  const moods = [];
  // 光影的天气是整帧的。几个雨雪图层同时可见时取最强的，每个子帧先清零再算。
  const packWeather = { weather: 'clear', strength: 0 };
  if (ctx.setShaderScene && doc.layers.some((l) => l.type === 'fx' && (l.kind === 'rain' || l.kind === 'snow'))) ctx.setShaderScene({ climate: packWeather });
  const WEATHER_HEAD = `
    uniform vec3 uCentre, uBox, uOrigin, uFall;
    uniform float uTime, uAmount, uCount, uBlock, uSpeed, uPixel;
    uniform bool uFlat;
    uniform int uSeed, uRoofs;
    uniform mat4 uInto[${MAX_ROOFS}], uOut[${MAX_ROOFS}];
    uniform highp sampler2D uTop0, uTop1, uTop2, uTop3;
    varying vec2 vUv;
    varying float vGain;
    float rnd(int a, int b) {
      uvec3 v = uvec3(uint(a), uint(b), uint(uSeed)) * 1664525u + 1013904223u;
      v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
      v ^= v >> 16u;
      v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
      return float(v.x >> 8u) / 16777216.0;
    }
    float wrap(float v, float centre, float size) { return centre + mod(v - centre + size * 0.5, size) - size * 0.5; }
    float topAt(int i, vec2 at) {
      ivec2 q = ivec2(floor(at));
      ivec2 s = i == 0 ? textureSize(uTop0, 0) : i == 1 ? textureSize(uTop1, 0) : i == 2 ? textureSize(uTop2, 0) : textureSize(uTop3, 0);
      if (q.x < 0 || q.y < 0 || q.x >= s.x || q.y >= s.y) return -1.0;
      return i == 0 ? texelFetch(uTop0, q, 0).r : i == 1 ? texelFetch(uTop1, q, 0).r : i == 2 ? texelFetch(uTop2, q, 0).r : texelFetch(uTop3, q, 0).r;
    }
    // 雨点增减时一颗颗淡进淡出
    float share(int id, float count) { return clamp((uAmount * 1.05 - float(id) / count) * 20.0, 0.0, 1.0); }
    // 离镜头太近的、箱子边上的淡掉
    float edge(vec3 p) {
      if (uFlat) return 1.0;
      vec3 rim = abs(p - uCentre) / (uBox * 0.5);
      return (1.0 - smoothstep(0.8, 1.0, max(rim.x, max(rim.y, rim.z)))) * smoothstep(1.0, 3.5, distance(p, cameraPosition) / uBlock);
    }
    float pixels(vec4 clip) { return projectionMatrix[1][1] * uPixel * 0.5 / (projectionMatrix[3][3] > 0.5 ? 1.0 : max(clip.w, 1e-3)); }
  `;
  const dropVertex = (snow) => `${WEATHER_HEAD}
    void main() {
      int id = gl_InstanceID;
      vUv = uv;
      vec3 seat = vec3(rnd(id, 1), rnd(id, 2), rnd(id, 3));
      float own = rnd(id, 4);
      vec3 p;
      p.y = wrap(seat.y * uBox.y - uSpeed * (${snow ? '0.6 + 0.8' : '0.85 + 0.3'} * own) * uTime, uCentre.y, uBox.y);
      vec2 slide = uFall.xz * (uOrigin.y - p.y);
      ${snow ? 'slide += uBlock * 0.35 * vec2(sin(uTime * (0.5 + seat.x) + 6.28 * seat.z), sin(uTime * (0.4 + seat.z) + 6.28 * own));' : ''}
      p.x = wrap(seat.x * uBox.x + slide.x, uCentre.x, uBox.x);
      p.z = uFlat ? uCentre.z : wrap(seat.z * uBox.z + slide.y, uCentre.z, uBox.z);
      float size = uBlock * (uFlat ? 0.5 + 0.7 * seat.z : 1.0);
      vGain = share(id, uCount) * edge(p);
      for (int i = 0; i < uRoofs; i++) {
        vec3 c = (uInto[i] * vec4(p, 1.0)).xyz;
        if (c.y < topAt(i, c.xz)) vGain = 0.0;
      }
      vec4 clip = projectionMatrix * viewMatrix * vec4(p, 1.0);
      float px = pixels(clip);
      ${snow ? `float w = size * (0.05 + 0.05 * own);
      float thin = max(1.0, 1.2 / (w * px));
      vGain /= thin * thin;
      vec4 at = viewMatrix * vec4(p, 1.0);
      at.xy += position.xy * w * thin;
      gl_Position = projectionMatrix * at;` : `float w = size * 0.017;
      float thin = max(1.0, 1.1 / (w * px));
      vGain /= sqrt(thin);
      vec3 along = normalize(uFall);
      vec3 side = cross(along, uFlat ? vec3(0.0, 0.0, 1.0) : cameraPosition - p);
      side = length(side) > 1e-4 ? normalize(side) : vec3(1.0, 0.0, 0.0);
      p += side * position.x * w * thin + along * (position.y - 0.5) * size * (0.45 + 0.35 * own);
      gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);`}
      if (vGain <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    }`;
  const dropFragment = (snow) => `
    uniform vec3 uColor;
    uniform float uAlpha;
    varying vec2 vUv;
    varying float vGain;
    void main() {
      gl_FragColor = vec4(uColor, uAlpha * vGain * ${snow ? '0.95' : '0.75 * (1.0 - 0.75 * vUv.y)'});
      #include <premultiplied_alpha_fragment>
    }`;
  /** 落地的水花：每颗水珠在一处蹦一下，下一轮换个地方 */
  const SPLASH_LIFE = 0.32;
  const SPLASH_VERTEX = `${WEATHER_HEAD}
    uniform float uSplashes;
    uniform bool uGround;
    flat varying int vFrame;
    void main() {
      int id = gl_InstanceID;
      float turn = uTime / ${SPLASH_LIFE} + rnd(id, 21);
      int n = int(floor(turn));
      float age = fract(turn);
      vec2 at = vec2(rnd(id, 100 + n * 4), rnd(id, 101 + n * 4)) * uBox.xz;
      vec3 p = vec3(wrap(at.x, uCentre.x, uBox.x), -1e9, wrap(at.y, uCentre.z, uBox.z));
      if (uGround) p.y = uOrigin.y;
      for (int i = 0; i < uRoofs; i++) {
        vec3 c = (uInto[i] * vec4(p.x, uOrigin.y, p.z, 1.0)).xyz;
        float h = topAt(i, c.xz);
        if (h >= 0.0) p.y = max(p.y, (uOut[i] * vec4(c.x, h, c.z, 1.0)).y);
      }
      float big = rnd(id, 102 + n * 4);
      vFrame = int(rnd(id, 103 + n * 4) * 4.0);
      vGain = p.y < -1e8 ? 0.0 : share(id, uSplashes) * edge(vec3(p.x, uCentre.y, p.z)) * (1.0 - smoothstep(0.7, 1.0, age));
      p.y += uBlock * (0.05 + (0.35 + 0.5 * big) * age * (1.0 - age));
      p.xz += uBlock * 0.25 * age * (vec2(rnd(id, 5), rnd(id, 6)) - 0.5);
      vUv = uv;
      vec4 seen = viewMatrix * vec4(p, 1.0);
      seen.xy += position.xy * uBlock * (0.2 + 0.12 * big);
      gl_Position = vGain > 0.0 ? projectionMatrix * seen : vec4(2.0, 2.0, 2.0, 1.0);
    }`;
  const SPLASH_FRAGMENT = `
    ${fxTextures(4)}
    uniform vec3 uColor;
    uniform float uAlpha;
    varying vec2 vUv;
    varying float vGain;
    flat varying int vFrame;
    void main() {
      vec2 uv = vUv, dx = dFdx(uv), dy = dFdy(uv);
      vec4 c = vec4(0.0);
      ${fxSample(4)}
      if (c.a < 0.1) discard;
      gl_FragColor = vec4(mix(c.rgb, vec3(1.0), 0.35) * uColor, c.a * uAlpha * vGain);
      #include <premultiplied_alpha_fragment>
    }`;
  /** 闪电的亮度：一下最亮，暗下去再闪一两下。s 是打下来以后几秒（按寿命折到 0.6 秒），a、b 随机 */
  function strikeGlow(s, a, b) {
    if (s < 0 || s >= 0.6) return 0;
    const pulse = (at, k) => (s < at ? 0 : k * Math.exp(-(s - at) / 0.06));
    return Math.min(1, pulse(0, 1) + pulse(0.1 + 0.07 * a, 0.5 + 0.4 * b) + pulse(0.26 + 0.1 * b, 0.45 * a) + 0.2 * Math.exp(-s / 0.15)) * (1 - THREE.MathUtils.smoothstep(s, 0.45, 0.6));
  }
  const greyHsl = new THREE.Color();
  /** 天气里的天色：阴天发灰变暗，闪电时一片白 */
  function moody(hex, mood) {
    if (!mood || (mood.grey <= 0 && mood.flash <= 0)) return hex;
    greyHsl.setHex(hex, THREE.LinearSRGBColorSpace);
    const l = (0.3 * greyHsl.r + 0.59 * greyHsl.g + 0.11 * greyHsl.b) * 0.72;
    const mix = (v, grey, white) => {
      const g = v + (grey - v) * Math.min(1, mood.grey * 1.4);
      return Math.min(1, g + (white - g) * Math.min(1, mood.flash * 0.9));
    };
    return greyHsl.setRGB(mix(greyHsl.r, l * 0.93, 0.8), mix(greyHsl.g, l * 0.98, 0.84), mix(greyHsl.b, l * 1.06, 0.95), THREE.LinearSRGBColorSpace).getHex(THREE.LinearSRGBColorSpace);
  }

  async function fxDraw(def, index, destination, stage) {
    const self = () => layers[index];
    const holder = new THREE.Object3D();
    holder.userData.allayPassFx = def.id;
    holder.matrixAutoUpdate = false;
    destination.add(holder);
    const start = typeof def.from === 'number' ? def.from : 0;
    const v = {};
    for (const k of Object.keys(fx.defaults[def.kind])) v[k] = typeof def[k] === 'number' ? def[k] : fx.defaults[def.kind][k];
    const color = new THREE.Color(def.color);
    const now = { visible: false, opacity: 0, t: 0, matrix: new THREE.Matrix4(), draw: 1 };
    const base = new THREE.Matrix4();
    const emitter = new THREE.Matrix4();
    const own = new THREE.Matrix4();
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    const material = (vertexShader, fragmentShader, uniforms, depthWrite) => {
      const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms, transparent: true, depthWrite: !!stage && depthWrite });
      m.userData.blend = def.blend;
      return m;
    };
    const draws = [{
      apply: (visible, opacity, m, draw, t) => {
        now.visible = visible;
        now.opacity = opacity;
        now.t = t;
        now.draw = draw;
        now.matrix.copy(m);
        holder.visible = visible;
      },
    }];
    const glow = () => (stage ? Math.max(0, sample(self().tracks.emission, now.t)) : 0);

    if (def.kind === 'beam') {
      const tex = await ctx.resources.texture(def.texture || fx.beam);
      const box = new THREE.BoxGeometry(1, 1, 1).toNonIndexed();
      // 只要四个侧面；底边在原点，朝 +Y
      const keep = [];
      for (let i = 0; i < box.attributes.position.count; i++) if (Math.abs(box.attributes.normal.getY(i)) < 0.5) keep.push(i);
      const pick = (attr, n) => new THREE.Float32BufferAttribute(keep.flatMap((i) => Array.from({ length: n }, (_, k) => attr.array[i * n + k] + (n === 3 && k === 1 ? 0.5 : 0))), n);
      const layersOf = [[0.8, 1, true], [1, 0.25, false]].map(([width, alpha, solid], k) => {
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', pick(box.attributes.position, 3));
        g.setAttribute('uv', pick(box.attributes.uv, 2));
        const u = { uTex: { value: tex }, uColor: { value: new THREE.Color() }, uAlpha: { value: 1 }, uLength: { value: 1 }, uWidth: { value: v.size * width }, uSpin: { value: 0 }, uScroll: { value: 0 } };
        holder.add(fxMesh(g, material(BEAM_VERTEX, BEAM_FRAGMENT, u, solid), () => 1, stage, index + k / 1000));
        return { u, alpha, solid };
      });
      box.dispose();
      const up = new THREE.Vector3(0, 1, 0);
      const finish = () => {
        if (!now.visible) return;
        let length = v.reach;
        const target = byId.has(def.target) ? layers[byId.get(def.target)] : null;
        if (target) {
          fxBase(self(), base);
          p.setFromMatrixPosition(now.matrix);
          q.setFromMatrixPosition(base.multiply(chainAt(target, now.t, own))).sub(p);
          length = q.length();
          const k = scaleV.setFromMatrixScale(now.matrix).x || 1;
          if (length > 1e-6) quaternion.setFromUnitVectors(up, q.divideScalar(length));
          else quaternion.identity();
          holder.matrix.compose(p, quaternion, scaleV.set(k, k, k));
          length /= k;
        } else holder.matrix.copy(now.matrix);
        holder.matrixWorldNeedsUpdate = true;
        const drawn = Math.min(1, Math.max(0, now.draw));
        holder.visible = drawn > 0 && length > 1e-6;
        for (const { u, alpha, solid } of layersOf) {
          u.uColor.value.copy(color).multiplyScalar(1 + glow());
          u.uAlpha.value = alpha * now.opacity;
          u.uLength.value = Math.max(1e-6, length * drawn);
          u.uSpin.value = solid ? ((now.t * 45) % 360) * DEG : 0;
          u.uScroll.value = ((now.t * v.speed) / v.size) % 1;
        }
      };
      late.push(finish);
      return { draws, commit: () => undefined, unit: 1 };
    }

    if (def.kind === 'rope') {
      const style = def.rope || 'lead';
      const chain = style === 'chain';
      const particle = chain && !def.texture ? await ctx.resources.blockParticle(def.block || 'minecraft:iron_chain') : null;
      const tex = particle ? particle.texture : chain ? await ctx.resources.texture(def.texture) : null;
      // 白色是原来的颜色：拴绳的棕、钓鱼线的黑
      const plain = def.color.toUpperCase() === '#FFFFFF';
      if (style === 'lead') color.multiply(new THREE.Color('#80664D'));
      else if (style === 'line' && plain) color.set('#141414');
      const geometry = new THREE.InstancedBufferGeometry();
      const corners = ROPE_SEGMENTS * 8;
      const dynamic = (name, n) => {
        const attribute = new THREE.BufferAttribute(new Float32Array(corners * n), n);
        attribute.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(name, attribute);
        return attribute;
      };
      const place = dynamic('position', 3);
      const uv = dynamic('uv', 2);
      const tone = dynamic('fxColor', 4);
      const quads = [];
      for (let i = 0; i < corners; i += 4) quads.push(i, i + 1, i + 2, i, i + 2, i + 3);
      geometry.setIndex(quads);
      const m = material(ROPE_VERTEX, ropeFragment(chain), chain ? { uTex: { value: tex } } : {}, true);
      m.side = THREE.DoubleSide;
      holder.add(fxMesh(geometry, m, () => 1, stage, index));
      const width = { lead: 0.06, line: 0.02, chain: 3 / 16 }[style];
      const lit = !!stage && stage.lit && def.lit !== false;
      const from = new THREE.Vector3();
      const to = new THREE.Vector3();
      const sway = new THREE.Vector3();
      const side = new THREE.Vector3();
      const along = new THREE.Vector3();
      const wide = [new THREE.Vector3(), new THREE.Vector3()];
      const light = new THREE.Color();
      const world = new THREE.Vector3();
      const points = Array.from({ length: ROPE_SEGMENTS + 1 }, () => new THREE.Vector3());
      const grip = new THREE.Matrix4();
      /** 一头在 t 时刻的位置（所在合成的坐标）；写了部位就在那个部位上，拿不到时是图层的原点。另一头没接东西时返回 false */
      const endAt = (last, t, out) => {
        const id = last ? def.target : def.start;
        const held = byId.has(id) ? layers[byId.get(id)] : null;
        if (last && !held) return false;
        if (held) chainAt(held, t, emitter);
        const part = last ? def.targetPart : def.startPart;
        if (held && part && gripOf(held, part, t, grip)) emitter.multiply(grip);
        if (!last && held) emitter.multiply(localThen(self(), t, own));
        else if (!last) chainAt(self(), t, emitter);
        out.setFromMatrixPosition(emitter);
        return true;
      };
      late.push(() => {
        if (!now.visible) return;
        const t = now.t;
        fxBase(self(), holder.matrix);
        holder.matrixWorldNeedsUpdate = true;
        const drawn = Math.min(1, Math.max(0, now.draw));
        endAt(false, t, from);
        const block = v.size * Math.hypot(emitter.elements[0], emitter.elements[1], emitter.elements[2]);
        const tied = endAt(true, t, to);
        if (!tied) to.set(from.x, from.y - (v.reach * block) / v.size, from.z);
        const straight = from.distanceTo(to);
        const length = straight * (tied ? 1 + Math.max(0, sample(self().tracks.slack, t)) : 1);
        holder.visible = drawn > 0 && straight > 1e-6;
        if (!holder.visible) return;
        const at = hang(from, to, length);
        // 两头动的时候，中间跟不上，过头再荡回来：当成一个挂在绳子中间的摆，取它在过去这段时间里的响应
        at(length / 2, p);
        const sag = tied ? Math.max(0, (from.y + to.y) / 2 - p.y) : length / 2;
        sway.set(0, 0, 0);
        if (sag > block * 0.02) {
          const w = Math.sqrt(28 / Math.max(0.3, sag / block));
          const step = 3 / (0.24 * w) / 32;
          let total = 0;
          for (let i = 1; i <= 32; i++) {
            const k = Math.exp(-0.24 * w * i * step) * Math.sin(0.97 * w * i * step);
            total += k;
            endAt(false, t - i * step, p);
            if (tied) p.add((endAt(true, t - i * step, q), q)).multiplyScalar(0.5);
            sway.addScaledVector(p, k);
          }
          sway.divideScalar(total).sub(tied ? p.copy(from).add(to).multiplyScalar(0.5) : from).setY(0);
          // 荡得越远越费劲，最多荡到和下垂的深度一样
          const off = sway.length();
          if (off > 1e-6) sway.multiplyScalar((sag * Math.tanh(off / sag)) / off);
        }
        const found = stage && lands.length > 0 ? landsUnder(stage, holder.matrix) : [];
        const inside = (o) => found.some(({ handle, into }) => (landP.copy(o).applyMatrix4(into), handle.solid(landP.x, landP.y, landP.z)));
        const held = found.length > 0 && (inside(from) || (tied && inside(to)));
        const thick = (width * block) / 2;
        // 碰到地面的地方贴着地面走；两头接在哪里就在哪里，不动。k 是这一点两头连线的高度
        const floorAt = (o, u) => (u <= 0 || (tied && u >= 1) ? -Infinity : landAt(found, o.x, tied ? from.y + (to.y - from.y) * Math.min(1, Math.max(0, Math.hypot(o.x - from.x, o.z - from.z) / Math.max(1e-6, Math.hypot(to.x - from.x, to.z - from.z)))) : from.y, o.z, held) + thick);
        let resting = false;
        if (found.length > 0 && sag > block * 0.02) {
          // 搭在地上的那一截荡不起来：按悬空的深度还剩几成减小摆幅
          let free = 0;
          let left = 0;
          for (let i = 1; i < ROPE_SEGMENTS; i++) {
            const u = i / ROPE_SEGMENTS;
            at(length * u, p);
            const line = tied ? from.y + (to.y - from.y) * u : from.y;
            free += Math.max(0, line - p.y);
            left += Math.max(0, line - Math.max(p.y, floorAt(p, u)));
          }
          if (free > 0) sway.multiplyScalar(left / free);
        }
        for (let i = 0; i <= ROPE_SEGMENTS; i++) {
          const u = (i / ROPE_SEGMENTS) * drawn;
          const o = at(length * u, points[i]).addScaledVector(sway, tied ? 4 * u * (1 - u) : u * u);
          if (found.length === 0) continue;
          const floor = floorAt(o, u);
          if (o.y < floor) {
            o.y = floor;
            resting = true;
          }
        }
        // 贴地以后每段不再一样长，链环按实际的长度铺
        let run = 0;
        // 两片十字交叉的带子；侧面取和两头连线垂直的水平方向，整根绳子不打转
        side.set(from.z - to.z, 0, to.x - from.x);
        if (side.lengthSq() < 1e-6 * straight * straight) side.set(0, 0, 1);
        side.normalize();
        const emission = glow();
        const half = (width * block) / 2;
        for (let i = 0; i < ROPE_SEGMENTS; i++) {
          const [a, b] = [points[i], points[i + 1]];
          const ran = run;
          run += a.distanceTo(b);
          along.subVectors(b, a).normalize().cross(side).normalize();
          wide[0].addVectors(side, along).multiplyScalar(half * Math.SQRT1_2);
          wide[1].subVectors(side, along).multiplyScalar(half * Math.SQRT1_2);
          const shade = style === 'lead' && i % 2 === 1 ? 0.45 : 1;
          // fxLight 自己要用 fxColor，先算灯光
          if (lit) fxLight(stage.lighting, world.copy(a).applyMatrix4(holder.matrix), light);
          else light.setRGB(1, 1, 1);
          fxColor.setRGB(color.r * (light.r + emission), color.g * (light.g + emission), color.b * (light.b + emission));
          for (let k = 0; k < 2; k++) {
            const n = i * 8 + k * 4;
            const w = wide[k];
            place.setXYZ(n, a.x - w.x, a.y - w.y, a.z - w.z);
            place.setXYZ(n + 1, a.x + w.x, a.y + w.y, a.z + w.z);
            place.setXYZ(n + 2, b.x + w.x, b.y + w.y, b.z + w.z);
            place.setXYZ(n + 3, b.x - w.x, b.y - w.y, b.z - w.z);
            const [v0, v1] = resting ? [ran / block, run / block] : [i, i + 1].map((j) => (length * drawn * j) / ROPE_SEGMENTS / block);
            uv.setXY(n, (k * 3) / 16, v0);
            uv.setXY(n + 1, (k * 3 + 3) / 16, v0);
            uv.setXY(n + 2, (k * 3 + 3) / 16, v1);
            uv.setXY(n + 3, (k * 3) / 16, v1);
            for (let c = 0; c < 4; c++) tone.setXYZW(n + c, fxColor.r * shade, fxColor.g * shade, fxColor.b * shade, now.opacity);
          }
        }
        place.needsUpdate = uv.needsUpdate = tone.needsUpdate = true;
      });
      return { draws, commit: () => undefined, unit: 1 };
    }

    if (def.kind === 'rain' || def.kind === 'snow') {
      const snow = def.kind === 'snow';
      const none = new THREE.DataTexture(new Float32Array([-1]), 1, 1, THREE.RedFormat, THREE.FloatType);
      none.needsUpdate = true;
      disposables.push(none);
      const shared = {
        uCentre: { value: new THREE.Vector3() }, uBox: { value: new THREE.Vector3(v.radius * 2, v.radius * 1.6, v.radius * 2) }, uOrigin: { value: new THREE.Vector3() }, uFall: { value: new THREE.Vector3(0, -1, 0) },
        uTime: { value: 0 }, uAmount: { value: 1 }, uCount: { value: v.count }, uBlock: { value: v.size }, uSpeed: { value: v.speed }, uPixel: { value: ctx.stage.height * ctx.stage.pixelScale }, uFlat: { value: !stage },
        uSeed: { value: def.seed }, uRoofs: { value: 0 }, uInto: { value: Array.from({ length: MAX_ROOFS }, () => new THREE.Matrix4()) }, uOut: { value: Array.from({ length: MAX_ROOFS }, () => new THREE.Matrix4()) },
        uTop0: { value: none }, uTop1: { value: none }, uTop2: { value: none }, uTop3: { value: none },
        uColor: { value: new THREE.Color() }, uAlpha: { value: 1 },
      };
      if (!stage) shared.uBox.value.set(ctx.stage.width * 1.2, ctx.stage.height * 1.2, 1);
      const quad = () => {
        const g = new THREE.InstancedBufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
        g.setIndex([0, 1, 2, 0, 2, 3]);
        return g;
      };
      // 不透明度之外还有多少颗要画：一颗都看不见的不交给显卡
      const alive = (n) => () => Math.min(n, Math.ceil(n * shared.uAmount.value * 1.05));
      const drops = material(dropVertex(snow), dropFragment(snow), shared, false);
      drops.side = THREE.DoubleSide;
      holder.add(fxMesh(quad(), drops, alive(v.count), stage, index));
      if (!snow && v.splash > 0 && stage) {
        const drip = await Promise.all([0, 1, 2, 3].map((i) => ctx.resources.texture(`minecraft:particle/splash_${i}`)));
        const u = { ...shared, uSplashes: { value: v.splash }, uGround: { value: def.ground === true } };
        drip.forEach((tex, i) => (u[`uTex${i}`] = { value: tex }));
        holder.add(fxMesh(quad(), material(SPLASH_VERTEX, SPLASH_FRAGMENT, u, false), alive(v.splash), stage, index + 0.001));
      }
      const size = v.size;
      const covers = [];
      const lit = !!stage && stage.lit && def.lit !== false;
      const amountOf = () => (now.visible ? Math.min(1, Math.max(0, sample(self().tracks.amount, now.t))) : 0);
      if (stage) moods.push(() => {
        const amount = Math.min(1, amountOf() * now.opacity);
        stage.mood.grey = Math.max(stage.mood.grey, v.overcast * amount);
        if (amount > packWeather.strength) {
          packWeather.weather = snow ? 'snow' : 'rain';
          packWeather.strength = amount;
        }
      });
      late.push(() => {
        const amount = amountOf();
        shared.uAmount.value = amount;
        holder.visible = amount > 0;
        if (!holder.visible) return;
        const e = now.matrix.elements;
        shared.uTime.value = now.t;
        shared.uAlpha.value = now.opacity;
        shared.uOrigin.value.set(e[12], e[13], e[14]);
        // 图层往哪边歪，雨就往哪边斜；最多斜到 75°
        p.set(-e[4], -e[5], -e[6]).normalize();
        const steep = Math.max(0.26, -p.y);
        shared.uFall.value.set(p.x / steep, -1, p.z / steep);
        const cam = fxCamera(self(), stage);
        if (stage) {
          cam.updateMatrixWorld();
          cam.getWorldDirection(q);
          shared.uCentre.value.setFromMatrixPosition(cam.matrixWorld).addScaledVector(q, v.radius * 0.7);
        } else shared.uCentre.value.set(0, 0, 0);
        shared.uBlock.value = size;
        let n = 0;
        if (stage) {
          covers.length = 0;
          for (const [id, roof] of roofs) {
            const l = layers[byId.get(id)];
            if (roof.stage === stage && l.visible) covers.push(roof);
          }
          covers.sort((a, b) => b.area - a.area);
          for (; n < Math.min(MAX_ROOFS, covers.length); n++) {
            const roof = covers[n];
            const l = roof.layer();
            shared.uOut.value[n].copy(l.world).scale(scaleV.setScalar(l.unit)).multiply(roof.offset);
            shared.uInto.value[n].copy(shared.uOut.value[n]).invert();
            shared[`uTop${n}`].value = roof.texture;
          }
          for (let i = n; i < MAX_ROOFS; i++) shared[`uTop${i}`].value = none;
        }
        shared.uRoofs.value = n;
        const glowing = glow();
        const tone = shared.uColor.value;
        if (lit) {
          fxLight(stage.lighting, shared.uCentre.value, tone);
          tone.setRGB(color.r * (Math.min(1.6, tone.r) + glowing), color.g * (Math.min(1.6, tone.g) + glowing), color.b * (Math.min(1.6, tone.b) + glowing));
        } else tone.copy(color).multiplyScalar(1 + glowing);
      });
      return { draws, commit: () => undefined, unit: 1 };
    }

    if (def.kind === 'lightning') {
      const TRUNK = 14;
      const FORKS = 3;
      const TWIGS = 5;
      const SHELLS = [[0.09, 1], [0.26, 0.35], [0.7, 0.12]];
      const pieces = TRUNK + FORKS * TWIGS;
      const vertices = pieces * SHELLS.length * 16;
      const geometry = new THREE.InstancedBufferGeometry();
      const place = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3);
      place.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', place);
      geometry.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(vertices * 2), 2));
      const tone = new THREE.BufferAttribute(new Float32Array(vertices * 4), 4);
      tone.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('fxColor', tone);
      const quads = [];
      for (let i = 0; i < vertices; i += 4) quads.push(i, i + 1, i + 2, i, i + 2, i + 3);
      geometry.setIndex(quads);
      const m = material(ROPE_VERTEX, ropeFragment(false), {}, false);
      m.side = THREE.DoubleSide;
      // 一层层光叠起来
      m.userData.blend = 'add';
      holder.add(fxMesh(geometry, m, () => 1, stage, index));
      const rng = ctx.random(`lightning:${def.id}:${def.seed}`);
      const table = Float32Array.from({ length: 4096 }, () => rng.next());
      const r = (strike, i) => table[(((strike * 131 + i) % 4096) + 4096) % 4096];
      const timeOf = (k) => start + (v.every > 0 ? (k + (k > 0 ? 0.6 * r(k, 0) : 0)) * v.every : 0);
      /** 这一刻是第几道、有多亮 */
      const state = { strike: 0, glow: 0 };
      const flash = () => {
        const last = v.every > 0 ? Math.max(0, Math.floor((now.t - start) / v.every)) : 0;
        state.strike = last > 0 && now.t < timeOf(last) ? last - 1 : last;
        const s = ((now.t - timeOf(state.strike)) * 0.6) / v.life;
        state.glow = now.visible ? strikeGlow(s, r(state.strike, 1), r(state.strike, 2)) : 0;
        return state.glow * now.opacity;
      };
      if (stage) {
        const used = doc.layers.filter((l) => l.type === 'light' && l.kind === 'ambient' && containerOf(l) === containerOf(def)).length;
        stage.flashes = (stage.flashes || 0) + 1;
        const entry = stage.lit && v.flash > 0 && used + stage.flashes <= 8 ? { color: color.getHex(), intensity: 0 } : null;
        if (entry) stage.lighting.ambient.push(entry);
        moods.push(() => {
          const k = flash() * v.flash;
          stage.mood.flash = Math.max(stage.mood.flash, k);
          if (entry) entry.intensity = Math.min(64, 1.8 * k);
        });
      } else moods.push(flash);
      const points = [new THREE.Vector3(), new THREE.Vector3()];
      late.push(() => {
        holder.visible = now.visible && state.glow > 0;
        if (!holder.visible) return;
        fxBase(self(), base);
        const target = byId.has(def.target) ? layers[byId.get(def.target)] : null;
        if (target) p.setFromMatrixPosition(base.multiply(chainAt(target, now.t, own)));
        else p.setFromMatrixPosition(now.matrix);
        holder.matrix.makeTranslation(p);
        holder.matrixWorldNeedsUpdate = true;
        const k = state.strike;
        const height = v.reach;
        const angle = r(k, 3) * Math.PI * 2;
        const away = v.radius * Math.sqrt(r(k, 4));
        const foot = [Math.cos(angle) * away, Math.sin(angle) * away];
        let at = 0;
        const bright = Math.min(1, state.glow * 1.6) * now.opacity;
        const lift = 1 + glow();
        const strip = (a, b, thick) => {
          for (const [width, alpha] of SHELLS) {
            const w = (width * thick * v.size) / 2;
            // 方形的截面，上下相接，同原版
            for (const [x0, z0, x1, z1] of [[-w, -w, w, -w], [w, -w, w, w], [w, w, -w, w], [-w, w, -w, -w]]) {
              place.setXYZ(at, a.x + x0, a.y, a.z + z0);
              place.setXYZ(at + 1, a.x + x1, a.y, a.z + z1);
              place.setXYZ(at + 2, b.x + x1, b.y, b.z + z1);
              place.setXYZ(at + 3, b.x + x0, b.y, b.z + z0);
              for (let c = 0; c < 4; c++) tone.setXYZW(at + c, color.r * lift, color.g * lift, color.b * lift, alpha * bright);
              at += 4;
            }
          }
        };
        // 主干从落点往上左右乱拐，越往上偏得越远；岔枝从半空往下伸，没到地面就断了
        const step = height / TRUNK;
        const trunk = [];
        let [x, z] = foot;
        for (let i = 0; i <= TRUNK; i++) {
          trunk.push([x, i * step, z]);
          x += (r(k, 10 + i * 2) - 0.5) * step * 1.1;
          z += (r(k, 11 + i * 2) - 0.5) * step * 1.1;
        }
        for (let i = 0; i < TRUNK; i++) strip(points[0].fromArray(trunk[i]), points[1].fromArray(trunk[i + 1]), 1);
        for (let f = 0; f < FORKS; f++) {
          const from = 4 + Math.floor(r(k, 60 + f) * (TRUNK - 5));
          let [bx, by, bz] = trunk[from];
          const lean = r(k, 70 + f) * Math.PI * 2;
          for (let i = 0; i < TWIGS; i++) {
            points[0].set(bx, by, bz);
            bx += (Math.cos(lean) * 0.7 + (r(k, 80 + f * 20 + i * 2) - 0.5) * 1.2) * step * 0.7;
            bz += (Math.sin(lean) * 0.7 + (r(k, 81 + f * 20 + i * 2) - 0.5) * 1.2) * step * 0.7;
            by = Math.max(0, by - step * 0.7);
            strip(points[0], points[1].set(bx, by, bz), 0.6 * (1 - i / (TWIGS + 1)));
          }
        }
        place.needsUpdate = tone.needsUpdate = true;
      });
      return { draws, commit: () => undefined, unit: 1 };
    }

    // 自己选了贴图时每批都用它，爆炸就不要中间那几团火光了
    const debris = def.kind === 'debris';
    const step = def.kind === 'step';
    const chip = debris || step ? def.texture || (def.block || (step ? 'minecraft:grass_block' : 'minecraft:stone')) + stateSuffix(def.state) : null;
    const parts = def.texture || debris ? [{ ...(debris ? fx.parts.debris[0] : fx.parts[def.kind].at(-1)), share: 1, frames: [chip || def.texture] }] : fx.parts[def.kind].map((part) => (part.bits ? { ...part, frames: [chip] } : part));
    const ids = [...new Set(parts.flatMap((part) => part.frames))];
    /** 方块贴图自己的颜色（草、树叶），只乘在碎屑上 */
    const chipColor = new THREE.Color(1, 1, 1);
    const frames = await Promise.all(
      ids.map(async (id) => {
        if (id !== chip || def.texture) return ctx.resources.texture(id);
        const particle = await ctx.resources.blockParticle(id);
        chipColor.set(particle.color);
        return particle.texture;
      }),
    );
    if (debris) color.multiply(chipColor);
    const cells = frames.map(() => new THREE.Vector4(0, 0, 1, 1));
    const strips = frames.map((tex) => ctx.resources.animation(tex));
    strips.forEach((a, i) => a && cells[i].set(...a.offset(0), a.repeat[0], a.repeat[1]));

    const count = v.count;
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    // 寿命最长的比 life 长三成，多留出这些位置
    const burst = fx.bursts.includes(def.kind) || (debris && v.emit === 0);
    const room = burst ? count : Math.ceil(count * 1.3) + 2;
    const attribute = (name, n) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(room * n), n);
      a.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute(name, a);
      return a;
    };
    const place = attribute('fxPlace', 4);
    const tone = attribute('fxColor', 4);
    const looks = attribute('fxLook', 4);
    let shown = 0;
    // 碎屑只取贴图上的一小块
    const uniforms = { uCells: { value: cells }, uCrop: { value: ids.map((id) => (id === chip ? 0.25 : 1)) } };
    frames.forEach((tex, i) => (uniforms[`uTex${i}`] = { value: tex }));
    holder.add(fxMesh(geometry, material(fxVertex(frames.length), fxFragment(frames.length), uniforms, true), () => shown, stage, index));

    const rng = ctx.random(`fx:${def.id}:${def.seed}`);
    const table = Float32Array.from({ length: FX_ROWS * FX_RANDOMS }, () => rng.next());
    const rate = burst ? 0 : count / v.life;
    const first = !burst && def.prewarm ? -Math.ceil(v.life * 1.3 * rate) : 0;
    const total = burst ? count : v.emit > 0 ? Math.max(1, Math.round(v.emit * rate)) : Infinity;
    const colorTo = def.colorTo ? new THREE.Color(def.colorTo) : null;
    const births = new Map();
    function birth(i) {
      let b = births.get(i);
      if (b) return b;
      b = new Float64Array(FX_BIRTH);
      const row = (((i % FX_ROWS) + FX_ROWS) % FX_ROWS) * FX_RANDOMS;
      const r = (k) => table[row + k];
      const at = start + (burst ? (v.emit * i) / count : i / rate);
      const source = byId.has(def.target) ? layers[byId.get(def.target)] : null;
      if (source) chainAt(source, at, emitter).multiply(localThen(self(), at, own));
      else chainAt(self(), at, emitter);
      const e = emitter.elements;
      const scale = Math.hypot(e[0], e[1], e[2]);
      // 按份额分批：同一批的粒子在整段时间里均匀散开
      let part = 0;
      for (let x = r(0); part < parts.length - 1 && x >= parts[part].share; part++) x -= parts[part].share;
      const P = parts[part];
      // 出生点在球里均匀；方向在以 +Y 为轴的圆锥里均匀
      const a0 = r(1) * Math.PI * 2;
      const c0 = r(2) * 2 - 1;
      const s0 = Math.sqrt(1 - c0 * c0) * Math.cbrt(r(3)) * v.radius;
      p.set(Math.cos(a0) * s0, c0 * Math.cbrt(r(3)) * v.radius, Math.sin(a0) * s0).applyMatrix4(emitter);
      const c1 = 1 - r(4) * (1 - Math.cos((v.spread / 2) * DEG));
      const s1 = Math.sqrt(Math.max(0, 1 - c1 * c1));
      const a1 = r(5) * Math.PI * 2;
      q.set(Math.cos(a1) * s1, c1, Math.sin(a1) * s1).transformDirection(emitter).multiplyScalar(v.speed * P.speed * scale * (0.4 + 0.6 * r(6)));
      b[0] = p.x;
      b[1] = p.y;
      b[2] = p.z;
      b[3] = q.x;
      b[4] = q.y;
      b[5] = q.z;
      b[6] = v.size * P.size * scale * (0.7 + 0.6 * r(7));
      b[7] = v.life * P.life * (0.7 + 0.6 * r(8));
      b[8] = at;
      b[9] = part;
      b[10] = ids.indexOf(P.frames[Math.min(P.frames.length - 1, Math.floor(r(6) * P.frames.length))]);
      b[11] = P.by === 'pick' && !P.upright ? Math.floor(r(3) * 4) * (Math.PI / 2) : 0;
      b[12] = P.shade + (1 - P.shade) * r(9);
      if (P.gather) {
        // 记住往哪里聚（出生时的中心）和从哪里来
        q.set(p.x, p.y, p.z);
        p.setFromMatrixPosition(emitter);
        q.sub(p).toArray(b, 3);
        p.toArray(b, 0);
      }
      if (step) {
        // 站着不动时脚下不扬尘
        const back = byId.has(def.target) ? layers[byId.get(def.target)] : self();
        chainAt(back, at - 0.05, emitter);
        own.copy(emitter);
        chainAt(back, at, emitter);
        if (Math.hypot(emitter.elements[12] - own.elements[12], emitter.elements[14] - own.elements[14]) < v.size * scale * 0.1) b[7] = 0;
        if (source) emitter.multiply(localThen(self(), at, own));
      }
      if (P.bits) {
        // 按像素对齐地裁一小块
        b[13] = Math.floor(((r(7) * 71) % 1) * 13) / 16;
        b[14] = Math.floor(((r(8) * 67) % 1) * 13) / 16;
        b[11] = 0;
      }
      if (debris) {
        // 从方块里各处往外崩；边敲边掉的从表面出来
        q.set(r(1) * 2 - 1, r(2) * 2 - 1, r(3) * 2 - 1);
        if (!burst) q.divideScalar(Math.max(1e-6, Math.abs(q.x), Math.abs(q.y), Math.abs(q.z)));
        p.copy(q).multiplyScalar(v.radius).applyMatrix4(emitter);
        q.x += (r(4) - 0.5) * 0.8;
        q.y += 0.25 + r(5) * 0.6;
        q.z += ((r(4) * 61) % 1) * 0.8 - 0.4;
        q.transformDirection(emitter).multiplyScalar(v.speed * scale * (0.35 + 0.65 * r(6)));
        p.toArray(b, 0);
        q.toArray(b, 3);
      }
      if (P.bits) {
        // 落地的时刻：高度先升后降，落过地面以后不会再上来，二分就行
        b[15] = Infinity;
        if (v.rest > 0 && v.gravity > 0) {
          const floor = emitter.elements[13] - v.rest * scale + b[6] / 2;
          const above = (s) => b[1] + b[4] * fxReach(v.drag, s) - fxFall(v, s) > floor;
          if (!above(b[7])) {
            let [x, y] = [0, b[7]];
            for (let n = 0; n < 40; n++) {
              const mid = (x + y) / 2;
              if (above(mid)) x = mid;
              else y = mid;
            }
            b[15] = y;
          }
        }
      }
      // 挂着的角色还没装好：这一帧会重来，先不记
      if (wanted.size === 0) births.set(i, b);
      return b;
    }
    const frameIndex = parts.map((part) => part.frames.map((id) => ids.indexOf(id)));
    const order = Array.from({ length: room }, () => ({ i: 0, x: 0, y: 0, z: 0, depth: 0 }));
    const alive = [];
    const light = new THREE.Color();
    const tints = parts.map((part) => (part.tint ? new THREE.Color(part.tint) : null));
    const hueTmp = new THREE.Color();
    const hueOf = (hue, i) => {
      const row = (((i % FX_ROWS) + FX_ROWS) % FX_ROWS) * FX_RANDOMS;
      const [x, y] = [(table[row + 9] * 71) % 1, (table[row + 7] * 67) % 1];
      if (hue === 'rainbow') return hueTmp.setHSL(x, 0.95, 0.55);
      return x < 0.25 ? hueTmp.setRGB(0.6 + y * 0.2, 0.6 + y * 0.3, y * 0.2, THREE.SRGBColorSpace) : hueTmp.setRGB(0.1 + y * 0.2, 0.4 + y * 0.3, y * 0.2, THREE.SRGBColorSpace);
    };
    const finish = () => {
      shown = 0;
      if (!now.visible) return;
      const t = now.t;
      // 长片里放过的粒子不一直留着，要用时再算一遍
      if (births.size > 8 * room + 64) births.clear();
      strips.forEach((a, i) => {
        if (!a) return;
        const [x, y] = a.offset(a.frameAt(t).index);
        cells[i].x = x;
        cells[i].y = y;
      });
      fxBase(self(), base);
      const grown = Math.hypot(base.elements[0], base.elements[1], base.elements[2]);
      const cam = fxCamera(self(), stage);
      cam.updateMatrixWorld();
      const view = cam.matrixWorldInverse.elements;
      const lo = burst ? 0 : Math.max(first, Math.ceil((t - start - v.life * 1.3) * rate));
      const hi = burst ? total - 1 : Math.min(total - 1, Math.floor((t - start) * rate + 1e-9));
      alive.length = 0;
      for (let i = lo; i <= hi && alive.length < room; i++) {
        const b = birth(i);
        const s = t - b[8];
        if (s < -1e-9 || s >= b[7]) continue;
        const P = parts[b[9]];
        const flown = P.bits ? Math.min(s, b[15]) : s;
        const e = fxReach(v.drag, flown);
        const fall = fxFall(v, flown) * (P.fall === undefined ? 1 : P.fall);
        if (P.gather) {
          // 起步慢，越近越快，同原版
          const k = 1 - (s / b[7]) ** 2;
          p.set(b[0] + b[3] * k, b[1] + b[4] * k, b[2] + b[5] * k);
        } else p.set(b[0] + b[3] * e, b[1] + b[4] * e - fall, b[2] + b[5] * e);
        if (P.sway) {
          const wide = b[6] * P.sway;
          p.x += wide * (Math.sin(s * (1.3 + b[12]) + b[8] * 7) - Math.sin(b[8] * 7));
          p.z += wide * (Math.cos(s * (1.1 + b[12]) + b[8] * 5) - Math.cos(b[8] * 5));
        }
        p.applyMatrix4(base);
        const o = order[alive.length];
        o.i = i;
        o.x = p.x;
        o.y = p.y;
        o.z = p.z;
        o.depth = view[2] * p.x + view[6] * p.y + view[10] * p.z;
        alive.push(o);
      }
      // 远的先画；一样远的按出生先后，结果不靠排序算法的稳定性
      alive.sort((a, b) => a.depth - b.depth || a.i - b.i);
      const emission = glow();
      for (const o of alive) {
        const b = birth(o.i);
        const P = parts[b[9]];
        const age = Math.min(1, Math.max(0, (t - b[8]) / b[7]));
        const f = frameIndex[b[9]];
        place.setXYZW(shown, o.x, o.y, o.z, b[6] * grown * (P.grow[0] + (P.grow[1] - P.grow[0]) * age));
        looks.setXYZW(shown, P.by === 'age' ? f[Math.min(f.length - 1, Math.floor(age * f.length))] : b[10], b[11], b[13], b[14]);
        fxColor.copy(color);
        if (colorTo) fxColor.lerp(colorTo, age);
        if (P.bits && step) fxColor.multiply(chipColor);
        if (P.hue) fxColor.multiply(hueOf(P.hue, o.i));
        if (tints[b[9]]) fxColor.multiply(tints[b[9]]);
        let { r, g, b: blue } = fxColor.multiplyScalar(b[12] ** 2.2);
        if (stage && stage.lit && (typeof def.lit === 'boolean' ? def.lit : P.lit)) {
          fxLight(stage.lighting, o, light);
          r *= light.r + emission;
          g *= light.g + emission;
          blue *= light.b + emission;
        } else {
          r *= 1 + emission;
          g *= 1 + emission;
          blue *= 1 + emission;
        }
        tone.setXYZW(shown, r, g, blue, now.opacity * (P.fade > 0 ? Math.min(1, (1 - age) / P.fade) : 1));
        shown++;
      }
      place.needsUpdate = tone.needsUpdate = looks.needsUpdate = true;
    };
    late.push(finish);
    return { draws, commit: () => undefined, unit: 1 };
  }

  // ---- 碎裂（docs/animation-editor.md 第 14 节）----
  // 每一块的轨迹在碎开的那一刻定好：抛物线、落地、弹几下、停住，都是时间的闭式。碎开以后不再跟着图层动。

  const MAX_PIECES = 1000;
  /** 24 个摆正的朝向：落地停下时转到最近的一个 */
  const UPRIGHT = [];
  for (let x = 0; x < 4; x++)
    for (let y = 0; y < 4; y++)
      for (let z = 0; z < 4; z++) {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((x * Math.PI) / 2, (y * Math.PI) / 2, (z * Math.PI) / 2));
        if (!UPRIGHT.some((o) => Math.abs(o.dot(q)) > 0.99)) UPRIGHT.push(q);
      }

  const shatterStart = (def) => (typeof def.from === 'number' ? def.from : 0) + def.shatter.at;
  const shatterSpan = (def) => (typeof def.shatter.life === 'number' ? def.shatter.life : Infinity);
  /** 碎开以后 s 秒时每块有多大：到了存在时间就缩没 */
  const shatterScale = (def, s) => {
    const life = shatterSpan(def);
    return life === Infinity ? 1 : Math.min(1, Math.max(0, (life - s) / (life * 0.25)));
  };

  /**
   * 一块的轨迹。start 是碎开时的中心，v 是初速度，half(q) 是朝向 q 时中心离地多高才算落地；spin 是 { axis, speed }，不转时不给。
   * 返回 (s, 位置, 朝向) => void
   */
  function flight(sh, start, v, turn, spin, half, lying) {
    const g = sh.gravity;
    const ground = typeof sh.ground === 'number' && g > 0 ? sh.ground : null;
    if (ground === null) {
      return (s, at, q) => {
        at.set(start.x + v.x * s, start.y + v.y * s - 0.5 * g * s * s, start.z + v.z * s);
        if (spin) q.setFromAxisAngle(spin.axis, spin.speed * s).multiply(turn);
      };
    }
    /** 一段一段的：开始时刻、位置、速度、已经转过的角、转速。最后一段不动 */
    const plan = (floor) => {
      // 一开始就比地面低的，就停在原来的高度，不跳上来
      floor = Math.min(floor, start.y);
      const y0 = start.y;
      let s = (v.y + Math.sqrt(v.y * v.y + 2 * g * (y0 - floor))) / g;
      const hops = [{ s: 0, x: start.x, y: y0, z: start.z, vx: v.x, vy: v.y, vz: v.z, a: 0, w: spin ? spin.speed : 0 }];
      let up = Math.sqrt(v.y * v.y + 2 * g * (y0 - floor));
      for (let k = 0; ; k++) {
        const p = hops[k];
        const d = s - p.s;
        up *= sh.bounce;
        const more = k < 8 && up > 30;
        const keep = more ? 0.6 : 0;
        hops.push({ s, x: p.x + p.vx * d, y: floor, z: p.z + p.vz * d, vx: p.vx * keep, vy: more ? up : 0, vz: p.vz * keep, a: p.a + p.w * d, w: p.w * keep });
        if (!more) return hops;
        s += (2 * up) / g;
      }
    };
    let rest = null;
    let hops = plan(ground + half(turn));
    if (spin) {
      // 停下时躺平：先按现在的高度估出最后转到哪里，再取最近的摆正的朝向，按那个朝向的高度重排一遍
      const settle = () => {
        const end = new THREE.Quaternion().setFromAxisAngle(spin.axis, hops[hops.length - 1].a).multiply(turn);
        return lying.reduce((best, q) => (Math.abs(q.dot(end)) > Math.abs(best.dot(end)) + 1e-9 ? q : best));
      };
      rest = settle();
      hops = plan(ground + half(rest));
      rest = settle();
    }
    const last = hops[hops.length - 1];
    const from = Math.min(hops[1].s, last.s * 0.6);
    return (s, at, q) => {
      let k = hops.length - 1;
      while (k > 0 && s < hops[k].s) k--;
      const p = hops[k];
      const d = s - p.s;
      const still = k === hops.length - 1;
      at.set(p.x + p.vx * d, still ? p.y : p.y + p.vy * d - 0.5 * g * d * d, p.z + p.vz * d);
      if (!spin) return;
      q.setFromAxisAngle(spin.axis, p.a + p.w * d).multiply(turn);
      if (s > from) {
        const u = last.s > from ? Math.min(1, (s - from) / (last.s - from)) : 1;
        q.slerp(rest, u * u * (3 - 2 * u));
      }
    };
  }

  /** 碎开时每块往哪儿飞：离中心越远越快，加一点随机，再加往上的一下 */
  function burst(sh, rng, dir, radius, flat, out) {
    const r = radius > 0 ? Math.min(1, dir.length() / radius) : 0;
    if (r > 1e-6) dir.normalize();
    const a = rng.next() * Math.PI * 2;
    const c = rng.next() * 2 - 1;
    const w = Math.sqrt(1 - c * c);
    const k = 0.25 + 0.75 * rng.next();
    out.set(dir.x * (0.4 + 0.6 * r) + Math.cos(a) * w * 0.35, dir.y * (0.4 + 0.6 * r) + c * 0.35, flat ? 0 : dir.z * (0.4 + 0.6 * r) + Math.sin(a) * w * 0.35).multiplyScalar(sh.speed);
    out.y += sh.lift * k;
    return out;
  }

  /** 把一个多边形留在 axis 方向 side × (值 − at) ≤ 0 的那一半；顶点是 [x, y, z, 其余属性…]，切出来的点按比例插值 */
  function clipPolygon(poly, axis, at, side) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      const da = side * (a[axis] - at);
      const db = side * (b[axis] - at);
      if (da <= 0) out.push(a);
      if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
        const u = da / (da - db);
        const p = a.map((x, k) => x + (b[k] - x) * u);
        p[axis] = at;
        out.push(p);
      }
    }
    return out;
  }

  /** 模型的一个盒子：按第一个面的一条边和朝向定出它自己的坐标，顶点和法线都换进去 */
  function orient(part, eps) {
    const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (const { v } of part.tris) {
      a.fromArray(v[0]);
      b.fromArray(v[1]).sub(a);
      c.fromArray(v[2]).sub(a);
      if (b.length() < eps || c.cross(b).length() < eps * eps) continue;
      b.normalize();
      c.normalize();
      part.turn = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(b, c, a.crossVectors(b, c)));
      break;
    }
    if (!part.turn) return;
    const back = part.turn.clone().invert();
    for (const { v, normal } of part.tris) for (const p of v) {
      a.fromArray(p).applyQuaternion(back).toArray(p);
      if (normal >= 0) a.fromArray(p, normal).applyQuaternion(back).toArray(p, normal);
    }
  }

  /**
   * 把 object 里的网格按格子切成碎块。每个原来的网格对应一个新网格（材质共用），顶点每帧按所在的那一块重写。
   * 正好是一个长方体的（方块）每块都补成完整的小方块，里面的面用外面同一方向的贴图；别的形状切开处不补面。
   * 模型的每个盒子各切各的，沿盒子自己的三条边：piece.turn 是盒子的朝向，这一块的顶点、中心、大小都在盒子的坐标里。
   * 盒子缺的面，里面几层照对面补上，最外面仍然缺着，碎开那一刻看起来不变。
   * root 是图层的外层对象，返回的坐标（除了转过的盒子）都在它里面
   */
  function cutPieces(root, wanted) {
    root.updateMatrixWorld(true);
    const inverse = new THREE.Matrix4().copy(root.matrixWorld).invert();
    const box = new THREE.Box3().makeEmpty();
    const meshes = [];
    /** 每个盒子一项；不是模型时只有一项，turn 是 null */
    const boxes = new Map();
    root.traverseVisible((o) => {
      if (!o.isMesh || !o.geometry.attributes.position || o.geometry.attributes.position.count === 0) return;
      const g = o.geometry;
      const toRoot = new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
      const normals = new THREE.Matrix3().getNormalMatrix(toRoot);
      const names = Object.keys(g.attributes).filter((n) => n !== 'position');
      const shades = g.userData.faceShade;
      const partOf = g.userData.part;
      const n = g.index ? g.index.count : g.attributes.position.count;
      const p = new THREE.Vector3();
      const corner = (i) => {
        const at = g.index ? g.index.getX(i) : i;
        p.fromBufferAttribute(g.attributes.position, at).applyMatrix4(toRoot);
        box.expandByPoint(p);
        const out = [p.x, p.y, p.z];
        for (const name of names) {
          const attr = g.attributes[name];
          if (name === 'normal') {
            p.fromBufferAttribute(attr, at).applyMatrix3(normals).normalize();
            out.push(p.x, p.y, p.z);
          } else for (let k = 0; k < attr.itemSize; k++) out.push(attr.getComponent(at, k));
        }
        if (shades) out.push(shades[at]);
        return out;
      };
      const groups = g.groups.length > 0 ? g.groups : [{ start: 0, count: n, materialIndex: 0 }];
      meshes.push({ mesh: o, names, sizes: names.map((name) => g.attributes[name].itemSize), shades: !!shades, groups: groups.map((gr) => ({ material: gr.materialIndex || 0, tris: Array.from({ length: Math.floor(Math.min(gr.count, n - gr.start) / 3) }, (_, i) => {
        const v = [0, 1, 2].map((k) => corner(gr.start + i * 3 + k));
        const id = partOf ? partOf[g.index ? g.index.getX(gr.start + i * 3) : gr.start + i * 3] : -1;
        let part = boxes.get(id);
        if (!part) boxes.set(id, (part = { turn: null, back: null, tris: [], model: !!partOf }));
        const tri = { v, part, side: null, inner: false, normal: names.includes('normal') ? 3 + names.slice(0, names.indexOf('normal')).reduce((sum, name) => sum + g.attributes[name].itemSize, 0) : -1 };
        part.tris.push(tri);
        return tri;
      }) })) });
    });
    if (meshes.length === 0) return null;
    const size = box.getSize(new THREE.Vector3()).toArray();
    const longest = Math.max(...size, 1e-9);
    const eps = longest * 1e-5;
    const p = new THREE.Vector3();
    for (const part of boxes.values()) {
      if (part.model) orient(part, eps);
      const own = new THREE.Box3().makeEmpty();
      for (const tri of part.tris) for (const v of tri.v) own.expandByPoint(p.fromArray(v));
      part.lo = own.min.toArray();
      part.size = own.getSize(p).toArray();
      part.ids = new Map();
      /** 面整个贴在长方体的哪一面上：[轴, 朝外的方向] */
      for (const tri of part.tris) for (let k = 0; k < 3 && !tri.side; k++) {
        if (tri.v.every((v) => Math.abs(v[k] - part.lo[k]) < eps)) tri.side = [k, -1];
        else if (tri.v.every((v) => Math.abs(v[k] - part.lo[k] - part.size[k]) < eps)) tri.side = [k, 1];
      }
      part.solid = part.tris.every((tri) => tri.side !== null) && part.size.every((x) => x > (part.model ? eps : longest * 0.2));
    }
    for (let n = wanted; ; n--) {
      let total = 0;
      for (const part of boxes.values()) {
        part.cells = part.size.map((x) => Math.max(1, Math.round((x / longest) * n)));
        total += part.cells[0] * part.cells[1] * part.cells[2];
      }
      if (n <= 1 || total <= MAX_PIECES) break;
    }
    for (const part of boxes.values()) part.step = part.size.map((x, k) => x / part.cells[k]);
    for (const m of meshes) for (const gr of m.groups) for (const tri of gr.tris.slice()) {
      const { part, side } = tri;
      if (!part.model || !part.solid || part.cells[side[0]] < 2 || part.tris.some((o) => o.side[0] === side[0] && o.side[1] === -side[1])) continue;
      // 对面缺着：翻过去补一份，只给里面几层
      const v = tri.v.map((from) => from.map((x, k) => (tri.normal >= 0 && k >= tri.normal && k < tri.normal + 3 ? -x : x))).reverse();
      gr.tris.push({ ...tri, v, side: [side[0], -side[1]], inner: true });
    }
    const bounds = [];
    const owners = [];
    const pieceAt = (part, c) => {
      const key = (c[2] * part.cells[1] + c[1]) * part.cells[0] + c[0];
      let id = part.ids.get(key);
      if (id === undefined) {
        id = bounds.length;
        part.ids.set(key, id);
        bounds.push(new THREE.Box3().makeEmpty());
        owners.push(part);
      }
      return id;
    };
    const parts = meshes.map((m) => {
      const verts = [];
      const owner = [];
      const groups = [];
      const emit = (part, poly, c) => {
        const id = pieceAt(part, c);
        for (const v of poly) bounds[id].expandByPoint(p.fromArray(v));
        for (let i = 1; i + 1 < poly.length; i++) for (const v of [poly[0], poly[i], poly[i + 1]]) {
          verts.push(v);
          owner.push(id);
        }
      };
      for (const gr of m.groups) {
        const start = verts.length;
        for (const tri of gr.tris) {
          const { part, side } = tri;
          const { cells, step, lo, solid } = part;
          const cut = (poly, axis, c) => {
            if (axis === 3) return emit(part, poly, c);
            if (side && side[0] === axis) {
              // 贴在外面的面：长方体里每一层都来一份，别的只归最外面那一块
              for (let i = 0; i < cells[axis]; i++) {
                const outer = i === (side[1] > 0 ? cells[axis] - 1 : 0);
                if (solid ? tri.inner && outer : !outer) continue;
                const at = lo[axis] + step[axis] * (side[1] > 0 ? i + 1 : i);
                c[axis] = i;
                cut(solid ? poly.map((v) => v.map((x, k) => (k === axis ? at : x))) : poly, axis + 1, c);
              }
              return undefined;
            }
            const from = Math.min(...poly.map((v) => v[axis]));
            const to = Math.max(...poly.map((v) => v[axis]));
            const cell = (x) => (step[axis] > 0 ? Math.min(cells[axis] - 1, Math.max(0, Math.floor((x - lo[axis]) / step[axis]))) : 0);
            if (to - from < eps) {
              c[axis] = cell((from + to) / 2);
              return cut(poly, axis + 1, c);
            }
            for (let i = cell(from + eps); i <= cell(to - eps); i++) {
              let piece = i > 0 ? clipPolygon(poly, axis, lo[axis] + step[axis] * i, -1) : poly;
              if (i < cells[axis] - 1) piece = clipPolygon(piece, axis, lo[axis] + step[axis] * (i + 1), 1);
              c[axis] = i;
              if (piece.length > 2) cut(piece, axis + 1, c);
            }
            return undefined;
          };
          cut(tri.v, 0, [0, 0, 0]);
        }
        groups.push([start, verts.length - start, gr.material]);
      }
      const geometry = new THREE.BufferGeometry();
      const position = new THREE.BufferAttribute(new Float32Array(verts.length * 3), 3);
      position.setUsage(THREE.DynamicDrawUsage);
      geometry.setAttribute('position', position);
      let offset = 3;
      let normal = null;
      m.names.forEach((name, i) => {
        const n = m.sizes[i];
        const data = Float32Array.from({ length: verts.length * n }, (_, k) => verts[Math.floor(k / n)][offset + (k % n)]);
        const attr = new THREE.BufferAttribute(data, n);
        if (name === 'normal') {
          attr.setUsage(THREE.DynamicDrawUsage);
          normal = { attr, base: data.slice() };
        }
        geometry.setAttribute(name, attr);
        offset += n;
      });
      if (m.shades) geometry.userData.faceShade = Float32Array.from(verts, (v) => v[offset]);
      const many = Array.isArray(m.mesh.material);
      if (many) for (const [s, n, material] of groups) geometry.addGroup(s, n, material);
      disposables.push(geometry);
      const list = many ? m.mesh.material : [m.mesh.material];
      if (!m.mesh.geometry.userData.part && !boxes.get(-1).solid) for (const x of list) {
        // 切开的薄片会翻过来，背面也要画（模型的材质本来就画两面）
        x.side = THREE.DoubleSide;
        x.forceSinglePass = true;
      }
      const mesh = new THREE.Mesh(geometry, m.mesh.material);
      mesh.renderOrder = m.mesh.renderOrder;
      mesh.frustumCulled = false;
      Object.assign(mesh.userData, m.mesh.userData);
      return { mesh, position, normal, base: Float32Array.from({ length: verts.length * 3 }, (_, k) => verts[Math.floor(k / 3)][k % 3]), owner };
    });
    /** 三边是 s 的东西最薄的那条轴；不薄是 −1 */
    const thinnest = (s, k) => (Math.min(...s) < Math.max(...s) * k ? s.indexOf(Math.min(...s)) : -1);
    const thin = thinnest(size, 0.2);
    return { parts, thin: thin >= 0, pieces: bounds.map((b, i) => {
      const half = b.getSize(new THREE.Vector3()).multiplyScalar(0.5);
      return { center: b.getCenter(new THREE.Vector3()), half, turn: owners[i].turn, thin: owners[i].model ? thinnest(half.toArray(), 0.4) : thin };
    }), center: box.getCenter(new THREE.Vector3()), radius: Math.hypot(...size) / 2 };
  }

  /** 场景里的立体字：受光、投影子，和物品一样按深度前后遮挡。逐字时 char 是那一个字 */
  function solidText(def, char) {
    return ctx.text.create({ ...textOptions(def, char === undefined ? def.text : char), shadow: false, depth: def.depth === undefined ? 1 : def.depth, ...(char === undefined ? { align: def.align } : {}) });
  }

  /** 一个变换平均放大几倍：三个方向一样时就是那个倍数 */
  function meanScale(M) {
    const e = M.elements;
    const [x, y, z] = [0, 4, 8].map((i) => Math.hypot(e[i], e[i + 1], e[i + 2]));
    return Math.abs(y - x) <= x * 1e-9 && Math.abs(z - x) <= x * 1e-9 ? x : Math.sqrt((x * x + y * y + z * z) / 3);
  }

  /** 方块、物品、文字、模型：碎开以前照常画，碎开以后换成碎块。model 是模型图层已经放好的那一份 */
  async function shatterDraw(def, index, destination, stage, tracks, model) {
    const sh = def.shatter;
    const holder = model ? model.holder : new THREE.Object3D();
    holder.renderOrder = index;
    holder.matrixAutoUpdate = false;
    let present = null;
    let setOpacity = null;
    if (model) present = model.present;
    else if (def.type === 'text' && stage) {
      holder.add(solidText(def).object);
      present = presenter(def, null, stage, tracks, holder);
    } else if (def.type === 'text') {
      const text = ctx.text.create({ ...textOptions(def, def.text), align: def.align });
      blendObject(text.object, def.blend);
      holder.add(text.object);
      setOpacity = (o) => text.setOpacity(o);
    } else {
      const lit = { shading: !(stage && stage.lit) };
      const object = def.type === 'block' ? (await ctx.resources.block(def.block + stateSuffix(def.state), { ...lit, textures: def.textures, clean: cleanOf(def), ...(typeof def.color === 'string' ? { color: def.color } : {}) })).single() : (await ctx.resources.item(def.item, { textures: def.textures })).single(lit);
      holder.add(paintable(def, def.type === 'block' ? object : dye(def, object)));
      if (stage) present = presenter(def, null, stage, tracks, holder);
      else {
        const mats = ownMaterials(object);
        for (const m of mats) applyBlend(m.material, def.blend);
        setOpacity = (o) => {
          for (const m of mats) m.material.opacity = m.base * o;
        };
      }
    }
    if (!stage && !model) orderLayer(holder, index, def.type === 'text');
    destination.add(holder);
    let cut = null;
    const broken = new THREE.Object3D();
    broken.matrixAutoUpdate = false;
    broken.visible = false;
    // 碎块是新建的网格，要和碎开以前一样交给光影包；文字本来就不归它画
    if (def.type === 'block') ctx.setShaderLayer(broken, 'terrain', def.block + stateSuffix(def.state));
    else if (def.type === 'item') ctx.setShaderLayer(broken, 'hand', def.item);
    else if (model) ctx.setShaderLayer(broken, 'entities');
    destination.add(broken);
    // 场景外的薄片只在画面里转，不然会侧过来只剩一条线。模型在自己的画面里有前后，不用
    let flat = false;
    const begin = shatterStart(def);
    const at = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    /** 碎开那一刻的变换和每块的轨迹，第一次用到时算 */
    let plan = null;
    /** 算 plan 时挂着的角色还没装好：下一遍重算 */
    let early = false;
    const planned = () => {
      const l = layers[index];
      const M = new THREE.Matrix4().multiplyMatrices(chainAt(l, begin, new THREE.Matrix4()), new THREE.Matrix4().makeScale(l.unit, l.unit, l.unit));
      const turn = new THREE.Quaternion();
      const s = new THREE.Vector3();
      M.decompose(new THREE.Vector3(), turn, s);
      // 分轴缩放、镜像、斜切（父级拉伸了、自己又转着）：每块各记一份形变，碎开那一刻才和原来严丝合缝；等比时只有一个倍数
      const linear = new THREE.Matrix4().makeRotationFromQuaternion(q.copy(turn.normalize()).invert()).multiply(new THREE.Matrix4().copy(M).setPosition(0, 0, 0));
      const x = Math.abs(s.x);
      const even = linear.elements.every((n, i) => Math.abs(n - (i === 15 ? 1 : i % 5 === 0 ? x : 0)) <= (i === 15 ? 0 : x * 1e-9));
      const k = even ? x : meanScale(M);
      if (M.determinant() < 0) for (const part of cut.parts) part.mesh.geometry.setIndex(Array.from({ length: part.owner.length }, (_, i) => (i % 3 === 0 ? i : i % 3 === 1 ? i + 1 : i - 1)));
      const shapes = even ? null : cut.pieces.map((piece) => {
        const own = new THREE.Matrix4().makeRotationFromQuaternion(piece.turn || new THREE.Quaternion());
        const shape = own.clone().invert().multiply(linear).multiply(own);
        return { shape, normal: new THREE.Matrix4().copy(shape).invert().transpose() };
      });
      const origin = cut.center.clone().applyMatrix4(M);
      const rng = ctx.random(`shatter:${def.id}:${sh.seed}`);
      const up = new THREE.Vector3();
      const uprights = [-1, 0, 1, 2].map((thin) => UPRIGHT.filter((o) => {
        up.set(0, 1, 0).applyQuaternion(q.copy(o).invert());
        // 薄片停下时躺平；场景外的只在画面里转，立着停
        return thin < 0 ? true : flat ? Math.abs(o.x) + Math.abs(o.y) < 1e-6 : Math.abs(up.getComponent(thin)) > 0.5;
      }));
      const moves = cut.pieces.map((piece, i) => {
        const start = piece.center.clone();
        if (piece.turn) start.applyQuaternion(piece.turn);
        start.applyMatrix4(M);
        burst(sh, rng, at.copy(start).sub(origin), cut.radius * k, flat, v);
        const axis = new THREE.Vector3(rng.next() * 2 - 1, rng.next() * 2 - 1, rng.next() * 2 - 1);
        const speed = sh.spin * DEG * (0.4 + 0.6 * rng.next()) * (rng.next() < 0.5 ? -1 : 1);
        if (flat || axis.lengthSq() < 1e-6) axis.set(0, 0, 1);
        const half = (o) => {
          up.set(0, 1, 0).applyQuaternion(new THREE.Quaternion().copy(o).invert());
          if (shapes) {
            const e = shapes[i].shape.elements;
            const reach = (c) => Math.abs(up.x * e[c * 4] + up.y * e[c * 4 + 1] + up.z * e[c * 4 + 2]) * piece.half.getComponent(c);
            return Math.max(reach(0) + reach(1) + reach(2), cut.radius * k * 0.004);
          }
          return Math.max((Math.abs(up.x) * piece.half.x + Math.abs(up.y) * piece.half.y + Math.abs(up.z) * piece.half.z) * k, cut.radius * k * 0.004);
        };
        return flight(sh, start, v.clone(), piece.turn ? turn.clone().multiply(piece.turn) : turn, { axis: axis.normalize(), speed }, half, uprights[piece.thin + 1]);
      });
      return { k, moves, shapes };
    };
    const posed = new THREE.Matrix4();
    const size3 = new THREE.Vector3();
    const spun = new THREE.Matrix4();
    let matrices = [];
    /** 有形变的块：法线怎么转 */
    const turned = [];
    /** 模型要等骨骼图层都接上，先摆成碎开那一刻的姿势再切；别的现在就切 */
    const ready = () => {
      if (model) model.poseAt(begin);
      cut = cutPieces(holder, sh.pieces);
      if (!cut) return;
      for (const part of cut.parts) broken.add(part.mesh);
      flat = !stage && !model && cut.thin;
      matrices = cut.pieces.map(() => new Float64Array(12));
    };
    if (!model) ready();
    const pose = (s) => {
      if (early) plan = null;
      plan ||= planned();
      early = wanted.size > 0;
      const left = shatterScale(def, s);
      const k = plan.k * left;
      plan.moves.forEach((move, i) => {
        move(s, at, q);
        const shape = plan.shapes && plan.shapes[i];
        if (shape) {
          posed.compose(at, q, size3.set(left, left, left)).multiply(shape.shape);
          turned[i] = spun.makeRotationFromQuaternion(q).multiply(shape.normal).elements.slice();
        } else posed.compose(at, q, size3.set(k, k, k));
        const e = posed.elements;
        const c = cut.pieces[i].center;
        const o = matrices[i];
        for (let r = 0; r < 3; r++) {
          o[r * 4] = e[r];
          o[r * 4 + 1] = e[4 + r];
          o[r * 4 + 2] = e[8 + r];
          o[r * 4 + 3] = e[12 + r] - e[r] * c.x - e[4 + r] * c.y - e[8 + r] * c.z;
        }
      });
      for (const part of cut.parts) {
        const { base, owner, position: to, normal } = part;
        for (let i = 0; i < owner.length; i++) {
          const o = matrices[owner[i]];
          const x = base[i * 3];
          const y = base[i * 3 + 1];
          const z = base[i * 3 + 2];
          to.array[i * 3] = o[0] * x + o[1] * y + o[2] * z + o[3];
          to.array[i * 3 + 1] = o[4] * x + o[5] * y + o[6] * z + o[7];
          to.array[i * 3 + 2] = o[8] * x + o[9] * y + o[10] * z + o[11];
          if (normal && k > 0) {
            const nx = normal.base[i * 3];
            const ny = normal.base[i * 3 + 1];
            const nz = normal.base[i * 3 + 2];
            const e = turned[owner[i]];
            if (e) {
              v.set(e[0] * nx + e[4] * ny + e[8] * nz, e[1] * nx + e[5] * ny + e[9] * nz, e[2] * nx + e[6] * ny + e[10] * nz).normalize().toArray(normal.attr.array, i * 3);
              continue;
            }
            normal.attr.array[i * 3] = (o[0] * nx + o[1] * ny + o[2] * nz) / k;
            normal.attr.array[i * 3 + 1] = (o[4] * nx + o[5] * ny + o[6] * nz) / k;
            normal.attr.array[i * 3 + 2] = (o[8] * nx + o[9] * ny + o[10] * nz) / k;
          }
        }
        to.needsUpdate = true;
        if (normal) normal.attr.needsUpdate = true;
      }
    };
    const apply = (visible, opacity, m, _draw, t) => {
      const s = t - begin;
      const apart = !!cut && s >= 0;
      holder.visible = visible && !apart;
      broken.visible = visible && apart && s < shatterSpan(def);
      if (broken.visible) {
        fxBase(layers[index], broken.matrix);
        broken.matrixWorldNeedsUpdate = true;
        pose(s);
      } else {
        holder.matrix.copy(m);
        holder.matrixWorldNeedsUpdate = true;
        if (model && holder.visible) model.setPose(t);
      }
      if (present) present(visible, opacity, t);
      else setOpacity(opacity);
    };
    return { draws: [{ apply }], commit: () => undefined, unit: def.type === 'text' ? 1 : def.size, content: def.type === 'text' || model ? [{ object: holder }] : [], ready: model ? ready : undefined };
  }

  /** 结构：每个方块是一块，只移动、不转（引擎的逐方块变换没有旋转） */
  function shatterBlocks(def, index, handle, mesh) {
    const sh = def.shatter;
    const begin = shatterStart(def);
    const [w, h, d] = handle.size;
    const center = new THREE.Vector3(w / 2, h / 2, d / 2);
    const at = new THREE.Vector3();
    const offset = [0, 0, 0];
    let plan = null;
    /** 算 plan 时挂着的角色还没装好：下一遍重算 */
    let early = false;
    let whole = true;
    const planned = (local) => {
      const l = layers[index];
      const M = new THREE.Matrix4().multiplyMatrices(chainAt(l, begin, new THREE.Matrix4()), new THREE.Matrix4().makeScale(l.unit, l.unit, l.unit));
      const e = M.elements;
      const k = meanScale(M);
      const tall = ((Math.abs(e[1]) + Math.abs(e[5]) + Math.abs(e[9])) / 2);
      const frozen = M.clone();
      M.multiply(local);
      const origin = center.clone().applyMatrix4(M);
      const rng = ctx.random(`shatter:${def.id}:${sh.seed}`);
      const v = new THREE.Vector3();
      const moves = [];
      for (let i = 0; i < handle.blockCount; i++) {
        const b = handle.block(i);
        const home = new THREE.Vector3(b.x + 0.5, b.y + 0.5, b.z + 0.5);
        const start = home.clone().applyMatrix4(M);
        burst(sh, rng, at.copy(start).sub(origin), (Math.hypot(w, h, d) / 2) * k, false, v);
        moves.push({ home, move: flight(sh, start, v.clone(), null, null, () => tall, null) });
      }
      return { back: M.clone().invert(), frozen, moves };
    };
    const q = new THREE.Quaternion();
    /** 返回这一刻结构摆在哪里（所在合成里）；没碎开时返回 null。gone 是已经全部消失 */
    return (t, local) => {
      const s = t - begin;
      if (s < 0) {
        if (!whole) {
          for (let i = 0; i < handle.blockCount; i++) mesh.setBlock(i, [0, 0, 0], 1);
          mesh.commit();
          whole = true;
        }
        return null;
      }
      whole = false;
      if (early) plan = null;
      plan ||= planned(local);
      early = wanted.size > 0;
      const k = shatterScale(def, s);
      plan.moves.forEach((p, i) => {
        p.move(s, at, q);
        at.applyMatrix4(plan.back).sub(p.home).toArray(offset);
        mesh.setBlock(i, offset, k);
      });
      mesh.commit();
      return { frozen: plan.frozen, gone: s >= shatterSpan(def) };
    };
  }

  /** 能开合、有裂纹的单独一个方块：每一份各画各的，晚开始的份跟着晚 */
  async function openingDraw(def, index, ids, copies, destination, stage, tracks) {
    const handles = await Promise.all(ids.map((id) => ctx.resources.buildStructure({ size: [1, 1, 1], palette: ['minecraft:air', id], blocks: [1] }, { shading: !(stage && stage.lit), luminance: !!stage, textures: def.textures, clean: cleanOf(def), movable: [{ at: [0, 0, 0] }] })));
    const surface = { opacity: 1, emission: 0 };
    const draws = await Promise.all(copies.map(async (c) => {
      const mesh = (handles[c.block] || handles[0]).mesh();
      const holder = new THREE.Object3D();
      holder.matrixAutoUpdate = false;
      holder.renderOrder = index;
      mesh.object.position.set(-0.5, -0.5, -0.5);
      if (mesh.cells[0]) mesh.cells[0].set({ opacity: 0.5 });
      holder.add(dye(def, mesh.object));
      if (!stage) orderLayer(holder, index, false);
      holder.userData.layer = def.id;
      destination.add(holder);
      const crack = writes(def, 'crack') && mesh.cells[0] ? await crackOn(mesh.cells[0].object, index) : null;
      const look = { open: null, opacity: 1 };
      return {
        apply: (visible, opacity, m, _draw, t) => {
          holder.visible = visible;
          if (!visible) return;
          holder.matrix.copy(m);
          holder.matrixWorldNeedsUpdate = true;
          look.open = given(def, tracks, 'open') ? sample(tracks.open, t) : null;
          look.opacity = opacity;
          if (mesh.cells[0]) mesh.cells[0].set(look);
          if (crack) crack(sample(tracks.crack, t), opacity);
          surface.emission = Math.max(0, sample(tracks.emission, t));
          if (stage) stage.setSurface(holder, surface);
        },
      };
    }));
    return { draws, commit: () => undefined, unit: def.size };
  }

  // 子模板先在自己的场景里按自己的时钟画，再把显示平面当普通图层变换。每一份都有独立的实例。
  const templateClips = [];
  async function templateDraw(def, index, destination) {
    const empty = { draws: [{ apply: () => undefined }], commit: () => undefined, unit: 1 };
    if (def.hidden) return empty;
    if (!ctx.templates) throw new Error('template layers require a declared template dependency');
    const child = await ctx.templates.create(def.template, def.params);
    if (!child) return empty;
    const holder = new THREE.Object3D();
    const surface = child.composition;
    surface.object.renderOrder = index;
    surface.object.material.depthTest = false;
    surface.object.userData.allayPassLayer = def.id;
    surface.setBlend(def.blend || 'normal');
    holder.matrixAutoUpdate = false;
    holder.add(surface.object);
    destination.add(holder);
    const from = def.from ?? 0;
    const to = def.to ?? duration;
    const [a, b] = def.sourceRange || [0, 1];
    const start = a * child.duration;
    const rate = (b - a) * child.duration / Math.max(1e-9, to - from);
    templateClips.push({ child, holder, from, to, start, rate, index });
    const apply = (visible, opacity, m, _draw, t) => {
      holder.visible = visible;
      if (!visible) return;
      holder.matrix.copy(m);
      holder.matrixWorldNeedsUpdate = true;
      surface.setOpacity(opacity);
      child.update(Math.min(child.duration, Math.max(0, start + (t - from) * rate)));
    };
    return { draws: [{ apply }], commit: () => undefined, unit: 1, content: [{ object: holder }] };
  }

  /** 每一份的画法：apply(可见, 不透明度, 矩阵) */
  async function drawsOf(def, index, copies, destination, stage, tracks) {
    if (def.type === 'template') return templateDraw(def, index, destination);
    if (def.type === 'group' || def.type === 'adjust' || def.type === 'null' || def.type === 'light' || def.type === 'bone' || def.type === 'cell') return { draws: copies.map(() => ({ apply: () => undefined })), commit: () => undefined, unit: 1 };
    if (def.shatter) return shatterDraw(def, index, destination, stage, tracks);
    if (def.type === 'block') {
      const ids = def.repeat && def.repeat.blocks ? def.repeat.blocks.map((b) => b.id) : [def.block + stateSuffix(def.state)];
      // 同一种方块的各份共用一组实例
      const groups = new Map();
      copies.forEach((c, i) => {
        const id = ids[c.block] || ids[0];
        if (!groups.has(id)) groups.set(id, []);
        groups.get(id).push(i);
      });
      if (writes(def, 'open') || writes(def, 'crack')) return openingDraw(def, index, ids, copies, destination, stage, tracks);
      const draws = new Array(copies.length);
      const insts = [];
      const FLIP_X = new THREE.Matrix4().makeScale(-1, 1, 1);
      const unflipped = new THREE.Matrix4();
      for (const [id, members] of groups) {
        const inst = (await ctx.resources.block(id, { shading: !(stage && stage.lit), textures: def.textures, clean: cleanOf(def), ...(typeof def.color === 'string' ? { color: def.color } : {}) })).instanced(members.length);
        const holder = new THREE.Object3D();
        holder.renderOrder = index;
        holder.add(inst.object);
        if (!stage) orderLayer(holder, index, false);
        holder.userData.layer = def.id;
        destination.add(holder);
        // 这一组里有没有可见的份：没有时整组不画（commit 时写到 object.visible）
        const group = { inst, any: false, holder };
        insts.push(group);
        members.forEach((copy, k) => {
          draws[copy] = {
            apply: (visible, opacity, m) => {
              // 镜像放在外层：正反面按整组判断，写进实例里会画成里外翻转。同一层的各份正负相同
              if (visible && !group.any) holder.scale.x = m.determinant() < 0 ? -1 : 1;
              group.any = group.any || visible;
              // 一份不可见时把它缩成一个点（实例没有单独的可见开关）
              if (visible) inst.setMatrix(k, holder.scale.x < 0 ? unflipped.copy(m).premultiply(FLIP_X) : m);
              else inst.setMatrix(k, zero);
              inst.setOpacity(k, visible ? opacity : 0);
            },
          };
        });
      }
      const glow = { emission: 0 };
      const commit = (t) => {
        if (stage) glow.emission = Math.max(0, sample(tracks.emission, t));
        for (const g of insts) {
          if (stage && g.any) stage.setSurface(g.holder, glow);
          g.inst.object.visible = g.any;
          g.any = false;
          g.inst.commit();
        }
      };
      return { draws, commit, unit: def.size };
    }
    const draws = [];
    const content = [];
    // 无延迟的复制器可以共享同一份 GPU 贴图。
    const videoCopies = def.type === 'image' && def.video ? new Map() : null;
    for (let i = 0; i < copies.length; i++) {
      const holder = new THREE.Object3D();
      holder.renderOrder = index;
      let setOpacity;
      let setDraw = () => undefined;
      let move = () => undefined;
      let maskBox = null;
      if (def.type === 'text' && stage) {
        const char = copies[i].char;
        holder.add(solidText(def, char).object);
        if (char !== undefined) content.push({ object: holder, offset: copies[i].offset });
        else if (i === 0) content.push({ object: holder });
      } else if (def.type === 'item' && stage) {
        const item = await ctx.resources.item(def.item, { textures: def.textures });
        const one = () => paintable(def, dye(def, item.single({ shading: !stage.lit })));
        const drop = dropped(def, `${def.id}:${i}`, one(), one);
        holder.add(drop.object);
        move = drop.move;
        if (def.mode === 'thrown') faceLens(holder, stage);
      }
      if ((def.type === 'item' || def.type === 'text') && stage) {
        const present = presenter(def, null, stage, tracks, holder);
        holder.matrixAutoUpdate = false;
        destination.add(holder);
        draws.push({
          apply: (visible, opacity, m, _draw, t) => {
            holder.visible = visible;
            holder.matrix.copy(m);
            holder.matrixWorldNeedsUpdate = true;
            move(t);
            present(visible, opacity, t);
          },
        });
        continue;
      } else if (def.type === 'item') {
        const item = await ctx.resources.item(def.item, { textures: def.textures });
        const one = () => paintable(def, dye(def, item.single()));
        const drop = dropped(def, `${def.id}:${i}`, one(), one);
        const obj = drop.object;
        move = drop.move;
        const mats = ownMaterials(obj);
        for (const m of mats) applyBlend(m.material, def.blend);
        holder.add(obj);
        setOpacity = (o) => {
          for (const m of mats) m.material.opacity = m.base * o;
        };
      } else if (def.type === 'text') {
        // 逐字时每一份是一个字（居中放在它的位置上）
        const text = copies[i].char !== undefined ? ctx.text.create(textOptions(def, copies[i].char)) : ctx.text.create({ ...textOptions(def, def.text), align: def.align });
        blendObject(text.object, def.blend);
        holder.add(text.object);
        setOpacity = (o) => text.setOpacity(o);
        // 逐字时每个字各占一处；复制器只量第一份，和选框一致
        if (copies[i].char !== undefined) content.push({ object: holder, offset: copies[i].offset });
        else if (i === 0) content.push({ object: holder });
      } else if (def.type === 'image') {
        // 视频屏从入点开始，使用组内时间和每一份自己的延迟；底片不回退到会出现在成片里的静图。
        const delay = copies[i].delay;
        if (videoCopies && !videoCopies.has(delay)) videoCopies.set(delay, await ctx.resources.video(def.video, { referenceOnly: def.referenceOnly === true }));
        const video = videoCopies && videoCopies.get(delay);
        if (video && def.referenceOnly && def.solo) anySolo = true;
        if (video || (def.image && !def.referenceOnly)) {
          const tex = video ? video.texture : await ctx.resources.texture(def.image);
          const sprite = ctx.sprite.create(tex, !video && def.nineSlice ? { nineSlice: def.nineSlice, pixelSize: def.pixelSize } : { pixelSize: def.pixelSize });
          if (video) {
            const height = Math.min(def.height, def.width / video.aspect);
            sprite.setSize(video.aspect * height, height);
            move = (t) => { if (holder.visible) video.sample(t - (def.from || 0)); };
          } else sprite.setSize(def.width, def.height);
          blendObject(sprite.object, def.blend);
          holder.add(sprite.object);
          setOpacity = (o) => sprite.setOpacity(o);
        } else setOpacity = () => undefined;
      } else if (def.type === 'shape') {
        const shape = freeShapeMeshes(def, index, holder);
        setOpacity = shape.opacity;
        setDraw = shape.draw;
        maskBox = shape.box;
      } else {
        const shape = shapeMeshes(def, index, holder);
        setOpacity = shape.opacity;
        setDraw = shape.draw;
      }
      applyMask(holder, maskBox ? { ...def, ...maskBox } : def);
      if (!stage) orderLayer(holder, index, def.type !== 'item');
      holder.matrixAutoUpdate = false;
      destination.add(holder);
      draws.push({
        apply: (visible, opacity, m, draw, t) => {
          holder.visible = visible;
          holder.matrix.copy(m);
          holder.matrixWorldNeedsUpdate = true;
          move(t);
          setOpacity(opacity);
          setDraw(draw);
        },
      });
    }
    return { draws, commit: () => undefined, unit: def.type === 'item' ? def.size : 1, content };
  }

  // ---- 路径动画（第三轮）：与 shared/animation/path.ts 规则相同（T-ANIM-28 核对）----
  const PATH_STEPS = 32;
  const cubicAt = (a, b, c, d, u) => {
    const v = 1 - u;
    return { x: v * v * v * a.x + 3 * v * v * u * b.x + 3 * v * u * u * c.x + u * u * u * d.x, y: v * v * v * a.y + 3 * v * v * u * b.y + 3 * v * u * u * c.y + u * u * u * d.y };
  };
  const pathSegment = (path, i) => {
    const n = path.points.length;
    const a = path.points[i];
    const b = path.points[(i + 1) % n];
    return [a, { x: a.x + (a.out ? a.out.x : 0), y: a.y + (a.out ? a.out.y : 0) }, { x: b.x + (b.in ? b.in.x : 0), y: b.y + (b.in ? b.in.y : 0) }, b];
  };
  function pathTable(path) {
    const count = path.closed ? path.points.length : path.points.length - 1;
    const lengths = [0];
    const seg = [0];
    const us = [0];
    let prev = path.points[0];
    let total = 0;
    for (let i = 0; i < count; i++) {
      const [a, b, c, d] = pathSegment(path, i);
      for (let k = 1; k <= PATH_STEPS; k++) {
        const p = cubicAt(a, b, c, d, k / PATH_STEPS);
        total += Math.hypot(p.x - prev.x, p.y - prev.y);
        lengths.push(total);
        seg.push(i);
        us.push(k / PATH_STEPS);
        prev = p;
      }
    }
    return { path, lengths, seg, u: us, total, out: { x: 0, y: 0, angle: 0 } };
  }
  /** progress 处的位置和切线方向（度），写进 table.out（不分配） */
  function pathAt(table, progress) {
    const target = Math.min(1, Math.max(0, progress)) * table.total;
    const L = table.lengths;
    let lo = 0;
    let hi = L.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (L[mid] < target) lo = mid + 1;
      else hi = mid;
    }
    const j = Math.max(1, lo);
    const span = L[j] - L[j - 1] || 1;
    const f = (target - L[j - 1]) / span;
    const s = table.seg[j];
    const u0 = table.seg[j - 1] === s ? table.u[j - 1] : 0;
    const u = u0 + (table.u[j] - u0) * f;
    const [a, b, c, d] = pathSegment(table.path, s);
    const p = cubicAt(a, b, c, d, u);
    const q = cubicAt(a, b, c, d, Math.min(1, u + 1e-3));
    const r = cubicAt(a, b, c, d, Math.max(0, u - 1e-3));
    table.out.x = p.x;
    table.out.y = p.y;
    table.out.angle = (Math.atan2(q.y - r.y, q.x - r.x) * 180) / Math.PI;
    return table.out;
  }

  const zero = new THREE.Matrix4().makeScale(0, 0, 0);
  // 离屏组把子层压平后再乘整体透明度。轨道遮罩双方都按舞台空间采样；遮罩源不放进显示场景。
  const definitions = new Map(doc.layers.map((l) => [l.id, l]));
  const sources = new Set(doc.layers.filter((l) => l.matte).map((l) => l.matte.source));
  const surfaces = new Map();
  const camera = doc.camera && doc.camera.type === 'perspective' ? { fov: doc.camera.fov } : 'ortho';
  /** 所在的整组合成（没有时是 null，即最外层） */
  function containerOf(def) {
    for (let parent = definitions.get(def.parent); parent; parent = definitions.get(parent.parent)) {
      if (parent.composite) return parent.id;
    }
    return null;
  }
  // 三维场景：带灯光的合成，里面的东西直接画进它的场景，共用一份深度。没有灯光图层时保留方块烘好的明暗
  const stages = new Map();
  const inStage = (def) => {
    const box = containerOf(def);
    return box !== null && definitions.get(box).scene3d === true;
  };
  for (const def of doc.layers) {
    const backdrop = def.type !== 'template' && (def.blend === 'overlay' || def.blend === 'softLight' || def.blend === 'difference');
    const flat = (isRole(def) || def.type === 'structure' || def.type === 'model') && !inStage(def);
    if (flat || backdrop || def.composite || def.matte || sources.has(def.id) || def.type === 'adjust') surfaces.set(def.id, ctx.compositions.create(def.scene3d ? { camera: def.camera ? { fov: def.camera.fov } : camera, lighting: true } : { camera }));
    if (def.scene3d) {
      const comp = surfaces.get(def.id);
      comp.scene.userData.allayPassScene = def.id;
      const lights = doc.layers.filter((l) => l.type === 'light' && containerOf(l) === def.id);
      stages.set(def.id, { mood: { grey: 0, flash: 0 }, scene: comp.scene, setSurface: comp.setSurface, comp, lit: lights.length > 0, lighting: lights.length > 0 ? { ambient: [], directional: [], point: [], spot: [], area: [] } : null });
    }
  }
  // 整组合成给子层一个自己的时间轴（同 composition-time.ts 的 childTime）：组内时刻 = 组的时刻 − offset，
  // 或按时间重映射取值；有 length 时组内时刻落在 [0, length) 之外的子层不画
  function retimes(def) {
    return !!def && def.composite === true && (!!def.remap || (typeof def.offset === 'number' && def.offset !== 0));
  }
  const indexOf = new Map(doc.layers.map((l, i) => [l.id, i]));
  /** 固定在画面上（字段 pinned）：自己或上层打开了。三维场景里的跟着场景走，自己打开不算 */
  function pinnedDef(def) {
    const box = containerOf(def);
    for (let p = box !== null && definitions.get(box).scene3d ? definitions.get(box) : def; p; p = definitions.get(p.parent)) if (p.pinned) return true;
    return false;
  }
  /**
   * 图层的画面放进哪个场景：同一合成里画在它上面、离它最近的调整层（调整层把下面的图层压平后再做效果），
   * 没有时是所在合成的场景
   */
  function sceneFor(def) {
    const box = containerOf(def);
    for (let j = indexOf.get(def.id) + 1; j < doc.layers.length; j++) {
      const a = doc.layers[j];
      if (a.type === 'adjust' && containerOf(a) === box) return surfaces.get(a.id).scene;
    }
    return box === null ? scene : surfaces.get(box).scene;
  }
  /** #RRGGBB 之间按 k 过渡，给出 0xRRGGBB；to 不写时就是 from */
  function mixHex(from, to, k) {
    const a = parseInt(from.slice(1), 16);
    if (typeof to !== 'string' || k <= 0) return a;
    const b = parseInt(to.slice(1), 16);
    const mix = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k) << s;
    return mix(16) | mix(8) | mix(0);
  }
  /** 场景的画面处理（字段 look）在这一帧的值。对焦目标的位置和镜头要先算好 */
  const focusAt = new THREE.Vector3();
  function lookAt(l, comp, mood) {
    const look = l.def.look;
    const tone = (from, to, k) => moody(mixHex(from, to, k || 0), mood);
    const dull = mood ? 1 - mood.grey : 1;
    const t = l.time;
    const v = (p) => sample(l.tracks[p], t);
    const k = Math.min(1, Math.max(0, v('skyMix')));
    const out = { time: l.childT, exposure: v('exposure'), warmth: v('warmth'), vignette: v('vignette'), tone: look.tone };
    const { sky, fog, focus, bloom, motes, ao, edge, shine, reflect, lines, bevel, shafts } = look;
    if (sky) {
      out.sky = {
        top: tone(sky.top, sky.topTo, k), horizon: tone(sky.horizon, sky.horizonTo, k), ground: tone(sky.ground, sky.groundTo, k),
        opacity: v('sky'), sunSize: sky.sunSize * Math.max(0, 2 * dull - 1), sunGlow: Math.min(4, sky.sunGlow * Math.max(0, v('halo'))) * dull, glowSize: sky.glowSize, curve: sky.curve, ...(sky.glowColor ? { glowColor: mixHex(sky.glowColor, sky.glowColorTo, Math.min(1, Math.max(0, v('haloMix')))) } : {}), clouds: v('clouds') + (1 - dull) * 0.5, cloudColor: tone(sky.cloudColor), cloudStyle: sky.cloudStyle,
        cloudShift: [v('cloudShift') + sky.cloudSpeed * l.childT, 0],
      };
    }
    if (fog) out.fog = { amount: v('fog'), near: fog.near, far: fog.far, height: fog.height, base: fog.base, scatter: fog.scatter, ...(fog.layers ? { layers: { near: { ...fog.layers.near, color: tone(fog.layers.near.color) }, mid: { ...fog.layers.mid, color: tone(fog.layers.mid.color) }, far: { ...fog.layers.far, color: tone(fog.layers.far.color) } } } : fog.color ? { color: tone(fog.color, fog.colorTo, k) } : {}) };
    if (focus) {
      const target = focus.target ? layers[byId.get(focus.target)] : null;
      if (target) focusAt.setFromMatrixPosition(target.world);
      else focusAt.set(0, 0, 0);
      const cam = comp.camera;
      cam.updateMatrixWorld();
      focusAt.applyMatrix4(cam.matrixWorldInverse);
      out.focus = { distance: Math.max(1, v('focus') - focusAt.z), aperture: v('aperture') };
    }
    if (ao) out.occlusion = { strength: v('ao'), radius: ao.radius };
    if (edge) out.edge = { strength: v('edge'), width: edge.width };
    if (shine) out.shine = v('shine');
    if (bevel) out.bevel = { strength: v('bevel'), width: bevel.width };
    if (shafts) out.shafts = { strength: v('shafts'), distance: shafts.distance, forward: shafts.forward };
    if (reflect) out.reflection = { ...reflect, amount: v('reflect'), color: mixHex(reflect.color) };
    if (lines) out.lines = { ...lines, amount: v('lines'), color: mixHex(lines.color) };
    if (bloom) out.bloom = { strength: v('bloom'), threshold: bloom.threshold, radius: bloom.radius };
    if (motes) out.motes = { brightness: v('motes'), count: motes.count, size: motes.size, spread: motes.spread, color: mixHex(motes.color), drift: [motes.drift.x, motes.drift.y, motes.drift.z], seed: motes.seed, shape: motes.shape, stretch: motes.stretch, near: motes.near };
    return out;
  }
  /** 灯光图层在 setLighting 的参数里占的那一项（每帧改它，不分配）；颜色按 colorMix 从 color 过渡到 colorTo */
  function lightOf(def, stage) {
    const from = parseInt(def.color.slice(1), 16);
    const entry = { color: from, intensity: 0 };
    if (def.kind === 'directional') Object.assign(entry, { direction: [0, -1, 0], castShadow: def.castShadow === true, shadowDistance: def.shadowDistance });
    if (def.kind === 'point') Object.assign(entry, { position: [0, 0, 0], range: def.range, castShadow: def.castShadow === true });
    if (def.kind === 'spot') Object.assign(entry, { position: [0, 0, 0], direction: [0, -1, 0], range: def.range, angle: def.angle ?? 45, softness: def.softness ?? 0.3, castShadow: def.castShadow === true });
    if (def.kind === 'area') Object.assign(entry, { position: [0, 0, 0], direction: [0, -1, 0], right: [1, 0, 0], width: 0, height: 0, castShadow: def.castShadow === true });
    stage.lighting[def.kind].push(entry);
    return { entry, from, to: typeof def.colorTo === 'string' ? parseInt(def.colorTo.slice(1), 16) : from };
  }
  function lightAt(l, t) {
    const { entry, from, to } = l.light;
    const e = l.world.elements;
    // 看不见（隐藏、不在出入点里、不透明度为 0）的灯不亮；独显只管画出来的东西，不关灯
    entry.intensity = l.visible ? Math.min(64, Math.max(0, sample(l.tracks.intensity, t))) * l.opacity : 0;
    if (to !== from) {
      const k = Math.min(1, Math.max(0, sample(l.tracks.colorMix, t)));
      const mix = (s) => Math.round(((from >> s) & 255) * (1 - k) + ((to >> s) & 255) * k) << s;
      entry.color = mix(16) | mix(8) | mix(0);
    }
    if (entry.direction) {
      // 不转时从正上方往下照（局部 −Y）
      entry.direction[0] = -e[4];
      entry.direction[1] = -e[5];
      entry.direction[2] = -e[6];
    }
    if (entry.position) {
      entry.position[0] = e[12];
      entry.position[1] = e[13];
      entry.position[2] = e[14];
      const size = Math.hypot(e[0], e[1], e[2]);
      if (entry.right) {
        for (let i = 0; i < 3; i++) entry.right[i] = e[i];
        entry.width = (l.def.width ?? 400) * size;
        entry.height = (l.def.height ?? 400) * size;
      } else entry.range = l.def.range * size;
    }
  }
  /** 方块状态写在方块 ID 后面：[facing=north,half=top]，键按字母序（同结构的调色板） */
  function stateSuffix(state) {
    const keys = state ? Object.keys(state).sort() : [];
    return keys.length > 0 ? `[${keys.map((k) => `${k}=${state[k]}`).join(',')}]` : '';
  }
  const layers = [];
  // ---- 用到才装（docs/02-engine.md 2.14）----
  // 角色、结构、模型的素材大，长动画里有几百个，全装完要十几秒。它们第一次要画出来的那一帧才装：
  // update 遇到没装好的先记下，引擎从 pending() 拿到要等的，等完把同一时刻重来一遍再画。
  /** 这一帧要画、还没装好的 */
  const wanted = new Set();
  const unitOf = (def) => (isRole(def) ? Math.max(1, Math.min(4000, def.size)) : def.size);
  /** 几个图层重合时谁在后面画：看图层顺序，不看谁先装好（packages/engine/src/draw-order.ts） */
  const ranked = (object, index) => object.traverse((o) => (o.userData.rank = index));
  // 交互编辑的占位盒。只有编辑器临时参数里有这个字段，外部文档的严格校验拒绝它。
  // 一个盒子 12 个三角形，各面用明度区分朝向。大小、时间、父级和复制器继续走正常的图层求值。
  function proxyDraw(def, surface, copies, into, box) {
    const [x, y, z, a, b, c] = box;
    const geometry = new THREE.BoxGeometry(a - x, b - y, c - z);
    geometry.translate((x + a) / 2, (y + b) / 2, (z + c) / 2);
    const normals = geometry.attributes.normal;
    const shades = new THREE.BufferAttribute(new Float32Array(normals.count * 3), 3);
    const tint = new THREE.Color(isRole(def) ? 0xe6b174 : def.type === 'structure' ? 0x80b6ac : 0x82afe4);
    for (let i = 0; i < normals.count; i++) {
      const light = 0.62 + 0.29 * normals.getY(i) + 0.15 * normals.getZ(i) - 0.08 * normals.getX(i);
      shades.setXYZ(i, tint.r * light, tint.g * light, tint.b * light);
    }
    geometry.setAttribute('color', shades);
    disposables.push(geometry);
    const content = [];
    let any = false;
    const draws = copies.map((_, i) => {
      const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true });
      disposables.push(material);
      const holder = new THREE.Object3D();
      holder.matrixAutoUpdate = false;
      holder.add(new THREE.Mesh(geometry, material));
      into.add(holder);
      if (i === 0) content.push({ object: holder });
      return { apply(visible, opacity, m) {
        holder.visible = visible;
        if (!visible) return;
        any = true;
        holder.matrix.copy(m);
        holder.matrixWorldNeedsUpdate = true;
        material.opacity = opacity;
      } };
    });
    const commit = () => {
      if (surface) surface.object.visible = any;
      any = false;
    };
    return { draws, commit, content, unit: unitOf(def) };
  }
  function installLazily(def, index, surface, stage, tracks, copies) {
    // 位置先占好：装好的先后不影响场景里的顺序
    const into = new THREE.Object3D();
    into.matrixAutoUpdate = false;
    (surface || stage).scene.add(into);
    const box = def.editorProxyBox;
    if (Array.isArray(box) && typeof ctx.params?.animationSource === 'string' && box.length === 6 &&
        box.every((n) => Number.isFinite(n) && Math.abs(n) <= 100001) && box[3] > box[0] && box[4] > box[1] && box[5] > box[2]) {
      return proxyDraw(def, surface, copies, into, box);
    }
    let l = null;
    let loading = null;
    const load = () => (loading ||= (isRole(def) ? roleDraw(def, surface, stage, tracks, into)
      : def.type === 'structure' ? structureDraw(def, index, surface, stage, tracks, copies, into)
        : modelDraw(def, index, surface, stage, tracks, copies, into)).then((built) => {
      if (stage) ranked(into, index);
      l.draws = built.draws;
      l.commit = built.commit;
      l.content = built.content || [];
      l.pivot = built.pivot;
      l.anchor = built.anchor || (() => null);
      l.restore = built.restore || (() => undefined);
      // 看不见时也要走一遍，把刚放进场景的关掉
      l.idle = false;
      if (built.addBone) for (const bone of l.bones) built.addBone(bone);
      if (l.pivot) {
        l.pivot.userData.local = () => localOf(l);
        l.pivot.userData.anchor = (part) => {
          const m = partOf(l, part, undefined, new THREE.Matrix4());
          moved.add(l);
          restorePoses();
          return m;
        };
      }
      if (built.ready) built.ready();
      l.aim = built.aim;
    }).catch((error) => {
      // 半途出错：清掉放了一半的，下次用到时重新装
      into.clear();
      loading = null;
      throw error;
    }));
    const apply = (visible) => {
      if (surface) surface.object.visible = false;
      if (visible) wanted.add(l);
    };
    return { draws: copies.map(() => ({ apply })), commit: () => undefined, unit: unitOf(def), lazy: (layer) => {
      l = layer;
      l.load = load;
    } };
  }
  /** 等图层和镜头都算完再做的事（特效要按镜头排远近、按灯算亮度） */
  const late = [];
  for (let index = 0; index < doc.layers.length; index++) {
    const def = doc.layers[index];
    const tracks = {};
    for (const p of PROPS) tracks[p] = compileTrack(def.props ? def.props[p] : undefined, DEFAULTS[p]);
    if (isRole(def)) for (const key of Object.keys(roleDefaults)) tracks[key] = compileTrack(def.props[key], roleDefaults[key]);
    if (def.motionClips) {
      const channels = motionChannels(def, (keys) => {
        const own = compileTrack({ keys }, 0);
        return (t) => sampleBase(own, t);
      });
      for (const [p, list] of channels) if (tracks[p]) tracks[p].motions = list;
    }
    const copies = copiesOf(def);
    const plan = scripted && scripted.plans.get(def.id);
    if (plan) copies.forEach((c, i) => {
      if (plan.delays) c.delay = plan.delays[i];
      if (plan.cycle) c.block = i % def.repeat.blocks.length;
    });
    const surface = surfaces.get(def.id);
    const destination = sceneFor(def);
    if (surface) {
      surface.object.renderOrder = index;
      surface.object.material.depthTest = false;
      if (!sources.has(def.id)) destination.add(surface.object);
      if (def.matte) surface.setMatte(surfaces.get(def.matte.source), def.matte.mode);
      if (def.blend) surface.setBlend(def.blend);
    }
    // 非普通混合必须作用于最终输出，不能在透明的离屏底色上先混合。
    const drawing = surface && def.blend ? { ...def, blend: 'normal' } : def;
    const stage = stages.get(containerOf(def)) || null;
    const before = stage ? stage.scene.children.length : 0;
    const built = isRole(def) || def.type === 'structure' || def.type === 'model' ? installLazily(def, index, surface, stage, tracks, copies)
        : def.type === 'fx' ? await fxDraw(drawing, index, surface ? surface.scene : destination, stage)
        : await drawsOf(drawing, index, copies, surface ? surface.scene : destination, stage, tracks);
    if (stage) for (const o of stage.scene.children.slice(before)) {
      // 标在占位容器上：异步装好的角色、模型、结构以及复制器也都属于同一图层。
      o.userData.allayPassLayer = def.id;
      ranked(o, index);
    }
    const layer = {
      def,
      surface,
      tracks,
      copies,
      draws: built.draws,
      commit: built.commit,
      content: built.content || [],
      /** 接在模型上的骨骼图层；装好以后才有的：手脚够向目标、编辑器认的物体 */
      bones: [],
      load: null,
      aim: undefined,
      anchor: undefined,
      restore: undefined,
      pivot: undefined,
      light: def.type === 'light' ? lightOf(def, stage) : null,
      pinned: false,
      flat: !!surface && !def.composite && def.type !== 'adjust' && def.type !== 'structure' && def.type !== 'model' && !isRole(def),
      unit: built.unit,
      from: typeof def.from === 'number' ? def.from : 0,
      to: typeof def.to === 'number' ? def.to : Infinity,
      parent: -1,
      /** 最晚开始的那一份晚多少秒；这一帧不用算；看不见时也要算位置（灯、镜头或对焦的目标和它们的上层） */
      lag: copies.reduce((max, c) => Math.max(max, c.delay), 0),
      idle: false,
      anchored: def.type === 'light',
      /** 自己的关键帧、出入点用的时刻；子层用的时刻；是否在所有上层整组合成的时长之内 */
      childT: 0,
      childOk: true,
      /** 判断出入点用的时刻：只在末帧和上面两个不同（seenAt） */
      seen: 0,
      childSeen: 0,
      timed: false,
      remap: def.composite && def.remap ? compileTrack(def.remap, 0) : null,
      /** 世界变换（不含图层自己的大小、不含复制器的偏移）、可见、不透明度：子图层从这里接着算 */
      world: new THREE.Matrix4(),
      base: def.attach ? new THREE.Matrix4() : null,
      visible: false,
      opacity: 1,
      solo: def.solo === true,
      path: def.path ? pathTable(def.path) : null,
      /** 朝前进方向转身的表，用到时才算 */
      facing: null,
      /** 脚本给每一份写的值 */
      columns: scripted ? scripted.columns.get(def.id) : undefined,
    };
    layers.push(layer);
    if (built.lazy) built.lazy(layer);
  }

  // 父子层级：父级先算。按依赖排一个顺序（schema 已经保证没有环、父级存在）
  const byId = new Map(layers.map((l, i) => [l.def.id, i]));
  const motion = lens && doc.camera.motion;
  const target = motion && motion.target ? layers[byId.get(motion.target)] : null;
  const view = {};
  // 固定在画面上的：单独占一份合成的，那份合成用不动的镜头；所在合成的镜头不动时什么都不用做；
  // 其余的直接画在会动的镜头前面，矩阵先乘上 pin 抵消镜头
  const pin = new THREE.Matrix4();
  const pinScale = new THREE.Matrix4();
  const pinBack = new THREE.Matrix4();
  let pins = false;
  const screens = [];
  for (const l of motion ? layers : []) {
    const box = definitions.get(containerOf(l.def));
    const boxStill = !!box && pinnedDef(box);
    const still = l.def.type === 'adjust' ? boxStill : pinnedDef(l.def);
    if (l.surface) {
      if (!still && !l.def.camera) l.surface.setCamera(lens);
      // 显示平面放在外层的镜头前；外层的镜头不动时，原位就恰好铺满
      if (!boxStill) screens.push(l.surface);
    } else if (still && !boxStill) {
      l.pinned = true;
      pins = true;
    }
  }
  // 有自己镜头的三维场景：镜头用场景这一层的时刻，等图层都算完再摆（跟踪目标要用这一帧的位置）
  const owned = [];
  const cameraCuts = new Set();
  for (const l of layers) {
    const board = l.def.shots;
    if (!l.def.camera || (!l.def.camera.motion && !board)) continue;
    const slot = (camera) => {
      const target = camera.motion && layers[byId.get(camera.motion.target)];
      if (target) target.anchored = true;
      return { camera, lens: ctx.createStageCamera({ fov: camera.fov }), target };
    };
    const main = slot(l.def.camera);
    l.surface.setCamera(main.lens);
    const slots = new Map([['main', main]]);
    if (board) {
      for (const c of board.cameras) slots.set(c.id, slot(c.camera));
      let p = l.def;
      while (p && !p.hidden) p = definitions.get(p.parent);
      if (!p) for (const cut of board.cuts) if (cut.t > 0 && cut.t < duration) cameraCuts.add(cut.t);
    }
    owned.push({ l, main, cuts: board ? board.cuts.map((cut) => ({ t: cut.t, slot: slots.get(cut.camera) })) : null });
  }
  function aimLens(lens, camera, t, target, over) {
    const p = target && target.world.elements;
    cameraViewAt(camera, t, ctx.stage.height, p ? p[12] : 0, p ? p[13] : 0, p ? p[14] : 0, view);
    if (over) scriptView(camera, over, view);
    lens.position.set(view.x, view.y, view.z);
    lens.rotation.set(view.pitch, view.yaw, view.roll, 'YXZ');
    lens.fov = view.fov;
    lens.far = view.far;
    lens.updateProjectionMatrix();
  }
  function updateCamera(t) {
    aimLens(lens, doc.camera, t, target, scripted ? scripted.cameras.get(null) : null);
    // 每个离屏面已经投影过一次。令显示平面和相机同步，恰好铺满视口。
    for (const surface of screens) {
      const plane = surface.object;
      plane.position.copy(lens.position);
      plane.quaternion.copy(lens.quaternion);
      plane.translateZ(-view.focal);
    }
    if (pins) {
      const still = ctx.stage.height / 2 / Math.tan(doc.camera.fov * DEG / 2);
      lens.updateMatrixWorld();
      pin.copy(lens.matrixWorld).multiply(pinScale.makeScale(still / view.focal, still / view.focal, 1)).multiply(pinBack.makeTranslation(0, 0, -still));
    }
  }
  for (const l of layers) l.parent = typeof l.def.parent === 'string' && byId.has(l.def.parent) ? byId.get(l.def.parent) : -1;
  for (const l of layers) if ((l.def.type === 'bone' || l.def.type === 'cell') && l.parent >= 0) layers[l.parent].bones.push(l);
  const order = [];
  const placed = new Array(layers.length).fill(false);
  const place = (i, depth) => {
    if (placed[i] || depth > layers.length) return;
    const pi = layers[i].parent;
    if (pi >= 0) place(pi, depth + 1);
    // 挂在部位上的：那个部位要够的目标先算
    if (layers[i].def.attach) for (const a of firmAims(layers[pi], layers[i].def.attach)) if (a.target) place(byId.get(a.target.def.id), depth + 1);
    if (placed[i]) return;
    placed[i] = true;
    order.push(i);
  };
  for (let i = 0; i < layers.length; i++) place(i, 0);
  if (target) target.anchored = true;
  // 手脚的目标：看不见时位置也要算
  // 编辑器量骨骼末端用（packages/engine/src/rig.ts）：模型图层里的坐标 → 它父级的坐标
  function localOf(l) {
    // 复制器：编辑器认第一份，它的位置带着偏移和自己的时刻
    const m = l.def.repeat ? l.pivot.parent.matrix.clone() : new THREE.Matrix4().multiplyMatrices(l.world, pivotM.makeScale(l.unit, l.unit, l.unit));
    return l.parent >= 0 ? m.premultiply(baseOf(l).clone().invert()) : m;
  }
  for (const l of layers) {
    if (!l.def.ik && !l.def.gaze) continue;
    for (const goal of l.def.type === 'bone' ? [l.def.ik] : [...Object.values(l.def.ik || {}), l.def.gaze]) if (goal && byId.has(goal.target)) layers[byId.get(goal.target)].anchored = true;
  }
  for (const l of layers) if (l.def.look && l.def.look.focus && byId.has(l.def.look.focus.target)) layers[byId.get(l.def.look.focus.target)].anchored = true;
  for (let k = order.length - 1; k >= 0; k--) {
    const l = layers[order[k]];
    if (l.anchored && l.parent >= 0) layers[l.parent].anchored = true;
  }
  /** 镜头跟踪的目标和它的上层，上层在前：有固定在画面上的图层时，镜头要先于图层算好 */
  const chain = [];
  const before = new Set();
  const gather = (l) => {
    if (!l || before.has(l)) return;
    before.add(l);
    gather(parentOf(l));
    if (l.def.attach) for (const a of firmAims(parentOf(l), l.def.attach)) gather(a.target);
  };
  gather(target);
  for (const i of order) if (before.has(layers[i])) chain.push(layers[i]);
  // 独显：自己或某个祖先独显
  for (const i of order) {
    const l = layers[i];
    l.solo = l.solo || (l.parent >= 0 && layers[l.parent].solo);
    const p = l.parent >= 0 ? layers[l.parent] : null;
    l.timed = !!p && (p.timed || retimes(p.def));
  }

  // 预排属性依赖，每帧先算所有图层的局部时钟，再依次求链接值。来源可位于目标之后或另一时间轴。
  const linked = [];
  const visited = new Set();
  function placeLink(l, prop) {
    const link = l.def.links && l.def.links[prop];
    const track = l.tracks[prop];
    if (!link || visited.has(track)) return;
    visited.add(track);
    for (const from of link.formula === undefined ? [link] : Object.values(link.inputs)) placeLink(layers[byId.get(from.source)], from.prop);
    linked.push({ track, l, prop, link });
  }
  for (const l of layers) if (l.def.links) for (const prop of Object.keys(l.def.links)) placeLink(l, prop);

  // 模板层经裁剪、变速、暂停、倒放后，一个子镜头可能经过多次。直接按两个全片时刻向下取值，
  // 与 templateDraw 取样相同，避免反解时间曲线时漏掉回程或在片头片尾混入另一侧的画面。
  const cutClips = templateClips.filter(({ index, child }) => {
    if (!child.cameraCuts || !child.cameraCuts.length || (anySolo && !layers[index].solo)) return false;
    for (let p = index; p >= 0; p = layers[p].parent) if (layers[p].def.hidden) return false;
    return true;
  });
  function templateShot(clip, outer) {
    const layer = layers[clip.index];
    const local = clockOf(layer, outer);
    const seen = clockOf(layer, seenAt(outer));
    const e = layer.timed ? 1e-9 : 0;
    if (seen < layer.from - e || seen >= layer.to - e) return -1;
    const time = clip.start + (local - clip.from) * clip.rate;
    const cuts = clip.child.cameraCuts;
    let lo = 0;
    let hi = cuts.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (cuts[mid] <= time) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  function sameShot(center, sample) {
    for (const clip of cutClips) if (templateShot(clip, center) !== templateShot(clip, sample)) return false;
    return true;
  }

  const audioTracks = doc.audioTracks || [];
  const hasSolo = audioTracks.some((track) => track.solo);
  for (const s of doc.sounds || []) {
    const track = audioTracks[(s.track || 1) - 1] || {};
    const muted = s.muted || track.muted || (hasSolo && !track.solo);
    // 静音时仍声明这个事件，其他同名音效的随机变体序号不变。
    const opts = { gain: muted ? 0 : s.gain * (track.gain ?? 1) };
    for (const k of ['rate', 'pan', 'offset', 'duration', 'fadeIn', 'fadeOut']) if (typeof s[k] === 'number') opts[k] = s[k];
    if (s.gainKeys) opts.gainKeys = s.gainKeys;
    if (s.position) opts.position = { x: s.position.x, y: s.position.y, z: s.position.z };
    ctx.audio.cue(s.sound, s.at, opts);
  }
  // 主音轨的提示始终在前。子模板的声音随整体位置、变速、出入点和上层合成一起调整。
  for (const clip of templateClips) {
    const { child, from, to, start, rate, index } = clip;
    const l = layers[index];
    if (!child.cues.length || l.def.muted || hasSolo || (anySolo && !l.solo) || sources.has(l.def.id)) continue;
    let shift = 0;
    let first = from;
    let last = to;
    for (let p = l.parent; p >= 0; p = layers[p].parent) {
      const parent = layers[p].def;
      if (parent.hidden) { last = first; break; }
      if (parent.composite) {
        if (parent.remap) {
          ctx.warn(`template layer ${l.def.id} has remapped time; its sound is muted`);
          last = first;
          break;
        }
        if (parent.length !== undefined) last = Math.min(last, parent.length);
        const offset = parent.offset || 0;
        shift += offset;
        first += offset;
        last += offset;
      }
      first = Math.max(first, parent.from || 0);
      last = Math.min(last, parent.to ?? Infinity);
      if (last <= first) break;
    }
    last = Math.min(last, duration);
    for (const { sound, at, options } of child.cues) {
      const when = from + shift + (at - start) / rate;
      const visible = Math.max(0, first, when);
      const skipped = visible - when;
      const remaining = (options.duration ?? Infinity) / rate - skipped;
      if (at < 0 || visible >= last - 1e-9 || remaining <= 1e-9) continue;
      // 模板内的录音可能在裁剪入点前就已开始。引擎挑好声音变体后，宿主才知道该跳过多少个音源样本。
      const opts = { ...options, rate: (options.rate ?? 1) * rate, duration: Math.min(last - visible, remaining) };
      if (skipped > 0 || options.trimStart !== undefined) opts.trimStart = skipped + (options.trimStart ?? 0) / rate;
      if (opts.fadeIn !== undefined) opts.fadeIn /= rate;
      if (opts.fadeOut !== undefined) opts.fadeOut /= rate;
      if (opts.gainKeys) opts.gainKeys = opts.gainKeys.map((key) => ({ t: key.t / rate - skipped, v: key.v }));
      ctx.audio.cue(sound, visible, opts);
    }
  }

  const local = new THREE.Matrix4();
  const copyM = new THREE.Matrix4();
  /** 图层自己在 tt 时刻的局部变换（不含大小）写进 out */
  /** 效果参数：调整层按 k（可见区间里的不透明度）缩放强度，所以 k = 0 时都是关 */
  const hexNumber = (hex, fallback) => (typeof hex === 'string' ? parseInt(hex.slice(1), 16) : fallback);
  function effectsAt(l, t, k) {
    const def = l.def;
    const s = def.shadowStyle || {};
    const angle = (typeof s.angle === 'number' ? s.angle : 135) * DEG;
    const distance = typeof s.distance === 'number' ? s.distance : 16;
    const v = (p) => sample(l.tracks[p], t) * k;
    return {
      blur: Math.max(0, v('blur')),
      glow: Math.max(0, v('glow')),
      glowRadius: typeof def.glowRadius === 'number' ? def.glowRadius : 24,
      brightness: v('brightness'),
      contrast: v('contrast'),
      hue: v('hue'),
      saturation: v('saturation'),
      tint: v('tint'),
      tintColor: hexNumber(def.tintColor, 0xffffff),
      shadow: v('shadow'),
      shadowColor: hexNumber(s.color, 0x000000),
      // 光从 angle 方向来，投影落在反方向（+y 向上）
      shadowX: -Math.cos(angle) * distance,
      shadowY: -Math.sin(angle) * distance,
      shadowRadius: typeof s.radius === 'number' ? s.radius : 12,
    };
  }
  let started = false;
  let scriptRunning = false;
  /** 朝前进方向转身（字段 face）：沿整段位移走一遍，记下每一刻的朝向（同 facing.ts 的 facingYaw） */
  function facingOf(l) {
    const { def, tracks } = l;
    let end = Math.max(duration, l.to === Infinity ? 0 : l.to);
    for (const p of ['x', 'z', 'progress']) end = Math.max(end, tracks[p].times[tracks[p].times.length - 1]);
    // 整组合成里的时刻可以比整段动画长
    for (let p = l.parent >= 0 ? layers[l.parent] : null; p; p = p.parent >= 0 ? layers[p.parent] : null) {
      if (typeof p.def.offset === 'number') end += Math.abs(p.def.offset);
      if (p.remap) end = Math.max(end, ...p.remap.values);
    }
    const v = (prop, t) => valueAt(l, prop, t);
    const place = (t) => {
      const on = l.path ? pathAt(l.path, v('progress', t)) : null;
      return [v('x', t) + (on ? on.x : 0), v('z', t) - (on && def.path.flat ? on.y : 0)];
    };
    return facingTable(place, (t) => v('facing', t), 0, end + def.face.lead + def.face.smooth, def.size, def.face.smooth, def.face.lead);
  }
  function localAt(l, tt, out) {
    const tr = l.tracks;
    let px = 0;
    let py = 0;
    let pz = 0;
    let pa = 0;
    let yaw = 0;
    if (l.path) {
      // 路径：位置是路径上的点加上 x、y 的偏移；自动朝向时 rotZ 加上切线方向。铺在地上时上下换成前后，朝向绕竖直方向（同 path.ts 的 pathShift）
      const at = pathAt(l.path, sample(tr.progress, tt));
      const turn = l.def.path.orient ? at.angle : 0;
      px = at.x;
      if (l.def.path.flat) {
        pz = -at.y;
        yaw = turn;
      } else {
        py = at.y;
        pa = turn;
      }
    }
    // 脚本正在跑的时候，它自己移动的图层还不知道会朝哪边：先不转（只影响对准它的子图层）
    if (l.def.face && !(scriptRunning && driven(l))) yaw += facingAt(l.facing || (l.facing = facingOf(l)), tt, sample(tr.facing, tt));
    position.set(sample(tr.x, tt) + px, sample(tr.y, tt) + py, sample(tr.z, tt) + pz);
    euler.set(sample(tr.rotX, tt) * DEG, (sample(tr.rotY, tt) + yaw) * DEG, (sample(tr.rotZ, tt) + pa) * DEG, 'YXZ');
    quaternion.setFromEuler(euler);
    return out.compose(position, quaternion, stretched((p) => sample(tr[p], tt), scaleV));
  }

  /**
   * 判断出入点用的时刻（同 composition-time.ts 的 seenAt）。成片两端都渲染，末帧恰好在 t = duration：
   * 区间左闭右开，到时长为止的图层会在这一帧全部消失，所以末帧的出入点按结束前一瞬判断。转场除外，它的末帧要让出全透明画面
   */
  function seenAt(outer) {
    return doc.category !== 'transition' && outer >= duration ? duration - 1e-4 : outer;
  }
  /** 整组合成的 t 时刻，在它的子层是几秒 */
  function childClock(l, t) {
    return l.remap ? sample(l.remap, t) : t - (typeof l.def.offset === 'number' ? l.def.offset : 0);
  }
  /** 每个图层自己的时刻，和它给子层的时刻 */
  function clocks(outer) {
    for (let k = 0; k < order.length; k++) {
      const l = layers[order[k]];
      const parent = l.parent >= 0 ? layers[l.parent] : null;
      const t = parent ? parent.childT : outer;
      const clipOk = parent ? parent.childOk : true;
      const seen = parent ? parent.childSeen : seenAt(outer);
      l.time = t;
      l.seen = seen;
      if (l.def.composite) {
        l.childT = childClock(l, t);
        const cs = seen === t ? l.childT : childClock(l, seen);
        l.childSeen = cs;
        l.childOk = clipOk && (typeof l.def.length !== 'number' || (cs >= -1e-9 && cs < l.def.length - 1e-9));
      } else {
        l.childT = t;
        l.childSeen = seen;
        l.childOk = clipOk;
      }
      if (l.def.ghost) l.time = l.seen = ghostTime(l.def.ghost, t);
    }
  }
  function solveLinks(outer) {
    const past = (l, back) => clockOf(l, outer - back);
    const now = (l, prop, back) => (back === 0 ? sample(l.tracks[prop], l.time) : readAt(l, prop, past, back));
    for (const { track, l, prop, link } of linked) if (!track.scripted) track.linked = solveLink(l, prop, link, l.time, now);
  }

  // ---- 脚本的每一帧：关键帧 → 链接 → 脚本 → 再算一遍链接（docs/animation-editor.md 15.1）----
  const CAMERA_AXES = ['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'fov'];
  const distanceOf = (camera) => ctx.stage.height / 2 / Math.tan((camera.fov * DEG) / 2);
  /** 脚本写过的镜头值盖到算好的镜头上 */
  function scriptView(camera, over, view) {
    const v = over.values;
    if (v.x !== undefined) view.x = v.x;
    if (v.y !== undefined) view.y = v.y;
    if (v.z !== undefined) view.z = v.z + distanceOf(camera);
    if (over.look) {
      const [x, y, z] = over.look;
      view.yaw = Math.atan2(view.x - x, view.z - z);
      view.pitch = Math.atan2(y - view.y, Math.hypot(view.x - x, view.z - z));
    }
    if (v.pitch !== undefined) view.pitch = v.pitch * DEG;
    if (v.yaw !== undefined) view.yaw = v.yaw * DEG;
    if (v.roll !== undefined) view.roll = v.roll * DEG;
    if (v.fov !== undefined) {
      view.fov = Math.min(170, Math.max(1, v.fov));
      view.focal = ctx.stage.height / 2 / Math.tan((view.fov * DEG) / 2);
    }
  }
  function resetScript() {
    for (const { track } of scripted.touched) {
      track.linked = undefined;
      track.scripted = false;
    }
    scripted.touched.length = 0;
    for (const columns of scripted.columns.values()) for (const c of columns.values()) c.set.fill(0);
    scripted.cameras.clear();
  }
  function scriptAt(outer) {
    resetScript();
    solveLinks(outer);
    scripted.now = outer;
    scriptRunning = true;
    try {
      scripted.host.frame(outer);
    } finally {
      scriptRunning = false;
    }
    if (scripted.touched.length > 0 && linked.length > 0) solveLinks(outer);
  }
  /** 整段动画另一时刻脚本写了什么（特效的拖尾要知道图层以前在哪）。算完回到这一帧 */
  const scriptPast = new Map();
  function scriptThen(at) {
    // 开头以前、结尾以后停在头尾，和关键帧一样：脚本不会拿到负的时刻
    const outer = Math.min(duration, Math.max(0, at));
    const hit = scriptPast.get(outer);
    if (hit) return hit;
    const { now, touched } = scripted;
    const kept = [...new Set([...touched.map((x) => x.track), ...linked.map((x) => x.track)])].map((track) => [track, track.linked, track.scripted]);
    const before = touched.slice();
    const cameras = new Map(scripted.cameras);
    const columns = [...scripted.columns.values()].flatMap((m) => [...m.values()].map((c) => [c, c.values.slice(), c.set.slice()]));
    clocks(outer);
    scriptAt(outer);
    const out = new Map();
    for (const { l, prop, track } of touched) {
      if (!out.has(l)) out.set(l, new Map());
      out.get(l).set(prop, track.linked);
    }
    resetScript();
    clocks(now);
    for (const [track, value, written] of kept) {
      track.linked = value;
      track.scripted = written;
    }
    touched.push(...before);
    for (const [k, v] of cameras) scripted.cameras.set(k, v);
    for (const [c, values, set] of columns) {
      c.values.set(values);
      c.set.set(set);
    }
    scripted.now = now;
    if (scriptPast.size >= 2048) scriptPast.delete(scriptPast.keys().next().value);
    scriptPast.set(outer, out);
    return out;
  }
  if (scripted) {
    const byDef = new Map(layers.map((l) => [l.def, l]));
    const pointM = new THREE.Matrix4();
    const stepM = new THREE.Matrix4();
    /** 图层原点此刻在它所在合成里的位置 */
    const pointOf = (l, copy) => {
      pointM.identity();
      const box = containerOf(l.def);
      for (let p = l; p && p.def.id !== box; p = p.parent >= 0 ? layers[p.parent] : null) {
        const restore = p === l && copy >= 0 ? wearCopy(l, copy) : null;
        localAt(p, p.time - (p === l ? l.copies[Math.max(0, copy)].delay : 0), stepM);
        if (restore) restore();
        if (p === l && copy >= 0) stepM.premultiply(l.copies[copy].offset);
        pointM.premultiply(stepM);
        const on = p.def.attach && anchorOf(p, p.time, new THREE.Matrix4());
        if (on) pointM.premultiply(on);
      }
      const e = pointM.elements;
      return [e[12], e[13], e[14]];
    };
    const mark = (id, prop) => {
      const key = id.split('~')[0];
      if (!scripted.controlled.has(key)) scripted.controlled.set(key, new Set());
      scripted.controlled.get(key).add(prop);
    };
    scripted.live = {
      read(def, prop, copy) {
        const l = byDef.get(def);
        const c = copy >= 0 ? scripted.columns.get(def.id).get(prop) : undefined;
        if (c && c.set[copy]) return c.values[copy];
        return sample(l.tracks[prop], l.time - l.copies[Math.max(0, copy)].delay);
      },
      readAt(def, prop, t) {
        return readAt(byDef.get(def), prop, (l, back) => clockOf(l, t - back), 0);
      },
      write(def, prop, copy, value) {
        const l = byDef.get(def);
        if (copy >= 0) {
          const columns = scripted.columns.get(def.id);
          let c = columns.get(prop);
          if (!c) {
            columns.set(prop, (c = { track: l.tracks[prop], values: new Float64Array(l.copies.length), set: new Uint8Array(l.copies.length) }));
            mark(def.id, prop);
          }
          c.values[copy] = value;
          c.set[copy] = 1;
          return;
        }
        const track = l.tracks[prop];
        if (!track.scripted) {
          track.scripted = true;
          scripted.touched.push({ track, l, prop });
          if (!track.known) {
            track.known = true;
            mark(def.id, prop);
          }
        }
        track.linked = value;
      },
      camera(def) {
        const cam = def ? def.camera : doc.camera;
        const aim = def ? byDef.get(byId.has(cam.motion.target) ? layers[byId.get(cam.motion.target)].def : null) : target;
        const base = {};
        const key = def ? `${def.id}.camera` : '$camera';
        const over = () => {
          let o = scripted.cameras.get(def);
          if (!o) scripted.cameras.set(def, (o = { values: {}, look: null }));
          return o;
        };
        return {
          read(prop) {
            const o = scripted.cameras.get(def);
            const p = aim ? pointOf(aim, -1) : [0, 0, 0];
            cameraViewAt(cam, def ? byDef.get(def).time : scripted.now || 0, ctx.stage.height, p[0], p[1], p[2], base);
            if (o) scriptView(cam, o, base);
            const v = base[prop];
            return prop === 'z' ? v - distanceOf(cam) : prop === 'pitch' || prop === 'yaw' || prop === 'roll' ? v / DEG : v;
          },
          write(prop, value) {
            over().values[prop] = value;
            mark(key, prop);
          },
          lookAt(x, y, z) {
            over().look = [x, y, z];
            mark(key, 'yaw');
          },
          lookAtLayer: (i, copy) => void (mark(key, 'yaw'), over().look = pointOf(byDef.get(scripted.originals[i]), copy)),
        };
      },
    };
    // 乱序试跑几刻：明显的错误现在就报；同一刻两次不一样就是记着别的帧
    const snapshot = (t) => {
      clocks(t);
      scriptAt(t);
      const out = scripted.touched.map(({ l, prop, track }) => `${l.def.id}.${prop}=${track.linked}`);
      for (const [id, columns] of scripted.columns) for (const [prop, c] of columns) out.push(`${id}.${prop}=${c.set.some(Boolean) ? c.values.map((v, i) => (c.set[i] ? v : 0)).join() : ''}`);
      for (const o of scripted.cameras.values()) out.push(JSON.stringify([CAMERA_AXES.map((k) => o.values[k]), o.look]));
      return out;
    };
    const times = [0, duration * 0.37, duration * 0.71];
    const first = times.map(snapshot);
    for (let i = times.length - 1; i >= 0; i--) {
      const again = snapshot(times[i]);
      const where = again.findIndex((v, k) => v !== first[i][k]);
      if (where >= 0 || again.length !== first[i].length) {
        throw new Error(`the script gives a different result at ${times[i].toFixed(2)} s when the frames are drawn in another order${where >= 0 ? ` (${again[where].split('=')[0]})` : ''}; every frame must depend only on t, not on earlier frames`);
      }
    }
    resetScript();
  }
  /** 残影照本尊在那个姿势的时刻脚本写的样子。排在本尊前面，挨着放（onion.ts） */
  function dressGhosts() {
    const poses = [];
    layers.forEach((l, i) => {
      if (!l.def.ghost || l.time < 0) return;
      const real = layers.slice(i).find((x) => !x.def.ghost);
      const written = real && driven(real) ? scriptThen(outerOf(l, l.time)).get(real) : undefined;
      if (written) poses.push([l, written]);
    });
    for (const [l, written] of poses) for (const [prop, value] of written) {
      const track = l.tracks[prop];
      track.linked = value;
      track.scripted = true;
      scripted.touched.push({ track, l, prop });
    }
  }
  /** 转成关键帧：这几个时刻脚本写出的值。没写的时刻取关键帧的值 */
  const samplesAt = (times) => {
    const known = () => [...scripted.controlled.values()].reduce((sum, props) => sum + props.size, 0);
    let count;
    // 途中才第一次写到的属性要从头取
    do {
      count = known();
      for (const t of times) {
        clocks(t);
        scriptAt(t);
      }
    } while (known() !== count);
    const copies = [];
    const wanted = [];
    for (const def of scripted.originals) {
      const l = layers.find((x) => x.def === def);
      const [id, clone] = def.id.split('~');
      const role = clone !== undefined || layers.some((x) => x.def.id === `${id}~1`);
      const own = scripted.columns.has(def.id);
      if (clone === undefined && !own && !role && !scripted.controlled.has(id)) continue;
      l.copies.forEach((c, i) => {
        const copy = own ? i : role ? Number(clone || 0) : -1;
        const props = new Set(scripted.controlled.get(id));
        const e = c.offset.elements;
        const offset = [e[12], e[13], e[14]];
        if (copy >= 0) {
          const block = def.type === 'block' && def.repeat && def.repeat.blocks ? def.repeat.blocks[c.block].id : undefined;
          const plain = e.every((v, k) => (k >= 12 && k < 15) || Math.abs(v - (k % 5 === 0 ? 1 : 0)) < 1e-9);
          copies.push({ layer: id, copy, delay: c.delay, offset, plain, ...(block !== undefined && { block }) });
          // 晚开始的、排开了的那几份，自己的关键帧和链接也要各算各的
          if (offset.some((v) => v !== 0)) for (const p of ['x', 'y', 'z']) props.add(p);
          if (c.delay > 0) for (const [p, track] of Object.entries(def.props || {})) if (typeof track === 'object') props.add(p);
          if (c.delay > 0) for (const p of Object.keys(def.links || {})) props.add(p);
        }
        for (const prop of props) wanted.push({ def, column: own ? i : -1, track: { layer: id, copy, prop, values: new Float64Array(times.length) } });
      });
    }
    const lenses = [...scripted.controlled.keys()].filter((key) => key === '$camera' || key.endsWith('.camera')).map((key) => {
      const def = key === '$camera' ? null : scripted.originals.find((d) => `${d.id}.camera` === key);
      return { lens: scripted.live.camera(def), axes: CAMERA_AXES.map((prop) => ({ layer: key, copy: -1, prop, values: new Float64Array(times.length) })) };
    });
    times.forEach((t, i) => {
      clocks(t);
      scriptAt(t);
      for (const w of wanted) w.track.values[i] = scripted.live.read(w.def, w.track.prop, w.column);
      for (const { lens, axes } of lenses) for (const a of axes) a.values[i] = lens.read(a.prop);
    });
    resetScript();
    return { known: count, tracks: [...wanted.map((w) => w.track), ...lenses.flatMap((x) => x.axes)], copies };
  };
  /** 临时换上这一份自己的值；返回换回去的函数 */
  function wearCopy(l, copy) {
    const worn = [];
    for (const c of scripted.columns.get(l.def.id).values()) {
      if (!c.set[copy]) continue;
      worn.push([c.track, c.track.linked]);
      c.track.linked = c.values[copy];
    }
    return () => {
      for (const [track, value] of worn) track.linked = value;
    };
  }
  /** 残影（只在编辑预览里有，docs/animation-editor.md 6.25.1）：现在往前或往后数第几个关键姿势的时刻；没有那么多时是负数，不画 */
  function ghostTime(ghost, t) {
    const { times, step } = ghost;
    // 正好停在一个姿势上时，它自己不算
    const near = 1 / 240;
    if (step > 0) {
      const i = times.findIndex((x) => x > t + near);
      return i >= 0 && times[i + step - 1] !== undefined ? times[i + step - 1] : -1;
    }
    let i = times.length - 1;
    while (i >= 0 && times[i] >= t - near) i--;
    return i >= 0 && times[i + step + 1] !== undefined ? times[i + step + 1] : -1;
  }

  return {
    duration,
    cutTime: doc.cutTime === undefined ? null : doc.cutTime,
    ...(cameraCuts.size && { cameraCuts: [...cameraCuts].sort((a, b) => a - b) }),
    ...(cutClips.length && { sameShot }),
    pending() {
      let jobs = wanted.size ? Array.from(wanted, (l) => l.load()) : null;
      for (const clip of templateClips) {
        if (!clip.holder.visible) continue;
        const ready = clip.child.pending();
        if (ready) (jobs ||= []).push(ready);
      }
      if (!jobs) return null;
      wanted.clear();
      // 全部有结果才返回，不留着还在装的去画下一遍
      return Promise.allSettled(jobs).then((done) => {
        const failed = done.find((r) => r.status === 'rejected');
        if (failed) throw failed.reason;
      });
    },
    update(outer) {
      wanted.clear();
      clocks(outer);
      if (scripted) scriptAt(outer);
      else solveLinks(outer);
      if (scripted) dressGhosts();
      if (motion) {
        for (const l of chain) {
          localAt(l, l.time, l.world);
          setBase(l);
          if (l.parent >= 0) l.world.premultiply(baseOf(l));
        }
        updateCamera(outer);
      }
      for (const i of order) {
        const l = layers[i];
        const parent = l.parent >= 0 ? layers[l.parent] : null;
        const t = l.time;
        const seen = l.seen;
        const clipOk = parent ? parent.childOk : true;
        // 换算后的帧时刻带浮点误差（0.7 − 0.5 < 0.2），出入点按 1e-9 的容差比较，避免边界帧错位
        const e = l.timed ? 1e-9 : 0;
        const parentOpacity = parent ? parent.opacity : 1;
        const parentVisible = parent ? parent.visible : true;
        l.visible = seen >= l.from - e && seen < l.to - e && l.def.hidden !== true && parentVisible && clipOk && (!l.def.ghost || t >= 0);
        // 哪一份都看不见时：刚变成看不见的那一帧照常走完（把画面关掉），之后跳过，直到又看得见
        const live = l.def.hidden !== true && parentVisible && clipOk && seen >= l.from - 1e-6 && seen < l.to + l.lag + 1e-6;
        const skip = !live && l.idle;
        l.idle = !live;
        if (skip && !l.anchored) continue;
        // 子图层接在图层本身（第 0 份、不晚开始、不加复制器偏移）的变换后面
        localAt(l, t, l.world);
        setBase(l);
        if (parent) l.world.premultiply(baseOf(l));
        l.opacity = Math.min(1, Math.max(0, sample(l.tracks.opacity, t))) * parentOpacity;
        if (skip) {
          if (l.light) lightAt(l, t);
          continue;
        }
        const shown = !anySolo || l.solo || sources.has(l.def.id);
        if (l.def.composite) {
          l.surface.setOpacity(l.opacity);
          l.surface.object.visible = l.visible;
          l.surface.setEffects(effectsAt(l, t, 1));
          l.opacity = 1;
        } else if (l.def.type === 'adjust') {
          // 下面的图层总是照常显示；调整层只在可见区间里按不透明度给效果
          const k = l.visible && shown ? Math.min(1, Math.max(0, sample(l.tracks.opacity, t))) : 0;
          l.surface.setOpacity(1);
          l.surface.object.visible = true;
          l.surface.setEffects(effectsAt(l, t, k));
        }
        unitM.makeScale(l.unit, l.unit, l.unit);
        let any = false;
        let last = NaN;
        let opacity = 0;
        let inside = false;
        let draw = 1;
        for (let i = 0; i < l.copies.length; i++) {
          const c = l.copies[i];
          // 每一份晚 delay 秒播放图层自己的动画；它的可见区间也跟着晚。和上一份同时开始的不重算
          const tt = t - c.delay;
          const columns = l.columns;
          if (columns) for (const col of columns.values()) {
            // 脚本给这一份写了值：先换上，算完换回（见下）
            col.kept = col.track.linked;
            if (col.set[i]) col.track.linked = col.values[i];
          }
          if (tt !== last || columns) {
            last = tt;
            opacity = Math.min(1, Math.max(0, sample(l.tracks.opacity, tt))) * parentOpacity * (l.def.ghost ? l.def.ghost.opacity : 1);
            inside = (!l.def.ghost || tt >= 0) && seen - c.delay >= l.from - e && seen - c.delay < l.to - e && l.def.hidden !== true && parentVisible && clipOk;
            draw = sample(l.tracks.draw, tt);
            localAt(l, tt, local);
          }
          if (columns) for (const col of columns.values()) col.track.linked = col.kept;
          // 世界 = 父级 · 复制器偏移 · 图层自己 · 大小
          copyM.multiplyMatrices(c.offset, local);
          if (parent) copyM.premultiply(baseOf(l));
          matrix.multiplyMatrices(copyM, unitM);
          if (l.pinned) matrix.premultiply(pin);
          const drawn = inside && opacity > 0 && shown;
          any = any || drawn;
          l.draws[i].apply(drawn, opacity, matrix, draw, tt);
        }
        // 为混合或遮罩单独占一份合成的图层：什么都没画时不画那份空的合成（角色、结构自己处理）
        if (l.flat) l.surface.object.visible = any;
        l.commit(t);
        if (l.light) lightAt(l, t);
      }
      restorePoses();
      if (moods.length > 0) {
        packWeather.weather = 'clear';
        packWeather.strength = 0;
        for (const stage of stages.values()) stage.mood.grey = stage.mood.flash = 0;
        for (const update of moods) update();
        for (const { mood, lighting } of stages.values()) {
          if (!lighting || mood.grey <= 0) continue;
          for (const light of lighting.directional) light.intensity *= 1 - 0.75 * mood.grey;
        }
      }
      for (const l of layers) if (l.aim) l.aim(l, l.time);
      for (const o of owned) if (!started || o.l.visible) {
        // 机位选择用全片时刻，位姿仍用场景层时钟。脚本里的 layer.camera 继续只控制原来的主机位。
        const current = o.cuts ? o.cuts[cameraCutIndex(o.cuts, outer, duration)].slot : o.main;
        if (o.cuts) o.l.surface.setCamera(current.lens);
        if (current.camera.motion) aimLens(current.lens, current.camera, o.l.time, current.target, scripted && current === o.main ? scripted.cameras.get(o.l.def) : null);
      }
      for (const finish of late) finish();
      restorePoses();
      // 看不见的场景不更新灯和画面处理（第一帧全部设一遍）
      for (const [id, stage] of stages) if (!started || layers[byId.get(id)].visible) stage.comp.setLighting(stage.lighting);
      for (const [id, stage] of stages) {
        const l = layers[byId.get(id)];
        if (l.def.look && (!started || l.visible)) stage.comp.setLook(lookAt(l, stage.comp, moods.length > 0 ? stage.mood : null));
      }
      started = true;
    },
    // 编辑器画选框用：文字、结构的大小要等字体和文件读进来才知道
    *content() {
      for (const l of layers) for (const p of l.content) yield { id: l.def.id, object: p.object, offset: p.offset };
    },
    ...(scripted && {
      // 编辑器问：脚本控制了哪些属性、输出了什么
      scriptSamples: samplesAt,
      script: () => ({ controlled: Object.fromEntries([...scripted.controlled].map(([id, props]) => [id, [...props]])), logs: [...scripted.host.logs] }),
    }),
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
