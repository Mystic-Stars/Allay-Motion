// C287 点阵属性带（docs/templates/dotmatrix-stats.md）
import type { TemplateModule } from '@allay/template-sdk';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { CUES, SEG, exposureRadius, staffPosition, heading, letterScale, noteDrift, noteOffset, pose, rankStrokes, stripeEdges } from './layout';
import { createGui, num, str, fontOf } from '../../_lib/src/gui-kit';
import { recipePiece } from '../../_lib/src/recipe-grid';
import { clipGlyph } from '../../_lib/src/clip-glyph';
import { shaderQuad } from '../../_lib/src/shader-kit';
const fragment = `
varying vec2 vUv;
uniform vec3 dark;
uniform vec4 bands[75];
void main(){
  vec2 cell=clamp(floor(vec2(vUv.x,1.-vUv.y)*75.),0.,74.);
  vec4 e=bands[int(cell.y)];
  bool light=(cell.x>=e.x&&cell.x<e.y)||(cell.x>=e.z&&cell.x<e.w)||(cell.x>=e.z+17.&&cell.x<e.w+17.);
  // 四边各自暗化，矩形中央的底色保持一致。角落的两次衰减部分重合。
  vec2 edge=min(vUv,1.-vUv)*vec2(640.,360.);
  vec2 fade=1.-smoothstep(vec2(-11.,-7.),vec2(91.,70.),edge);
  float vignette=1.-.495*fade.x-.435*fade.y+.29*fade.x*fade.y;
  gl_FragColor=vec4(dark*(light?vec3(1.73,1.,2.23):vec3(1.))*vignette,1.);

  #include <colorspace_fragment>
}`;
// 法杖的头部和握柄来自同一张重锤物品贴图，按亮度分区着色，透明像素保持透明。
const staff = `
varying vec2 vUv;
uniform sampler2D item;
uniform vec3 tint;
void main() {
  vec2 p=(vUv-.5)*vec2(232.,318.);
  float top=smoothstep(14.,39.,p.y);
  vec2 q=p/vec2(mix(112.,202.,top),210.);
  vec2 uv=vec2(q.x+q.y,q.y-q.x)*.70710678+.5;
  if(any(greaterThan(abs(uv-.5),vec2(.5)))) discard;
  vec4 texel=texture2D(item,uv);
  if(texel.a<.01) discard;
  float lum=dot(texel.rgb,vec3(.21,.72,.07));
  vec3 dye=mix(vec3(.63,.28,.13),tint,top);
  gl_FragColor=vec4(mix(texel.rgb,lum*dye*1.44,.8),texel.a);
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
    const fit = Math.min(stage.width / 640, stage.height / 360) * num(params.scale, 1);
    const gui = createGui(ctx, 1);
    const own: {
      dispose(): void;
    }[] = [];
    gui.root.scale.setScalar(fit);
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
    const centre = { value: new THREE.Vector2() };
    const b = { value: 0 };
    const holeCenter = { value: new THREE.Vector2() };
    const maskMat = new THREE.ShaderMaterial({
      colorWrite: false,
      depthWrite: true,
      uniforms: {
        centre, b, holeCenter
      },
      vertexShader: `varying vec2 st;
      void main(){st=vec2(uv.x,1.-uv.y);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader: `varying vec2 st;
      uniform vec2 centre,holeCenter;
      uniform float b;
      void main(){
        vec2 p=(floor(st*75.)+.5)*vec2(640.,360.)/75.;
        // 半径为零时不挖孔，中心格不能写深度。
        bool hole=b>0. && length(p-holeCenter)<b;
        if(length(p-centre)<800. && !hole) discard;
        gl_FragColor=vec4(0.);
      }`
    });
    const mask = new THREE.Mesh(maskGeo, maskMat);
    mask.position.z = 1800;
    mask.renderOrder = -500;
    ctx.scene.add(mask);
    own.push(maskGeo, maskMat);
    const bg = shaderQuad(ctx, {
      fragment,
      renderOrder: -100,
      uniforms: {
        bands: { value: Array.from({ length: 75 }, (_, j) => new THREE.Vector4(...stripeEdges(j))) },
        dark: tint('dark')
      }
    });
    bg.mesh.position.z = -800;
    own.push(bg);
    bg.material.depthTest = true;
    const mace = params.item === 'minecraft:mace'
      ? await ctx.resources.texture('minecraft:item/mace', { optional: true }) : null;
    const piece = mace ? null : await recipePiece(ctx, gui, 'item', -153, 8, 234, 0, undefined, 'model');
    let prop: InstanceType<typeof THREE.Mesh> | null = null;
    if (mace) {
      const geometry = new THREE.PlaneGeometry(232, 318);
      const material = new THREE.ShaderMaterial({
        uniforms: { item: { value: mace }, tint: tint('ink') }, transparent: true, depthWrite: false,
        vertexShader: `varying vec2 vUv;
        void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader: staff,
      });
      prop = new THREE.Mesh(geometry, material);
      gui.root.add(prop);
      own.push(geometry, material);
    }
    const tile = gui.quads(1, null, 10);
    own.push(tile);
    tile.rect(0, 11, -130, 86, 19);
    tile.color(0, str(params.gold, ''));
    tile.commit();
    const face = fontOf(params.bold);
    const block = face.family === 'embedded:default' && face.bold && !face.italic && !face.underline && !face.strikethrough && !face.shadow && !face.outline;
    const defaultRarity = block && params.rarity === 'RARITY';
    const rank = defaultRarity ? gui.quads(rankStrokes.length, null, 131)
      : label('rarity', 374, 60, 1.56, 77, '#160522', 'center', 'bold');
    if ('rect' in rank) {
      rankStrokes.forEach(([x, y, w, h], i) => {
        rank.rect(i, x, y - 130, w, h);
        rank.color(i, '#160522');
      });
      rank.commit();
      own.push(rank);
    }
    const info = fontOf(params.font);
    const defaultInfoFont = info.family === 'embedded:default' && !info.bold && !info.italic && !info.underline && !info.strikethrough && !info.shadow && !info.outline;
    const lines = ['title', 'second', 'info1', 'info2', 'info3'].map((key, i) => {
      const strong = i < 2;
      const y = strong ? 109 + i * 61 : 236 + 30 * (i - 2);
      const value = str(params[key], '');
      const defaultInfo = i >= 2 && defaultInfoFont && value === `Description ${i - 1}`;
      const custom = strong && block ? heading(value) : null;
      const glyphs = [...value].map((text, j) => {
        const glyph = custom?.[j];
        if (glyph) {
          const quads = gui.quads(glyph.bands.reduce((n, band) => n + band.length / 2, 0), null, 110);
          let index = 0;
          for (const [row, band] of glyph.bands.entries()) {
            for (let k = 0; k < band.length; k += 2) {
              quads.rect(index, band[k]! - glyph.width / 2, row * 9.6 - 24, band[k + 1]! - band[k]!, 9.6);
              quads.color(index++, str(params.ink, ''));
            }
          }
          quads.commit();
          own.push(quads);
          return { t: quads, w: glyph.width + 9.6 };
        }
        const heavy = strong ? clipGlyph(ctx, {
          text, size: 6.93, font: face, top: str(params.ink, ''), bottom: str(params.ink, ''),
          cells: 2, thicken: 1, thickenY: 0, bevel: true, edgeLight: .08, shadow: null
        }) : null;
        if (heavy) own.push(heavy);
        const t = heavy ?? ctx.text.create({
          text, size: defaultInfo ? 1.83 : 1.96, align: 'center', font: info, color: '#FBF4FF'
        });
        return {
          t,
          w: text.trim() ? t.width + (strong ? 5.4 : 1) : strong ? 22 : 7
        };
      });
      const sx = custom ? Math.min(1, 184 / Math.max(1, glyphs.reduce((s, g) => s + g.w, 0) - 9.6)) : Math.min(1.26, (strong ? i === 0 ? 166 : 189 : 141) / Math.max(1, glyphs.reduce((s, g) => s + g.w, 0)));
      let x = strong ? 11 : 39;
      const origins = glyphs.map(({ t, w }, j) => {
        const gx = custom ? 12.6 + custom[j]!.center * sx : x + w * sx / 2 + (defaultInfo ? noteOffset(i, j) : 0);
        gui.put(t.object, gx, y - 180, 110);
        x += w * sx;
        return gx;
      });
      const bullet = gui.quads(1, null, 12);
      own.push(bullet);
      bullet.rect(0, -5.5, -5.5, 11, 11);
      bullet.color(0, str(params.gold, ''));
      bullet.object.position.set([16.72, 17.33, 16.51][i - 2] ?? 17, 180 - ([236.05, 266.66, 296.49][i - 2] ?? y), 12);
      bullet.object.rotation.z = Math.PI / 4;
      bullet.commit();
      return {
        i,
        glyphs, origins, defaultInfo,
        custom,
        sx,
        bullet
      };
    });
    return {
      duration: clock.duration,
      cutTime: null,
      update(t) {
        const {
          f, frame,
          visible
        } = clock.sample(t);
        const p = pose(f);
        gui.root.visible = visible;
        bg.mesh.visible = visible;
        centre.value.set(p.cx, p.cy);
        b.value = exposureRadius(f, frame);
        holeCenter.value.set(p.holeX, p.holeY);
        tile.object.position.x = p.tagX - 331;
        rank.object.position.x = defaultRarity ? p.tagX - 320 : p.tagX + 43 - 320;
        tile.setOpacity(p.tag);
        // 底牌淡入时深色字已经挖空，不能和底牌再次叠乘同一个透明度。
        rank.setOpacity(Math.min(1, p.tag * 6));
        if (prop) {
          const at = staffPosition(f);
          prop.position.set(at.x - 320, 180 - at.y, 0);
          prop.rotation.z = at.angle;
        }
        if (piece) {
          const shard = params.item === 'minecraft:amethyst_shard';
          piece.holder.position.set(p.x - 320, 180 - p.y, 0);
          piece.holder.rotation.set(.13, -.21, shard ? 1.06 : .99 + .05 * Math.sin(f * .045), 'ZXY');
          piece.pose(1);
          if (shard) piece.holder.scale.set(1.218, 1.16, 1);
          else piece.holder.scale.x = .9;
        }
        for (const {
          i,
          glyphs, origins, defaultInfo,
          custom,
          sx,
          bullet
        } of lines) {
          const q = pose(f, i);
          bullet.object.visible = i >= 2;
          bullet.object.scale.setScalar(q.bullet);
          for (const [j, {
            t
          }] of glyphs.entries()) {
            const k = letterScale(f, i, j, glyphs.length);
            if (defaultInfo) t.object.position.x = origins[j]! + noteDrift(f, i, k);
            t.object.position.y = i < 2 ? 47 - i * 61.5 + 24 * k - (custom ? 0 : 3.5) : -64.5 - (i - 2) * 30.5 + 7 * k;
            t.object.visible = k > 0;
            t.object.scale.set(sx * k, k * (defaultInfo ? 1.03 : 1), 1);
          }
        }
      },
      dispose() {
        for (const part of own) part.dispose();
      }
    };
  }
};
export default template;
