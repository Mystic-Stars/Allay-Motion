import type { TemplateModule } from '@allay/template-sdk';
import { fontOf, num, str } from '../../_lib/src/gui-kit';
import { refDurations, refFrameAt, timeAtRef } from '../../_lib/src/ref-track';
import { overlayWindows } from '../../_lib/src/timing';
import { letterLight, letterOpacity, SEG, trackingAt } from './layout';

const template: TemplateModule = {
  async setup(ctx) {
    const { params, stage, THREE, scene } = ctx;
    const d = refDurations(SEG);
    const win = overlayWindows(stage.fps, num(params.inDuration, d.inDuration), num(params.hold, d.hold), num(params.outDuration, d.outDuration));
    const travel = num(params.travel, 80), lag = num(params.lag, 0.08), side = params.side === 'right' ? -1 : 1;
    const root = new THREE.Group(), tag = new THREE.Group();
    root.add(tag);
    scene.add(root);
    const faces: InstanceType<typeof THREE.MeshBasicMaterial>[] = [];
    let width = 12;
    const letters = Array.from(new Intl.Segmenter('en', { granularity: 'grapheme' }).segment(str(params.name, '').trim()), ({ segment }) => {
      const glyph = ctx.text.create({ text: segment, size: 5.31, align: 'left', font: { ...fontOf(params.font), shadow: true } });
      glyph.object.position.set(width, -2, 1);
      glyph.object.traverse(o => {
        if (o instanceof THREE.Mesh && o.material instanceof THREE.MeshBasicMaterial) faces.push(o.material);
      });
      width += glyph.width;
      tag.add(glyph.object);
      return glyph;
    });
    width += 9;
    const paper = new THREE.MeshBasicMaterial({ color: 0, transparent: true, depthWrite: false });
    const mat = new THREE.Mesh(new THREE.PlaneGeometry(width, 55.5), paper);
    mat.position.x = width / 2;
    tag.add(mat);
    const arrow = new THREE.Group();
    arrow.scale.x = side;
    root.add(arrow);
    const geometry = new THREE.BufferGeometry();
    const vertices = new THREE.BufferAttribute(new Float32Array((3 + 25 * 2) * 3), 3);
    geometry.setAttribute('position', vertices);
    const indices = [0, 1, 2];
    for (let i = 0; i < 24; i++) {
      const j = 3 + 2 * i;
      indices.push(j, j + 1, j + 2, j + 1, j + 3, j + 2);
    }
    geometry.setIndex(indices);
    const red = new THREE.MeshBasicMaterial({ color: 0xe80000, side: THREE.DoubleSide, depthWrite: false, transparent: true });
    const pointer = new THREE.Mesh(geometry, red);
    pointer.frustumCulled = false;
    arrow.add(pointer);
    const fit = Math.min(3 * num(params.scale, 1), stage.width * 0.85 / (width + 160), stage.height * 0.85 / (120 + 1.3 * travel));
    root.scale.setScalar(fit);
    root.position.set(-side * (width - 93) * fit / 2, 41 * fit, 0);
    if (typeof params.sound === 'string') ctx.audio.cue(params.sound, timeAtRef(60, win, SEG), { gain: num(params.volume, 0.3) });
    return {
      duration: win.duration, cutTime: null,
      update(t) {
        const f = refFrameAt(t, win, SEG);
        const pose = trackingAt(f, refFrameAt(Math.max(0, t - lag), win, SEG), travel);
        root.visible = Math.min(t, win.duration - t) * stage.fps > 0.5;
        tag.visible = !!letters.length;
        tag.position.set(side * pose.lagX - (side < 0 ? width : 0), -pose.lagY, 0);
        paper.opacity = 0.61 * pose.alpha;
        letters.forEach((g, i) => g.setOpacity(letterOpacity(f, i, letters.length)));
        const light = letterLight(f);
        for (const face of faces) face.color.setRGB(light, light, light);
        red.opacity = pose.coverage;
        red.color.setRGB(.91 * Math.min(1, pose.red / Math.max(.001, pose.coverage)), 0, 0, THREE.SRGBColorSpace);
        // 箭头和曲线共用一个网格，沿三次曲线法向展开线宽，切换方向只翻转该网格。
        const dx = Math.cos(pose.angle), dy = Math.sin(pose.angle);
        const x = pose.x - 249.5, y = 138.45 - pose.y;
        const bx = x - dx * 46, by = y + dy * 46;
        vertices.setXYZ(0, x, y, 0);
        vertices.setXYZ(1, bx + dy * 27, by + dx * 27, 0);
        vertices.setXYZ(2, bx - dy * 27, by - dx * 27, 0);
        const sx = -14.5 + pose.lagX, sy = -2.5 - pose.lagY;
        const cx = sx - pose.curl * 68, cy = sy + pose.curl * 7;
        const ex = bx - dx * pose.curl * 34, ey = by + dy * pose.curl * 34;
        for (let i = 0; i <= 24; i++) {
          const a = i / 24, b = 1 - a;
          const px = b ** 3 * sx + 3 * b * b * a * cx + 3 * b * a * a * ex + a ** 3 * bx;
          const py = b ** 3 * sy + 3 * b * b * a * cy + 3 * b * a * a * ey + a ** 3 * by;
          const vx = b * b * (cx - sx) + 2 * a * b * (ex - cx) + a * a * (bx - ex);
          const vy = b * b * (cy - sy) + 2 * a * b * (ey - cy) + a * a * (by - ey);
          const scale = 8 / Math.max(0.001, Math.hypot(vx, vy));
          const offset = 3 + 2 * i;
          vertices.setXYZ(offset, px - vy * scale, py + vx * scale, 0);
          vertices.setXYZ(offset + 1, px + vy * scale, py - vx * scale, 0);
        }
        geometry.setDrawRange(0, pose.curl > 0 ? indices.length : 3);
        vertices.needsUpdate = true;
      },
      dispose() { geometry.dispose(); red.dispose(); paper.dispose(); mat.geometry.dispose(); },
    };
  },
};
export default template;
