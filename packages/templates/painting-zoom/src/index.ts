// 025 入画 allay.builtin.painting-zoom（docs/templates/painting-zoom.md）。转场。
// 进入：一面方块墙淡入，墙上“咚”地挂上一幅画（游戏里画是一下子出现的），镜头从斜前方推进、转正，直到画铺满画面（剪辑点）；
// 退出：换成另一幅画（paintingOut），镜头从画里往后拉、偏到另一边，露出墙，然后墙和画一起淡出。
// 墙是一块平面，着色器平铺方块正面的贴图（引擎缓存里的贴图不能改 wrapS，见 _lib/shader-kit 的 tileFrame）；画是 1/16 格厚的长方体。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（docs/04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { boxGeometry } from '../../_lib/src/block-box';
import { cuePosition, srgbToLinear } from '../../_lib/src/block-kit';
import { num, str } from '../../_lib/src/gui-kit';
import { animatedFrame, GLSL_COMMON } from '../../_lib/src/shader-kit';
import { progress, transitionWindows } from '../../_lib/src/timing';
import { blockUnit, cameraPose, farPlane, IMAGE_SHAPE_NAMES, IMAGE_SHAPES, PAINTING_DEPTH, PAINTING_NAMES, PAINTINGS, PLACE_AT, PULL, PUSH, seg, stageDistance, startZoom, WALL_IN, WALL_OUT, type CameraPose, type ImageShape, type Painting } from './layout';

const WALL_VERTEX = /* glsl */ `
varying vec2 vPos;
void main() {
  vPos = position.xy;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const WALL_FRAGMENT = /* glsl */ `
${GLSL_COMMON}
uniform sampler2D uTex;
uniform float uHasTex;
uniform vec2 uOff;
uniform vec2 uRep;
uniform float uTile;
uniform vec2 uGrid;
uniform vec3 uColor;
uniform vec4 uHole;
uniform float uHoleOn;
uniform float uOpacity;
varying vec2 vPos;

void main() {
  vec4 tx = tileFrame(uTex, uOff, uRep, (vPos + uGrid) / uTile);
  // 画挂着的地方留空（画自己画），淡入淡出时画和墙不叠两层
  if (uHoleOn > 0.5 && vPos.x > uHole.x && vPos.x < uHole.z && vPos.y > uHole.y && vPos.y < uHole.w) discard;
  vec3 c = (uHasTex > 0.5 ? tx.rgb : vec3(1.0)) * uColor;
  gl_FragColor = vec4(c, uOpacity);
}
`;

const pick = <T extends string>(v: unknown, options: readonly T[], fallback: T): T => (typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback);

type Three = SetupContext['THREE'];
type Mat = InstanceType<Three['MeshBasicMaterial']>;

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, scene, params } = ctx;
    const W = stage.width;
    const H = stage.height;
    const win = transitionWindows(stage.fps, num(params.inDuration, 1.3), num(params.hold, 0.2), num(params.outDuration, 1));
    const ease = ctx.ease.from(params.easing ?? 'quadIn');
    const volume = num(params.volume, 0.8);
    const fov = num(params.perspective, 40);
    const camera = ctx.createStageCamera({ fov });
    ctx.setCamera(camera);
    const D0 = stageDistance(H, fov);
    const start = num(params.startSize, 0.4);

    const geometries: InstanceType<Three['BufferGeometry']>[] = [];
    const materials: Mat[] = [];
    const backTex = await ctx.resources.texture('minecraft:painting/back', { optional: true });

    // 一幅画：正面（画的贴图或自己的图片）、四条边（painting/back 边上 1 像素的一条）、正面后面垫的一层（自己的图片有透明处时，剪辑点仍不透明）
    async function buildPainting(name: Painting, image: string) {
      const size: readonly number[] = image !== '' ? IMAGE_SHAPES[pick<ImageShape>(params.imageShape, IMAGE_SHAPE_NAMES, '16x9')] : PAINTINGS[name];
      const B = blockUnit(W, H, size);
      const w = (size[0] ?? 1) * B;
      const h = (size[1] ?? 1) * B;
      const T = PAINTING_DEPTH * B;
      const front = image !== '' ? await ctx.resources.texture(image) : await ctx.resources.texture(`minecraft:painting/${name}`, { optional: true });
      const frontMat = new THREE.MeshBasicMaterial({ map: front, color: front ? '#FFFFFF' : '#B89F6B', vertexColors: true, transparent: true, depthTest: false, depthWrite: false });
      const edgeMat = new THREE.MeshBasicMaterial({ map: backTex, color: backTex ? '#FFFFFF' : '#7A5A3A', vertexColors: true, transparent: true, depthTest: false, depthWrite: false });
      const geometry = boxGeometry(
        THREE,
        [w, h, T],
        {
          south: { material: 0, uv: [0, 0, 16, 16], shade: 1 },
          up: { material: 1, uv: [0, 0, 16, 1] },
          down: { material: 1, uv: [0, 15, 16, 16] },
          east: { material: 1, uv: [15, 0, 16, 16] },
          west: { material: 1, uv: [0, 0, 1, 16] },
        },
        { center: [0, 0, -T / 2] },
      );
      const backing = new THREE.PlaneGeometry(w * 0.999, h * 0.999);
      const backingMat = new THREE.MeshBasicMaterial({ color: '#2E2318', transparent: true, depthTest: false, depthWrite: false });
      geometries.push(geometry, backing);
      materials.push(frontMat, edgeMat, backingMat);
      const group = new THREE.Group();
      const back = new THREE.Mesh(backing, backingMat);
      back.position.z = -T / 2;
      back.renderOrder = 1;
      const mesh = new THREE.Mesh(geometry, [frontMat, edgeMat]);
      mesh.renderOrder = 2;
      group.add(back, mesh);
      group.visible = false;
      scene.add(group);
      const zoom = startZoom(W, H, size, start);
      return { group, back, mats: [frontMat, edgeMat], B, w, h, T, zoom };
    }

    const inPainting = await buildPainting(pick<Painting>(params.painting, PAINTING_NAMES, 'sunset'), str(params.image, ''));
    const outPainting = await buildPainting(pick<Painting>(params.paintingOut, PAINTING_NAMES, 'fighters'), '');

    // 墙：方块的正面（南面，面明暗 0.8），平铺；缺素材时是纯色
    const handle = await ctx.resources.block(str(params.wall, 'minecraft:oak_planks'), { optional: true });
    const wallTex = handle ? handle.faceTexture('south') : null;
    const frame = animatedFrame(ctx, wallTex);
    const shade = srgbToLinear(0.8);
    const wallColor = wallTex ? new THREE.Color(shade, shade, shade) : new THREE.Color('#5E5248');
    const wu = {
      uStage: { value: new THREE.Vector2(W, H) },
      uTex: { value: wallTex },
      uHasTex: { value: wallTex ? 1 : 0 },
      uOff: frame.off,
      uRep: frame.rep,
      uTile: { value: inPainting.B },
      uGrid: { value: new THREE.Vector2(inPainting.w / 2, inPainting.h / 2) },
      uColor: { value: wallColor },
      uHole: { value: new THREE.Vector4(-inPainting.w / 2, -inPainting.h / 2, inPainting.w / 2, inPainting.h / 2) },
      uHoleOn: { value: 0 },
      uOpacity: { value: 0 },
    };
    const span = Math.max(W, H) * Math.max(inPainting.zoom, outPainting.zoom) * 3;
    camera.far = farPlane(D0, Math.max(inPainting.zoom, outPainting.zoom), span);
    camera.updateProjectionMatrix();
    const wallGeometry = new THREE.PlaneGeometry(span, span);
    const wallMaterial = new THREE.ShaderMaterial({ uniforms: wu, vertexShader: WALL_VERTEX, fragmentShader: WALL_FRAGMENT, transparent: true, depthTest: false, depthWrite: false });
    geometries.push(wallGeometry);
    const wall = new THREE.Mesh(wallGeometry, wallMaterial);
    wall.renderOrder = 0;
    wall.frustumCulled = false;
    wall.visible = false;
    scene.add(wall);

    // 音效：画挂上的那一刻，声源在画的位置
    const inLen = win.in.end - win.in.start;
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start + PLACE_AT * inLen, { gain: volume, position: cuePosition(0, 0, W) });

    const smooth = (x: number) => x * x * (3 - 2 * x);

    return {
      duration: win.duration,
      cutTime: win.cutTime,
      update(t: number) {
        frame.update(t);
        const entering = t <= win.cutTime;
        const P = entering ? inPainting : outPainting;
        const other = entering ? outPainting : inPainting;
        let opacity: number;
        let placed: boolean;
        let pose: CameraPose;
        if (entering) {
          const p = progress(t, win.in);
          opacity = smooth(seg(p, WALL_IN));
          placed = p >= PLACE_AT;
          const s = seg(p, PUSH);
          pose = cameraPose(s <= 0 ? 0 : s >= 1 ? 1 : ease(s), D0, P.zoom, 1);
        } else {
          const q = progress(t, win.out);
          opacity = 1 - smooth(seg(q, WALL_OUT));
          placed = true;
          const s = seg(q, PULL);
          // 拉远是推进倒过来放（缓入变缓出）
          pose = cameraPose(s <= 0 ? 1 : s >= 1 ? 0 : ease(1 - s), D0, P.zoom, -1);
        }
        camera.position.set(pose.x, pose.y, pose.z);
        camera.lookAt(0, 0, 0);
        const on = opacity > 0;
        wall.visible = on;
        wall.position.z = -P.T;
        wu.uOpacity.value = opacity;
        wu.uTile.value = P.B;
        wu.uGrid.value.set(P.w / 2, P.h / 2);
        wu.uHole.value.set(-P.w / 2, -P.h / 2, P.w / 2, P.h / 2);
        wu.uHoleOn.value = placed ? 1 : 0;
        other.group.visible = false;
        P.group.visible = on && placed;
        // 垫底只在完全不透明时画（淡入淡出时不和正面叠两层）
        P.back.visible = opacity >= 1;
        for (const m of P.mats) m.opacity = opacity;
      },
      dispose() {
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
        wallMaterial.dispose();
      },
    };
  },
};

export default template;
