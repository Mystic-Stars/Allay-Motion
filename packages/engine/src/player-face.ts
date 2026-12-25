// 玩家的表情（docs/02-engine.md 2.12.4）：在脸的前面贴几块小方块盖住皮肤上画的眼睛、眉毛和嘴。
// 坐标是脸上的像素：左上角 (0, 0)、右下角 (8, 8)，从正面看；画面左边是角色的右边。
// 颜色默认直接取皮肤上的像素（贴图坐标指着那里），所以任何皮肤、正在画的皮肤都对得上；写了颜色的从一条小调色板取。
// 什么都不做表情时，眼睛和嘴一块也不画，看到的就是皮肤原来的脸。
import * as THREE from 'three';
import type { FacePose, FaceRect, PlayerFace } from '@allay/template-sdk';
import { createEntityMaterial, setEntityLights } from './player-model';
import { makeDataTexture } from './resources';

/** 史蒂夫、艾利克斯和大多数皮肤的位置 */
export const FACE_DEFAULTS = { rightEye: [1, 4, 2, 1], leftEye: [5, 4, 2, 1], mouth: [3, 6, 2, 1] } as const satisfies Record<string, FaceRect>;
const PALETTE = ['white', 'iris', 'lid', 'lash', 'brow', 'cheek', 'mouth', 'teeth', 'tongue'] as const;
type Ink = (typeof PALETTE)[number];
/** 皮肤上没有的颜色 */
const FIXED: Partial<Record<Ink, string>> = { mouth: '#4A1E22', teeth: '#F2EEE6', tongue: '#C4616A' };
/** 最多几块：两只眼睛各 7、眉毛各 8、嘴 5 列各 5、两边各 1 */
const MAX_QUADS = 64;
/** 贴图坐标往里收一点，边上的像素不会串色 */
const INSET = 0.02;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** 一块：脸上的范围、颜色、贴图从哪里取（不写时是自己下面的像素） */
export interface FaceQuad {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  ink: Ink;
  /** 贴图：平移多少个像素再取，或整块取一个点 */
  from: { dx: number; dy: number } | { x: number; y: number };
}

/** 这个表情由哪些小方块拼成。纯函数，不碰 three */
export function faceQuads(face: PlayerFace, pose: FacePose): FaceQuad[] {
  const out: FaceQuad[] = [];
  const put = (ink: Ink, x0: number, y0: number, x1: number, y1: number, from: FaceQuad['from']) => {
    const q = { x0: clamp(x0, 0, 8), y0: clamp(y0, 0, 8), x1: clamp(x1, 0, 8), y1: clamp(y1, 0, 8), ink, from };
    if (q.x1 - q.x0 > 1e-4 && q.y1 - q.y0 > 1e-4) out.push(q);
  };
  const n = (v: number | undefined, lo: number) => clamp(Number.isFinite(v) ? v! : 0, lo, 1);
  const colors = face.colors ?? {};
  const [lookX, lookY] = [n(pose.eyeX, -1), n(pose.eyeY, -1)];
  for (const side of ['right', 'left'] as const) {
    const [ex, ey, ew, eh] = face[`${side}Eye`] ?? FACE_DEFAULTS[`${side}Eye`];
    const inner = side === 'right' ? 1 : 0;
    const lid = n(pose[side === 'right' ? 'lidRight' : 'lidLeft'], 0);
    // 眼睛正下方的像素是脸的肤色；眼睛画到最底下时取上面的
    const skin = { x: ex + ew / 2, y: ey + eh < 8 ? ey + eh + 0.5 : Math.max(0.5, ey - 0.5) };
    const top = ey + lid * eh;
    if (lid > 0) {
      const lash = Math.min(lid * eh, 0.24 * Math.min(1, lid * 4));
      put('lid', ex, ey, ex + ew, top - lash, skin);
      put('lash', ex, top - lash, ex + ew, top, skin);
    }
    // 眼珠原来在靠鼻子的一边，占一半宽
    const iw = Math.max(1, Math.round(ew / 2));
    const home = inner ? ex + ew - iw : ex;
    const span = ew - iw;
    // 能往旁边走多远：到眼白的另一头；只有一像素宽的眼睛挪出去半个
    const dx = lookX * (Math.sign(lookX) === (inner ? 1 : -1) ? (span > 0 ? 0 : 0.35) : span > 0 ? span : 0.35);
    const dy = -lookY * eh * 0.4;
    const moved = dx !== 0 || dy !== 0;
    if (moved || colors.iris !== undefined || colors.white !== undefined) {
      const white = span > 0 ? { x: inner ? ex + 0.5 : ex + ew - 0.5, y: ey + eh / 2 } : { x: -1, y: -1 };
      const [ix0, iy0, ix1, iy1] = [home + dx, ey + dy, home + iw + dx, ey + eh + dy];
      // 皮肤自己的眼白不用重画，只补眼珠挪走以后空出来的地方
      const [wx0, wx1] = colors.white !== undefined ? [ex, ex + ew] : [home, home + iw];
      const bottom = ey + eh;
      const fill = (x0: number, y0: number, x1: number, y1: number) => put('white', Math.max(x0, wx0), Math.max(y0, top), Math.min(x1, wx1), Math.min(y1, bottom), white);
      fill(ex, ey, ix0, bottom);
      fill(ix1, ey, ex + ew, bottom);
      fill(ix0, ey, ix1, iy0);
      fill(ix0, iy1, ix1, bottom);
      put('iris', Math.max(ix0, ex), Math.max(iy0, top), Math.min(ix1, ex + ew), Math.min(iy1, bottom), { dx: -dx, dy: -dy });
    }
    if (face.brows !== false) {
      const raise = n(pose[side === 'right' ? 'browRight' : 'browLeft'], -1);
      const tilt = n(pose.browTilt, -1);
      const steps = Math.max(2, ew);
      for (let i = 0; i < steps; i++) {
        // 1 是靠鼻子的一头。皱眉（tilt > 0）时它往下、外面往上
        const k = (i / (steps - 1)) * 2 - 1;
        const y = clamp(ey - 0.8 - raise * 0.55 + (inner ? k : -k) * tilt * 0.35, 0, 7);
        put('brow', ex + (i * ew) / steps, y, ex + ((i + 1) * ew) / steps, y + 0.5, { x: 3.5, y: 0.5 });
      }
    }
  }
  const [open, wide, smile] = [n(pose.mouthOpen, 0), n(pose.mouthWide, -1), n(pose.smile, -1)];
  const shown = Math.min(1, 5 * Math.max(open, Math.abs(wide), Math.abs(smile)));
  if (shown > 0) {
    const [mx, my, mw, mh] = face.mouth ?? FACE_DEFAULTS.mouth;
    const line = 0.32 * shown;
    const tall = open * (mh + 1);
    const w = (mw + 1) * (1 + 0.45 * wide);
    const left = mx + mw / 2 - w / 2;
    // 皮肤上原来的嘴用旁边那个像素的颜色盖掉，从上下左右往新的嘴收拢；一开始动时不会突然少一块
    const cheek = { x: mx > 0 ? mx - 0.5 : Math.min(7.5, mx + mw + 0.5), y: my + mh / 2 };
    const right = left + w;
    put('cheek', mx, my, Math.min(mx + mw, mx + (left - mx) * shown), my + mh, cheek);
    put('cheek', Math.max(mx, mx + mw + (right - mx - mw) * shown), my, mx + mw, my + mh, cheek);
    // 五列：两边的矮一点、随笑意往上（难过往下），拼起来是圆角的嘴
    const cols = [0, 0.14, 0.3, 0.7, 0.86, 1];
    for (let i = 0; i < 5; i++) {
      const edge = Math.abs(i - 2);
      const h = Math.max(line, tall * [1, 0.88, 0.62][edge]!);
      const y = Math.min(my + 0.25 + ((tall > line ? tall - h : 0) * 0.4 - smile * 0.3 * edge), 7.9 - h);
      const [x0, x1] = [left + cols[i]! * w, left + cols[i + 1]! * w];
      const teeth = edge < 2 ? clamp((h - 0.6) * 0.8, 0, 0.35) : 0;
      const tongue = edge < 2 ? clamp((h - 1) * 0.8, 0, 0.45) : 0;
      const [c0, c1] = [Math.max(x0, mx), Math.min(x1, mx + mw)];
      if (c1 > c0) {
        put('cheek', c0, my, c1, Math.min(my + mh, my + (y - my) * shown), cheek);
        put('cheek', c0, Math.max(my, my + mh + (y + h - my - mh) * shown), c1, my + mh, cheek);
      }
      put('teeth', x0, y, x1, y + teeth, skinless);
      put('mouth', x0, y + teeth, x1, y + h - tongue, skinless);
      put('tongue', x0, y + h - tongue, x1, y + h, skinless);
    }
  }
  return out;
}
const skinless = { x: -1, y: -1 };

export interface FaceRig {
  setPose(pose: FacePose | undefined): void;
  materials: THREE.ShaderMaterial[];
}

/** 给头加上会动的五官 */
export function attachFace(head: THREE.Object3D, skin: THREE.Texture, face: PlayerFace, lights: readonly [readonly [number, number, number], readonly [number, number, number]]): FaceRig {
  const inks = new Map<Ink, number>();
  const pixels = new Uint8Array(PALETTE.length * 4);
  PALETTE.forEach((ink, i) => {
    const color = (face.colors as Partial<Record<Ink, string>> | undefined)?.[ink] ?? FIXED[ink];
    // 一像素宽的眼睛没有眼白可取
    const hex = Number.parseInt((color ?? '#FFFFFF').slice(1), 16);
    pixels.set([(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, 255], i * 4);
    if (color !== undefined) inks.set(ink, i);
  });
  const palette = makeDataTexture(PALETTE.length, 1, pixels);
  palette.minFilter = THREE.NearestFilter;
  palette.generateMipmaps = false;
  // 皮肤的颜色、压暗的皮肤（睫毛）、调色板
  const materials = [skin, skin, palette].map((map) => createEntityMaterial(map));
  (materials[1]!.uniforms.tint!.value as THREE.Vector3).setScalar(0.5);
  materials[2]!.addEventListener('dispose', () => palette.dispose());
  const z = face.over === true ? -4.62 : -4.1;
  const sheets = materials.map((material) => {
    setEntityLights(material, lights[0], lights[1]);
    const g = new THREE.BufferGeometry();
    const position = new THREE.Float32BufferAttribute(new Float32Array(MAX_QUADS * 12), 3);
    const uv = new THREE.Float32BufferAttribute(new Float32Array(MAX_QUADS * 8), 2);
    const normal = new Float32Array(MAX_QUADS * 12);
    const index: number[] = [];
    for (let i = 0; i < MAX_QUADS; i++) {
      for (let k = 0; k < 4; k++) normal[(i * 4 + k) * 3 + 2] = -1;
      index.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3);
    }
    g.setAttribute('position', position);
    g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    g.setAttribute('uv', uv);
    g.setIndex(index);
    g.setDrawRange(0, 0);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, -4, z), 6);
    const mesh = new THREE.Mesh(g, material);
    mesh.visible = false;
    head.add(mesh);
    return { g, mesh, position, uv };
  });
  return {
    materials,
    setPose(pose) {
      const count = [0, 0, 0];
      for (const q of faceQuads(face, pose ?? {})) {
        const slot = inks.get(q.ink) ?? (q.ink === 'white' && 'x' in q.from && q.from.x < 0 ? PALETTE.indexOf('white') : undefined);
        const at = slot !== undefined ? 2 : q.ink === 'lash' ? 1 : 0;
        const sheet = sheets[at]!;
        const i = count[at]!++;
        // 顶点顺序和 boxFaces 的正面一样：右上、左上、左下、右下（模型里 x 往角色的左边、y 朝下）
        [[q.x1, q.y0], [q.x0, q.y0], [q.x0, q.y1], [q.x1, q.y1]].forEach(([x, y], k) => {
          sheet.position.setXYZ(i * 4 + k, x! - 4, y! - 8, z);
          if (slot !== undefined) sheet.uv.setXY(i * 4 + k, (slot + 0.5) / PALETTE.length, 0.5);
          else {
            const tx = 'x' in q.from ? q.from.x : x! + q.from.dx + (k === 1 || k === 2 ? INSET : -INSET);
            const ty = 'x' in q.from ? q.from.y : y! + q.from.dy + (k < 2 ? INSET : -INSET);
            sheet.uv.setXY(i * 4 + k, (8 + tx) / 64, 1 - (8 + ty) / 64);
          }
        });
      }
      sheets.forEach((s, i) => {
        s.g.setDrawRange(0, count[i]! * 6);
        s.mesh.visible = count[i]! > 0;
        s.position.needsUpdate = true;
        s.uv.needsUpdate = true;
      });
    },
  };
}
