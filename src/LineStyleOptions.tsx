import { X } from 'lucide-react';

const lineStyles = [['none', 'Ninguno'], ['solid', 'Continuo'], ['dashed', 'Discontinuo'], ['dotted', 'Punteado'], ['double', 'Doble']] as const;

export function LineStyleOptions({ label, value, onChange, disabledReason }: {
  label: string; value: string; onChange?: (style: string) => void; disabledReason?: string;
}) {
  return <div className="style-options stroke-options" role="group" aria-label={label} data-control-tip={disabledReason}>
    {lineStyles.map(([style, title]) => <button type="button" key={style} data-control-tip={disabledReason ?? title} aria-label={title}
      disabled={!!disabledReason} aria-description={disabledReason} aria-pressed={!disabledReason && value === style} onClick={() => onChange?.(style)}>
      {style === 'none' ? <X size={12} aria-hidden="true" /> :
        <i aria-hidden="true" style={{ borderTopStyle: style, borderTopWidth: style === 'double' ? 3 : 1 }} />}
    </button>)}
  </div>;
}
