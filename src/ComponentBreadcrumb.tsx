import { ChevronRight, Component as ComponentIcon, File } from 'lucide-react';
import type { ComponentLevel } from './useComponentWorkspace';
import './componentNavigation.css';
import { controlTip } from './controlTip';

export function ComponentBreadcrumb({ pageName, levels, onBack }: {
  pageName: string; levels: readonly ComponentLevel[]; onBack: (index: number) => void;
}) {
  return <nav className="component-breadcrumb" aria-label="Ruta del componente">
    <button type="button" {...controlTip(pageName)} aria-label={'Volver a la página ' + pageName} onClick={() => onBack(-1)}>
      <File size={14} /><span>{pageName}</span>
    </button>
    {levels.map((level,index) => {
      const name = level.main.getName();
      const label = <><ComponentIcon size={15} className="component-color" /><span>{name}</span></>;
      return <div key={level.main.cid} className="component-crumb"><ChevronRight size={13} aria-hidden="true" />
        {index === levels.length-1 ? <span aria-current="page" data-control-tip={name}>{label}</span> :
          <button type="button" {...controlTip(name)} aria-label={'Volver al componente ' + name} onClick={() => onBack(index)}>{label}</button>}
      </div>;
    })}
  </nav>;
}
