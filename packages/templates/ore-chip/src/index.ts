// C279 凿块出物 allay.builtin.ore-chip（docs/templates/ore-chip.md）。
// 一件物品在正中弹出来，照挖方块的样子一级级裂开（原版的裂纹贴图乘上去）、越裂越胀，最后像方块被挖掉一样碎成原版的破坏粒子。
// 轨迹按参考片量（见 layout.ts）；粒子照原版 TerrainParticle 按 tick 算、帧间插值（_lib/vanilla-particles），随机数在 setup 里定好。
// 只用公开的模板接口：THREE 和所有辅助函数都从 ctx 拿，只从 template-sdk 做类型导入（04-templates.md 4.9）。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { crackStageAt, loadCrackStages } from '../../_lib/src/crack';
import { num, str } from '../../_lib/src/gui-kit';
import { refPoint } from '../../_lib/src/multi-item';
import { lerpKeys, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { destroyBlockSeeds } from '../../_lib/src/vanilla-particles';
import { chipAt, fracturePhase, CRACK_TIMES, ITEM, ITEM_S, ROLL_DEG, SEG, SHATTER } from './layout';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 10 / 60), num(params.hold, 1.6), num(params.outDuration, 40 / 60));
    const k = (stage.height / 1080) * num(params.scale, 1);
    const size = ITEM.size * k;
    const [cx, cy] = refPoint(ITEM.x, ITEM.y, stage.height);
    const handle = await ctx.resources.item(str(params.item, 'minecraft:diamond_chestplate'));
    const map = itemMap(ctx, handle);
    const cracks = params.cracks !== false ? await loadCrackStages(ctx) : [];

    // 整件：取到贴图时走裂纹着色器，取不到（方块这类）时照常画、不裂
    const holder = new THREE.Group();
    holder.position.set(cx, cy, 0);
    scene.add(holder);
    const sprite = map ? chipMesh(ctx, map, cracks) : null;
    holder.add(sprite ? sprite.mesh : handle.single({ view: 'gui' }));
    const shatterAt = timeAtRef(SHATTER.frame, win, SEG);

    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, win.in.start, { gain: volume });
    if (typeof params.crackSound === 'string') {
      for (const frame of CRACK_TIMES) ctx.audio.cue(params.crackSound, timeAtRef(frame, win, SEG), { gain: volume * 0.6 });
    }
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, shatterAt, { gain: volume });

    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        const broken = fracturePhase(f).broken;
        holder.visible = Math.min(t, win.duration - t) * stage.fps > .5 && (!broken || !!sprite);
        if (!holder.visible) return;
        holder.scale.setScalar(broken ? 3 * k : size * lerpKeys(ITEM_S, f));
        holder.rotation.z = broken ? 0 : -lerpKeys(ROLL_DEG, f) * Math.PI / 180;
        sprite?.sample(f);
      },
      dispose() {
        sprite?.dispose();
      },
    };
  },
};

type Texture = InstanceType<SetupContext['THREE']['Texture']>;

// 用同一材质画整件与分片，裂纹阶段切换不会丢失。片元仍从物品原始 UV 取色。
function chipMesh(ctx: SetupContext, map: Texture, stages: (Texture | null)[]) {
  const { THREE } = ctx;
  const rng = ctx.random('shatter');
  const seeds = destroyBlockSeeds(() => rng.next(), SHATTER.rules);
  const geometry = new THREE.BufferGeometry();
  const position = new THREE.BufferAttribute(new Float32Array(65 * 12), 3);
  const uv = new THREE.BufferAttribute(new Float32Array(65 * 8), 2);
  const index: number[] = [];
  for (let i = 0; i <= seeds.length; i++) {
    const j = 4 * i;
    index.push(j, j + 1, j + 2, j, j + 2, j + 3);
  }
  geometry.setIndex(index);
  geometry.setAttribute('position', position);
  geometry.setAttribute('uv', uv);
  const corners = [[-1, 1], [1, 1], [1, -1], [-1, -1]] as const;
  for (const [i, [x, y]] of corners.entries()) {
    position.setXYZ(i, x / 2, -y / 2, 0);
    uv.setXY(i, .5 + x / 2, .5 - y / 2);
  }
  const crack = { value: map }, ink = { value: 0 }, split = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, crack, ink, split },
    vertexShader: `varying vec2 st;
      varying float height;
      void main(){
        st=uv;
        height=position.y;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader: `uniform sampler2D map,crack;
      uniform float ink,split;
      varying vec2 st;
      varying float height;
      void main(){
        if(split>.5 && abs(height)>139.)discard;
        vec4 item=texture2D(map,st);
        if(item.a<.5)discard;
        vec4 k=texture2D(crack,st);
        vec3 factor=clamp(mix(vec3(1.),k.rgb*2.,k.a*ink),0.,1.);
        gl_FragColor=vec4(item.rgb*factor*factor*factor,1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  return {
    mesh,
    sample(f: number) {
      const phase = fracturePhase(f);
      const tex = stages[crackStageAt(f, CRACK_TIMES)];
      crack.value = tex ?? map;
      ink.value = tex ? phase.ink : 0;
      split.value = Number(phase.broken);
      geometry.setDrawRange(phase.broken ? 6 : 0, phase.broken ? 6 * seeds.length : 6);
      if (!phase.broken) return;
      for (const [i, seed] of seeds.entries()) {
        const p = chipAt(f, i, seed);
        const cs = Math.cos(p.turn), sn = Math.sin(p.turn);
        const cx = (i % 8 + .5) / 8, cy = (Math.floor(i / 8) + .5) / 8;
        for (const [j, [x, y]] of corners.entries()) {
          const v = (i + 1) * 4 + j;
          const dx = x * p.width / 2, dy = y * p.height / 2;
          if (p.visible) position.setXYZ(v, p.x + cs * dx - sn * dy, -p.y - cs * dy - sn * dx, seed.z);
          else position.setXYZ(v, 0, 0, 0);
          uv.setXY(v, cx + x * phase.crop / 16, 1 - cy - y * phase.crop / 16);
        }
      }
      position.needsUpdate = uv.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); },
  };
}

export default template;
