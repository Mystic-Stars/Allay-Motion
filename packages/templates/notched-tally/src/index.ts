import type { SetupContext, TemplateInstance, TemplateModule } from '@allay/template-sdk';
import { frameTime } from '../../_lib/src/digit-slots';
import { num, str } from '../../_lib/src/gui-kit';
import { refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { softSilhouette } from '../../_lib/src/soft-silhouette';
import { itemMap } from '../../_lib/src/split-item';
import { overlayWindows } from '../../_lib/src/timing';
import { cueFrames, poseAt, SEG, tallyAt } from './layout';
import { numberPanel } from './panel';

const template: TemplateModule = {
  async setup(ctx: SetupContext): Promise<TemplateInstance> {
    const { THREE, stage, params, scene } = ctx;
    const win = overlayWindows(stage.fps, num(params.inDuration, 0.6), num(params.hold, 1.45), num(params.outDuration, 1 / 6));
    const start = num(params.start, 18);
    const end = num(params.end, 18);
    const id = str(params.item, 'minecraft:feather');
    const feather = id === 'minecraft:feather';
    const handle = await ctx.resources.item(id);
    const map = handle.kind === 'item' ? itemMap(ctx, handle) : null;
    const silhouette = map ? softSilhouette(ctx, map, 4, 1.8) : null;
    const root = new THREE.Group();
    const icon = new THREE.Group();
    const panel = numberPanel(ctx);
    root.add(icon);
    root.add(panel.object);
    root.scale.setScalar(Math.min(1.5 * num(params.scale, 1), stage.width / 750, stage.height / 590));
    scene.add(root);
    const geo = new THREE.PlaneGeometry(1, 1);
    const halo = new THREE.MeshBasicMaterial({ color: feather ? 0x7a218c : 0x000000, map: silhouette?.texture ?? null, transparent: true, depthWrite: false });
    const fade = { value: 1 };
    // 使用资源栈的羽毛轮廓。轴和羽片分别着色，其它物品保留原色。
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tex: { value: map }, fade, tint: { value: Number(feather) } },
      vertexShader: `varying vec2 vUv;
        void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
      fragmentShader: `varying vec2 vUv;
        uniform sampler2D tex;
        uniform float fade, tint;
        void main(){
          vec4 c = texture2D(tex,vUv);
          if(c.a < 0.01) discard;
          if(tint > 0.5){
            vec2 cell = floor(vUv * 16.0);
            float h = (cell.y + cell.x) / 30.0;
            vec3 purple = mix(vec3(0.14,0.012,0.32),vec3(0.86,0.05,1.0),h);
            vec3 gold = mix(vec3(1.0,0.94,0.08),vec3(1.0,0.19,0.02),h);
            // 羽轴是贴图内的灰色暗纹，沿对角线两侧弯曲。
            c.rgb = c.g < 0.37 ? gold : purple * (0.5 + 0.76*c.g);
          }
          gl_FragColor=vec4(c.rgb,c.a*fade);
          #include <colorspace_fragment>
        }`,
    });
    if (map) {
      icon.add(new THREE.Mesh(geo, material));
      if (silhouette) {
        const glow = new THREE.Mesh(geo, halo);
        glow.scale.setScalar(silhouette.scale);
        glow.position.z = -0.1;
        icon.add(glow);
      }
    } else {
      icon.add(handle.single({ view: 'gui' }));
    }
    icon.rotation.z = feather ? Math.PI / 6 : 0;
    if (typeof params.sound === 'string') {
      for (const f of cueFrames(start, end)) {
        ctx.audio.cue(params.sound, timeAtRef(f, win, SEG), { gain: num(params.volume, 0.25) * (f === 7 ? 1 : 0.3), rate: f === 7 ? 1 : 1.25 });
      }
    }
    return {
      duration: win.duration,
      cutTime: null,
      update(t: number) {
        const f = refFrameAt(t, win, SEG);
        const pose = poseAt(f);
        // 原片首帧仍有羽毛尖，末帧前一帧仍有残影。保护导出首尾整个快门窗口。
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5 && pose.scale > 0;
        if (!root.visible) return;
        icon.position.set(pose.x - (feather ? 10 * pose.scale : 0), 4, 0);
        icon.scale.setScalar((feather ? 290 : 280) * pose.scale * (map ? 1 : pose.itemAlpha));
        fade.value = pose.itemAlpha;
        halo.opacity = 0.97 * pose.itemAlpha;
        panel.update(pose, tallyAt(refFrameAt(frameTime(t, stage.fps), win, SEG), start, end));
      },
      dispose() {
        panel.dispose();
        geo.dispose();
        halo.dispose();
        material.dispose();
        silhouette?.texture.dispose();
      },
    };
  },
};
export default template;
