import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { launchPublishedBrowser } from './published-app-checks.mjs';

async function motionPage(t, markup) {
  const { outputFiles } = await build({
    absWorkingDir: fileURLToPath(new URL('..', import.meta.url)), entryPoints: ['src/motionPlayback.ts'],
    bundle: true, write: false, platform: 'browser', format: 'iife', globalName: 'FormaMotion',
  });
  const browser = await launchPublishedBrowser();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(markup);
  await page.addScriptTag({ content: outputFiles[0].text });
  return page;
}

test('saved tracks preserve authored transforms and interpolate gaps and overlaps in both directions', async t => {
  const page = await motionPage(t, '<style>.card{transform:translate(12px,9px) rotate(30deg) scale(1.5,.8) skewX(10deg)}</style><button class="card">Card</button>');
  const sample = await page.evaluate(() => {
    const el = document.querySelector('button');
    const matrix = () => new DOMMatrix(getComputedStyle(el).transform);
    const action = (property, from, to, start = 0, duration = 1) => ({ property, from, to, start, duration, ease: 'none' });
    const track = (...actions) => FormaMotion.createMotionTimeline(el, { actions, repeat: 0, alternate: false });
    const read = (controller, times, property = 'e') => times.map(ms => {
      controller.timeline.seek(ms);
      return matrix()[property];
    });

    const base = matrix().toFloat64Array();
    const horizontal = track(action('x', 12, 52));
    horizontal.timeline.seek(500);
    const moved = matrix().toFloat64Array();
    const vertical = track(action('y', 9, 29));
    vertical.timeline.seek(500);
    const concurrent = [matrix().e, matrix().f];
    horizontal.revert();
    const afterOneRevert = [matrix().e, matrix().f];
    vertical.revert();
    const restored = el.style.transform;

    const gap = track(action('x', 0, 25, 0, .25), action('x', 70, 100, .5, .5));
    const gaps = read(gap, [100, 300, 600, 300, 100]);
    gap.revert();
    const overlap = track(action('x', 0, 100), action('x', 50, 70, .25, .5));
    const overlaps = read(overlap, [100, 400, 850, 400, 100]);
    overlap.revert();
    const crossing = track(action('x', 0, 100), action('x', 50, 70, .25, .5));
    const atEnd = read(crossing, [100, 400, 750, 850, 400, 100]);
    crossing.revert();

    el.style.transform = 'translate3d(15px,7px,11px) rotateY(35deg) rotateX(-12deg)';
    const authored3d = el.style.transform;
    const base3d = matrix().toFloat64Array();
    const spatial = track(action('x', 15, 55));
    spatial.timeline.seek(500);
    const moved3d = matrix().toFloat64Array();
    spatial.revert();
    const restored3d = el.style.transform === authored3d;

    el.style.transform = 'scale(0)';
    const reveal = track(action('scale', 0, 100));
    const fromZero = read(reveal, [500], 'a')[0];
    reveal.revert();
    const rightEdges = [1, -1].map(repeat => {
      const loop = FormaMotion.createMotionTimeline(el, { actions: [action('x', 0, 70)], repeat, alternate: false });
      loop.seek(500);
      loop.seek(loop.timeline.iterationDuration);
      const value = matrix().e;
      loop.revert();
      return value;
    });
    return { base: [...base], moved: [...moved], concurrent, afterOneRevert, restored, gaps, overlaps, atEnd, rightEdges,
      base3d: [...base3d], moved3d: [...moved3d], restored3d, fromZero };
  });
  function close(actual, expected) {
    assert.equal(actual.length, expected.length);
    for (const [i, value] of actual.entries()) assert(Math.abs(value - expected[i]) < .001, `value ${i}: ${value} versus ${expected[i]}`);
  }
  for (const [base, moved] of [[sample.base, sample.moved], [sample.base3d, sample.moved3d]]) {
    const expected = [...base];
    expected[12] += 20;
    close(moved, expected);
  }
  close(sample.concurrent, [32, 19]);
  close(sample.afterOneRevert, [12, 19]);
  assert.equal(sample.restored, '');
  assert(sample.restored3d);
  close(sample.gaps, [10, 25, 76, 25, 10]);
  // Crossing the short track's end renders its final frame, then the longer track resumes.
  close(sample.overlaps, [10, 56, 70, 40, 10]);
  close(sample.atEnd, [10, 56, 70, 85, 40, 10]);
  close(sample.rightEdges, [70, 70]);
  close([sample.fromZero], [.5]);
});

test('pointer scrubbing reaches the final frame and restores authored opacity when reduced motion is enabled', async t => {
  const page = await motionPage(t, '<button data-forma-motion="0" style="opacity:.74;width:200px">Target</button>');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.evaluate(() => {
    window.stopPlayback = FormaMotion.bindMotion(document, [[{
      enabled: true, trigger: 'move', device: 'all', repeat: -1, alternate: false,
      actions: [{ property: 'opacity', from: 0, to: 100, start: 0, duration: 1, ease: 'none' }],
    }]], FormaMotion.createMotionTimeline);
  });
  const pointerAt = fraction => page.locator('button').evaluate((element, fraction) => {
    const rect = element.getBoundingClientRect();
    element.dispatchEvent(new PointerEvent('pointermove', { clientX: rect.left + rect.width * fraction }));
    return Number(getComputedStyle(element).opacity);
  }, fraction);
  assert.equal(await pointerAt(.5), .74);
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await pointerAt(.5), .5);
  assert.equal(await pointerAt(1), 1);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('button')).opacity) === .74);
  await page.evaluate(() => window.stopPlayback());
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  assert.equal(await pointerAt(.25), .74);
});

test('native typewriter scrubs by grapheme while keeping the full heading and restoring its markup', async t => {
  const page = await motionPage(t, '<h1>Árbol <strong>y café</strong> 👩🏽‍💻</h1>');
  const sample = await page.evaluate(() => {
    const el = document.querySelector('h1'), original = el.innerHTML, text = el.textContent, height = el.offsetHeight;
    const player = FormaMotion.createMotionTimeline(el, { actions: [
      { property: 'typewriter', from: 0, to: 100, start: 0, duration: 1, ease: 'none' },
    ], repeat: 0, alternate: false });
    const frames = [0, 500, 990, 1000, 500].map(time => {
      player.seek(time);
      const hidden = [...el.querySelectorAll('[data-forma-typing-tail]')].map(part => part.textContent).join('');
      return { hidden, text: el.textContent, height: el.offsetHeight };
    });
    player.revert();
    return { frames, text, height, restored: el.innerHTML === original };
  });
  assert.equal(sample.frames[0].hidden, sample.text);
  assert(sample.frames[1].hidden.endsWith('👩🏽‍💻') && sample.frames[1].hidden.length < sample.text.length);
  assert.equal(sample.frames[2].hidden, '👩🏽‍💻');
  assert.equal(sample.frames[3].hidden, '');
  assert.deepEqual(sample.frames[4], sample.frames[1]);
  assert(sample.frames.every(frame => frame.text === sample.text && frame.height === sample.height));
  assert(sample.restored);
});

test('native Y rotation reaches both sides of a flip card without rotating its trigger', async t => {
  const page = await motionPage(t, '<article data-forma-flip-card><div data-forma-flip-rotor><div>Frente</div><div>Reverso</div></div></article>');
  const result = await page.evaluate(() => {
    const card = document.querySelector('article'), rotor = card.firstElementChild;
    const player = FormaMotion.createMotionTimeline(card, { actions: [
      { property: 'rotationY', from: 0, to: 180, start: 0, duration: .5, ease: 'none' },
    ], repeat: 0, alternate: false });
    player.seek(250);
    const middle = new DOMMatrix(getComputedStyle(rotor).transform).m13;
    player.seek(500);
    const end = new DOMMatrix(getComputedStyle(rotor).transform).m11;
    const trigger = getComputedStyle(card).transform;
    player.revert();
    return { middle, end, trigger, restored: rotor.style.transform };
  });
  assert(Math.abs(result.middle + 1) < .01);
  assert(Math.abs(result.end + 1) < .01);
  assert.equal(result.trigger, 'none');
  assert.equal(result.restored, '');
});
