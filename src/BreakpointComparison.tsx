import { useMemo, type CSSProperties } from 'react';
import type { Editor } from 'grapesjs';
import { breakpoints, type Device, type Project } from './model';
import { DeviceIcon } from './DeviceIcon';
import { previewSite, type SiteRoute } from './render';
import { inertPageDocument } from './inertPageDocument';
import { textSizeCss } from './canvasPresentation';

export function BreakpointCaption({ device, width, scale }: { device: Device; width: number; scale: number }) {
  const point = breakpoints[device], displayed = width * scale;
  const repeatsWidth = 'min' in point && point.width === width;
  const label = repeatsWidth ? point.label : point.label + ' · ' + width + ' px';
  const compact = displayed < 120;
  return <div className="canvas-frame-caption" data-compact={compact} data-control-tip={label} aria-label={label}>
    {compact ? <><DeviceIcon device={device} size={12} />
      {displayed >= 32 && <span className="canvas-caption-width">{width}{displayed >= 60 && ' px'}</span>}</> :
      <><strong>{point.label}</strong>{!repeatsWidth && <span className="canvas-caption-width">{width} px</span>}</>}
  </div>;
}

export function BreakpointComparison({ editor, project, route, devices, active, scale, textSize, onSelect }: {
  editor: Editor; project: Project; route: SiteRoute; devices: readonly Device[]; active: Device; scale: number; textSize: number;
  onSelect: (device: Device) => void;
}) {
  const output = useMemo(() => previewSite(editor, project, route), [editor, project, route]);
  const source = useMemo(() => inertPageDocument(output, project.language, { viewCss: textSizeCss(textSize) }), [output, project.language, textSize]);
  return <>{devices.map((device, order) => {
    if (device === active) return null;
    const { label, width } = breakpoints[device];
    return <div key={device} className="canvas-breakpoint-frame canvas-reference" data-breakpoint={device} data-active="false"
      style={{ order, '--tile-width': width * scale + 'px' } as CSSProperties}>
      <BreakpointCaption device={device} width={width} scale={scale} />
      <div className="canvas-reference-image" inert aria-hidden="true">
        <iframe title={'Referencia de ' + label} sandbox="allow-same-origin" tabIndex={-1} srcDoc={source}
          style={{ width, height: 100 / scale + '%', transform: 'scale(' + scale + ')' }} />
      </div>
      <button type="button" className="canvas-activate-frame" aria-label={'Activar ' + label} data-control-tip={'Activar ' + label} onClick={() => onSelect(device)} />
    </div>;
  })}</>;
}
