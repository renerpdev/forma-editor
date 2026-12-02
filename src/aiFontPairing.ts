import type { AiSiteDirection } from '../shared/aiGeneration';
import { templateFonts } from './siteTemplates/typefaces';

export function aiFontPairing(choice: AiSiteDirection['typography']) {
  if (choice !== 'book' && choice !== 'poster') return;
  const display = choice === 'book' ? templateFonts.editorial : templateFonts.black;
  return { heading: display.name, body: templateFonts.sans.name, fonts: [display, templateFonts.sans] };
}
