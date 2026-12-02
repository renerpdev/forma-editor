import type { Component, Editor, SymbolToUpOptions } from 'grapesjs';
import type { DesignOperation } from '../shared/aiDesign';
import { breakpoints } from '../shared/breakpoints';
import { componentDefinition } from './componentEditing';
import { readNode } from './core';
import { codeEmbedType } from './customElements';
import { canEditChildren, elementName } from './elementEdits';
import { elementStyleCapabilities } from './elementStyleCapabilities';
import { endTime, interactionsOf, seconds, triggers, type Interaction } from './interactions';
import { id } from './model';
import { staleDesign } from './designAssistantContext';

type MotionOperation = Extract<DesignOperation, { kind: 'create-interaction' | 'update-interaction' | 'remove-interaction' }>;

export function changeDesignInteraction(editor: Editor, element: Component, operation: MotionOperation) {
  const parent = element.parent();
  if (element.is(codeEmbedType) || (parent && !canEditChildren(editor, parent)) ||
    !elementStyleCapabilities(readNode(editor, element, true), element.getEl()).rendered) {
    throw new Error('Selecciona un elemento visible y editable de esta página para animarlo.');
  }
  const items = interactionsOf(element);
  let interaction: Interaction, next: Interaction[], verb: string;
  if (operation.kind === 'create-interaction') {
    const { actions, ...settings } = operation.interaction;
    interaction = { ...settings, id: id(), actions: actions.map(action => ({ ...action, id: id() })) };
    next = [...items, interaction];
    verb = 'Crear';
  } else {
    const saved = items.find(item => item.id === operation.interaction);
    if (!saved) throw staleDesign();
    if (operation.kind === 'remove-interaction') {
      interaction = saved;
      next = items.filter(item => item !== saved);
      verb = 'Eliminar';
    } else {
      const { actions, ...settings } = operation.changes;
      interaction = { ...saved, ...settings, actions: actions ? actions.map((action, index) => ({
        ...action, id: saved.actions[index]?.property === action.property ? saved.actions[index].id : id(),
      })) : saved.actions };
      if (JSON.stringify(interaction) === JSON.stringify(saved)) return;
      next = items.map(item => item === saved ? interaction : item);
      verb = 'Editar';
    }
  }

  // Keep an interaction proposed for one instance on that instance, including after a reload.
  const localUpdate: SymbolToUpOptions = { noPropagate: true };
  if (componentDefinition(editor, element)) {
    const override = element.getSymbolOverride();
    const fields = Array.isArray(override) ? override : [];
    if (override !== true && !fields.includes('formaInteractions'))
      element.setSymbolOverride([...fields, 'formaInteractions'], localUpdate);
  }
  element.set('formaInteractions', next, localUpdate);
  const deviceLabel = interaction.device === 'all' ? 'Todos los dispositivos' : breakpoints[interaction.device].label;
  return { label: `${verb} interacción «${interaction.name}»`, detail: [elementName(element), triggers[interaction.trigger],
    interaction.trigger === 'event' && interaction.eventName,
    ...(operation.kind === 'remove-interaction' ? [] : [seconds(endTime(interaction)), deviceLabel, !interaction.enabled && 'Inactiva']),
  ].filter(Boolean).join(' · ') };
}
