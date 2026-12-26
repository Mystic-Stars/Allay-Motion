import icons from './supporter-icons.json';

// 与主进程的系统图标共用像素图案，两者均没有外部图片来源。
export function SupporterMark({ icon, size = 22 }: { icon: keyof typeof icons; size?: number }) {
  const art = icons[icon];
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden="true" shapeRendering="crispEdges">
      {art.palette.map((fill, i) => (
        <path
          key={fill}
          fill={fill}
          d={art.rows.map((row, y) => Array.from(row, (pixel, x) => (pixel === String(i) ? 'M' + x + ' ' + y + 'h1v1h-1z' : '')).join('')).join('')}
        />
      ))}
    </svg>
  );
}
