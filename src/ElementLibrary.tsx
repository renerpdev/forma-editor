import { useEffect, useId, useRef, useState, type DragEvent } from 'react';
import { createPortal } from 'react-dom';
import {
  AlignLeft, AppWindow, Braces, Brackets, CaseSensitive, CheckSquare, ChevronDownSquare, CircleDot, CircleHelp,
  CodeXml, Columns3, Database, FormInput, GalleryHorizontalEnd, Heading1, Image, Images, LayoutGrid,
  Link, List, ListCollapse, ListMinus, MapPin, Menu, Minus, PanelsTopLeft, PlaySquare, Quote, RectangleHorizontal,
  Send, Square, SquareMousePointer, Table2, TextCursorInput, Type, Video, WrapText, Youtube, type LucideIcon,
} from 'lucide-react';
import type { BlockId } from './model';
import { elementCatalog, type LibraryElementId } from '../shared/elementCatalog';
import { TooltipSurface } from './ControlTooltip';
import { usePopoverPosition } from './DashboardPopover';
import { controlTip } from './controlTip';

interface BlockOption { id: BlockId; label: string; icon: LucideIcon; help: string; keywords: string }

const elementIcons = {
  div: Square,
  grid: LayoutGrid,
  section: PanelsTopLeft,
  navbar: Menu,
  heading: Heading1,
  text: Type,
  paragraph: AlignLeft,
  quote: Quote,
  'code-block': Braces,
  link: Link,
  button: RectangleHorizontal,
  dropdown: ChevronDownSquare,
  collection: Database,
  list: List,
  'list-item': ListMinus,
  divider: Minus,
  table: Table2,
  image: Image,
  video: Video,
  'background-video': PlaySquare,
  youtube: Youtube,
  'google-map': MapPin,
  lightbox: Images,
  form: FormInput,
  label: CaseSensitive,
  input: TextCursorInput,
  textarea: WrapText,
  checkbox: CheckSquare,
  radio: CircleDot,
  select: ListCollapse,
  submit: Send,
  dialog: AppWindow,
  popover: SquareMousePointer,
  tabs: Columns3,
  slider: GalleryHorizontalEnd,
  'code-embed': CodeXml,
  'custom-element': Brackets
} satisfies Record<LibraryElementId, LucideIcon>;

export const blocks = elementCatalog.map(group => ({
  name: group.name,
  options: group.options.map(option => ({ ...option, icon: elementIcons[option.id] })),
}));

export function ElementTile({ option, onInsert, onDragStart, onDragEnd }: {
  option: BlockOption; onInsert: () => void; onDragStart: (event: DragEvent<HTMLElement>) => void; onDragEnd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const tooltipId = useId();
  usePopoverPosition(open, trigger, tooltip, 'center', 238, 150);
  useEffect(() => {
    if (!open) return;
    const dismiss = () => setOpen(false);
    const outside = (event: Event) => {
      if (!trigger.current?.contains(event.target as Node) && !tooltip.current?.contains(event.target as Node)) dismiss();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('focusin', outside);
    document.addEventListener('scroll', dismiss, true);
    window.addEventListener('resize', dismiss);
    window.addEventListener('blur', dismiss);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('scroll', dismiss, true);
      window.removeEventListener('resize', dismiss);
      window.removeEventListener('blur', dismiss);
    };
  }, [open]);

  return <div className="element-card">
    <button type="button" className={'block-tile' + (option.id === 'collection' ? ' cms-tile' : '')}
      draggable onDragStart={onDragStart} onDragEnd={onDragEnd} onClick={onInsert} {...controlTip('Arrastra o inserta ' + option.label)}>
      <span className="tile-face"><option.icon size={31} strokeWidth={1.2} aria-hidden="true" /></span>
      <span className="tile-name">{option.label}</span>
    </button>
    <button type="button" className="element-help" ref={trigger} data-tooltip-trigger="" aria-label={'Ayuda sobre ' + option.label} aria-expanded={open}
      aria-describedby={open ? tooltipId : undefined} onClick={() => setOpen(!open)}
      onKeyDown={event => { if (event.key === 'Escape' && open) { event.stopPropagation(); event.preventDefault(); setOpen(false); } }}>
      <CircleHelp size={14} aria-hidden="true" />
    </button>
    {open && createPortal(<TooltipSurface id={tooltipId} ref={tooltip}>
      <strong>{option.label}</strong><span>{option.help}</span>
    </TooltipSurface>, document.body)}
  </div>;
}
