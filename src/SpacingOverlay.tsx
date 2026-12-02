import { Fragment } from 'react';
import type { Box, FrameGeometry } from './CanvasDiagnostics';
import { rounded, spacingSides, type SpacingFeedback } from './spacing';

function labelOffset(anchor: number, visibleStart: number, visibleEnd: number) {
  return `clamp(${visibleStart - anchor}px, -50%, calc(${visibleEnd - anchor}px - 100%))`;
}

export function SpacingOverlay({ box, hint, geometry }: { box: Box; hint: SpacingFeedback; geometry: FrameGeometry }) {
  const padding = hint.kind === 'padding';
  const measured = box[hint.kind], border = box.border;
  if (!measured || !border) return null;
  const { frame, scale, scaleY, viewWidth, viewHeight } = geometry;
  const sizes = spacingSides.map((side, index) => {
    const auto = hint.autoMargins?.[side];
    return auto === undefined ? measured[index] : auto * (index % 2 ? scale : scaleY);
  });
  const x = box.x + (padding ? border[3] : 0), y = box.y + (padding ? border[0] : 0);
  const width = box.width - (padding ? border[3] + border[1] : 0);
  const height = box.height - (padding ? border[0] + border[2] : 0);
  return <div className="spacing-feedback" data-kind={hint.kind}>
    {hint.sides.map(side => {
      const size = sizes[spacingSides.indexOf(side)], span = Math.max(2, Math.abs(size));
      const inside = padding || size < 0 || size === 0;
      const horizontal = side === 'top' || side === 'bottom';
      let left = x, top = y, w = width, h = height;
      if (horizontal) {
        h = span;
        top = side === 'top' ? y - (inside ? 0 : span) : y + height - (inside ? span : 0);
        if (!padding) {
          const before = hint.sides.includes('left') ? Math.max(0, sizes[3]) : 0;
          left -= before; w += before + (hint.sides.includes('right') ? Math.max(0, sizes[1]) : 0);
        }
      } else {
        w = span;
        left = side === 'left' ? x - (inside ? 0 : span) : x + width - (inside ? span : 0);
        if (padding) {
          const before = hint.sides.includes('top') ? sizes[0] : 0;
          top += before; h -= before + (hint.sides.includes('bottom') ? sizes[2] : 0);
        }
      }
      const x1 = Math.max(left, 0, -frame.x), y1 = Math.max(top, 0, -frame.y);
      const x2 = Math.min(left + Math.max(w, 2), frame.width, viewWidth - frame.x);
      const y2 = Math.min(top + Math.max(h, 2), frame.height, viewHeight - frame.y);
      if (x2 <= x1 || y2 <= y1) return null;
      const px = rounded(size / (horizontal ? scaleY : scale)) + 'px';
      const auto = hint.values?.['margin-' + side] === 'auto';
      const labelX = (x1 + x2) / 2, labelY = (y1 + y2) / 2;
      const dx = labelOffset(labelX, Math.max(0,-frame.x), Math.min(frame.width,viewWidth - frame.x));
      const dy = labelOffset(labelY, Math.max(0,-frame.y), Math.min(frame.height,viewHeight - frame.y));
      return <Fragment key={side}><i className="spacing-band" data-side={side} data-negative={size < 0}
        style={{ left, top, width: Math.max(w, 2), height: Math.max(h, 2) }} />
        <span className="spacing-measure" data-side={side} style={{ left: labelX, top: labelY, transform: `translate(${dx}, ${dy})` }}>{auto ? 'Auto · ' : ''}{px}</span></Fragment>;
    })}
  </div>;
}
