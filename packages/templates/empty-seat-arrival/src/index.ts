import type { TemplateModule } from '@allay/template-sdk';
import { bool, num, rgbOf, skinOf, str } from '../../_lib/src/gui-kit';
import { showcase } from '../../_lib/src/showcase';
import {
  board, COLORS, CUES, FACE_Y, faceSize, holesAt, joining, LABEL_Y, MAX_ZOOM, occupiedFraction,
  rowOffset, ROW_PITCH, SEG, slotPitch, slotX, WINDOW,
} from './layout';
import { aperture, bar, bg, dissolve, fallbackFace, frame, grip, pointer, shadow, ticks, track, vacant } from './stage';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE } = ctx;
    const s = showcase(ctx, SEG);
    const { root, group, plane, fit } = s;
    CUES.forEach((at, i) => s.cue(at, i ? `sound${i + 1}` : 'sound'));
    const seats = Math.max(2, Math.min(7, Math.round(num(params.seats, 5))));
    const side = faceSize(seats);
    const marker = bool(params.marker, true);
    const f = { value: 0 }, open = { value: 0 };
    const size = { value: new THREE.Vector2(stage.width / fit, stage.height / fit) };
    const green = { value: new THREE.Color(rgbOf(params.green, '#23EB16')) };
    s.backdrop(bg, { size, f, green }).renderOrder = -100;
    const holes = { value: new THREE.Vector4() }, originX = { value: 40 };
    const wipe = s.backdrop(dissolve, { size, holes, originX }, true);

    const boardHolder = group(0, 0);
    const { width, height } = WINDOW;
    const rim = plane(boardHolder, width + 92, height + 92, -2, frame, {
      size: { value: new THREE.Vector2(width + 92, height + 92) },
      bounds: { value: new THREE.Vector2(width / 2, height / 2) }, open,
    });
    rim.renderOrder = -20;

    // 玩家头使用实体着色器，不能用只支持 MeshBasicMaterial 的 clip。
    // 按推到最近时的分辨率建一张裁窗，模型保留自己的深度和帽层，背景与边框留在主场景。
    const unit = fit * MAX_ZOOM;
    const viewport = s.keep(ctx.compositions.create({ width: width * unit, height: height * unit }));
    viewport.object.scale.setScalar(1 / unit);
    boardHolder.add(viewport.object);
    const page = group(0, 0, 0, viewport.scene);
    page.scale.setScalar(unit);
    const curtain = plane(page, width, height, 260, aperture, { open }, true);
    const scroll = { value: 0 };
    plane(page, 446, 146, -72, ticks, { scroll, tint: green }).renderOrder = -10;

    const rows = COLORS.map((fallback, r) => {
      const holder = group(0, 0, 0, page);
      const color = rgbOf(params[r === 5 ? 'mainColor' : `color${r + 1}`], fallback);
      const tint = { value: new THREE.Color(color) };
      const fill = { value: 1 };
      // 最终队的色条比滚动中的行低约 6 个单位，给新人放大留出空间。
      const labelY = r === 5 ? LABEL_Y + 6 : LABEL_Y;
      const strip = plane(holder, 402, 24, -60, bar, { tint, fill, cells: { value: 2 * seats } });
      strip.position.y = -labelY - 2;
      strip.renderOrder = 1;
      const key = r === 5 ? 'team' : `team${r + 1}`;
      // 按合成里的实际字号栅格化，再缩回行坐标，保留原本的宽高限制。
      const label = s.label(holder, key, 0, labelY, 3.2 * unit, 346 * unit, color, 'center', undefined, 'titleFont');
      label.line.object.scale.multiplyScalar(1 / unit);
      // 系统回退字体的行框较高。只收紧纵向尺度，保留队名在色带上的横向宽度。
      label.line.object.scale.y = Math.min(label.line.object.scale.y, 25.6 / Math.max(1, label.line.height));
      label.holder.position.z = 200;
      label.line.object.traverse(node => { node.renderOrder = 8; });
      return { holder, label, labelY, strip, tint, fill };
    });

    async function addSeat(row: number, i: number, key: string) {
      // s.group 接收向下为正的版面坐标，只在直接设置 position.y 时取负。
      const slot = group(slotX(i, seats), FACE_Y, 0, rows[row]!.holder);
      const portrait = group(0, 0, key === 'newSkin' ? 110 : 0, slot);
      portrait.scale.setScalar(side);
      portrait.rotation.set(-.052, (i - (seats - 1) / 2) * .009, 0);
      const shade = plane(portrait, 1.15, 1.17, -.6, shadow, {});
      shade.position.y = -.065;
      const skin = skinOf(params[key]);
      const head = await ctx.resources.entity('minecraft:player_head', { skin, optional: true })
        ?? (skin === null ? null : await ctx.resources.entity('minecraft:player_head', { skin: null, optional: true }));
      if (head) {
        // 半格头模的原点在底面。先归一到一格并移到中心，外层再按设计像素放大。
        head.object.scale.setScalar(2);
        // 只给没有用户皮肤的默认头像补正面柔光。用户皮肤的材质和光照保持原样。
        if (skin === null) head.object.traverse(part => {
          if (!(part instanceof THREE.Mesh)) return;
          for (const mat of Array.isArray(part.material) ? part.material : [part.material]) {
            if (!(mat instanceof THREE.ShaderMaterial)) continue;
            const keyLight = mat.uniforms.light0?.value;
            if (keyLight instanceof THREE.Vector3) keyLight.set(.30, .78, .86);
          }
        });
        head.object.position.y = -.5;
        portrait.add(head.object);
      } else {
        plane(portrait, 1, 1, .5, fallbackFace, { tint: rows[row]!.tint, variant: { value: row * 7 + i } });
      }
      return { slot, portrait };
    }
    for (let r = 0; r < rows.length; r++) {
      const count = r === 5 ? seats - 1 : seats;
      for (let i = 0; i < count; i++) {
        await addSeat(r, i, r === 5 ? `skin${i + 1}` : `row${r + 1}skin${i + 1}`);
      }
    }
    const { slot, portrait: newcomer } = await addSeat(5, seats - 1, 'newSkin');
    const icon = group(0, 0, 0, slot);
    if (marker) {
      const item = await ctx.resources.item(str(params.vacancy, 'minecraft:barrier'), { optional: true });
      if (item) {
        const model = item.single({ view: 'gui' });
        // 参考空席是暗银色反斜杠，换选其他物品时保留其原色与朝向。
        if (params.vacancy === 'minecraft:barrier') {
          model.rotation.y = Math.PI;
          model.traverse(node => {
            if (!(node instanceof THREE.Mesh)) return;
            for (const mat of Array.isArray(node.material) ? node.material : [node.material]) {
              if (!(mat instanceof THREE.MeshBasicMaterial)) continue;
              const before = mat.onBeforeCompile.bind(mat);
              const key = mat.customProgramCacheKey();
              mat.customProgramCacheKey = () => key + '|arrival-vacancy';
              mat.onBeforeCompile = (shader, renderer) => {
                before(shader, renderer);
                shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
                  #include <opaque_fragment>
                  float value = max(gl_FragColor.r, max(gl_FragColor.g,gl_FragColor.b));
                  gl_FragColor.rgb = vec3(.25,.26,.29) * value + vec3(.009);
                `);
              };
            }
          });
        }
        icon.add(model);
      }
      else plane(icon, 1, 1, 0, vacant, {});
    }
    const name = str(params.newName, '').trim();
    const nameLabel = name
      ? s.label(slot, 'newName', 0, -65, 1.65 * unit, (slotPitch(seats) - 5) * unit, '#FFFFFF', 'center', name, 'font')
      : null;
    if (nameLabel) {
      const line = nameLabel.line;
      line.object.scale.multiplyScalar(1 / unit);
      line.object.scale.setScalar(Math.min(line.object.scale.x, 13.2 / Math.max(1, line.height)));
      nameLabel.holder.position.z = 205;
    }

    const rail = group(0, 0, 5);
    plane(rail, 464, 24, 0, track, {}).renderOrder = 10;
    const knob = plane(rail, 78, 10, 1, grip, {});
    knob.renderOrder = 11;
    const cursor = group(0, 0, 10);
    const arrow = plane(cursor, 30, 38, 0, pointer, {});
    arrow.position.y = -16;
    arrow.renderOrder = 20;

    return {
      duration: s.duration, cutTime: null,
      update(t) {
        const sample = s.sample(t);
        const p = board(sample.f);
        f.value = sample.f;
        root.visible = sample.visible && p.visible;
        const wipeFrame = sample.frame;
        const mask = holesAt(wipeFrame);
        holes.value.set(mask.radius, mask.spread, mask.front, mask.slope);
        originX.value = mask.originX;
        wipe.visible = wipeFrame < 42 || wipeFrame > 365;
        rim.scale.y = sample.f < 60 ? p.rimHeight / (height * p.zoom) : 1;
        open.value = p.open;
        boardHolder.visible = p.open > 0;
        boardHolder.position.set(p.x - 320, 180 - p.y, 0);
        boardHolder.scale.setScalar(p.zoom);
        curtain.visible = p.open < 1;
        scroll.value = -rowOffset(sample.f, 0);
        for (const [r, row] of rows.entries()) {
          const offset = r * ROW_PITCH - scroll.value;
          row.holder.position.y = -offset;
          row.holder.visible = offset + row.labelY + 22 > -height / 2 && offset + FACE_Y - side * .6 < height / 2;
          row.label.holder.visible = row.strip.visible = Math.abs(offset + row.labelY) < height / 2 + 22;
        }
        const k = joining(sample.f);
        rows[5]!.fill.value = occupiedFraction(sample.f, seats);
        icon.visible = marker && sample.f < 315;
        icon.scale.setScalar(side * .86);
        newcomer.visible = k > 0;
        newcomer.scale.setScalar(side * k);
        if (nameLabel) {
          nameLabel.holder.visible = k > 0;
          nameLabel.line.setOpacity(Math.min(1, k));
        }
        rail.position.set(-2, 180 - p.railY, 5);
        rail.scale.setScalar(p.zoom);
        knob.position.x = (p.gripX - 318) / p.zoom;
        cursor.visible = marker && sample.f >= 73 && sample.f < 314;
        cursor.position.set(p.pointerX - 320, 180 - p.pointerY, 10);
        cursor.rotation.z = p.angle;
        cursor.scale.setScalar(p.zoom);
      },
      dispose: s.dispose,
    };
  },
};
export default template;
