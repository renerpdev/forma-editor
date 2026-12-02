import assert from 'node:assert/strict';
import test from 'node:test';
import { canonicalBaseUrl, robotsFile, seoTextLimit, siteIndexable, siteSeoError } from '../shared/siteSeo.ts';

test('site SEO accepts legacy settings and validates the managed values on the Worker and in the editor', () => {
  assert.equal(siteSeoError(undefined), '');
  assert.equal(siteSeoError({canonicalBase:'https://EXAMPLE.test/guías///',googleVerification:'Ab-Z_9',llmsText:'# Guías\n'}), '');
  assert.equal(canonicalBaseUrl(' https://EXAMPLE.test/guías/// '), 'https://example.test/gu%C3%ADas');
  for (const url of ['https:///a', '/relative', 'https://user:pass@example.test', 'https://example.test/?', 'https://example.test/#fragment', 'file:///bad'])
    assert.equal(canonicalBaseUrl(url), '');
  for (const value of [null, [], {allowIndexing:0},{unknown:true},{canonicalBase:'example.test'},{googleVerification:'<meta>'},
    {robotsText:'\u0000'},{llmsText:'á'.repeat(seoTextLimit/2+1)}]) assert.notEqual(siteSeoError(value),'');
});

test('old sites are indexable in production and opted out in staging; a global opt-out wins', () => {
  assert(siteIndexable(undefined));
  assert(!siteIndexable(undefined,true));
  assert(siteIndexable({indexStaging:true},true));
  assert(!siteIndexable({indexStaging:true,allowIndexing:false},true));
  assert.equal(robotsFile({robotsText:'User-agent: Bingbot\nAllow: /'},false,'https://public.test/sitemap.xml'),
    'User-agent: *\nDisallow: /\n');
});

test('generated crawler rules preserve custom groups without allowing a blocked training agent to override them', () => {
  const sitemap = 'https://site.test/sitemap.xml';
  const custom = ['User-agent: *','Disallow: /private/','User-agent: GPTBot','Allow: /public/',
    'User-agent: claudebot # old rule','User-agent: OtherBot','Disallow: /gallery/','Sitemap: '+sitemap].join('\r\n');
  const robots = robotsFile({allowAiTraining:false,robotsText:custom},true,sitemap);
  assert(robots.includes('User-agent: *\nDisallow: /private/'));
  assert(robots.includes('User-agent: OtherBot\nDisallow: /gallery/'));
  assert(robots.includes('User-agent: GPTBot\nUser-agent: ClaudeBot\nUser-agent: Google-Extended\nDisallow: /'));
  assert(!robots.includes('Allow: /public/'));
  assert.equal(robots.match(/Sitemap:/g).length,1);
  assert(!robotsFile({linkSitemap:false},true,sitemap).includes('Sitemap:'));
  assert(robotsFile({robotsText:custom},true,sitemap).includes('Allow: /public/'));
  const trailing = robotsFile({allowAiTraining:false,robotsText:'User-agent: *\nSitemap: '+sitemap},true,sitemap);
  assert(trailing.includes('Allow: /\n\nUser-agent: GPTBot'));
});
