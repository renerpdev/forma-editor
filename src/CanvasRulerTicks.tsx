const graduations = [10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

export function CanvasRulerTicks({ left, scale, extent, viewWidth, scroll = 0, top = false }: {
  left: number; scale: number; extent: number; viewWidth: number; scroll?: number; top?: boolean;
}) {
  const major = graduations.find(value => value * scale >= (top ? 44 : 52)) ?? 10000;
  const step = major / 5;
  const start = Math.ceil((scroll + Math.max(0, -left / scale)) / step);
  const end = Math.floor((scroll + Math.min(extent, (viewWidth - left) / scale)) / step);
  const ticks = [];
  for (let i = start; i <= end; i++) {
    const value = i * step, x = left + (value - scroll) * scale;
    const large = i % 5 === 0, length = large ? 9 : 4;
    ticks.push(<g key={i} data-px={value}><line x1={x} x2={x} y1={top ? 24 - length : 0} y2={top ? 24 : length} />
      {large && <text x={x + 3} y={top ? 11 : 15}>{value}</text>}</g>);
  }
  return <>{ticks}</>;
}
