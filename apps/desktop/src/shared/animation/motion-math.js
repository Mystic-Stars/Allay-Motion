// 片段的时间与混合。编辑器直接导入，Worker 里嵌入同一份原文，不跟踪上次播放到哪儿。
// 轮与轮之间的接缝取上一轮的末帧，末轮之后停在末帧。旧叠加层没有重复信息，照旧直接采样。
export function motionCycleTime(o, t) {
  const elapsed = (t - o.at) * (o.speed ?? 1);
  if (!o.repeat) return elapsed;
  if (elapsed <= 0) return 0;
  if (elapsed >= o.length * o.repeat) return o.length;
  const turn = Math.max(0, Math.ceil(elapsed / o.length - 1e-10) - 1);
  return Math.min(o.length, elapsed - turn * o.length);
}

const MOTION_BENDS = { rightElbow: 'rightArm', leftElbow: 'leftArm', rightKnee: 'rightLeg', leftKnee: 'leftLeg' };
export function motionPartOf(p) {
  if (p === 'stride') return 'stride';
  if (/^(x|y|z|rot[XYZ])$/.test(p)) return 'root';
  if (/^(mainHand|offHand)/.test(p)) return 'grip';
  if (/^(eye|lid|brow|mouth|smile)/.test(p)) return 'face';
  return MOTION_BENDS[p] || p.slice(0, -1);
}

export function motionMirrorName(p) {
  if (p.startsWith('mainHand')) return p.replace('mainHand', 'offHand');
  if (p.startsWith('offHand')) return p.replace('offHand', 'mainHand');
  return p.replace(/right|left|Right|Left|RIGHT|LEFT/g, (name) => ({
    right: 'left', left: 'right', Right: 'Left', Left: 'Right', RIGHT: 'LEFT', LEFT: 'RIGHT',
  })[name]);
}

export function motionMirrorSign(p) {
  const part = motionPartOf(p);
  if (part === 'face') return p === 'eyeX' ? -1 : 1;
  if (part === 'root' || part === 'grip') return /^(x|rotY|rotZ|(mainHand|offHand)(X|RotY|RotZ))$/.test(p) ? -1 : 1;
  return /^(?:head|body|rightArm|leftArm|rightLeg|leftLeg|rightWing|leftWing|tail|jaw)[YZ]$/.test(p) ? -1 : 1;
}

export function motionClipEnd(o) {
  return o.at + o.length * o.repeat / o.speed + o.hold + o.fadeOut;
}

// 只在创建或更改文档时编排每条属性要读哪些片段。移向正面的 x、z 分别投影到两个轴，
// 避免把两条缓动各异的运动重新插值成一组键。已链接的属性由链接接管。
export function motionChannels(layer, compile) {
  const channels = new Map();
  for (const o of layer.motionClips || []) {
    if (o.off || !o.weight) continue;
    const yaw = o.yaw * Math.PI / 180;
    const unit = o.scale * (typeof layer.size === 'number' ? layer.size : 1);
    for (const name in o.tracks) {
      const prop = o.mirror ? motionMirrorName(name) : name;
      const part = motionPartOf(prop);
      if (o.mask && !o.mask.includes(part)) continue;
      if (part === 'face' && layer.type !== 'player') continue;
      const keys = o.tracks[name];
      const read = compile(keys);
      const root = part === 'root';
      const travel = root && o.keep.includes(name);
      const delta = keys[keys.length - 1].v - keys[0].v;
      const dir = o.mirror ? motionMirrorSign(name) : 1;
      const add = (p, factor) => {
        if (Math.abs(factor) < 1e-12 || layer.links?.[p]) return;
        const list = channels.get(p) || [];
        const neutral = p === 'stride' || p.endsWith('Scale') ? 1 : 0;
        list.push({ o, keys, read, root, travel, delta, neutral, factor: factor * dir, end: motionClipEnd(o) - o.fadeOut });
        channels.set(p, list);
      };
      if (prop === 'x' || prop === 'z') {
        add('x', unit * (prop === 'x' ? Math.cos(yaw) : Math.sin(yaw)));
        add('z', unit * (prop === 'x' ? -Math.sin(yaw) : Math.cos(yaw)));
      } else add(prop, prop === 'y' ? unit : 1);
    }
  }
  return channels;
}

function motionFade(x) {
  return x * x * (3 - 2 * x);
}

export function mixMotionValue(list, base, t) {
  let value = base;
  for (const c of list) {
    const o = c.o;
    const elapsed = t - o.at;
    if (elapsed < 0) continue;
    const rise = Math.min(o.fadeIn, c.end - o.at);
    let fade = elapsed < rise ? motionFade(elapsed / rise) : 1;
    if (o.fadeOut > 0 && t > c.end) fade = t >= c.end + o.fadeOut ? 0 : 1 - motionFade((t - c.end) / o.fadeOut);
    if (fade === 0 && !c.travel) continue;
    const at = motionCycleTime(o, t);
    const v = c.read(at);
    const amount = o.weight * fade;
    if (c.root) {
      // 位移叠在原来的位置上。走出去的距离在动作结束后保留，原地模式只保留步伐的起伏。
      const progress = Math.min(o.repeat, elapsed * o.speed / o.length);
      const turn = Math.round(progress - at / o.length);
      const distance = c.travel ? c.delta * progress : 0;
      value += c.factor * ((v + c.delta * turn - distance) * amount + (o.inPlace ? 0 : distance * o.weight));
    } else if (o.mode === 'add') value += (v * c.factor - c.neutral) * amount;
    else value += (v * c.factor - value) * amount;
  }
  return value;
}
