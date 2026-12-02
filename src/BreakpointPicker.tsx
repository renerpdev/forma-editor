import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { breakpoints, type Device } from '../shared/breakpoints';
import { breakpointHelp } from './canvasSettings';
import { DeviceIcon } from './DeviceIcon';
import { usePopoverPosition } from './DashboardPopover';
import { TooltipSurface } from './ControlTooltip';

export function BreakpointPicker({ device, devices, placement, onSelect }: {
  device: Device; devices: readonly Device[]; placement: 'top' | 'bottom'; onSelect: (device: Device) => void;
}) {
  const [tip, setTip] = useState<Device>();
  const anchor = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const id = useId();
  const open = !!tip && devices.includes(tip);
  usePopoverPosition(open, anchor, popup, 'center', 238, 150, devices.join() + '/' + tip, placement === 'bottom');
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') setTip(undefined); };
    document.addEventListener('keydown', escape);
    return () => document.removeEventListener('keydown', escape);
  }, [open]);
  function show(key: Device, button: HTMLButtonElement) {
    clearTimeout(timer.current); anchor.current = button; setTip(key);
  }
  function hide() {
    clearTimeout(timer.current); timer.current = setTimeout(() => setTip(undefined), 100);
  }
  return <div className="device-picker canvas-device-picker" role="group" aria-label="Dispositivo del lienzo">
    {devices.map((key, index) => <button key={key} type="button" data-device={key} data-tooltip-trigger="" aria-label={breakpoints[key].label}
      aria-pressed={device === key} aria-keyshortcuts={String(index + 1)} aria-describedby={open && tip === key ? id : undefined}
      aria-description={breakpointHelp(key).description} className={device === key ? 'active' : ''}
      onPointerEnter={event => { if (event.pointerType !== 'touch') show(key, event.currentTarget); }} onPointerLeave={hide}
      onFocus={event => { if (event.currentTarget.matches(':focus-visible')) show(key, event.currentTarget); }} onBlur={hide}
      onClick={() => { clearTimeout(timer.current); setTip(undefined); onSelect(key); }}>
      <DeviceIcon device={key} markBase />
    </button>)}
    {open && tip && createPortal(<TooltipSurface ref={popup} id={id}
      onPointerEnter={() => clearTimeout(timer.current)} onPointerLeave={hide}>
      <strong>{breakpointHelp(tip).title} <kbd>({devices.indexOf(tip) + 1})</kbd></strong>
      <span>{breakpointHelp(tip).description}</span>
    </TooltipSurface>, document.body)}
  </div>;
}
