// Regression tests for the bugs found by the completionist and bug-breaking playtests (Dec 22).
const { test, expect } = require('@playwright/test');
const { MIN, HOUR, T0, baseState, pet, openGame } = require('./helpers');

const egg = (over) => Object.assign(baseState(), { line: 0, bornAt: T0, lastTick: T0 }, over);
const button = (g, name) => g.page.getByRole('button', { name, exact: true });

test.describe('saves', () => {
  test('two open tabs share one save instead of overwriting each other', async ({ browser }) => {
    const first = await openGame(browser, { state: pet({ ageMin: 100, gold: 30, hunger: 40, happy: 40 }) });
    const g = await openGame(browser, { storage: await first.close() });
    const b = await g.ctx.newPage();
    await b.goto('/index.html');
    await g.run(300);
    await button(g, 'Feed').click();
    await button(g, 'Shop').click();
    await g.page.locator('#dpShop .dp-item', { hasText: 'Sirloin' }).getByRole('button', { name: /Buy/ }).click();
    await b.locator('#dpSprite').click({ force: true });
    await g.run(300);
    const s = await g.state();
    expect(s.gold).toBe(15);
    expect(s.inv.sirloin).toBe(1);
    expect(s.care).toBe(11);
    await expect(b.locator('#dpGold')).toContainText('Gold: 15');
    await g.close();
  });

  test('a goodbye left open in one tab cannot reset the new egg picked in another', async ({ browser }) => {
    const first = await openGame(browser, { state: pet({ ageMin: 100 }) });
    const g = await openGame(browser, { storage: await first.close() });
    const b = await g.ctx.newPage();
    await b.goto('/index.html');
    await b.locator('#dpReset').click(); await b.locator('#dpReset').click();
    await expect(b.locator('#dpGoodbye')).toHaveClass(/open/);
    await g.page.locator('#dpReset').click(); await g.page.locator('#dpReset').click();
    await button(g, 'Choose a new egg').click();
    await g.page.locator('#dpEggRow .dp-egg').first().click();
    await g.run(300);
    await expect(b.locator('#dpGoodbye')).not.toHaveClass(/open/);
    expect((await g.state()).line).toBe(0);
    await g.close();
  });

  const damaged = {
    'an unknown line': [{ line: 9 }, 'Choose your Digi-Egg'],
    'an impossible stage': [{ stage: 7 }, 'WarGreymon'],
    'a Numemon at stage 5': [{ stage: 5, branch: 'nume' }, 'Monzaemon'],
    'missing collections and trait': [{ photos: null, lineage: 'x', skills: null, daily: {}, trait: '', inv: [] }, 'Agumon'],
    'impossible photos': [{ photos: [null, { line: 8, stage: 2 }, { line: 0, stage: 40 }] }, 'Agumon'],
  };
  for (const [what, [over, name]] of Object.entries(damaged)) {
    test('a damaged save still opens: ' + what, async ({ browser }) => {
      const g = await openGame(browser, { state: pet({ ageMin: 100, gold: 42, ...over }) });
      await expect(g.page.locator('#dpName')).toHaveText(name);
      if (over.line === 9) await g.page.locator('#dpEggRow .dp-egg').first().click();
      else { await button(g, 'Album').click(); await button(g, 'Guide').click(); }
      await g.run(16 * 1000);
      expect((await g.state()).gold).toBeGreaterThanOrEqual(42);
      await g.close();
    });
  }

  test('a save that is just null opens the egg screen', async ({ browser }) => {
    const g = await openGame(browser);
    await g.page.evaluate(() => localStorage.setItem('digipet-state', 'null'));
    await g.page.reload();
    await expect(g.page.locator('#dpEggRow .dp-egg')).toHaveCount(5);
    await g.close();
  });

  test('missing timestamps no longer freeze a pet or an egg', async ({ browser }) => {
    let g = await openGame(browser, { state: pet({ ageMin: 100, lastTick: 0, hunger: 50 }) });
    await g.skip(10 * MIN);
    expect((await g.state()).hunger).toBeLessThan(45);
    await g.close();
    g = await openGame(browser, { state: egg({ bornAt: 0, blanket: true }) });
    await g.skip(50 * MIN);
    await expect(g.page.locator('#dpName')).toHaveText('Botamon');
    await g.close();
  });

  test('a clock set back keeps the pet living and its age sensible', async ({ browser }) => {
    const first = await openGame(browser, { state: pet({ ageMin: 100, hunger: 80 }) });
    const g = await openGame(browser, { at: T0 - 6 * HOUR, storage: await first.close() });
    await expect(g.page.locator('#dpAge')).toContainText('Age 1.7 hrs');
    await g.skip(20 * MIN);
    const s = await g.state();
    expect(s.hunger).toBeLessThan(70);
    await expect(g.page.locator('#dpAge')).toContainText('Age 2.0 hrs');
    await g.close();
  });
});

test.describe('care', () => {
  test('topping up an almost-full pet is not care', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 100, happy: 100, energy: 100 }) });
    for (let i = 0; i < 8; i++) {
      await g.run(15 * 1000);
      for (const b of ['Feed', 'Play', 'Snuggle']) await button(g, b).click();
    }
    const s = await g.state();
    expect(s.care).toBe(10);
    expect([s.daily.feed, s.daily.play, s.daily.snug]).toEqual([0, 0, 0]);
    await g.close();
  });

  test('a hungry pet still gets credit for a meal', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 90 }) });
    await button(g, 'Feed').click();
    expect((await g.state()).care).toBe(11);
    await g.close();
  });

  test('knocking on a warm egg, or snuggling a blanketed one, earns nothing', async ({ browser }) => {
    const g = await openGame(browser, { state: egg({ warmth: 95, blanket: true }) });
    for (let i = 0; i < 4; i++) { await button(g, 'Knock').click(); await button(g, 'Snuggle').click(); await g.run(15 * 1000); }
    const s = await g.state();
    expect(s.daily.snug).toBe(0);
    expect(s.care).toBe(0);
    await g.close();
  });

  test('petting lifts Happy at most once a minute', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100, happy: 20, energy: 5 }) });
    for (let i = 0; i < 10; i++) await g.page.locator('#dpSprite').click({ force: true });
    expect((await g.state()).happy).toBeLessThanOrEqual(23);
    await g.run(61 * 1000);
    await g.page.locator('#dpSprite').click({ force: true });
    expect((await g.state()).happy).toBeGreaterThan(23);
    await g.close();
  });

  test('starving with the lights out is a care mistake; being tired is not', async ({ browser }) => {
    let g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 5, sleeping: true }) });
    await expect(g.page.locator('#dpStatus')).toContainText('sleeping, but hungry');
    await g.skip(22 * MIN);
    expect((await g.state()).mistakes).toBe(1);
    await g.close();
    g = await openGame(browser, { state: pet({ ageMin: 100, energy: 0, sleeping: true }) });
    await g.skip(22 * MIN);
    expect((await g.state()).mistakes).toBe(0);
    await g.close();
  });
});

test.describe('growing up', () => {
  test('a watched egg hatches without a tap, and the baby then waits unharmed', async ({ browser }) => {
    const g = await openGame(browser, { state: egg({ blanket: true }) });
    await g.skip(47 * MIN);
    await expect(g.page.locator('#dpName')).toHaveText('Botamon');
    const before = await g.state();
    await g.skip(20 * MIN);
    const after = await g.state();
    expect([after.hunger, after.happy, after.energy]).toEqual([before.hunger, before.happy, before.energy]);
    await g.close();
  });

  test('a watched pet evolves without a tap; its meters stay frozen and the news is still there on return', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 380, care: 25, training: 8 }) });
    await g.skip(35 * MIN);
    const frozen = await g.state();
    await g.skip(10 * MIN);
    await expect(g.page.locator('#dpName')).toHaveText('Greymon');
    const s = await g.state();
    expect([s.hunger, s.happy, s.energy]).toEqual([frozen.hunger, frozen.happy, frozen.energy]);
    expect(s.mistakes).toBe(0);
    await g.page.locator('#dpName').click();
    await expect(g.page.locator('#dpStatus')).toContainText('It evolved into Greymon!');
    await g.close();
  });

  test('a paused pet does not evolve while watched', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 410, care: 25, paused: true, pauseStart: T0 }) });
    await g.skip(60 * MIN);
    await expect(g.page.locator('#dpName')).toHaveText('Agumon');
    await g.close();
  });

  test('evolving several times while away names every form, and clears sickness', async ({ browser }) => {
    const first = await openGame(browser, { state: pet({ ageMin: 100, care: 60, training: 10, sick: true, hunger: 40 }) });
    const g = await openGame(browser, { at: T0 + 30 * 24 * HOUR, storage: await first.close() });
    await expect(g.page.locator('#dpStatus')).toContainText('It evolved into Greymon, then MetalGreymon, then WarGreymon!');
    expect((await g.state()).sick).toBe(false);
    await g.close();
  });
});

test.describe('new eggs', () => {
  test('every pet in the Album gets its own generation, and the pantry comes along', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 500, stage: 3, inv: { sirloin: 3 }, gen: 7,
      lineage: [5, 7, 7, 7].map((gen) => ({ gen, lineName: 'Agumon', form: 'Greymon', trait: 'Brave' })) }) });
    await g.page.locator('#dpReset').click(); await g.page.locator('#dpReset').click();
    await button(g, 'Choose a new egg').click();
    await g.page.locator('#dpEggRow .dp-egg').first().click();
    const s = await g.state();
    expect(s.lineage.map((l) => l.gen)).toEqual([5, 7, 8, 9, 10]);
    expect(s.gen).toBe(11);
    expect(s.inv).toEqual({ sirloin: 3 });
    await g.close();
  });

  test('the dex opens from the egg screen, form art included, and closes when an egg is picked', async ({ browser }) => {
    const g = await openGame(browser, { state: Object.assign(baseState(), { seen: { Agumon: true } }) });
    await expect(button(g, 'Shop')).toBeHidden();
    await button(g, 'Guide').click();
    const line = g.page.locator('#dpGuide details', { hasText: 'Agumon line' });
    await line.locator('summary').click();
    await line.locator('.dp-item', { hasText: 'Agumon' }).first().click();
    await expect(g.page.locator('#dpArtLightbox')).toBeVisible();
    await g.page.locator('#dpArtLightbox').click();
    await g.page.locator('#dpEggRow .dp-egg').first().click();
    await expect(g.page.locator('#dpGuide')).toBeHidden();
    await expect(button(g, 'Shop')).toBeVisible();
    await g.close();
  });

  test('Say Goodbye keeps its warning up while armed, and can be backed out of', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100 }) });
    await g.page.locator('#dpReset').click();
    await g.run(20 * 1000);
    await expect(g.page.locator('#dpStatus')).toContainText('Tap Say Goodbye again');
    await g.run(11 * 1000);
    await expect(g.page.locator('#dpStatus')).not.toContainText('Tap Say Goodbye again');
    await g.page.locator('#dpReset').click();
    await button(g, 'Feed').click(); // replaces the warning, so the button disarms
    await g.page.locator('#dpReset').click();
    await expect(g.page.locator('#dpGoodbye')).not.toHaveClass(/open/);
    await g.page.locator('#dpReset').click();
    await button(g, 'Not yet, stay a little longer').click();
    await expect(g.page.locator('#dpGoodbye')).not.toHaveClass(/open/);
    await expect(g.page.locator('#dpName')).toHaveText('Agumon');
    await g.close();
  });
});

test.describe('sessions', () => {
  test('a paused session keeps its timer and prop on screen', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100 }) });
    await g.page.getByRole('button', { name: /^Painting/ }).click();
    await g.run(60 * 1000);
    await g.page.locator('#dpPause').click();
    await g.skip(10 * MIN);
    await expect(g.page.locator('#dpTimer')).toContainText('2:00 left');
    await expect(g.page.locator('#dpProp')).toBeVisible();
    await g.page.locator('#dpPause').click();
    await g.skip(3 * MIN, 15 * 1000);
    expect((await g.state()).skills.paint).toBe(1);
    await g.close();
  });

  for (const width of [320, 375, 480]) {
    test('the busy bubble fits inside the screen at ' + width + ' px', async ({ browser }) => {
      const g = await openGame(browser, { state: pet({ ageMin: 100, nick: 'Sir Chompsalot' }) });
      await g.page.setViewportSize({ width, height: 700 });
      await g.page.getByRole('button', { name: /^Gardening/ }).click();
      await g.page.locator('#dpSprite').click({ force: true });
      const fits = await g.page.locator('#dpBigBubble').evaluate((b) => {
        const o = b.getBoundingClientRect();
        return [...b.querySelectorAll('div, button')].every((c) => { const r = c.getBoundingClientRect(); return r.top >= o.top && r.bottom <= o.bottom && r.left >= o.left && r.right <= o.right; });
      });
      expect(fits).toBe(true);
      await g.page.screenshot({ path: 'test-results/bubble-' + width + '.png' });
      await g.close();
    });
  }
});

test.describe('sickness', () => {
  const sick = (over) => pet({ ageMin: 100, sick: true, hunger: 90, happy: 90, ...over });

  test('a vet visit drops Energy, and only sleep finishes the cure', async ({ browser }) => {
    const g = await openGame(browser, { state: sick() });
    await g.run(31 * 1000);
    expect((await g.state()).sick).toBe(true); // good meters alone no longer cure it
    await button(g, 'Vet').click();
    let s = await g.state();
    expect(s.energy).toBe(15);
    expect(s.sick).toBe(true);
    await expect(button(g, 'Vet')).toHaveCount(0);
    await g.skip(3 * MIN);
    await expect(g.page.locator('#dpStatus')).toContainText('Tap Sleep to recover');
    await button(g, 'Sleep').click();
    await g.skip(5 * MIN);
    expect((await g.state()).sick).toBe(true);
    await g.skip(10 * MIN);
    s = await g.state();
    expect(s.sick).toBe(false);
    expect(s.vet).toBe(false);
    expect(s.mistakes).toBe(0);
    await g.close();
  });

  test('sleep without the vet does not cure, and the herb still cures at once', async ({ browser }) => {
    const g = await openGame(browser, { state: sick({ inv: { smellyherb: 1 } }) });
    await button(g, 'Sleep').click();
    await g.skip(20 * MIN);
    expect((await g.state()).sick).toBe(true);
    await button(g, 'Wake').click();
    await button(g, 'Shop').click();
    await g.page.locator('#dpShop .dp-item', { hasText: 'Smelly Herb' }).getByRole('button', { name: 'Serve' }).click();
    expect((await g.state()).sick).toBe(false);
    await g.close();
  });

  test('resting after the vet carries on while the game is closed', async ({ browser }) => {
    const first = await openGame(browser, { state: sick({ vet: true, energy: 15, sleeping: true }) });
    const g = await openGame(browser, { at: T0 + HOUR, storage: await first.close() });
    expect((await g.state()).sick).toBe(false);
    await g.close();
  });

  test('the vet asks for a clean room first', async ({ browser }) => {
    const g = await openGame(browser, { state: sick({ poops: 5 }) });
    await button(g, 'Vet').click();
    await expect(g.page.locator('#dpStatus')).toContainText('clean the room first');
    expect((await g.state()).vet).toBe(false);
    await button(g, 'Clean').click();
    await button(g, 'Vet').click();
    expect((await g.state()).vet).toBe(true);
    await g.close();
  });
});

test('finding the last form pays 200 gold, once', async ({ browser }) => {
  const names = ['Botamon', 'Koromon', 'Agumon', 'Greymon', 'MetalGreymon', 'WarGreymon', 'Punimon', 'Tsunomon', 'Gabumon', 'Garurumon', 'WereGarurumon', 'MetalGarurumon',
    'Poyomon', 'Tokomon', 'Patamon', 'Angemon', 'MagnaAngemon', 'Seraphimon', 'SnowBotamon', 'Nyaromon', 'Salamon', 'Gatomon', 'Angewomon', 'Magnadramon',
    'Yuramon', 'Tanemon', 'Palmon', 'Togemon', 'Lillymon', 'Rosemon', 'Tyrannomon', 'Yukidarumon', 'Unimon', 'BlackGatomon', 'Vegiemon', 'Numemon', 'Monzaemon'];
  const seen = Object.fromEntries(names.filter((n) => n !== 'Greymon').map((n) => [n, true]));
  const g = await openGame(browser, { state: pet({ ageMin: 419.5, care: 25, training: 8, gold: 78, hunger: 60, seen }) });
  expect((await g.state()).gold).toBe(78);
  await g.run(45 * 1000);
  await expect(g.page.locator('#dpName')).toHaveText('Greymon');
  expect((await g.state()).gold).toBe(278);
  await g.page.locator('#dpReset').click(); await g.page.locator('#dpReset').click();
  await button(g, 'Choose a new egg').click();
  await g.page.locator('#dpEggRow .dp-egg').first().click();
  await g.run(45 * 1000);
  expect((await g.state()).gold).toBe(278);
  await g.close();
});

test.describe('first tap after a long idle', () => {
  test('resume works on the first tap, and a paused age stands still', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 250 }) });
    await g.page.getByRole('button', { name: /^Painting/ }).click();
    await g.page.locator('#dpPause').click();
    const age = await g.text('dpAge');
    await g.ctx.clock.fastForward(31 * MIN);
    await g.page.locator('#dpPause').hover();
    await g.page.mouse.down();
    await g.run(50);
    expect(await g.text('dpAge')).toBe(age);
    await g.page.mouse.up();
    await g.run(200);
    expect((await g.state()).paused).toBe(false);
    await expect(g.page.locator('#dpPause')).toHaveText('pause');
    await g.close();
  });

  test('Feed works on the first tap, by mouse and by keyboard', async ({ browser }) => {
    for (const how of ['click', 'press']) {
      const g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 60 }) });
      await g.ctx.clock.fastForward(45 * MIN);
      if (how === 'click') await button(g, 'Feed').click(); else await button(g, 'Feed').press('Enter');
      await g.run(200);
      const s = await g.state();
      expect(s.daily.feed).toBe(1);
      await expect(g.page.locator('#dpHungerN')).toHaveText(String(Math.round(s.hunger)));
      await g.close();
    }
  });

  test('a tap that lands on nothing still shows the caught-up pet', async ({ browser }) => {
    const g = await openGame(browser, { state: pet({ ageMin: 100, hunger: 90 }) });
    await g.ctx.clock.fastForward(60 * MIN);
    await g.page.locator('#dpName').click();
    await g.run(200);
    await expect(g.page.locator('#dpHungerN')).toHaveText('42');
    await g.close();
  });
});

test('an away jump through the alternate Adult still explains the different path', async ({ browser }) => {
  const first = await openGame(browser, { state: pet({ ageMin: 100, care: 40 }) });
  const g = await openGame(browser, { at: T0 + 24 * HOUR, storage: await first.close() });
  await expect(g.page.locator('#dpStatus')).toContainText('It evolved into Tyrannomon, then MetalGreymon! A different path');
  await g.close();
});
