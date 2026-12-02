import design from './forma-site-design/SKILL.md' with { type: 'text' };
import motion from './forma-site-motion/SKILL.md' with { type: 'text' };

// These two built-ins are part of the generator, independent of the optional author library.
const builtins = [design, motion].map(markdown => markdown.replaceAll('\r\n', '\n').replace(/^---\n[\s\S]*?\n---\n/, '').trim());
export const siteGenerationGuidance = builtins.join('\n\n');

// The image provider only needs the still-image guidance and the approved visual brief.
const imageHeading = '\n## Still imagery\n';
export const siteImageGuidance = builtins.map(skill => {
  const start = skill.indexOf(imageHeading);
  return start < 0 ? skill : skill.slice(start + imageHeading.length).trim();
}).join('\n\n');
