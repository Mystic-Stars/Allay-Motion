import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, rgbOf, str } from '../../_lib/src/gui-kit';
import { materialCopies } from '../../_lib/src/material-copies';
import { recipeClock } from '../../_lib/src/recipe-grid';
import { bookSample, roman, SEG, SOUNDS } from './layout';

// 以书中心为起点展开暗框，字面随右端移动。裁切和阴影都在同一个局部合成中完成。
const template: TemplateModule = {
  async setup(ctx) {
    const { stage, params, THREE } = ctx;
    const clock = recipeClock(ctx, SEG);
    const fit = Math.min(stage.height / 360 * num(params.scale, 1), stage.width * 0.9 / 310);
    const layer = ctx.compositions.create({ width: 344 * fit, height: 156 * fit });
    layer.setEffects({ shadow: 0.32, shadowRadius: 7.5 * fit, shadowX: 0, shadowY: -1.1 * fit });
    ctx.scene.add(layer.object);
    const root = new THREE.Group();
    root.scale.setScalar(fit);
    layer.scene.add(root);
    const id = str(params.item, 'minecraft:enchanted_book');
    const handle = await ctx.resources.item(id);
    const item = handle.single({ view: 'gui', glint: true });
    root.add(item);
    const shine = { value: 0 };
    // 保留资源栈的附魔层，只在书本的有色像素上补两段紫光。
    const light = id === 'minecraft:enchanted_book' ? materialCopies(THREE, item, material => {
      if (!(material instanceof THREE.MeshBasicMaterial)) return;
      const before = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.onBeforeCompile = (shader, renderer) => {
        before(shader, renderer);
        shader.uniforms.shine = shine;
        shader.fragmentShader = 'uniform float shine;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
          #include <color_fragment>
          vec3 src = sRGBTransferOETF(diffuseColor).rgb;
          float mask = smoothstep(0.04,0.25,src.r+src.b);
          src += vec3(0.19,0.045,0.54)*shine*mask;
          diffuseColor.rgb = sRGBTransferEOTF(vec4(min(src,vec3(1.0)),1.0)).rgb;
        `);
      };
      material.customProgramCacheKey = () => key + '|one-rune-glow';
    }) : null;

    function lettering(text: string, font: string, size: number) {
      const raster = ctx.text.rasterize({ text: text || ' ', font: fontOf(params[font]), size, cells: 2 });
      const w = Math.max(1, raster.width), h = Math.max(1, raster.height);
      const data = new Uint8Array(w * h);
      if (text) data.set(raster.data.map(a => a * 255));
      const map = new THREE.DataTexture(data, w, h, THREE.RedFormat);
      map.needsUpdate = true;
      const k = Math.min(size / 2, 144 / w);
      return { map, extent: new THREE.Vector2(w * k, h * k) };
    }
    const title = lettering(str(params.title, '').trim(), 'titleFont', 1.83);
    const level = roman(num(params.level, 4));
    const detail = lettering((str(params.effect, '').trim() + ' ' + level).trim(), 'font', 1.77);
    const width = { value: 0 }, reveal = { value: false };
    const material = new THREE.ShaderMaterial({
      uniforms: {
        width, reveal, topInk: { value: title.map }, subInk: { value: detail.map },
        topSize: { value: title.extent }, subSize: { value: detail.extent },
        band: { value: new THREE.Color(rgbOf(params.band, '#A58BB6')) },
      },
      transparent: true, depthWrite: false,
      vertexShader: `varying vec2 q;
        void main() {
          q=position.xy+vec2(150.,0.);
          gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
        }`,
      fragmentShader: `varying vec2 q;
        uniform sampler2D topInk, subInk;
        uniform vec2 topSize, subSize;
        uniform float width;
        uniform bool reveal;
        uniform vec3 band;
        float ink(sampler2D tex,vec2 size,vec2 pos) {
          vec2 uv=vec2(pos.x/size.x,0.5-pos.y/size.y);
          if (min(uv.x,uv.y)<0. || max(uv.x,uv.y)>=1.) return 0.;
          return texture2D(tex,uv).r;
        }
        void main() {
          float d=min(min(q.x,width-q.x),31.1-abs(q.y));
          if (d<0.) discard;
          vec3 c=d<2.?vec3(9.,0.,35.):d<4.8?vec3(32.,0.,103.):vec3(14.,0.,44.);
          if (reveal) {
            vec2 p=q-vec2(width-157.5,0.);
            float mainLine=ink(topInk,topSize,p-vec2(0.,10.));
            float subLine=ink(subInk,subSize,p+vec2(0.,9.5));
            float shadow=max(ink(topInk,topSize,p-vec2(1.7,8.3)),ink(subInk,subSize,p-vec2(1.7,-11.2)));
            c=mix(c,vec3(43.,26.,45.),shadow);
            c=mix(c,vec3(255.,249.,48.),mainLine);
            c=mix(c,255.*sRGBTransferOETF(vec4(band,1.)).rgb,subLine);
          }
          gl_FragColor=sRGBTransferEOTF(vec4(c/255.,1.));
          #include <colorspace_fragment>
        }`,
    });
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(300, 66), material);
    root.add(panel);
    for (const [i, f] of SOUNDS.entries()) {
      if (i === 1) clock.cue(f);
      else clock.cue(f, 'moveSound', 'moveVolume');
    }
    return {
      duration: clock.duration, cutTime: null,
      update(t) {
        const { f, frame, visible } = clock.sample(t);
        const p = bookSample(f, frame);
        layer.object.visible = visible && p.visible;
        const x = p.x - 320, y = 180 - p.y, k = p.width / 100;
        item.position.set(x, y, 5);
        item.scale.setScalar(p.width);
        shine.value = p.pulse;
        panel.visible = p.open;
        panel.position.set(x + 150 * k, y, -2);
        panel.scale.setScalar(k);
        width.value = (p.edge - p.x) / Math.max(0.001, k);
        reveal.value = p.text;
      },
      dispose() {
        light?.dispose();
        title.map.dispose();
        detail.map.dispose();
        layer.dispose();
      },
    };
  },
};
export default template;
