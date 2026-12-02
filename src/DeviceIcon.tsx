import { LaptopMinimal, Smartphone, Tablet } from 'lucide-react';
import type { Device } from '../shared/breakpoints';

const monitors: Partial<Record<Device, { inset: number; stand: string }>> = {
  wide1280: { inset: 2.5, stand: 'M7.5 10.5v3m-3 0h6' },
  wide1440: { inset: 1.5, stand: 'M5.5 10.5v3m4-3v3m-6 0h8' },
  wide1920: { inset: 0.5, stand: 'M4.5 10.5v3m3-3v3m3-3v3m-8 0h10' },
};

export function DeviceIcon({ device, size = 16, markBase = false }: { device: Device; size?: number; markBase?: boolean }) {
  const monitor = monitors[device];
  const Icon = device === 'desktop' ? LaptopMinimal : device === 'tablet' ? Tablet : Smartphone;
  return <span className="canvas-device-icon" aria-hidden="true">
    {monitor ? <svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke="currentColor" strokeLinecap="round">
      <rect x={monitor.inset} y={1.5} width={15 - 2 * monitor.inset} height={9} rx={1} />
      <path d={monitor.stand} />
    </svg> : <Icon size={size} strokeWidth={1.6} style={device === 'landscape' ? { transform: 'rotate(90deg)' } : undefined} />}
    {markBase && device === 'desktop' && <svg className="canvas-base-star" viewBox="0 0 8 8" width={8} height={8}
      fill="none" stroke="currentColor" strokeLinecap="round">
      <path d="M4 1v6M1.4 2.5l5.2 3m0-3-5.2 3" />
    </svg>}
  </span>;
}
