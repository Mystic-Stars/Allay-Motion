// “净面”贴图（docs/animation-editor.md 12.7）：把方块贴图里的碎噪点压成大片纯色，只留成片的结构（砖缝、木板缝、矿点、草边）
// 和零星几个亮一档、暗一档的点。输入是资源栈里实际用着的那张贴图，不需要另外的素材；同样的输入结果永远一样。

/** 一像素的 Oklab */
type Lab = [number, number, number];

/** 色相差到这么多算两种材料（草边的绿和土的棕） */
const HUE_GAP = 0.05;
/** 亮度差到这么多、又连成一长条的是缝（整行整列都偏暗时放宽到 LINE）；差得更多的小块是矿点之类 */
const SEAM = 0.07;
const LINE = 0.03;
const SPOT = 0.17;
/** 占到整张这么多的一整块也是结构（圆石的石块） */
const BLOB = 0.12;
/** 整行整列比两边的行列都偏出这么多，就是一条贯穿的缝（木板缝、原木的竖纹），画成不断的一条 */
const FULL_LINE = 0.045;
/** 留下来的点占多少、和底色差多少 */
const SPECKS = 0.07;
const SPECK_STEP = 0.035;
/** 再大的贴图是写实材质包，原样用 */
export const MAX_CLEAN_SIZE = 128;

const toLinear = Float64Array.from({ length: 256 }, (_, i) => (i / 255 <= 0.04045 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4));

function lab(r: number, g: number, b: number): Lab {
  const [R, G, B] = [toLinear[r]!, toLinear[g]!, toLinear[b]!];
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function rgb([L, a, b]: Lab): [number, number, number] {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const out = (v: number) => Math.round(255 * Math.min(1, Math.max(0, v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)));
  return [out(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), out(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), out(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)];
}

/** 四个方向的邻居；贴图是平铺的，出了边从对面接上 */
function around(i: number, w: number, h: number): [number, number, number, number] {
  const [x, y] = [i % w, Math.floor(i / w)];
  return [y * w + ((x + 1) % w), y * w + ((x + w - 1) % w), ((y + 1) % h) * w + x, ((y + h - 1) % h) * w + x];
}

/** 把 of 相同的相邻像素连成块；of 是 0 的不算 */
function patches(of: Int32Array, w: number, h: number): number[][] {
  const seen = new Uint8Array(of.length);
  const out: number[][] = [];
  for (let start = 0; start < of.length; start++) {
    if (seen[start] || of[start] === 0) continue;
    const patch = [start];
    seen[start] = 1;
    for (let k = 0; k < patch.length; k++) {
      for (const n of around(patch[k]!, w, h)) {
        if (seen[n] || of[n] !== of[start]) continue;
        seen[n] = 1;
        patch.push(n);
      }
    }
    out.push(patch);
  }
  return out;
}

/** 是不是一条线：横竖有一边贯穿整张，或者又细又长 */
function isLine(patch: number[], w: number, h: number): boolean {
  const across = new Set(patch.map((i) => i % w)).size / w;
  const down = new Set(patch.map((i) => Math.floor(i / w))).size / h;
  const [long, thin] = across > down ? [across, down] : [down, across];
  return long >= 0.9 || (long >= 0.3 && thin <= 0.13);
}

function mean(colors: readonly Lab[], ids: readonly number[]): Lab {
  const sum: Lab = [0, 0, 0];
  for (const i of ids) for (let k = 0; k < 3; k++) sum[k]! += colors[i]![k]!;
  return [sum[0] / ids.length, sum[1] / ids.length, sum[2] / ids.length];
}

/**
 * pixels 是 RGBA8 直通 alpha。amount 0–1 是和原图混合的比例。solid 时把透明的洞填成暗一档的底色（树叶）。
 * 返回新数组，不改传进来的
 */
export function cleanTexture(pixels: Uint8Array, width: number, height: number, amount: number, solid = false): Uint8Array {
  const count = width * height;
  const out = pixels.slice();
  const opaque = Array.from({ length: count }, (_, i) => i).filter((i) => pixels[i * 4 + 3]! > 0);
  if (opaque.length === 0 || amount <= 0) return out;
  const colors = Array.from({ length: count }, (_, i) => lab(pixels[i * 4]!, pixels[i * 4 + 1]!, pixels[i * 4 + 2]!));

  // 先按色相分材料：每个像素归到最近的一种，都离得远就新开一种
  const kinds: { a: number; b: number; n: number }[] = [];
  const kindOf = new Int32Array(count);
  for (const i of opaque) {
    const [, a, b] = colors[i]!;
    let best = -1;
    let near = HUE_GAP;
    for (const [k, kind] of kinds.entries()) {
      const d = Math.hypot(a - kind.a, b - kind.b);
      if (d < near) [best, near] = [k, d];
    }
    if (best < 0) best = kinds.push({ a, b, n: 0 }) - 1;
    const kind = kinds[best]!;
    kind.n++;
    kind.a += (a - kind.a) / kind.n;
    kind.b += (b - kind.b) / kind.n;
    kindOf[i] = best + 1;
  }
  // 散在别的材料里的一两个像素并进周围
  for (const patch of patches(kindOf, width, height)) {
    if (patch.length > 2) continue;
    const votes = new Map<number, number>();
    for (const i of patch) for (const n of around(i, width, height)) if (kindOf[n] !== 0 && kindOf[n] !== kindOf[i]) votes.set(kindOf[n]!, (votes.get(kindOf[n]!) ?? 0) + 1);
    const winner = [...votes].sort((p, q) => q[1] - p[1] || p[0] - q[0])[0]?.[0];
    if (winner !== undefined) for (const i of patch) kindOf[i] = winner;
  }

  const next: Lab[] = colors.map((c) => [...c]);
  const members = new Map<number, number[]>();
  for (const i of opaque) members.set(kindOf[i]!, [...(members.get(kindOf[i]!) ?? []), i]);
  for (const ids of members.values()) {
    const middle = ids.map((i) => colors[i]![0]).sort((p, q) => p - q)[ids.length >> 1]!;
    const off = (i: number) => colors[i]![0] - middle;
    const kept = new Set<number>();
    const lines = solid ? [] : fullLines(ids, off, width, height);
    for (const line of lines) {
      const color = mean(colors, line);
      for (const i of line) {
        next[i] = color;
        kept.add(i);
      }
    }
    const step = new Int32Array(count);
    const spots = new Int32Array(count);
    const rows = Array.from({ length: height }, () => [0, 0]);
    const cols = Array.from({ length: width }, () => [0, 0]);
    for (const i of ids) for (const line of [rows[Math.floor(i / width)]!, cols[i % width]!]) [line[0], line[1]] = [line[0]! + off(i), line[1]! + 1];
    const leans = (line: number[], sign: number) => (line[0]! / line[1]!) * sign > LINE * 1.2;
    for (const i of ids) {
      if (kept.has(i)) continue;
      const [far, sign] = [Math.abs(off(i)), Math.sign(off(i))];
      const inLine = lines.length === 0 && (leans(rows[Math.floor(i / width)]!, sign) || leans(cols[i % width]!, sign));
      step[i] = far >= (inLine ? LINE : SEAM) ? sign : 0;
      spots[i] = far >= SPOT ? sign : 0;
    }
    // 有矿点、黑斑的贴图，淡的那些大块只是底色里的噪点
    const spotted = ids.filter((i) => spots[i] !== 0).length > ids.length * 0.02;
    const keep = (patch: number[]) => {
      const color = mean(colors, patch);
      for (const i of patch) {
        next[i] = color;
        kept.add(i);
      }
    };
    if (!solid) {
      for (const patch of patches(step, width, height)) if (isLine(patch, width, height) || (!spotted && patch.length >= count * BLOB)) keep(patch);
      for (const i of kept) spots[i] = 0;
      for (const patch of patches(spots, width, height)) if (patch.length > 1) keep(patch);
    }
    const rest = ids.filter((i) => !kept.has(i));
    if (rest.length === 0) continue;
    const plain = rest.filter((i) => Math.abs(off(i)) < SEAM);
    const base = mean(colors, plain.length > 0 ? plain : rest);
    for (const i of rest) next[i] = base;
    // 差得最多的几个点留一档；上下不挨着，左右可以连成短横
    const picked = new Set<number>();
    if (!solid) for (const i of [...rest].sort((p, q) => Math.abs(off(q)) - Math.abs(off(p)) || p - q)) {
      if (picked.size >= Math.floor(rest.length * SPECKS) || Math.abs(off(i)) < 0.012) break;
      const [, , down, up] = around(i, width, height);
      if (picked.has(down) || picked.has(up)) continue;
      picked.add(i);
      next[i] = [base[0] + Math.sign(off(i)) * SPECK_STEP, base[1], base[2]];
    }
  }

  for (const i of opaque) {
    const c = rgb(next[i]!);
    for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(pixels[i * 4 + k]! + (c[k]! - pixels[i * 4 + k]!) * amount);
  }
  if (solid) {
    // 树叶：一整块底色，零星几个暗一档的点。位置按下标打散，不跟着原来的洞走，否则满屏都是迷彩格
    const base = mean(next, opaque);
    const [plain, dark] = [rgb(base), rgb([base[0] - SPECK_STEP, base[1], base[2]])];
    for (let i = 0; i < count; i++) {
      const c = (Math.imul(i + 1, 0x9e3779b1) >>> 0) / 2 ** 32 < SPECKS / 2 ? dark : plain;
      const hole = pixels[i * 4 + 3] === 0;
      for (let k = 0; k < 3; k++) out[i * 4 + k] = hole ? c[k]! : Math.round(pixels[i * 4 + k]! + (c[k]! - pixels[i * 4 + k]!) * amount);
      out[i * 4 + 3] = 255;
    }
  }
  return out;
}

/** 贯穿整张的行和列：平均亮度比上下（左右）两条都暗或都亮出 FULL_LINE，而且大半的像素偏向同一边 */
function fullLines(ids: readonly number[], off: (i: number) => number, w: number, h: number): number[][] {
  const own = new Set(ids);
  const pick = (n: number, length: number, at: (line: number, k: number) => number) => {
    const all = Array.from({ length: n }, (_, line) => Array.from({ length }, (_, k) => at(line, k)));
    const level = all.map((line) => (line.every((i) => own.has(i)) ? line.reduce((sum, i) => sum + off(i), 0) / length : null));
    return all.filter((line, k) => {
      const [here, before, after] = [level[k], level[(k + n - 1) % n], level[(k + 1) % n]];
      if (here == null || before == null || after == null) return false;
      const sign = Math.sign(here);
      return Math.min((here - before) * sign, (here - after) * sign) >= FULL_LINE && line.filter((i) => off(i) * sign > 0).length >= length * 0.7;
    });
  };
  const rows = pick(h, w, (y, x) => y * w + x);
  if (rows.length > 1) return rows;
  const cols = pick(w, h, (x, y) => y * w + x);
  // 只有一条的多半是噪点凑巧，木板和原木都有好几条
  return cols.length > 1 ? cols : [];
}

/** 皮肤里颜色差到这么多才算两种（脸的正面更严，五官和发际线不会并掉） */
const SKIN_GAP = 0.075;
const FACE_GAP = 0.03;
/** 皮肤里这么大以内、颜色只差一档的孤立小块算斑点，并进占多数的邻色 */
const SPOT_SIZE = 4;
const SPOT_GAP = 0.2;
const SPOT_SHARE = 0.6;
/** 64 × 64 皮肤里脸的正面：身体层和帽子层 */
const isFace = (x: number, y: number) => y >= 8 && y < 16 && ((x >= 8 && x < 16) || (x >= 40 && x < 48));

const tone = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], 2 * (a[1] - b[1]), 2 * (a[2] - b[2]));

/** 身体各部分的展开图每 16 行一排：上面 4 行是顶底两面，下面 12 行是连着的四个侧面，两段之间不算相邻 */
const band = (i: number) => (i >> 10) * 2 + ((i >> 6) % 16 < 4 ? 0 : 1);

function dropSpots(groups: { color: Lab; ids: number[] }[]): void {
  const of = new Map<number, number>();
  groups.forEach((g, k) => g.ids.forEach((i) => of.set(i, k)));
  // 并掉一块之后旁边的可能也成了孤立的，走两遍
  for (let pass = 0; pass < 2; pass++) {
    const next = new Map(of);
    const seen = new Set<number>();
    for (const start of of.keys()) {
      if (start < 16 * 64 || seen.has(start)) continue;
      const own = of.get(start)!;
      const spot = [start];
      const beside = new Map<number, number>();
      let edges = 0;
      seen.add(start);
      for (const i of spot) for (const j of [i % 64 ? i - 1 : -1, i % 64 < 63 ? i + 1 : -1, i - 64, i + 64]) {
        const g = of.get(j);
        if (g === undefined || band(j) !== band(i)) continue;
        if (g !== own) {
          beside.set(g, (beside.get(g) ?? 0) + 1);
          edges++;
        } else if (!seen.has(j)) {
          seen.add(j);
          spot.push(j);
        }
      }
      if (spot.length > SPOT_SIZE || edges === 0) continue;
      const [major, count] = [...beside].reduce((a, b) => (b[1] > a[1] ? b : a));
      if (count / edges >= SPOT_SHARE && tone(groups[own]!.color, groups[major]!.color) < SPOT_GAP) for (const i of spot) next.set(i, major);
    }
    for (const [i, g] of next) of.set(i, g);
  }
  for (const g of groups) g.ids.length = 0;
  for (const [i, g] of of) groups[g]!.ids.push(i);
}

/**
 * 皮肤的净面（64 × 64，normalizeSkin 整理过的）：相近的颜色并成一种，再把身上孤立的小斑点并进周围。
 * 斑点要四周大半是同一种颜色、而且和它只差一档；边界上的格子和对比强的首饰不满足，留着。整个头不做这一步，五官和发际线不动。
 * amount 是和原图混合的比例
 */
export function cleanSkin(pixels: Uint8Array, amount: number): Uint8Array {
  const out = pixels.slice();
  if (amount <= 0) return out;
  for (const face of [false, true]) {
    const uses = new Map<number, number[]>();
    for (let i = 0; i < 64 * 64; i++) {
      if (pixels[i * 4 + 3] === 0 || isFace(i % 64, i >> 6) !== face) continue;
      const key = (pixels[i * 4]! << 16) | (pixels[i * 4 + 1]! << 8) | pixels[i * 4 + 2]!;
      const at = uses.get(key);
      if (at) at.push(i);
      else uses.set(key, [i]);
    }
    // 从用得最多的颜色开始归并，色相差比亮度差算得重
    const groups: { color: Lab; ids: number[] }[] = [];
    for (const [key, ids] of [...uses].sort((p, q) => q[1].length - p[1].length || p[0] - q[0])) {
      const c = lab(key >> 16, (key >> 8) & 255, key & 255);
      let best: (typeof groups)[number] | null = null;
      let near = face ? FACE_GAP : SKIN_GAP;
      for (const g of groups) {
        const d = tone(c, g.color);
        if (d < near) [best, near] = [g, d];
      }
      if (!best) {
        groups.push({ color: c, ids: [...ids] });
        continue;
      }
      const share = ids.length / (best.ids.length + ids.length);
      best.color = [0, 1, 2].map((k) => best.color[k]! + (c[k]! - best.color[k]!) * share) as Lab;
      best.ids.push(...ids);
    }
    if (!face) dropSpots(groups);
    for (const g of groups) {
      const c = rgb(g.color);
      for (const i of g.ids) for (let k = 0; k < 3; k++) out[i * 4 + k] = Math.round(pixels[i * 4 + k]! + (c[k]! - pixels[i * 4 + k]!) * amount);
    }
  }
  return out;
}
