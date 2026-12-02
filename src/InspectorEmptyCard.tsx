import type { ReactNode } from 'react';

export function InspectorEmptyCard({ illustration = 'selection', title, children }: {
  illustration?: 'selection' | 'element' | 'page'; title: string; children: ReactNode;
}) {
  return <div className="inspector-empty-card">
    <svg className="inspector-empty-illustration" viewBox="0 0 64 60" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round">
      {illustration === 'selection' && <path className="inspector-click-rays" d="M18 9l-2-5M10 13l-5-3M9 21l-6 1m10 5-4 4M27 9l2-5m5 9 4-3" />}
      {illustration === 'element' && <g className="inspector-click-rays">
        <circle cx="21" cy="20" r="18" /><circle cx="21" cy="20" r="10" />
      </g>}
      {illustration === 'page' && <>
        <rect className="inspector-click-rays" x="2.5" y="9" width="58" height="42" rx="7" />
        <rect x="8.5" y="15" width="46" height="30" rx="2" />
        <path d="M12 18h.4m2.6 0h.4m2.6 0h.4" />
      </>}
      <path transform={illustration === 'page' ? 'translate(37 27) scale(.56)' : illustration === 'element' ? 'translate(18 17)' : 'translate(20 13)'}
        fill="var(--tile)" vectorEffect="non-scaling-stroke" d="M1 1 7 38l7-11 10 14 5-3.5L19 24l15-1.5Z" />
    </svg>
    <strong>{title}</strong>
    <p>{children}</p>
  </div>;
}
