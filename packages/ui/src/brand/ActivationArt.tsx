// 独立绘制的像素钥匙。轮廓由同心像素环与齿组成，页面只提供背景和排版。
export function ActivationArt() {
  const key = 'M3 0H9V1H11V3H12V9H11V11H9V12H3V11H1V9H0V3H1V1H3ZM4 3V4H3V8H4V9H8V8H9V4H8V3Z';
  const teeth = 'M10 4H27V5H28V11H25V9H22V12H19V8H10Z';
  return (
    <svg viewBox="0 0 360 202" width="360" aria-hidden="true">
      <defs>
        <linearGradient id="metal" x2="1" y2="1">
          <stop stopColor="#c1fff7" />
          <stop offset=".43" stopColor="#68ebfd" />
          <stop offset="1" stopColor="#329be6" />
        </linearGradient>
      </defs>
      <g transform="translate(42 104) rotate(-29) scale(8)">
        {[2.3, 1.75, 1.2, 0.65, 0].map((offset, i) => (
          <g key={i} transform={`translate(0 ${offset})`} fill={offset === 0 ? 'url(#metal)' : i === 0 ? '#112861' : '#1254ad'}>
            <path fillRule="evenodd" d={key} />
            <path d={teeth} />
          </g>
        ))}
        <path d="M3 0H9V1H3ZM1 1H3V2H1ZM0 3H1V7H0ZM11 4H26V5H11Z" fill="#e4ffff" />
        <path d="M12 7H27V8H12ZM3 11H9V12H3ZM4 3H8V4H4Z" fill="#1997db" />
        <path d="M20 4H22V7H20ZM17 4H18V7H17Z" fill="#affffa" opacity=".66" />
      </g>
      <path id="spark" d="M0 -12H4V-4H12V0H4V8H0V0H-8V-4H0Z" fill="#abfaff" transform="translate(48 54)" />
      <use href="#spark" transform="translate(238 81) scale(.72)" />
      <use href="#spark" transform="translate(160 127) scale(.4)" />
      <g fill="#52d1fe">
        <rect x="290" y="32" width="5" height="5" />
        <rect x="135" y="28" width="6" height="6" />
        <rect x="13" y="136" width="4" height="4" />
      </g>
    </svg>
  );
}
