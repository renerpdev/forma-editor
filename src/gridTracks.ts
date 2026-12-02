import { list } from 'postcss';

interface TrackRun { times: number; sizes: string[] }
export interface GridTracks { count: number; runs: TrackRun[] }
export type TrackProperty = 'grid-template-columns' | 'grid-template-rows';

// An auto-repeat, a list-valued variable or a named line belongs in the template editor.
// Never expand a repeat into an array proportional to a user-supplied repeat count.
export function parseGridTracks(css: string): GridTracks | undefined {
  const value = css.replace(/\/\*[\s\S]*?\*\//g, ' ').trim();
  if (!value || value === 'none') return { count: 0, runs: [] };
  if (/[\[\]\\]/.test(value) || /^(?:subgrid|masonry|inherit|initial|unset|revert(?:-layer|-rule)?)\b/i.test(value)) return;
  const runs: TrackRun[] = [];
  let count = 0;
  for (const token of list.space(value)) {
    const repeat = /^repeat\(\s*(\d+)\s*,\s*([\s\S]+)\)$/i.exec(token);
    const times = repeat ? Number(repeat[1]) : 1;
    const sizes = repeat ? list.space(repeat[2].trim()) : [token];
    if (!times || !sizes.length || sizes.some(size => /^(?:repeat|var|env|attr|if)\(/i.test(size))) return;
    count += times * sizes.length;
    if (!Number.isSafeInteger(count)) return;
    runs.push({ times, sizes });
  }
  return { count, runs };
}

function repeatTracks(times: number, sizes: string[]) {
  return times > 1 ? `repeat(${times}, ${sizes.join(' ')})` : sizes.join(' ');
}

function sliceTracks({ runs }: GridTracks, start: number, end: number): string[] {
  const parts: string[] = [];
  let offset = 0;
  for (const { times, sizes } of runs) {
    const length = times * sizes.length;
    const from = Math.max(0, start - offset), to = Math.min(length, end - offset);
    offset += length;
    if (to <= from) continue;
    const skip = from % sizes.length;
    const leading = skip ? Math.min(to - from, sizes.length - skip) : 0;
    if (leading) parts.push(sizes.slice(skip, skip + leading).join(' '));
    const rest = to - from - leading;
    const whole = Math.floor(rest / sizes.length);
    if (whole) parts.push(repeatTracks(whole, sizes));
    const trailing = rest % sizes.length;
    if (trailing) parts.push(sizes.slice(0, trailing).join(' '));
    if (offset >= end) break;
  }
  return parts;
}

export function resizeGridTracks(template: GridTracks, count: number, defaultSize: string) {
  if (!Number.isSafeInteger(count) || count < 0) return;
  if (count === 0) return 'none';
  const { runs } = template;
  const lastSize = runs.at(-1)?.sizes.at(-1) ?? defaultSize;
  if (runs.every(run => run.sizes.every(size => size === lastSize))) return repeatTracks(count, [lastSize]);
  const parts = sliceTracks(template, 0, Math.min(count, template.count));
  if (count > template.count) parts.push(repeatTracks(count - template.count, [lastSize]));
  return parts.join(' ');
}

export function gridTrackSize(template: GridTracks, index: number) {
  return sliceTracks(template, index, index + 1)[0];
}

export function replaceGridTrack(template: GridTracks, index: number, size: string) {
  if (!Number.isInteger(index) || index < 0 || index >= template.count || !size ||
    list.space(size).length !== 1 || /^(?:none|subgrid|masonry|initial|inherit|unset|revert)\b|^repeat\(|[\[\]]/i.test(size)) return;
  return [...sliceTracks(template, 0, index), size, ...sliceTracks(template, index + 1, template.count)].join(' ');
}
