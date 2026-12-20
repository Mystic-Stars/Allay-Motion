// C283 完成回执（docs/templates/completion-stamp.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, pose, titleScale, armorPose } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { loadImage, containSize } from '../../_lib/src/channel-image';
import { armorTextureId, buildArmor } from '../../_lib/src/controls/armor';
import { blockTitle, blockTag, category, positions } from './title';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { shaderQuad } from '../../_lib/src/shader-kit';
const fragment = `
varying vec2 vPos, vUv;
uniform float fit;
uniform vec2 uStage;
uniform vec3 fill,badge;
uniform float x,drop;
bool tick(vec2 q){
  return (q.y>=-40.45 && q.y< -34.24 && q.x>=7.56 && q.x<13.86)
    ||(q.y>=-34.24 && q.y< -27.94 && ((q.x>=-11.1 && q.x< -4.8)||(q.x>=1.44 && q.x<7.56)))
    ||(q.y>=-27.94 && q.y< -21.77 && q.x>=-4.8 && q.x<1.44);
}
void main(){
 vec2 p=vec2(vUv.x,1.-vUv.y)*uStage/fit-vec2(x,14.);
 vec2 d=vec2(120.,46.5)-abs(p-vec2(120.,46.5));
 float e=min(min(d.x,d.y),max(d.x-7.1,d.y-6.5));
 // 底纹固定在舞台上，移动的只有裁切框。每三个棋格刚好宽 40 像素。
 float c=mod(floor((p.x+x)*.075)+floor((p.y-6.)*.075),2.);
 vec2 inner=d-vec2(p.x<120.?5.25:6.8,p.y<46.5?4.7:3.42);
 float keyline=min(min(inner.x,inner.y),max(inner.x-6.45,inner.y-4.16));
 float light=1.-smoothstep(.16,1.25,abs(keyline));
 vec3 col=fill*(1.07-.342*c)+vec3(.021)*light;
 float alpha=1.;
 if(e<0.){col=vec3(0.);alpha=.29*exp(-e*e/231.);}
 vec2 q=p-vec2(203.,52.*drop);
 float width=23.-6.5*floor(max(0.,q.y+26.25)/6.56);
 if(p.y>=0.&&q.y<0.&&abs(q.x)<width){
   col=badge;
   if(tick(q-vec2(0.,6.19)))col*=.85;
   if(tick(q))col=vec3(1.);
 }
 gl_FragColor=vec4(col,alpha);

  #include <colorspace_fragment>
}`;
const template: TemplateModule = {
  async setup(ctx) {
    const {
      stage,
      params,
      THREE
    } = ctx;
    const clock = recipeClock(ctx, SEG);
    CUES.forEach((at, i) => clock.cue(at, i === 0 ? 'sound' : `sound${i + 1}`));
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    const tint = (k: string) => ({
      value: new THREE.Color(str(params[k], '#FFFFFF'))
    });
    const unit = Math.min(stage.width / 279, stage.height / 140, stage.height / 360 * num(params.scale, 1));
    const x = {
        value: 0
      },
      drop = {
        value: 0
      };
    const bg = shaderQuad(ctx, {
      fragment,
      uniforms: {
        fit: {
          value: unit
        },
        x,
        drop,
        fill: tint('fill'),
        badge: tint('badge')
      },
      renderOrder: -10
    });
    bg.mesh.position.z = -800;
    bg.material.depthTest = true;
    own.push(bg);
    const image = await loadImage(ctx, params.portrait);
    const portrait = image ? ctx.sprite.create(image.texture) : null;
    if (portrait && image) {
      const { width, height } = containSize(image.aspect, 50, 75);
      portrait.setSize(width, height);
    }
    const emblem = portrait?.object ?? new THREE.Group();
    gui.put(emblem, 36, 47, 3);
    if (!portrait) {
      const texture = await ctx.resources.texture(armorTextureId('chest', 'leather'), { optional: true });
      if (texture) {
        const display = new THREE.Group();
        display.rotation.set(.13, -.39, -.035, 'XYZ');
        const dye = str(params.dye, '#2BD572');
        for (const slot of ['head', 'chest'] as const) {
          const part = buildArmor(ctx, slot, texture, dye, own);
          part.position.y = slot === 'head' ? 18 : -13;
          part.scale.set(2.48, 2.34, 2.42);
          display.add(part);
        }
        emblem.add(display);
        const light = new THREE.PointLight(0xfff5be, 6.2, 0, 0);
        light.position.set(-95, 130, 145);
        emblem.add(light, new THREE.AmbientLight(0xadc3ff, 1.42));
      }
    }
    const font = fontOf(params.bold);
    const plain = font.family === 'embedded:default' && font.bold &&
      !font.italic && !font.underline && !font.strikethrough && !font.shadow && !font.outline;
    const custom = params.title === 'COMPLETE' && plain;
    const customTag = params.tag === 'OBJECTIVE' && plain;
    const tag = [...str(params.tag, '')].map((text, i) => {
      if (customTag) {
        const layer = blockTag(gui, text, i);
        own.push(layer);
        return { object: layer.object, width: category[i]![1], setOpacity: layer.setOpacity };
      }
      return ctx.text.create({ text, font, size: .68, align: 'center', color: '#FFCB40' });
    });
    const stretch = customTag ? 1 : Math.min(1.66, 60 / Math.max(1, tag.reduce((sum, t) => sum + t.width + .8, 0)));
    let tx = 75;
    for (const [i, t] of tag.entries()) {
      gui.put(t.object, (customTag ? category[i]![0] : tx) + t.width * stretch / 2, 24.42, 130);
      tx += (t.width + .8) * stretch;
    }
    const title = Array.from(str(params.title, '')).map(text => {
      const glyph = custom ? blockTitle(gui, text, str(params.ink, '#EE52ED')) : clipGlyph(ctx, {
        text, size: 2.25, font: fontOf(params.bold), top: str(params.ink, ''), bottom: str(params.ink, ''),
        cells: 2, thicken: 2, thickenY: 0, shadow: null
      });
      own.push(glyph);
      return glyph;
    });
    const sx = custom ? 1 : Math.min(1.4, 106 / Math.max(1, title.reduce((sum, t) => sum + t.width + 1.4, 0) - 1.4));
    let left = 75;
    for (const [i, t] of title.entries()) {
      gui.put(t.object, (custom ? positions[i]! : left) + t.width * sx / 2, 39.5, 130);
      left += (t.width + 1.4) * sx;
    }
    const detail = clipGlyph(ctx, {
      text: str(params.detail, ''), size: 1.28, font: fontOf(params.font),
      top: '#FFFFFF', bottom: '#F0F0F0', cells: 2, shadow: null
    });
    own.push(detail);
    detail.object.scale.x = Math.min(1.55, 74 / Math.max(1, detail.width));
    gui.put(detail.object, 75.63 + detail.width * detail.object.scale.x / 2, 59, 130);
    detail.setClipY(stage.height / 2 - 101 * unit);
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f,
          visible
        } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        bg.mesh.visible = visible;
        x.value = p.x;
        drop.value = p.check;
        gui.root.position.set(-stage.width / 2 + p.x * unit, stage.height / 2 - 14 * unit, 0);
        gui.root.scale.setScalar(unit);
        const entry = portrait ? {
          x: 36 - 32 * (1 - p.icon), y: 47 + 44 * (1 - p.icon), turn: (1 - p.icon) * 1.1, scale: p.icon,
        } : armorPose(f);
        emblem.visible = entry.scale > 0;
        emblem.position.set(entry.x, -entry.y, 3);
        emblem.rotation.z = entry.turn;
        emblem.scale.setScalar(entry.scale);
        tag.forEach((t, i) => {
          const k = Math.max(0, Math.min(1, (p.text * (tag.length + 2) - i) / 2));
          t.object.visible = k > 0;
          t.object.scale.set(stretch * k, k, 1);
          t.setOpacity(k);
        });
        title.forEach((t, i) => {
          const k = custom ? titleScale(p.titleEdge, i) : Math.max(0, Math.min(1, (p.text * (title.length + 3) - i) / 3));
          t.object.visible = k > 0;
          t.object.scale.set(sx * k, k, 1);
          t.object.position.y = custom ? -47.72 + 8.1 * k : -40 - (1 - k) * 8;
        });
        detail.object.position.y = 14.1 - p.baseline;
        detail.setOpacity(p.detail);
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
