import { ChevronDown, Plus, Sparkles } from 'lucide-react';
import { controlTip } from './controlTip';
import { ActionItem, DashboardPopover } from './DashboardPopover';

export function CmsNewRecord({ collection, compact = false, disabled, onManual, onAi, aiAvailable }: {
  collection: string; compact?: boolean; disabled?: boolean; aiAvailable?: boolean;
  onManual: () => void; onAi?: () => void;
}) {
  return <div className="cms-record-split">
    <button type="button" className={compact ? 'icon-button' : 'button primary'} disabled={disabled}
      aria-label={compact ? 'Nuevo registro en ' + collection : undefined}
      {...controlTip('Abre un registro vacío en esta colección.')} onClick={onManual}>
      <Plus size={15} />{!compact && 'Nuevo registro'}
    </button>
    {onAi && !disabled && <DashboardPopover role="menu" panelLabel="Opciones de nuevo registro" alignEnd width={210}
      trigger={<ChevronDown size={13} />} triggerClass={compact ? 'icon-button cms-split-more' : 'button primary cms-split-more'}
      panelClass="sites-menu cms-record-menu" triggerLabel={compact ? 'Más opciones de nuevo registro en ' + collection : 'Más opciones de nuevo registro'}>
      {dismiss => <>
        <ActionItem icon={<Plus />} onClick={() => { dismiss(); onManual(); }}>Crear manualmente</ActionItem>
        <ActionItem icon={<Sparkles />} disabled={!aiAvailable} description={aiAvailable
          ? 'Completa los campos del borrador a partir de una descripción.' : 'La IA aún no está disponible en Forma.'}
          onClick={() => { dismiss(); onAi(); }}>Generar con IA</ActionItem>
      </>}
    </DashboardPopover>}
  </div>;
}
