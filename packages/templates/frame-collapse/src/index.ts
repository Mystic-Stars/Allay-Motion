// C147 格框崩落。盖板、内格、实物图标、扫光与碎片的时钟都取自同一个参考帧号。
import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { loadCrackStages } from '../../_lib/src/crack';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { softRectTexture } from '../../_lib/src/soft-texture';
import { overlayWindows } from '../../_lib/src/timing';
import { CRACK_FRAMES, SEG, SHATTER_FRAME, SLOT, crackStage, panelAt, sweepAt } from './layout';
import { frameTexture, PANEL_FRAGMENT, SHINE_FRAGMENT, VERTEX } from './panel';
import { makeShards } from './shards';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, scene, stage, params } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 2), num(params.hold, 0.8), num(params.outDuration, 17 / 60));
    const scale = Math.min(stage.width, stage.height) / 360 * num(params.scale, 1);
    const id = str(params.item, 'minecraft:diamond_chestplate');
    const handle = await ctx.resources.item(id);
    const cracks = params.cracks === false ? [] : await loadCrackStages(ctx);
    const coverMap = frameTexture(ctx, true);
    const slotMap = frameTexture(ctx, false);
    const shadowMap = softRectTexture(ctx, 0.78);
    const quad = new THREE.PlaneGeometry(1, 1);
    const own: { dispose(): void }[] = [quad, coverMap, slotMap, shadowMap];
    const panel = new THREE.Group();
    scene.add(panel);

    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowMap, color: 0, transparent: true, opacity: 0.24, depthWrite: false,
    });
    own.push(shadowMat);
    const shadow = new THREE.Mesh(quad, shadowMat);
    shadow.renderOrder = -3;
    shadow.position.z = -1;
    shadow.scale.set(1.26, 1.26, 1);
    panel.add(shadow);

    const surface = (map: InstanceType<typeof THREE.Texture>, order: number) => {
      const uniforms = {
        map: { value: map }, crack: { value: map }, showCrack: { value: 0 },
        smear: { value: 0 }, fragmentAge: { value: -1 },
      };
      const material = new THREE.ShaderMaterial({
        vertexShader: VERTEX, fragmentShader: PANEL_FRAGMENT, uniforms, transparent: true, depthWrite: false,
      });
      own.push(material);
      const mesh = new THREE.Mesh(quad, material);
      mesh.renderOrder = order;
      mesh.scale.set(1.6, 1.6, 1);
      mesh.position.z = order;
      panel.add(mesh);
      return { mesh, uniforms };
    };
    const cover = surface(coverMap, 5);
    const slot = surface(slotMap, -2);

    // 图标的暗影同样取完整的 GUI 模型，保留镂空和方块的显示变换。
    const content = new THREE.Group();
    panel.add(content);
    const item = handle.single({ view: 'gui' });
    const shade = handle.single({ view: 'gui', glint: false });
    for (const object of [shade, item]) {
      const dark = object === shade;
      const offset = dark ? SLOT.shadow : 0;
      object.position.set((SLOT.itemX + offset) / SLOT.width, -offset / SLOT.height, dark ? 0 : 1);
      object.scale.set(SLOT.item / SLOT.width, SLOT.item / SLOT.height, 0.5);
      object.traverse((mesh) => {
        if (!(mesh instanceof THREE.Mesh)) return;
        mesh.renderOrder = dark ? 0 : 1;
        const source = mesh.material;
        if (!(source instanceof THREE.MeshBasicMaterial)) {
          if (dark) mesh.visible = false;
          return;
        }
        const mat = source.clone();
        if (dark) {
          mat.color.set(0);
          mat.opacity = 0.77;
          mat.transparent = true;
          mat.depthWrite = false;
        } else if (id === 'minecraft:diamond_chestplate') {
          // 第 160 帧青色主面的中位色约 (87,255,216)，保留原贴图的层次。
          mat.color.r *= 1.39;
          mat.color.g *= 1.19;
          mat.color.b *= 0.99;
        }
        mesh.material = mat;
        own.push(mat);
      });
      content.add(object);
    }

    const center = { value: -1 };
    const shineMat = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: SHINE_FRAGMENT,
      uniforms: { map: { value: slotMap }, center }, transparent: true, depthWrite: false,
    });
    own.push(shineMat);
    const shine = new THREE.Mesh(quad, shineMat);
    shine.position.z = 2;
    shine.renderOrder = 3;
    content.add(shine);

    const debris = makeShards(ctx, scale, cracks.some(Boolean));
    const volume = num(params.volume, 0.5);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(2, win, SEG), { gain: volume });
    if (typeof params.crackSound === 'string' && cracks.length > 0) {
      for (const at of CRACK_FRAMES) ctx.audio.cue(params.crackSound, timeAtRef(at, win, SEG), { gain: volume * 0.6 });
    }
    if (typeof params.breakSound === 'string') ctx.audio.cue(params.breakSound, timeAtRef(SHATTER_FRAME, win, SEG), { gain: volume });

    return {
      duration: win.duration,
      cutTime: null,
      update(t) {
        // 消除整帧时刻经三段映射产生的浮点尾差，保留子帧的连续运动。
        const frame = Math.round(refFrameAt(t, win, SEG) * 1e7) / 1e7;
        const pose = panelAt(frame);
        const on = t > win.in.start / 2 && t < win.out.end && pose.width > 0;
        panel.visible = on;
        debris.update(on ? frame : -1);
        if (!on) return;
        panel.scale.set(pose.width * scale, pose.height * scale, 1);
        panel.rotation.z = pose.angle;
        shadowMat.opacity = pose.cover ? 0.21 : 0.22;
        const smear = Math.min(1.12, pose.smear / pose.width);
        slot.mesh.visible = content.visible = !pose.cover;
        slot.uniforms.smear.value = smear;
        cover.mesh.visible = frame < SHATTER_FRAME + 8;
        // 破裂时内格另起缩放，残留盖板延续原来的宽度。
        const span = pose.cover ? 1.6 : 1.6 * panelAt(SHATTER_FRAME - 1).width / pose.width;
        cover.mesh.scale.set(span, pose.cover ? span : span / 1.018, 1);
        cover.uniforms.smear.value = pose.cover ? smear : 0;
        cover.uniforms.fragmentAge.value = frame - SHATTER_FRAME;
        const stageMap = cracks[crackStage(frame)];
        cover.uniforms.showCrack.value = stageMap ? 1 : 0;
        cover.uniforms.crack.value = stageMap ?? coverMap;
        center.value = sweepAt(frame);
        shine.visible = frame > 121 && frame < 155;
      },
      dispose() {
        debris.dispose();
        for (const resource of own) resource.dispose();
      },
    };
  },
};

export default template;
