import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const { outputFiles } = await build({
  absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), entryPoints: ['src/siteSkillMarkdown.ts'],
  bundle: true, write: false, format: 'esm', platform: 'node',
});
const { skillMetadata } = await import('data:text/javascript;base64,' + Buffer.from(outputFiles[0].text).toString('base64'));

test('skill metadata supports common SKILL.md fields and keeps the document heading as a fallback', () => {
  assert.deepEqual(skillMetadata('\uFEFF---\r\nname: \'Equipo #1\'\r\ndescription: >-\r\n  Diseño editorial\r\n  para el equipo\r\n---\r\n# Portada'), {
    name: 'Equipo #1', description: 'Diseño editorial para el equipo',
  });
  assert.deepEqual(skillMetadata('---\nmetadata:\n  name: Otro nombre\ndescription: "Una guía: de marca"\n---\n# Guía del estudio ##'), {
    name: 'Guía del estudio', description: 'Una guía: de marca',
  });
});

test('plain Markdown needs no front matter, and a code sample never supplies the suggested title', () => {
  assert.deepEqual(skillMetadata('Texto simple sin campos especiales.'), { name: '', description: '' });
  assert.deepEqual(skillMetadata('~~~markdown\n# Texto de ejemplo\n~~~\n# Marca editorial'), {
    name: 'Marca editorial', description: '',
  });
});
