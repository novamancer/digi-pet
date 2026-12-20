// Fake-clock playtest: plays Digi-Pet as a returning player with a fake clock, so days of play take seconds.
// Runs on every pull request (.github/workflows/playtest.yml). Run locally with: npm run playtest
const { test, expect } = require('@playwright/test');
const { MIN, HOUR, T0, baseState, pet, openGame } = require('./helpers');

const LINES = [
  { child: 'Agumon', adult: 'Greymon', alt: 'Tyrannomon', perfect: 'MetalGreymon' },
  { child: 'Gabumon', adult: 'Garurumon', alt: 'Yukidarumon', perfect: 'WereGarurumon' },
  { child: 'Patamon', adult: 'Angemon', alt: 'Unimon', perfect: 'MagnaAngemon' },
  { child: 'Salamon', adult: 'Gatomon', alt: 'BlackGatomon', perfect: 'Angewomon' },
  { child: 'Palmon', adult: 'Togemon', alt: 'Vegiemon', perfect: 'Lillymon' },
];

const meters = (s) => [s.hunger, s.happy, s.energy];

test.describe('returning player', () => {
  test('a day away: welcome back, kindness floors, no sickness or mistakes', async ({ browser }) => {
    let g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 50, happy: 50, energy: 50 }) });
    await expect(g.page.locator('#dpName')).toHaveText('Agumon');
    let storage = await g.close();

    g = await openGame(browser, { at: T0 + 24 * HOUR, storage, seed: 2 });
    const s = await g.state();
    await expect(g.page.locator('body')).toContainText('Welcome back! Agumon missed you.');
    for (const m of meters(s)) expect(m).toBeGreaterThanOrEqual(15);
    expect(s.sick).toBe(false);
    expect(s.mistakes).toBe(0);
    expect(s.stage).toBe(2); // not enough care to evolve while away
    await g.close();
  });

  test('three days away in a row of sessions keeps the pet healthy', async ({ browser }) => {
    let storage;
    let g = await openGame(browser, { state: pet({ ageMin: 100, care: 5 }) });
    storage = await g.close();
    for (let day = 1; day <= 3; day++) {
      g = await openGame(browser, { at: T0 + day * 24 * HOUR, storage, seed: 10 + day });
      const s = await g.state();
      expect(s.sick, 'day ' + day).toBe(false);
      expect(s.mistakes, 'day ' + day).toBe(0);
      for (const m of meters(s)) expect(m).toBeGreaterThanOrEqual(15);
      await g.page.getByRole('button', { name: 'Feed', exact: true }).click();
      await g.run(30 * 1000);
      storage = await g.close();
    }
  });

  test('time away does not cost the evolution record', async ({ browser }) => {
    let g = await openGame(browser, { state: pet({ ageMin: 400, care: 25, training: 8 }) });
    const storage = await g.close();
    g = await openGame(browser, { at: T0 + 24 * HOUR, storage });
    await expect(g.page.locator('#dpName')).toHaveText('Greymon');
    expect((await g.state()).branch).toBe('');
    await g.close();
  });

  test('a paused pet is frozen while away', async ({ browser }) => {
    let g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 60, happy: 60, energy: 60, paused: true, pauseStart: T0 }) });
    const storage = await g.close();
    g = await openGame(browser, { at: T0 + 24 * HOUR, storage });
    const s = await g.state();
    expect(meters(s)).toEqual([60, 60, 60]);
    expect(s.paused).toBe(true);
    await g.close();
  });

  test('an open tab nobody touches counts as away after 30 minutes', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100 }) });
    await g.skip(1 * HOUR);
    const afterHour = await g.state();
    await g.skip(9 * HOUR, 10 * MIN);
    const afterTen = await g.state();
    expect(meters(afterTen)).toEqual(meters(afterHour)); // frozen once idle
    expect(afterTen.sick).toBe(false);
    expect(afterTen.mistakes).toBe(0);
    // The first tap catches up in one gentle step.
    await g.page.locator('#dpName').click();
    await g.run(300);
    const s = await g.state();
    for (const m of meters(s)) expect(m).toBeGreaterThanOrEqual(15);
    expect(s.sick).toBe(false);
    expect(s.mistakes).toBe(0);
    await g.close();
  });

  test('a hidden background tab counts as away, then catches up gently', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 40, happy: 40, energy: 40 }), hidden: true });
    await g.skip(10 * HOUR, 10 * MIN);
    let s = await g.state();
    expect(meters(s)).toEqual([40, 40, 40]);
    expect(s.lastTick).toBe(T0);
    await g.setHidden(false);
    s = await g.state();
    await expect(g.page.locator('body')).toContainText('Welcome back!');
    for (const m of meters(s)) expect(m).toBeGreaterThanOrEqual(15);
    expect(s.sick).toBe(false);
    expect(s.mistakes).toBe(0);
    await g.close();
  });

  test('live neglect still counts: a need left empty 20 minutes is a care mistake', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 5 }) });
    await g.skip(21 * MIN);
    const s = await g.state();
    expect(s.mistakes).toBe(1);
    await g.close();
  });
});

test.describe('evolution branches', () => {
  // Opens a pet half a minute before its next evolution and lets the clock run past it.
  async function evolve(browser, state) {
    const g = await openGame(browser, { state });
    const msgs = [];
    for (let i = 0; i < 4; i++) { await g.run(15 * 1000); msgs.push((await g.state()).msg); }
    const s = await g.state();
    s.msgs = msgs.join(' | ');
    const name = await g.text('dpName');
    await g.close();
    return { s, name };
  }
  const child = (line, over) => pet({ line, ageMin: 419.5, care: 25, ...over });

  LINES.forEach((L, line) => {
    test(`${L.child}: clean care gives ${L.adult}, middling gives ${L.alt}, neglect gives Numemon`, async ({ browser }) => {
      let r = await evolve(browser, child(line, { mistakes: 0, training: 8 }));
      expect(r.name).toBe(L.adult); expect(r.s.branch).toBe('');
      r = await evolve(browser, child(line, { mistakes: 2, training: 8 }));
      expect(r.name).toBe(L.alt); expect(r.s.branch).toBe('alt');
      r = await evolve(browser, child(line, { mistakes: 4, training: 12 }));
      expect(r.name).toBe('Numemon'); expect(r.s.branch).toBe('nume');
    });
  });

  test('thresholds: 1 mistake is still clean, 3 is middling, too little training is middling', async ({ browser }) => {
    expect((await evolve(browser, child(0, { mistakes: 1, training: 8 }))).name).toBe('Greymon');
    expect((await evolve(browser, child(0, { mistakes: 3, training: 8 }))).name).toBe('Tyrannomon');
    expect((await evolve(browser, child(0, { mistakes: 0, training: 7 }))).name).toBe('Tyrannomon');
  });

  test('only training from the Child stage counts', async ({ browser }) => {
    const r = await evolve(browser, child(0, { mistakes: 0, training: 10, trainStage: 5 }));
    expect(r.name).toBe('Tyrannomon');
  });

  test('the alternate Adult rejoins the line at Perfect', async ({ browser }) => {
    const r = await evolve(browser, pet({ line: 0, stage: 3, branch: 'alt', ageMin: 779.5, care: 40 }));
    expect(r.name).toBe('MetalGreymon');
    expect(r.s.stage).toBe(4);
  });

  test('Numemon redemption: a good record turns it into Monzaemon', async ({ browser }) => {
    const r = await evolve(browser, pet({ line: 0, stage: 3, branch: 'nume', ageMin: 779.5, care: 40, mistakes: 0, training: 8 }));
    expect(r.name).toBe('Monzaemon');
    expect(r.s.stage).toBe(4);
    expect(r.s.msgs).toContain('Numemon turned it all around!');
  });

  test('Numemon with a poor record gets a fresh start instead of being stuck', async ({ browser }) => {
    const r = await evolve(browser, pet({ line: 0, stage: 3, branch: 'nume', ageMin: 779.5, care: 40, mistakes: 3, training: 20 }));
    expect(r.name).toBe('Numemon');
    expect(r.s.mistakes).toBe(0);
    expect(r.s.trainStage).toBe(20);
    expect(r.s.msgs).toContain('Numemon gets a fresh start');
    // ...and a later good record still redeems it.
    const later = await evolve(browser, Object.assign({}, r.s, { training: 28, mistakes: 1, lastTick: T0, msg: '' }));
    expect(later.name).toBe('Monzaemon');
  });

  test('Monzaemon is a final form', async ({ browser }) => {
    const r = await evolve(browser, pet({ line: 0, stage: 4, branch: 'nume', ageMin: 1300, care: 80 }));
    expect(r.name).toBe('Monzaemon');
    expect(r.s.stage).toBe(4);
  });

  test('a full Child stage of real neglect, played live, ends in Numemon', async ({ browser }) => {
    // Start well before the evolution, starving, and touch the screen every 25 minutes so the tab never counts as away.
    const g = await openGame(browser, { state: child(0, { ageMin: 300, hunger: 0, happy: 5, energy: 50 }) });
    for (let t = 0; t < 125; t += 25) { await g.skip(25 * MIN); await g.page.locator('#dpAge').click(); }
    const s = await g.state();
    expect(await g.text('dpName')).toMatch(/^Numemon/);
    expect(s.branch).toBe('nume');
    await g.close();
  });
});

test.describe('art style toggle', () => {
  test('choose Original on the egg screen; it sticks through egg pick and reload', async ({ browser }) => {
    const g = await openGame(browser);
    await expect(g.page.locator('#dpName')).toHaveText('Choose your Digi-Egg');
    await expect(g.page.getByRole('button', { name: '✓ Chibi art (new)' })).toBeVisible();
    await g.page.getByRole('button', { name: 'Original art', exact: true }).click();
    await g.run(300);
    await expect(g.page.getByRole('button', { name: '✓ Original art' })).toBeVisible();
    expect((await g.state()).artStyle).toBe('original');
    await g.page.locator('#dpEggRow .dp-egg', { hasText: 'Agumon line' }).click();
    await g.run(300);
    let s = await g.state();
    expect(s.line).toBe(0);
    expect(s.artStyle).toBe('original');
    await g.page.reload();
    await g.run(500);
    expect((await g.state()).artStyle).toBe('original');
    await g.close();
  });

  test('chibi and original show different art for the same Digimon', async ({ browser }) => {
    const look = async (artStyle) => {
      const g = await openGame(browser, { state: pet({ ageMin: 100, artStyle }) });
      const r = {
        cap: await g.text('dpArtCap'),
        art: await g.page.locator('#dpArt').getAttribute('src'),
        sprite: await g.page.locator('#dpSprite').getAttribute('src'),
      };
      await g.close();
      return r;
    };
    const chibi = await look('chibi'), orig = await look('original');
    expect(chibi.cap).toBe('Agumon · Child · chibi art');
    expect(orig.cap).toBe('Agumon · Child · original art');
    expect(chibi.art).not.toBe(orig.art);
    expect(chibi.sprite).not.toBe(orig.sprite);
  });

  test('branch forms have art in both styles', async ({ browser }) => {
    for (const artStyle of ['chibi', 'original']) {
      for (const [branch, stage, name] of [['nume', 3, 'Numemon'], ['nume', 4, 'Monzaemon'], ['alt', 3, 'Tyrannomon']]) {
        const g = await openGame(browser, { state: pet({ ageMin: 500, stage, branch, care: 25, artStyle }) });
        await expect(g.page.locator('#dpArtCap')).toContainText(name + ' · ');
        await expect(g.page.locator('#dpArtCap')).not.toContainText('placeholder');
        expect(await g.page.locator('#dpArt').getAttribute('src')).toMatch(/^data:image\//);
        await g.close();
      }
    }
  });
});

test.describe('Say Goodbye', () => {
  const adult = () => pet({ ageMin: 500, stage: 3, care: 25, gold: 50, adults: 1, adultCounted: true, artStyle: 'original', seen: { Agumon: true, Greymon: true } });

  test('two taps, a personal goodbye, then a new egg with progress kept', async ({ browser }) => {
    const g = await openGame(browser, { state: adult() });
    const reset = g.page.locator('#dpReset');
    await reset.click(); await g.run(300);
    await expect(g.page.locator('body')).toContainText('Tap Say Goodbye again');
    await expect(g.page.locator('#dpGoodbye')).not.toHaveClass(/open/);
    await reset.click(); await g.run(300);
    await expect(g.page.locator('#dpGoodbye')).toHaveClass(/open/);
    await expect(g.page.locator('#dpGbName')).toHaveText('Greymon');
    await expect(g.page.locator('#dpGbText')).toContainText('you taught me gentle');
    await g.page.getByRole('button', { name: 'Choose a new egg' }).click(); await g.run(300);
    await expect(g.page.locator('#dpName')).toHaveText('Choose your Digi-Egg');
    const s = await g.state();
    expect(s.line).toBe(-1);
    expect(s.gold).toBe(50);
    expect(s.adults).toBe(1);
    expect(s.artStyle).toBe('original');
    expect(s.seen.Greymon).toBe(true);
    expect(s.lineage.map((l) => l.form)).toContain('Greymon');
    // The first unlockable egg is open because one Digimon reached Adult.
    await expect(g.page.locator('#dpEggRow .dp-egg', { hasText: 'Salamon line' })).toBeEnabled();
    await g.close();
  });

  test('the first tap expires after 30 seconds', async ({ browser }) => {
    const g = await openGame(browser, { state: adult() });
    await g.page.locator('#dpReset').click();
    await g.run(31 * 1000);
    await g.page.locator('#dpReset').click(); await g.run(300);
    await expect(g.page.locator('#dpGoodbye')).not.toHaveClass(/open/);
    expect((await g.state()).line).toBe(0);
    await g.close();
  });

  test('an egg gets its own goodbye', async ({ browser }) => {
    const g = await openGame(browser, { state: Object.assign(baseState(), { line: 0, bornAt: T0 - 10 * MIN, lastTick: T0 }) });
    await g.page.locator('#dpReset').click(); await g.run(300);
    await expect(g.page.locator('body')).toContainText('Say goodbye to this egg?');
    await g.page.locator('#dpReset').click(); await g.run(300);
    await expect(g.page.locator('#dpGbName')).toHaveText('Digi-Egg');
    await g.close();
  });

  test('every Digimon form has a personal goodbye', async ({ browser }) => {
    const g = await openGame(browser);
    const missing = await g.page.evaluate(() => {
      const src = document.documentElement.innerHTML;
      const names = [...src.matchAll(/name: "([A-Za-z]+)", level: "/g)].map((m) => m[1])
        .concat(['Tyrannomon', 'Yukidarumon', 'Unimon', 'BlackGatomon', 'Vegiemon', 'Numemon', 'Monzaemon']);
      const block = src.slice(src.indexOf('var GOODBYES'));
      return names.filter((n) => !block.includes('"' + n + '":'));
    });
    expect(missing).toEqual([]);
    await g.close();
  });
});

test('Lights out: a light blue starry night covers the whole screen and lifts on wake', async ({ browser }) => {
  const g = await openGame(browser, { state: pet({ ageMin: 60 }) });
  const night = g.page.locator('#dpNight');
  await expect(night).not.toHaveClass(/\bon\b/);
  await g.page.getByRole('button', { name: 'Sleep', exact: true }).click();
  await g.run(1500);
  await expect(night).toHaveClass(/\bon\b/);
  expect(await night.locator('span').count()).toBeGreaterThan(30);
  const box = await night.boundingBox();
  expect(box.width).toBe(480); expect(box.height).toBe(1000);
  await g.page.waitForTimeout(1500); // the fade-in runs on the real clock
  await g.page.screenshot({ path: 'test-results/lights-out.png' });
  // The overlay must not block the buttons underneath.
  await g.page.getByRole('button', { name: 'Wake', exact: true }).click();
  await g.run(1500);
  await expect(night).not.toHaveClass(/\bon\b/);
  expect(g.errors).toEqual([]);
  await g.ctx.close();
});
