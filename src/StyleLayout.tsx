import type { ElementStyleCapabilities } from './elementStyleCapabilities';
import { DisplayControl, InlineAlignment } from './DisplayControls';
import { LayoutGapControls } from './LayoutGapControls';
import { GridLayoutControls } from './GridLayoutControls';
import { FlexLayoutControls } from './FlexLayoutControls';
import { LayoutItemControls } from './LayoutItemControls';
import { Section, useStyle } from './StyleInputs';
import { gridPreset, type Styles } from './model';
import type { VerticalAlignmentContext } from './styleBoxContext';

export function StyleLayout({ display, layoutDisplay, profile, item, verticalAlign, targetKey }: {
  display: string; layoutDisplay: string; profile: ElementStyleCapabilities; item?: 'flex' | 'grid'; verticalAlign?: VerticalAlignmentContext; targetKey: string;
}) {
  const style = useStyle();
  const reason = style.restriction('display', layoutDisplay);
  const flex = profile.childLayout && /(?:^|[ -])flex(?:$| )/.test(layoutDisplay);
  const grid = profile.gridContainer && /(?:^|[ -])grid(?:$| )/.test(layoutDisplay);
  function changeDisplay(value: string) {
    const changes: Styles = { display: value };
    if (profile.gridContainer && !grid && (value === 'grid' || value === 'inline-grid')
      && style.gridTemplate('grid-template-columns') === 'none' && style.gridTemplate('grid-template-rows') === 'none'
      && style.get('grid-template-areas', 'none') === 'none' && style.get('grid-auto-flow', 'row') === 'row'
      && style.get('grid-auto-columns', 'auto') === 'auto' && style.get('grid-auto-rows', 'auto') === 'auto') {
      changes['grid-template-columns'] = gridPreset.columns;
      changes['grid-template-rows'] = gridPreset.rows;
      if (style.get('row-gap', 'normal') === 'normal' && style.get('column-gap', 'normal') === 'normal') changes.gap = gridPreset.gap;
    }
    style.setMany(changes);
  }
  return <Section name="Layout" className="layout-section">
    {profile.rendered ? <>
      <DisplayControl key={'display:' + targetKey} value={layoutDisplay} change={changeDisplay} />
      {reason ? <small className="layout-support-note">Display actual <code>{display}</code>. {reason}</small>
        : /\b(?:var|env|attr|if)\(/i.test(display) && <small className="current-display">{display}</small>}
      {!reason && verticalAlign && !flex && !grid && <InlineAlignment key={targetKey + verticalAlign} cell={verticalAlign === 'cell'} />}
      {flex && <div className="flex-layout-controls" key={targetKey}><FlexLayoutControls /><LayoutGapControls layout="flex" /></div>}
      {grid && <GridLayoutControls key={targetKey} />}
      {item && <LayoutItemControls key={targetKey + item} layout={item} />}
    </> : <p className="layout-support-note">{profile.reason}</p>}
  </Section>;
}
