// C225 主线委任（docs/templates/keystone-commission.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock, recipePiece } from '../../_lib/src/recipe-grid';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { blurAlpha } from '../../_lib/src/soft-silhouette';
import { CUES, SEG, pose, swordPose, textPose } from './layout';
import { panel } from './panel';
import { materialCopies } from '../../_lib/src/material-copies';

const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const unit = Math.min(stage.width / 322, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    gui.root.scale.setScalar(unit);
    const slide = {
      frame: { value: 0 }, edge: { value: 0 }, open: { value: 0 }, opacity: { value: 0 },
      start: { value: 0 }, end: { value: 0 }, flash: { value: 0 }
    };
    const bg = shaderQuad(ctx, {
      fragment: panel,
      renderOrder: -30,
      uniforms: {
        ...slide, fit: { value: unit },
        accent: { value: new THREE.Color(str(params.accent, '#E20859')) },
        base: { value: new THREE.Color(str(params.base, '#210F19')) },
        rank: { value: num(params.rank, 5) }
      }
    });
    bg.mesh.position.z = -800;
    // 文字遮片只挡住字和它的柔光，底板和分隔线始终在遮片后面连续绘制。
    bg.material.depthTest = false;
    const plane = new THREE.PlaneGeometry(1, 1);
    const mask = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: true });
    const own: { dispose(): void }[] = [];
    own.push(bg, plane, mask);
    const icon = await recipePiece(ctx, gui, 'item', 46, 54, 79, 0, undefined, 'model');
    const standard = params.item === 'minecraft:iron_sword';
    icon.holder.rotation.set(.16, -.32, standard ? swordPose(0).rotation : 1.24, 'ZXY');
    const surfaces = new Set<InstanceType<typeof THREE.Material>>();
    const copies = materialCopies(THREE, icon.holder, material => {
      material.transparent = true;
      surfaces.add(material);
      if (!standard || !(material instanceof THREE.MeshBasicMaterial) || !material.map) return;
      const before = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      // 仅在原版铁剑的明亮金属上反射本卡光带，暗部和刃尖保留原材质的明暗关系。
      const glow = { value: new THREE.Color(str(params.accent, '#E20859')) };
      material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        shader.uniforms.bladeGlow = glow;
        shader.fragmentShader = 'uniform vec3 bladeGlow;\n' + shader.fragmentShader.replace('#include <colorspace_fragment>', `
          float metal = gl_FragColor.g;
          float shine = smoothstep(.27,.56,metal)*(1.-smoothstep(.8,.98,metal));
          gl_FragColor.rgb = mix(gl_FragColor.rgb,bladeGlow*(.6+metal),.91*shine);
          #include <colorspace_fragment>`);
      };
      material.customProgramCacheKey = () => key + '|commission-reflection';
    });
    own.push(copies);

    function label(i: 0 | 1 | 2, key: string, y: number, size: number, limit: number) {
      const text = str(params[key], '');
      const color = i === 0 ? str(params.ink, '#FD285D') : '#FFF7F8';
      const font = fontOf(params[i === 0 ? 'bold' : 'font']);
      const line = ctx.text.create({ text, font, size, color, align: 'left', shadow: i === 0 });
      const sx = Math.min(1.55, limit / Math.max(1, line.width));
      const width = line.width * sx;
      const x = 103.5;
      gui.put(line.object, x + (i === 0 ? 0 : .7), y, 130);
      const cover = new THREE.Mesh(plane, mask);
      gui.put(cover, x, y, 132);
      // 保留引擎的整行字距、样式和字体回退。仅用无阴影的字面计算标题外发光。
      const glow = (() => {
        if (i !== 0 || !text.trim()) return;
        const bmp = ctx.text.rasterize({ text, size, font, cells: 2, align: 'left' });
        const pad = 9;
        const w = bmp.width + 2 * pad, h = bmp.height + 2 * pad;
        const blurred = blurAlpha(Uint8Array.from(bmp.data, a => 255 * a), bmp.width, bmp.height, pad, 6);
        const rgba = new Uint8Array(w * h * 4).fill(255);
        for (let row = 0; row < h; row++) for (let col = 0; col < w; col++) {
          rgba[4 * ((h - 1 - row) * w + col) + 3] = Math.round(255 * blurred[row * w + col]!);
        }
        const map = new THREE.DataTexture(rgba, w, h, THREE.RGBAFormat);
        map.magFilter = map.minFilter = THREE.LinearFilter;
        map.needsUpdate = true;
        const mat = new THREE.MeshBasicMaterial({ map, color, transparent: true, depthWrite: false });
        const mesh = new THREE.Mesh(plane, mat);
        mesh.scale.set(w * size / 2, h * size / 2, 1);
        mesh.position.set(line.width / 2, 0, -1);
        line.object.add(mesh);
        own.push(map, mat);
        return mat;
      })();
      return (f: number, opacity: number) => {
        const q = textPose(f, i);
        const alpha = opacity * q.alpha;
        line.object.visible = width > 0 && alpha > 1e-6;
        line.object.scale.set(sx, q.scaleY, 1);
        line.object.position.y = -y - (i === 0 ? 0 : 4 * (1 - q.scaleY));
        line.setOpacity(alpha);
        if (glow) glow.opacity = .24 * alpha;
        cover.visible = line.object.visible && q.fraction < 1 - 1e-6;
        const left = x + width * q.fraction;
        cover.position.x = (left + 308) / 2;
        cover.scale.set(308 - left, i === 0 ? 41 : 11, 1);
      };
    }
    const lines = [label(0, 'title', 21.7, 2.17, 141), label(1, 'first', 52.25, 1.12, 187), label(2, 'second', 63.25, 1.12, 172)];
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        bg.mesh.visible = visible && (p.flash > 1e-6 || p.open * p.opacity > 1e-6);
        slide.frame.value = f;
        slide.edge.value = p.x;
        slide.open.value = p.open;
        slide.opacity.value = p.opacity;
        slide.start.value = p.start;
        slide.end.value = p.end;
        slide.flash.value = frame < 5.5 ? 0 : p.flash;
        gui.root.position.set(-stage.width / 2 + p.x * unit, stage.height / 2 - 12 * unit, 0);
        icon.holder.position.y = -swordPose(p.dy).y;
        icon.pose(p.reveal);
        for (const material of surfaces) material.opacity = p.open * p.opacity;
        for (const show of lines) show(f, p.opacity);
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
