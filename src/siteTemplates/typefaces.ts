import type { SiteFontFamily } from '../../shared/siteFonts';
import { googleFontFamilyId } from '../../shared/googleFonts';
import { siteFontValue } from '../siteFontStyles';
import archivo from './fonts/archivo-black-400.woff2?inline';
import archivoLicense from './fonts/archivo-black-LICENSE.txt?raw';
import archivoNarrow from './fonts/archivo-narrow-latin.woff2?inline';
import archivoNarrowLicense from './fonts/archivo-narrow-LICENSE.txt?raw';
import barlowExtraBold from './fonts/barlow-semi-condensed-800.woff2?inline';
import barlowBlack from './fonts/barlow-semi-condensed-900.woff2?inline';
import barlowLicense from './fonts/barlow-semi-condensed-LICENSE.txt?raw';
import sans from './fonts/dm-sans-400.woff2?inline';
import sansBold from './fonts/dm-sans-700.woff2?inline';
import sansLicense from './fonts/dm-sans-LICENSE.txt?raw';
import serif from './fonts/dm-serif-text-400.woff2?inline';
import serifLicense from './fonts/dm-serif-text-LICENSE.txt?raw';

function family(slug: string, name: string, fallback: string[], license: string, faces: [number, string][]): SiteFontFamily {
  return {
    id: googleFontFamilyId(slug), name, source: 'google', fallback, license: { name: 'OFL-1.1', text: license },
    faces: faces.map(([weight, src]) => ({
      weight, style: 'normal', display: 'swap',
      files: [{ src, format: 'woff2', subset: 'latin', size: atob(src.slice(src.indexOf(',') + 1)).length }],
    })),
  };
}

export const templateFonts = {
  sans: family('dm-sans', 'DM Sans', ['sans-serif'], sansLicense, [[400, sans], [700, sansBold]]),
  black: family('archivo-black', 'Archivo Black', ['sans-serif'], archivoLicense, [[400, archivo]]),
  narrow: family('archivo-narrow', 'Archivo Narrow', ['sans-serif'], archivoNarrowLicense, [[400, archivoNarrow], [600, archivoNarrow], [700, archivoNarrow]]),
  condensed: family('barlow-semi-condensed', 'Barlow Semi Condensed', ['sans-serif'], barlowLicense, [[800, barlowExtraBold], [900, barlowBlack]]),
  editorial: family('dm-serif-text', 'DM Serif Text', ['serif'], serifLicense, [[400, serif]]),
};
export type DisplayFont = keyof typeof templateFonts;
export const fontStack = (font: DisplayFont) => siteFontValue(templateFonts[font]);
