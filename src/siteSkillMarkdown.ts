import { siteSkillDescriptionLimit, siteSkillNameLimit } from '../shared/siteSkills';

function scalar(value: string) {
  if (value.startsWith('"') && value.endsWith('"')) {
    try { return JSON.parse(value) as string; } catch { return value.slice(1, -1); }
  }
  if (value.startsWith("'") && value.endsWith("'")) return value.slice(1, -1).replace(/''/g, "'");
  return value.replace(/\s+#.*$/, '').trim();
}

export function skillMetadata(markdown: string) {
  const lines = markdown.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  const end = /^---\s*$/.test(lines[0]) ? lines.findIndex((line, index) => index > 0 && /^(?:---|\.\.\.)\s*$/.test(line)) : -1;
  const values: { name?: string; description?: string } = {};
  for (let i = 1; i < end; i++) {
    const field = /^(name|description):[ \t]*(.*)$/.exec(lines[i]);
    if (!field) continue;
    const key = field[1] as 'name' | 'description';
    const value = field[2].trim();
    if (/^[>|][-+]?$/.test(value)) {
      const parts: string[] = [];
      while (i + 1 < end && /^(?:[ \t]|$)/.test(lines[i + 1])) parts.push(lines[++i].trim());
      values[key] = parts.filter(Boolean).join(' ');
    } else values[key] = scalar(value);
  }
  if (!values.name) {
    let fence: string | undefined;
    for (const line of lines.slice(end + 1)) {
      const marker = /^ {0,3}(\x60{3,}|~{3,})(.*)$/.exec(line);
      if (marker) {
        if (!fence) fence = marker[1];
        else if (marker[1].startsWith(fence) && !marker[2].trim()) fence = undefined;
      } else if (!fence) {
        const title = /^ {0,3}#[ \t]+(.+?)\s*$/.exec(line);
        if (title) { values.name = title[1].replace(/\s+#+$/, ''); break; }
      }
    }
  }
  return {
    name: (values.name ?? '').trim().slice(0, siteSkillNameLimit),
    description: (values.description ?? '').trim().slice(0, siteSkillDescriptionLimit),
  };
}
