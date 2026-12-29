// 在假的 ctx 里跑动画生成的 template.js（Worker 契约：只用 ctx，不 import）。记下每个画出来的对象的
// 世界矩阵、可见、不透明度，以及音效、随机流的调用，供第三轮的单元测试核对（T-ANIM-22 起）。
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import type { CompositionLighting, CompositionLook, CompositionOptions, CompositionSurface, SetupContext, TemplateInstance, TemplateModule } from '../../../packages/template-sdk/src/index';
import { animationTemplateCode } from '../../../apps/desktop/src/shared/animation/compile';
import type { AnimationDoc } from '../../../apps/desktop/src/shared/animation/schema';
import { createObjectCopies } from '../../../packages/engine/src/object-copies';
import { createRng } from '../../../packages/engine/src/random';
import { SceneControls } from '../../../packages/engine/src/shaders/scene';

export const THREE = (await import(pathToFileURL(createRequire(new URL('../../../packages/engine/package.json', import.meta.url)).resolve('three')).href)) as SetupContext['THREE'];
type Matrix4 = InstanceType<SetupContext['THREE']['Matrix4']>;
type Object3D = InstanceType<SetupContext['THREE']['Object3D']>;

/** 一个画出来的东西：方块实例（每个实例一项）或其他对象 */
export interface Drawn {
  kind: 'block' | 'item' | 'text' | 'mesh' | 'sprite' | 'structure';
  /** 方块、物品的 id，文字的内容，精灵的贴图 */
  what: string;
  matrix: () => Matrix4;
  visible: () => boolean;
  opacity: () => number;
}

export interface Run {
  instance: TemplateInstance;
  cameras: InstanceType<typeof THREE.PerspectiveCamera>[];
  /** 没人 setCamera 时合成用的镜头 */
  defaultCamera: InstanceType<typeof THREE.OrthographicCamera>;
  drawn: Drawn[];
  cues: { sound: string | null; at: number; opts: unknown }[];
  textures: string[];
  /** 每次 ctx.text.create 收到的选项（封面的描边核对它，T-COVER-2） */
  textOptions: Record<string, unknown>[];
  scene: InstanceType<SetupContext['THREE']['Scene']>;
  /** ctx.compositions.create 的调用：选项、最近一次 setLighting 的参数（抄一份）、setSurface 给每个对象的值 */
  compositions: { options: CompositionOptions; scene: InstanceType<SetupContext['THREE']['Scene']>; lighting: CompositionLighting | null | undefined; look: CompositionLook | null | undefined; surfaces: Map<Object3D, CompositionSurface> }[];
  /** ctx.resources.block / item / structure 收到的选项 */
  requests: { kind: 'block' | 'item' | 'structure'; id: string; shading: boolean | undefined }[];
  warnings: string[];
  weatherAt: SceneControls['at'];
}

function worldOf(o: Object3D): Matrix4 {
  o.updateWorldMatrix(true, false);
  return o.matrixWorld.clone();
}

/** code 不给时用转成模板的代码（文档嵌在里面）；给了就用它（比如编辑时的预览模板，文档在参数里） */
export async function runAnimation(doc: AnimationDoc, params: Record<string, unknown> = {}, code = animationTemplateCode(doc), roles?: Partial<Pick<SetupContext['resources'], 'player' | 'entity' | 'model' | 'video'>>, ease: object = { linear: (x: number) => x, from: () => (x: number) => x, bezier: () => (x: number) => x }): Promise<Run> {
  const mod = (await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`)) as { default: TemplateModule };
  const drawn: Drawn[] = [];
  const cues: Run['cues'] = [];
  const textures: string[] = [];
  const textOptions: Record<string, unknown>[] = [];
  const cameras: Run['cameras'] = [];
  const compositions: Run['compositions'] = [];
  const defaultCamera = new THREE.OrthographicCamera();
  const requests: Run['requests'] = [];
  const warnings: string[] = [];
  const scene = new THREE.Scene();
  const meshOpacity = (o: Object3D): number => {
    let v = 1;
    o.traverse((x) => {
      const m = (x as unknown as { material?: { opacity?: number } }).material;
      if (m && typeof m.opacity === 'number') v = m.opacity;
    });
    return v;
  };
  const tracked = (kind: Drawn['kind'], what: string, object: Object3D, opacity: () => number) => {
    drawn.push({ kind, what, matrix: () => worldOf(object), visible: () => object.visible && object.parent !== null && object.parent.visible, opacity });
  };
  const controls = new SceneControls(() => undefined);
  const ctx = {
    setShaderScene: controls.api.setShaderScene,
    THREE,
    params,
    stage: { width: 1920, height: 1080, aspect: 16 / 9, fps: 60, pixelScale: 1 },
    scene,
    camera: new THREE.OrthographicCamera(),
    setCamera: (camera: Run['cameras'][number]) => cameras.push(camera),
    createStageCamera: ({ fov }: { fov: number }) => {
      const distance = 540 / Math.tan(fov * Math.PI / 360);
      const camera = new THREE.PerspectiveCamera(fov, 16 / 9, Math.max(1, distance * 0.02), distance + 1920 * 8);
      camera.position.set(0, 0, distance);
      return camera;
    },
    resources: {
      blockParticle: async (state: string) => {
        textures.push(state);
        const tex = new THREE.Texture();
        (tex as unknown as { image: unknown }).image = { width: 16, height: 16 };
        return { texture: tex, color: '#ffffff' };
      },
      texture: async (id: string) => {
        textures.push(id);
        const tex = new THREE.Texture();
        (tex as unknown as { image: unknown }).image = { width: 16, height: 16 };
        return tex;
      },
      animation: () => null,
      // 结构的替身：4 × 3 × 2 格；user:0… 的没有装
      structure: async (id: string, opts?: { shading?: boolean }) => {
        requests.push({ kind: 'structure', id, shading: opts?.shading });
        if (id.startsWith('user:0')) return null;
        return {
          id,
          size: [4, 3, 2],
          blockCount: 24,
          // 底层一整层方块；x ≥ 2 那半边头顶还有一层屋顶（y 从 2 到 3）
          surface: (x: number, y: number, z: number) => (x < 0 || z < 0 || x >= 4 || z >= 2 ? -1 : x >= 2 && y >= 3 ? 3 : y >= 1 ? 1 : -1),
          solid: (x: number, y: number, z: number) => x >= 0 && z >= 0 && y >= 0 && x < 4 && z < 2 && (y < 1 || (x >= 2 && y >= 2 && y < 3)),
          mesh: () => {
            const object = new THREE.Object3D();
            tracked('structure', id, object, () => 1);
            return { object, copies: (n: number) => createObjectCopies(object, n, id) };
          },
        };
      },
      block: async (id: string, opts?: { shading?: boolean }) => (requests.push({ kind: 'block', id, shading: opts?.shading }), {
        single: () => new THREE.Object3D(),
        faceTexture: () => new THREE.Texture(),
        instanced: (count: number) => {
          const object = new THREE.Object3D();
          const ms = Array.from({ length: count }, () => new THREE.Matrix4());
          const op = Array.from({ length: count }, () => 1);
          for (let i = 0; i < count; i++) {
            drawn.push({
              kind: 'block',
              what: id,
              matrix: () => {
                object.updateWorldMatrix(true, false);
                return object.matrixWorld.clone().multiply(ms[i]!);
              },
              visible: () => object.visible && (object.parent ? object.parent.visible : true),
              opacity: () => op[i]!,
            });
          }
          return { object, count, setMatrix: (i: number, m: Matrix4) => void ms[i]!.copy(m), setOpacity: (i: number, o: number) => void (op[i] = o), setTint: () => undefined, commit: () => undefined };
        },
      }),
      item: async (id: string) => ({
        single: (opts?: { shading?: boolean }) => {
          requests.push({ kind: 'item', id, shading: opts?.shading });
          const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
          mesh.userData.tracked = true;
          tracked('item', id, mesh, () => meshOpacity(mesh));
          return mesh;
        },
      }),
      ...roles,
    },
    text: {
      create: (opts: { text: string; size: number }) => {
        textOptions.push({ ...opts });
        const object = new THREE.Object3D();
        let op = 1;
        tracked('text', opts.text, object, () => op);
        return { object, width: opts.text.length * 6 * opts.size, height: 9 * opts.size, setOpacity: (o: number) => void (op = o) };
      },
    },
    sprite: {
      create: (tex: { image?: unknown }) => {
        const object = new THREE.Object3D();
        let op = 1;
        tracked('sprite', String(textures.at(-1) ?? ''), object, () => op);
        void tex;
        return { object, setSize: (w: number, h: number) => void object.scale.set(w, h, 1), setOpacity: (o: number) => void (op = o) };
      },
    },
    setShaderLayer: () => undefined,
    random: (key = 'default') => createRng(0, key),
    noise2D: () => 0,
    ease,
    math: {},
    time: { segment: () => 0 },
    audio: { cue: (sound: string | null, at: number, opts?: unknown) => void cues.push({ sound, at, opts }) },
    warn: (message: string) => void warnings.push(message),
    // 离屏合成的替身：子场景挂在显示平面下，便于按场景遍历找到子层（真实合成由 T-ENG-COMP 和 T-ANIM-52 覆盖）
    compositions: {
      limits: { maxCount: 1024, maxDepth: 8, maxArea: 1024, maxSide: 4, maxPixels: 120_000_000 },
      create: (options: CompositionOptions = {}) => {
        const sub = new THREE.Scene();
        const record: Run['compositions'][number] = { options, scene: sub, lighting: undefined, look: undefined, surfaces: new Map() };
        compositions.push(record);
        const object = Object.assign(new THREE.Object3D(), { material: { depthTest: true } });
        object.add(sub);
        return { width: 1920, height: 1080, scene: sub, get camera() { return cameras.at(-1) ?? defaultCamera; }, object, setCamera: (camera: Run['cameras'][number]) => cameras.push(camera), setOpacity: (opacity: number) => void (object.userData.opacity = opacity), setBlend: (mode: string) => void (object.userData.blend = mode), setMatte: () => undefined, setEffects: (e: object) => void (object.userData.effects = { ...e }), setLighting: (l: CompositionLighting | null) => void (record.lighting = structuredClone(l)), setLook: (l: CompositionLook | null) => void (record.look = structuredClone(l)), setSurface: (o: Object3D, s: CompositionSurface) => void record.surfaces.set(o, { ...s }), dispose: () => undefined };
      },
    },
  } as unknown as SetupContext;
  const instance = await mod.default.setup(ctx);
  // 角色、结构、模型用到才装（docs/02-engine.md 2.14）：这里没有引擎替测试等，先把各个时刻要用的都装好
  if (doc.layers.some((l) => ['player', 'entity', 'structure', 'model'].includes(l.type))) await installAll(instance);
  // 场景里直接挂着的 Mesh（色块、形状）：按出现顺序记下
  scene.traverse((o) => {
    if ((o as unknown as { isMesh?: boolean }).isMesh && !o.userData.tracked) tracked('mesh', o.name || 'mesh', o, () => meshOpacity(o));
  });
  return { instance, drawn, cues, textures, textOptions, scene, cameras, defaultCamera, compositions, requests, warnings, weatherAt: (t) => controls.at(t) };
}

async function installAll(instance: TemplateInstance): Promise<void> {
  for (let i = 0; i <= 60; i++) {
    for (;;) {
      instance.update((instance.duration * i) / 60);
      const ready = instance.pending?.();
      if (!ready) break;
      await ready;
    }
  }
}

export const pos = (m: Matrix4) => new THREE.Vector3().setFromMatrixPosition(m);
export const scaleOf = (m: Matrix4) => new THREE.Vector3().setFromMatrixScale(m);
