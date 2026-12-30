// 编辑器和 Worker 共用的纯数学。所有写入只落到调用方提供的临时结果中。
const cameraChannels = ['x', 'y', 'z', 'pitch', 'yaw', 'roll', 'orbit', 'fov'];
const aimOf = (key) => (key.aim === undefined ? 1 : key.aim);
const driftOf = (key) => (key.drift === undefined ? 1 : key.drift);

/** 种子、通道、第几个正弦 → [0, 1)。整数哈希，各台机器结果相同 */
function driftHash(seed, channel, wave) {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(channel * 3 + wave + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** 慢漂移一个通道的值，[-1, 1]：三个快慢错开的正弦叠加，速度和加速度都连续，长时间不重复 */
function driftWave(drift, t, channel) {
  let sum = 0;
  for (let i = 0; i < 3; i++) {
    const hz = drift.speed * (i === 0 ? 0.47 : i === 1 ? 1 : 1.73) * (0.9 + 0.2 * driftHash(drift.seed, channel, i));
    sum += (i === 0 ? 0.5 : i === 1 ? 0.35 : 0.15) * Math.sin(2 * Math.PI * (hz * t + driftHash(drift.seed, channel + 8, i)));
  }
  return sum;
}

/** 慢漂移此刻的强度：起止之外是 0，两端按 smoothstep 淡入淡出 */
function driftLevel(drift, t) {
  if ((drift.from !== undefined && t < drift.from) || (drift.to !== undefined && t >= drift.to)) return 0;
  const ease = (u) => (u <= 0 ? 0 : u >= 1 ? 1 : u * u * (3 - 2 * u));
  let level = 1;
  if (drift.fadeIn > 0) level *= ease((t - (drift.from || 0)) / drift.fadeIn);
  if (drift.fadeOut > 0 && drift.to !== undefined) level *= ease((drift.to - t) / drift.fadeOut);
  return level;
}

/** 等距 Catmull–Rom 与按真实键间时间计算速度的 Hermite。端点使用单侧差分。 */
export function cameraPoseAt(motion, time, out) {
  const keys = motion.keys;
  const last = keys.length - 1;
  let i = 0;
  while (i < last && keys[i + 1].t <= time) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const prev = keys[i - 1] || a;
  const next = keys[i + 2] || b;
  const span = b ? b.t - a.t : 0;
  const u = span ? Math.max(0, (time - a.t) / span) : 0;
  // 看向目标的程度：可选，缺省 1。平滑的插值会冲过头，所以只在两个键之间直线过渡再放缓两端
  if (keys.some((k) => k.aim !== undefined)) {
    const w = motion.curve === 'linear' ? u : u * u * (3 - 2 * u);
    out.aim = u > 0 ? aimOf(a) + (aimOf(b) - aimOf(a)) * w : aimOf(a);
  } else delete out.aim;
  // 慢漂移的强度：同样只在两个键之间过渡
  if (keys.some((k) => k.drift !== undefined)) {
    const w = motion.curve === 'linear' ? u : u * u * (3 - 2 * u);
    out.drift = u > 0 ? driftOf(a) + (driftOf(b) - driftOf(a)) * w : driftOf(a);
  } else delete out.drift;
  for (let j = 0; j < cameraChannels.length; j++) {
    const name = cameraChannels[j];
    let value = a[name];
    if (u > 0) {
      const diff = b[name] - a[name];
      if (motion.curve === 'linear') value += u * diff;
      else {
        const timed = motion.curve === 'hermite';
        const left = prev === a ? diff : (b[name] - prev[name]) * (timed ? span / (b.t - prev.t) : 0.5);
        const right = next === b ? diff : (next[name] - a[name]) * (timed ? span / (next.t - a.t) : 0.5);
        value += u * (1 - u) * ((1 - u) * left - u * right) + u * u * (3 - 2 * u) * diff;
      }
    }
    const limit = j < 3 ? 100000 : 3600;
    out[name] = name === 'fov' ? Math.min(120, Math.max(5, value)) : Math.min(limit, Math.max(-limit, value));
  }
  return out;
}

/** 固定在主时间轴上的硬切。当前帧属于最后一个已经开始的、未被片尾裁掉的镜头。 */
export function cameraCutIndex(cuts, time, duration) {
  let lo = 0;
  let hi = cuts.length;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1;
    const at = cuts[mid].t;
    if (at <= time && at < duration) lo = mid;
    else hi = mid;
  }
  return lo;
}

/** 环绕围绕目标或世界原点旋转，跟踪使用本帧的世界坐标。旋转顺序 YXZ。 */
export function cameraViewAt(camera, t, height, tx, ty, tz, out) {
  const rad = Math.PI / 180;
  const motion = camera.motion;
  cameraPoseAt(motion, t, out);
  const distance = height / 2 / Math.tan(camera.fov * rad / 2);
  const angle = out.orbit * rad;
  if (motion.target) {
    // 跟随：关键帧的位置从目标自己的原点算起；看向的点另加偏移
    if (motion.follow) {
      out.x += tx;
      out.y += ty;
      out.z += tz;
    }
    const o = motion.targetOffset;
    if (o) {
      tx += o.x;
      ty += o.y;
      tz += o.z;
    }
  }
  const dx = out.x - tx;
  const dz = out.z + distance - tz;
  out.x = tx + dx * Math.cos(angle) + dz * Math.sin(angle);
  out.z = tz - dx * Math.sin(angle) + dz * Math.cos(angle);
  let yaw = angle;
  let pitch = 0;
  if (motion.target) {
    const horizontal = Math.hypot(out.x - tx, out.z - tz);
    yaw = horizontal > 1e-8 ? Math.atan2(out.x - tx, out.z - tz) : 0;
    pitch = Math.atan2(ty - out.y, horizontal);
    if (out.aim !== undefined && out.aim < 1) {
      // 走近的那一边转，免得跨过 ±180° 时甩一圈
      const turn = Math.atan2(Math.sin(yaw - angle), Math.cos(yaw - angle));
      yaw = angle + turn * out.aim;
      pitch *= out.aim;
    }
  }
  // 最低输出 24 fps，最高频率 59 / (2π) ≈ 9.39 Hz，低于 0.4 × 24。各帧率沿用同一时间函数。
  out.x += motion.shake * (0.65 * Math.sin(31 * t) + 0.35 * Math.sin(53 * t));
  out.y += motion.shake * (0.65 * Math.sin(43 * t) - 0.35 * Math.sin(59 * t));
  out.yaw = yaw + out.yaw * rad;
  out.pitch = pitch + out.pitch * rad;
  out.roll *= rad;
  // 慢漂移沿镜头自己的右、上、后，在跟踪之后叠加：目标会在画面里轻轻游走
  const drift = motion.drift;
  const level = drift ? driftLevel(drift, t) * (out.drift === undefined ? 1 : out.drift) : 0;
  if (level > 0) {
    const right = drift.amount * level * driftWave(drift, t, 0);
    const back = drift.amount * level * 0.6 * driftWave(drift, t, 2);
    const cos = Math.cos(out.yaw);
    const sin = Math.sin(out.yaw);
    out.x += right * cos + back * sin;
    out.y += drift.amount * level * driftWave(drift, t, 1);
    out.z += back * cos - right * sin;
    out.pitch += drift.angle * rad * level * driftWave(drift, t, 3);
    out.yaw += drift.angle * rad * level * driftWave(drift, t, 4);
    out.roll += drift.angle * rad * level * 0.5 * driftWave(drift, t, 5);
  }
  out.focal = height / 2 / Math.tan(out.fov * rad / 2);
  out.near = Math.max(1, distance * 0.02);
  out.far = distance + 400000;
  return out;
}
