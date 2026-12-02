import assert from 'node:assert/strict';
import test from 'node:test';
import { isPageWebUrl, validPagePublicationSettings } from '../shared/pageSettings.ts';
import { rewriteSiteMedia } from '../shared/siteMediaReferences.ts';

test('older pages and per-page publication settings use the same document format', () => {
  assert(validPagePublicationSettings({ id: 'p' }));
  assert(validPagePublicationSettings({ noIndex: true, canonicalUrl: 'https://example.test/campaña/',
    openGraph: { title: 'Guía', description: 'Una guía', image: 'https://example.test/og.png' },
    customCode: { head: '<style>.card{color: navy}</style>', body: '<script>document.title = "Guía";</script>' } }));
  for (const invalid of [{ noIndex: 'false' }, { canonicalUrl: '/relative' }, { openGraph: { image: 42 } },
    { customCode: [] }, { customCode: { head: { text: 'style' } } }]) assert(!validPagePublicationSettings(invalid));
  assert(!isPageWebUrl('https://user@example.test/'));
});

test('portable media replacement preserves external URLs, surrounding code and URL boundaries', () => {
  const host = 'https://forma.example.test', hash = 'a'.repeat(64);
  const path = '/api/sites/studio/assets/' + hash;
  const rewrite = text => rewriteSiteMedia(text, host, (site, sha, _published, suffix) =>
    site === 'studio' ? 'assets/' + sha + '.png' + suffix : undefined);
  assert.equal(rewrite("url( '" + path + "?rev=1#poster' )"), "url( 'assets/" + hash + ".png?rev=1#poster' )");
  assert.equal(rewrite('"' + host + path + '"'), '"assets/' + hash + '.png"');
  for (const url of ['https://other.test' + path, 'https://other.test/?next=' + path,
    '/folder' + path, path + '/different.png', path + 'z', '/api/sites/other/assets/' + hash])
    assert.equal(rewrite('const url = "' + url + '";'), 'const url = "' + url + '";');
  const data = '.icon{background: url( "data:image/png;base64,AABB" ); filter:url(#example)}';
  assert.equal(rewrite(data), data);
});
