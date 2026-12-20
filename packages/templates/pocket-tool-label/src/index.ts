// C273 装备口袋签（docs/templates/pocket-tool-label.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, curtainVisible, focus, forestZoom, letterPose, notesLayout, pose, toolPose } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { shaderQuad } from '../../_lib/src/shader-kit';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { curtain, forest } from './forest';
import { blockLetter } from './letters';
import { rank } from './rank';
import { materialCopies } from '../../_lib/src/material-copies';
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
    const zoom = { value: new THREE.Vector2(1, 1) };
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    function label(key: string, x: number, y: number, size: number, width: number, color: string, align: 'left' | 'center' | 'right' = 'left', face = 'font', shadow = false) {
      const t = ctx.text.create({
        text: str(params[key], ''),
        font: fontOf(params[face]),
        size,
        color,
        align: align === 'left' || align === 'right' ? align : 'center',
        shadow
      });
      t.object.scale.x = Math.min(1.55, width / Math.max(1, t.width));
      gui.put(t.object, x - 320, y - 180, 130);
      return t;
    }
    const maskGeo = new THREE.PlaneGeometry(stage.width, stage.height);
    const boundary = { top: { value: 0 }, hole: { value: 0 }, arc: { value: 0 } };
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: boundary,
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      ${curtain}
      void main(){vec2 edge=distances(st);if(edge.x>-3.&&edge.y>=-8.)discard;gl_FragColor=vec4(0.);}`
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const gold = { value: 0 }, tagY = { value: 0 };
    const bg = shaderQuad(ctx, {
      fragment: forest,
      renderOrder: -100,
      uniforms: {
        zoom, focus: { value: new THREE.Vector2(focus.x, focus.y) },
        fit: {
          value: fit
        },
        ...boundary, sky: tint('sky'), gold, tagY, tagColor: tint('gold')
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    bg.material.depthTest = true;
    const item = await recipePiece(ctx, gui, 'item', 6, 25, 258, 0, undefined, 'model');
    const spyglass = params.item === 'minecraft:spyglass';
    if (spyglass) {
      // 透镜偏青，柄身暗棕。按材质明暗向紫色透镜、暖金柄过渡，保留纹理与明暗分区。
      own.push(materialCopies(THREE, item.holder, material => {
        const key = material.customProgramCacheKey();
        const compile = material.onBeforeCompile.bind(material);
        material.onBeforeCompile = (shader, renderer) => {
          compile(shader, renderer);
          shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `
            vec3 cTool = sRGBTransferOETF(vec4(outgoingLight,1.)).rgb;
            float lens = smoothstep(.04,.23,cTool.b-cTool.r);
            float bronze = smoothstep(.05,.29,cTool.r-cTool.b);
            vec3 violet = vec3(.97,.39,1.04)*(.08+.74*cTool.b);
            vec3 brass = vec3(1.1,1.23,.91)*cTool+vec3(.056,.058,.032);
            cTool=mix(mix(cTool,brass,bronze),violet,lens);
            outgoingLight=sRGBTransferEOTF(vec4(clamp(cTool,0.,1.),1.)).rgb;
            #include <opaque_fragment>`);
        };
        material.customProgramCacheKey = () => key + '|tool-lens';
      }));
    }
    const face = fontOf(params.font);
    const value = str(params.title, '');
    const plain = face.family === 'embedded:default' && face.bold && !face.italic && !face.underline && !face.strikethrough && !face.outline && !face.shadow;
    const display = plain && /^[ITEMNA ]+$/.test(value);
    const title = [...value].map((text, i, chars) => {
      const letter = display ? blockLetter(ctx, text, str(params.ink, ''), i / Math.max(1, chars.length - 1)) : null;
      const t = letter ?? clipGlyph(ctx, {
        text, size: 4.05, font: fontOf(params.font), top: str(params.ink, ''),
        bottom: '#' + tint('ink').value.clone().lerp(new THREE.Color('#FFE4FF'), .37).getHexString(),
        cells: 2, thicken: 1, thickenY: 0, bevel: true, edgeLight: .48,
        shadow: { color: '#29072B', offset: 1.2 }
      });
      own.push(t);
      gui.put(t.object, 0, -131, 130);
      return { t, w: text.trim() ? t.width + (display ? 4.2 : 2.8) : display ? 8.4 : 11 };
    });
    const width = title.reduce((sum, g) => sum + g.w, 0);
    const sx = Math.min(1.4, 207.2 / Math.max(1, width));
    const tag = gui.quads(6, null, 20);
    own.push(tag);
    const base = tint('gold').value;
    for (const [i, factor] of [1.12, .82].entries()) {
      tag.rect(i, -41, -170.7 + 8.55 * i, 81, 8.55);
      tag.color(i, '#' + base.clone().multiplyScalar(factor).getHexString());
    }
    for (let i = 2; i < 6; i++) {
      const vertical = i >= 4;
      tag.rect(i, i === 5 ? 38.59 : -41, i === 3 ? -154.7 : -170.7, vertical ? 1.41 : 81, vertical ? 17.25 : 1.25);
      tag.color(i, i === 2 ? '#FFFF96' : '#FFF39F', i === 2 ? .94 : .69);
    }
    tag.commit();
    const stamp = plain && params.rarity === 'RARITY' ? rank(gui) : null;
    if (stamp) own.push(stamp);
    const rarity = stamp ?? label('rarity', 320, 18, 1.5, 77, '#412300', 'center');
    const notes = notesLayout.map(({ x, y, textX, textY, badgeY, stripY, width }, i) => {
      const sign = i % 2 ? -1 : 1;
      const layer = gui.quads(10, null, 10);
      own.push(layer);
      const left = x - 320 + (sign > 0 ? 18 : -18 - width);
      const badge = x - 320 + sign * 11.5;
      layer.rect(0, x - 320 - (sign > 0 ? 0 : 20), y - 180 + (i < 2 ? -10.15 : 6.5), 20, 3.25);
      layer.rect(1, x - 320 - (sign > 0 ? 0 : 3.15), y - 190, 3.15, 19.5);
      layer.rect(2, badge - 6.6, badgeY - 187.45, 13.2, 14.9);
      layer.color(2, '#181517');
      layer.rect(3, left, stripY - 180, width, 16);
      layer.rect(4, badge - 5.45, badgeY - 186.2, 10.9, 12.4);
      layer.color(4, '#4B4947');
      // 两排各有一个独立的点和竖笔，下排感叹号上下颠倒。
      layer.rect(5, badge - 1.37, badgeY - 180 + (i < 2 ? -3.65 : 1.66), 2.74, 2.1);
      layer.rect(6, badge - 1.37, badgeY - 180 + (i < 2 ? -.55 : -3.77), 2.74, 4.29);
      layer.rect(7, left, stripY - 180, width, .91);
      layer.rect(8, left, stripY - 164.95, width, .95);
      layer.rect(9, left + (sign > 0 ? width - 1.35 : 0), stripY - 180, 1.35, 16);
      const span = i === 0 ? 95.1 : 96.8;
      const shade = label(`info${i + 1}`, textX + 1.45, textY + 1.4, 1.49, span, '#150C17', 'center');
      shade.object.position.z = 129;
      const t = label(`info${i + 1}`, textX, textY, 1.49, span, '#FFFFFF', 'center');
      return { layer, shade, t, i };
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const sample = clock.sample(t);
        const { f } = sample;
        const visible = sample.visible && curtainVisible(sample.frame);
        const p = pose(f);
        gui.root.visible = visible;
        const lens = forestZoom(f);
        zoom.value.set(lens.x, lens.y);
        bg.mesh.visible = visible;
        boundary.top.value = p.top;
        boundary.hole.value = p.hole;
        boundary.arc.value = p.arc;
        const tool = toolPose(f, spyglass);
        item.holder.position.set(tool.x - 320, 180 - tool.y, 0);
        item.holder.rotation.set(.11, -.29, tool.roll, 'ZXY');
        item.holder.scale.set(tool.sx, tool.sy, 1);
        let left = -width / 2;
        for (const [i, { t, w }] of title.entries()) {
          const q = letterPose(f, i, title.length);
          t.object.scale.set(sx * q.scale, q.scale, 1);
          t.object.position.set(6.25 + q.x + (left + w / 2) * sx, 180 - q.y, 130);
          t.object.visible = q.scale > 0;
          left += w;
        }
        gold.value = p.gold;
        tagY.value = p.tagY;
        tag.object.position.y = 9 - p.tagY;
        rarity.object.position.y = 171 - p.tagY;
        tag.setOpacity(p.gold);
        rarity.setOpacity(Math.min(1, p.gold * 19));
        for (const { layer, shade, t, i } of notes) {
          const q = pose(f, i);
          shade.setOpacity(Math.sqrt(q.reveal));
          layer.color(3, '#E8D0E2', q.strip);
          for (let j = 7; j < 10; j++) layer.color(j, '#F5E9F2', q.strip * .68);
          layer.commit();
          t.setOpacity(q.reveal);
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
