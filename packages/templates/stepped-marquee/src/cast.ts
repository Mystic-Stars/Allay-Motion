import type { SetupContext } from '@allay/template-sdk';
import type { LetterStyle } from '../../_lib/src/extruded-title';
import { advance, gradientAt, lettering, letterTransform, PERSPECTIVE } from './lettering';

// 在舞台像素上模糊字形投影。分两次横纵卷积，避免细字和粗字的阴影宽度随字格变化。
function shadowMask(width: number, height: number, ink: (x: number, y: number) => boolean) {
  const a = new Float32Array(width * height), b = new Float32Array(a.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    a[x + y * width] = ink(x, y) ? 140 : 0;
  }
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 0; y < height; y++) for (let x = 4; x < width - 4; x++) {
      const i = x + y * width;
      let sum = 0;
      for (let j = -4; j <= 4; j++) sum += a[i + j]!;
      b[i] = sum / 9;
    }
    for (let y = 4; y < height - 4; y++) for (let x = 0; x < width; x++) {
      const i = x + y * width;
      let sum = 0;
      for (let j = -4; j <= 4; j++) sum += b[i + j * width]!;
      a[i] = sum / 9;
    }
  }
  const rgba = new Uint8Array(a.length * 4);
  for (let i = 0; i < a.length; i++) rgba[4 * i + 3] = Math.round(a[i]!);
  return rgba;
}

// 前后排均由用户实际字形挤出。沿外轮廓补一圈薄斜面，顶面和侧面分别受光。
export function cast(ctx: SetupContext, style: LetterStyle) {
  const { THREE: T } = ctx;
  const group = new T.Group();
  const rng = ctx.random('grain-' + style.text);
  const chars = new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(style.text);
  const block = lettering(style.text, style.font);
  const glyphs = block ?? Array.from(chars, ({ segment: text }) => {
    const bmp = ctx.text.rasterize({ text, size: 2, cells: 2, font: { ...style.font, shadow: false } });
    let left = bmp.width, top = bmp.height, right = -1, bottom = -1;
    for (let y = 0; y < bmp.height; y++) for (let x = 0; x < bmp.width; x++) {
      if (bmp.data[y * bmp.width + x] !== 1) continue;
      left = Math.min(left, x); right = Math.max(right, x);
      top = Math.min(top, y); bottom = Math.max(bottom, y);
    }
    const w = right < 0 ? 6 : right - left + 1, h = bottom < 0 ? 0 : bottom - top + 1;
    const ink = (x: number, y: number) => x >= 0 && x < w && y >= 0 && y < h && bmp.data[(y + top) * bmp.width + x + left] === 1;
    return { ink, w, h };
  });
  const lines = Math.max(1, ...glyphs.map(g => g.h));
  const upper = style.flecks !== undefined;
  const stageUnit = Math.min(ctx.stage.width / 640, ctx.stage.height / 360);
  const gap = block ? (upper ? 1.27 : 1.23) : 2;
  const widths = glyphs.map((g, i) => block ? advance(style.text, i, g.w) : g.w);
  const unit = style.width / Math.max(1, widths.reduce((sum, w) => sum + w + gap, 0) - gap);
  const dy = style.height / lines;
  const front = new T.Color(style.top), bottom = new T.Color(style.bottom), white = new T.Color('#FFF9EB');
  const edge = new T.Color(style.outline), side = new T.Color(style.side);
  const light = { value: 0 }, bevelLight = { value: 1 };
  const material = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide });
  material.customProgramCacheKey = () => 'marquee-cast';
  material.onBeforeCompile = shader => {
    shader.uniforms.marqueeUnit = { value: stageUnit };
    shader.uniforms.marqueeRow = { value: upper ? 21 : -32 };
    shader.uniforms.marqueeGain = { value: upper ? .42 : .075 };
    shader.uniforms.marqueeX = light;
    shader.uniforms.marqueeBevel = bevelLight;
    shader.vertexShader = /* glsl */ `
      attribute float bevel;
      varying float highlight;
      varying vec2 screenPoint;
    ` + shader.vertexShader.replace('#include <project_vertex>', /* glsl */ `
      #include <project_vertex>
      screenPoint = (modelMatrix * vec4(transformed, 1.)).xy;
      highlight = bevel;
    `);
    shader.fragmentShader = /* glsl */ `
      varying float highlight;
      varying vec2 screenPoint;
      uniform float marqueeUnit;
      uniform float marqueeRow;
      uniform float marqueeGain;
      uniform float marqueeX;
      uniform float marqueeBevel;
    ` + shader.fragmentShader.replace('#include <color_fragment>', /* glsl */ `
      #include <color_fragment>
      vec2 p = screenPoint / marqueeUnit;
      float d = p.x + 320. - marqueeX + .96 * (p.y - marqueeRow);
      float shine = exp(-d * d / 940.) * mix(.033, marqueeGain, smoothstep(.025, .3, diffuseColor.r));
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1., .95, .85), highlight * marqueeBevel);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.), shine);
    `);
  };
  const owned: { dispose(): void }[] = [material];
  let cursor = -style.width / 2;
  const letters = glyphs.map(({ ink, w, h }, i) => {
    const dx = unit * widths[i]! / w;
    const object = new T.Group();
    const center = cursor + w * dx / 2;
    cursor += w * dx + gap * unit;
    group.add(object);
    if (!h) return { object, center };
    const positions: number[] = [], colors: number[] = [], indices: number[] = [], highlights: number[] = [];
    type Point = [number, number, number];
    function quad(a: Point, b: Point, c: Point, d: Point, tint: typeof side, light = 1, corners: readonly (typeof side)[] = [], gleam = 0) {
      const start = positions.length / 3;
      // 同一个笔画也有透视收分，避免上沿和下沿等宽。
      for (const [x, y, z] of [a, b, c, d]) {
        const faceY = y - Math.min(0, z) * .91;
        positions.push(x * (1 - 2 * PERSPECTIVE * faceY / style.height), y, z);
        highlights.push(gleam);
      }
      for (let i = 0; i < 4; i++) {
        const color = corners[i] ?? tint;
        colors.push(color.r * light, color.g * light, color.b * light);
      }
      indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
    }
    function rect(x: number, y: number, width: number, height: number, z: number, tint: typeof side, gleam = 0) {
      quad([x,y,z], [x+width,y,z], [x+width,y-height,z], [x,y-height,z], tint, 1, [], gleam);
    }
    const depth = style.depth, rim = Math.min(style.rim, dx * .62);
    const bevel = Math.min(1.1, dy * .6, dx * .55);
    const rear = (x: number, y: number): Point => [x * (1 - depth * .006), y - depth * .91, -depth];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!ink(x,y)) continue;
      const l = (x - w / 2) * dx, r = l + dx, t = (h - y - lines / 2) * dy, b = t - dy;
      const a: Point = [l,t,0], c: Point = [r,t,0], d: Point = [r,b,0], e: Point = [l,b,0];
      const aa = rear(l,t), cc = rear(r,t), dd = rear(r,b), ee = rear(l,b);
      // 倒角外的字面在格点上连续插值。反光条斜穿整个字面，换字后仍按本字坐标取样。
      const fleck = rng.range(0, 1) < (style.flecks ?? 0) ? .05 : 0;
      const faceColor = (u: number, v: number) => {
        const across = gradientAt(v, lines);
        const tint = front.clone().lerp(bottom, across);
        const band = Math.max(0, 1 - Math.abs(v - .52 * u - .28 * lines) / (.12 * lines));
        return tint.lerp(white, fleck + band * (upper ? .05 : .001));
      };
      const tint = faceColor(x + .5, y + .5);
      quad(a,c,d,e,tint,1,[faceColor(x,y), faceColor(x+1,y), faceColor(x+1,y+1), faceColor(x,y+1)]);
      quad(aa,cc,dd,ee,side,.5);
      rect(l-rim,t+rim,dx+2*rim,dy+2*rim,-.09,edge);
      rect(aa[0]-rim,aa[1]+rim,cc[0]-aa[0]+2*rim,dy+2*rim,-depth-.09,edge);
      if (!ink(x-1,y)) {
        quad(a,e,ee,aa,side,1.2);
        rect(l-.4*bevel,t,1.45*bevel,dy,.05,tint,upper ? .54 : .25);
      }
      if (!ink(x+1,y)) {
        quad(c,d,dd,cc,side,.69);
        rect(r-bevel,t,1.4*bevel,dy,.05,tint,.12);
      }
      if (!ink(x,y-1)) {
        quad(a,c,cc,aa,side,1.36);
        rect(l,t,dx,bevel*1.3,.1,tint,upper ? .78 : .32);
      }
      if (!ink(x,y+1)) {
        quad(e,d,dd,ee,side,.82);
        rect(l,b+bevel,dx,bevel,.1,tint,.09);
      }
    }
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.BufferAttribute(new Float32Array(positions), 3));
    geo.setAttribute('color', new T.BufferAttribute(new Float32Array(colors), 3));
    geo.setAttribute('bevel', new T.BufferAttribute(new Float32Array(highlights), 1));
    geo.setIndex(indices);
    object.add(new T.Mesh(geo, material));
    const width = Math.ceil(w * dx) + 28, height = Math.ceil(style.height + depth) + 28;
    const mask = shadowMask(width, height, (x,y) => {
      const column = Math.floor((x + .5 - width / 2) / dx + w / 2);
      const row = h - lines / 2 - (y + .5 - height / 2 - depth / 2) / dy;
      return ink(column, Math.floor(row)) || ink(column, Math.floor(row - .76 * depth / dy));
    });
    const texture = new T.DataTexture(mask, width, height, T.RGBAFormat);
    texture.minFilter = texture.magFilter = T.LinearFilter;
    texture.needsUpdate = true;
    const plane = new T.PlaneGeometry(width, height);
    const shadow = new T.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false });
    const drop = new T.Mesh(plane, shadow);
    drop.position.set(0, -depth / 2, -depth - 1);
    object.add(drop);
    owned.push(geo, texture, plane, shadow);
    return { object, center, drop };
  });
  const span = (letters[letters.length-1]?.center ?? 0) - (letters[0]?.center ?? 0);
  return {
    group,
    place(p: { x: number; y: number; width: number; height: number }, shine: number, gain: number) {
      light.value = shine;
      bevelLight.value = gain;
      const scale = p.height / style.height;
      group.position.x = p.x - 320 - (upper ? .55 * scale : 0);
      group.position.y = 180 - p.y - (upper ? 0 : .45 * scale);
      group.scale.setScalar(scale);
      // 用字距吸收横向弹性，单字则只改变横向比例。字面上窄下宽，收分随字心移动。
      if (span === 0) group.scale.x = p.width / style.width;
      const front = scale ? p.width / (scale * (1 + PERSPECTIVE)) - (upper ? 4.5 : 0) : style.width;
      const spacing = span ? (front - style.width + span) / span : 1;
      for (const { object, center, drop } of letters) {
        object.matrixAutoUpdate = false;
        const transform = letterTransform(center, style.height, spacing, style.depth);
        object.matrix.elements[12] = transform.x;
        object.matrix.elements[4] = transform.slope;
        object.matrix.elements[8] = transform.zSlope;
        object.matrixWorldNeedsUpdate = true;
        // 阴影属于字面，抵消竖直下移与 Z 向透视对阴影中心的二次横移。
        if (drop) drop.position.x = -drop.position.z * transform.zSlope - drop.position.y * transform.slope;
      }
    },
    dispose() { for (const resource of owned) resource.dispose(); },
  };
}
