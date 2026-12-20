import type { SetupContext } from '@allay/template-sdk';
import { bracket, irisPlug, pixelTitle, slot, sx, sy } from '../../_lib/src/brick-board';
import { fontOf, str } from '../../_lib/src/gui-kit';
import { DEF } from './layout';
import { letterAt, type boardAt } from './motion';

type Owned = { dispose(): void }[];
type Group = InstanceType<SetupContext['THREE']['Group']>;

// 砖缝以 36 个对照像素为一行。原版砖面提供明暗纹理，斜面高光和凹缝在模板内计算。
async function wall(ctx: SetupContext, root: Group, own: Owned) {
  const { THREE, params } = ctx;
  const tex = await ctx.resources.texture(str(params.backdrop, DEF.backdrop.texture), { optional: true });
  const geo = new THREE.PlaneGeometry(1920, 1080);
  const mat = new THREE.ShaderMaterial({
    uniforms: { bricks: { value: tex }, hasMap: { value: !!tex } },
    vertexShader: `varying vec2 p;
      void main(){p=vec2(uv.x,1.-uv.y)*vec2(640.,360.);
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform sampler2D bricks; uniform bool hasMap; varying vec2 p;
      void main(){
        float y=mod(p.y,36.);
        float x=mod(p.x+8.+36.*mod(floor(p.y/36.),2.),72.);
        float l=22.-.32*y+6.*(1.-smoothstep(2.,7.,y));
        l+=5.*(1.-smoothstep(3.,11.,x));
        if(x<4. || y>33.) l=9.;
        if(hasMap) {
          vec3 tile=texture2D(bricks,fract(vec2(p.x,-p.y)/144.)).rgb;
          l+=clamp((dot(tile,vec3(.3,.6,.1))-.021)*130.,-2.5,4.);
        }
        gl_FragColor=vec4(vec3(pow((l/255.+.055)/1.055,2.4)),1.);
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.z = -10;
  root.add(mesh);
  own.push(geo, mat);
}

export async function board(ctx: SetupContext, own: Owned) {
  const { THREE, stage, params } = ctx;
  const root = new THREE.Group();
  root.scale.setScalar(stage.height / 1080);
  ctx.scene.add(root);
  const iris = irisPlug(ctx, root, own);
  await wall(ctx, root, own);
  const fit = Math.min(1, stage.width / (stage.height * 1.1));
  const c = DEF.corners;
  const margin = Math.min(960, stage.width * 540 / stage.height);
  const corners = [1, -1].flatMap(dx => [1, -1].map(dy => {
    const g = bracket(ctx, root, own, 960 + dx * (c.x - margin), 540 + dy * (c.y - 540),
      dx, dy, c.lenX, c.width, str(params.accent, '#7CFF2C'), 1, 5);
    const v = g.children[1]!;
    v.scale.y = c.lenY / c.lenX;
    v.position.y = -dy * c.lenY / 2;
    return { g, dx, dy };
  }));
  const grid = new THREE.Group();
  const d = DEF.grid;
  const mx = d.x0 + d.dx * 2;
  const my = d.y0 + (d.rows - 1) * d.dy / 2;
  grid.position.set(sx(mx), sy(my), 0);
  root.add(grid);
  const a = DEF.accents;
  for (const dir of [1, -1]) {
    const [x, y] = dir > 0 ? a.bl : a.tr;
    const g = bracket(ctx, grid, own, x - mx + 960, y - my + 540, dir, -dir, a.lenX, a.width, a.color, a.opacity, .5);
    g.children[1]!.scale.y = a.lenY / a.lenX;
    g.children[1]!.position.y = dir * a.lenY / 2;
  }
  const edges: { color: InstanceType<typeof THREE.Color>; base: InstanceType<typeof THREE.Color> }[] = [];
  const cells = d.colors.map((color, i) => {
    const x = d.x0 + i % d.cols * d.dx, y = d.y0 + Math.floor(i / d.cols) * d.dy;
    const cell = slot(ctx, grid, own, x - mx + 960, y - my + 540, color, d.style);
    cell.group.traverse(o => {
      if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) {
        const rgb = o.material.color;
        edges.push({ color: rgb, base: rgb.clone() });
      }
    });
    return cell.content;
  });
  const h = DEF.title;
  const text = str(params.title, '').trim();
  const font = fontOf(params.font);
  const title = pixelTitle(ctx, own, text, h.px, { ...font, bold: true }, h.rows, h.shadowColor, h.shadow);
  // 标题位于遮罩前面，收圈末期仍可在圆外看见它。
  root.add(title.group);
  const natural = Math.max(1, title.width - h.px);
  const width = Math.min(1470, text === 'CUSTOM LIST' ? 786 : natural * .8);
  const order = Array.from(text).flatMap((char, index) => char === ' ' ? [] : [index]);
  const glyphs = title.chars.map(ch => ({ ch, x: ch.position.x + h.px / 2 }));
  const neutral = new THREE.Color();
  return {
    cells, root, fit,
    draw(p: ReturnType<typeof boardAt>) {
      root.visible = p.visible;
      if (!p.visible) return;
      iris.set(p.x, p.y, p.radius);
      grid.scale.setScalar(p.zoom * fit);
      for (const { color, base } of edges) {
        const mono = .3 * base.r + .59 * base.g + .11 * base.b;
        color.copy(neutral.setRGB(mono, mono, mono)).lerp(base, p.saturation);
      }
      for (const { g, dx, dy } of corners) {
        g.position.x = dx * (c.x - margin - p.slide);
        g.position.y = dy * (540 - c.y + p.slide * .43);
      }
      title.group.visible = p.heading > 0;
      title.group.position.set(sx(h.cx) * p.heading, sy(h.cy + (1 - p.heading) * 67), 1600);
      title.group.scale.set(width / natural * p.heading * fit, p.heading * fit, 1);
      glyphs.forEach(({ ch, x }, i) => {
        const q = letterAt(p.f, order[i] ?? i);
        ch.visible = q.visible;
        ch.position.set(x * q.dx, -q.dy * 3 - h.px / 2, 0);
        ch.rotation.z = q.tilt;
        // 远离中心的字向外倾斜，字底比字顶展开得更宽。
        ch.scale.x = 1.06;
        ch.matrixAutoUpdate = false;
        ch.updateMatrix();
        const xy = ch.matrix.elements[4];
        if (xy !== undefined) ch.matrix.elements[4] = xy - x / 1750;
      });
    },
  };
}
