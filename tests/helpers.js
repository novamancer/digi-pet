// Shared helpers for the fake-clock playtest. Each "session" is a fresh browser context with Playwright's
// fake clock, so a test can close the app, jump hours or days ahead, and open it again with the same save.
const { expect } = require('@playwright/test');

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const T0 = new Date('2026-12-07T19:00:00-05:00').getTime(); // a Monday evening

// Mirrors DEFAULTS in index.html, so seeded saves look like real ones.
function baseState() {
  return {
    line: -1, artStyle: 'chibi', stage: -1, bornAt: 0, hatchAt: 0, lastTick: 0, hunger: 80, happy: 80, energy: 90, warmth: 70,
    blanket: false, poops: 0, care: 0, training: 0, sleeping: false, paused: false, pauseStart: 0, msg: '',
    gold: 0, perfectCarry: 0, inv: {}, mistakes: 0, mistStage: -1, critSince: 0, trait: '', sick: false, gen: 1, banked: 0,
    daily: { date: '', feed: 0, play: 0, snug: 0, done: false },
    skills: { garden: 0, paint: 0, dig: 0, build: 0 }, busySkill: '', busyUntil: 0, room: [], paintings: [], lineage: [],
    photos: [], seen: {}, adults: 0, adultCounted: false, nick: '', lastGold: '', branch: '', trainStage: 0, vet: false, dexGold: false,
  };
}

// A hatched pet whose age is `ageMin` minutes at time `now`. Overrides win.
function pet({ now = T0, ageMin, ...over }) {
  return Object.assign(baseState(), {
    line: 0, stage: 2, trait: 'Gentle', bornAt: now - ageMin * MIN - 60 * MIN, hatchAt: now - ageMin * MIN, lastTick: now,
    hunger: 90, happy: 90, energy: 90, care: 10, mistStage: 2,
  }, over);
}

// Open the game at fake time `at`. Pass `state` to seed a save, or `storage` to carry a save over from an earlier session.
// Pass `hidden: true` to open it as a background tab; call setHidden(false) later to bring it to the front.
async function openGame(browser, { at = T0, state, storage, seed = 1, hidden = false } = {}) {
  const ctx = await browser.newContext({
    baseURL: 'http://localhost:4173', viewport: { width: 480, height: 1000 }, timezoneId: 'America/New_York',
    serviceWorkers: 'block', storageState: storage,
  });
  await ctx.addInitScript(({ state, seed, hidden }) => {
    let x = seed >>> 0; Math.random = () => { x = (x * 1664525 + 1013904223) >>> 0; return x / 4294967296; };
    if (state && !sessionStorage.getItem('__dpSeeded')) {
      localStorage.setItem('digipet-state', JSON.stringify(state));
      sessionStorage.setItem('__dpSeeded', '1');
    }
    window.__dpHidden = hidden;
    Object.defineProperty(Document.prototype, 'hidden', { configurable: true, get() { return !!window.__dpHidden; } });
    Object.defineProperty(Document.prototype, 'visibilityState', { configurable: true, get() { return window.__dpHidden ? 'hidden' : 'visible'; } });
  }, { state, seed, hidden });
  await ctx.clock.install({ time: new Date(at) });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('/index.html');
  await ctx.clock.runFor(500);
  const game = {
    ctx, page, errors,
    // Play in real time: every timer fires. Fine for seconds or a few minutes.
    run: (ms) => ctx.clock.runFor(ms),
    // Let long stretches pass quickly: jump `step` at a time, firing each due timer once per jump.
    // A 60-second step still looks like live play to the game (each tick sees under 5 minutes pass).
    skip: async (ms, step = 60 * 1000) => { for (let t = 0; t < ms; t += step) await ctx.clock.fastForward(Math.min(step, ms - t)); },
    state: () => page.evaluate(() => JSON.parse(localStorage.getItem('digipet-state'))),
    text: (id) => page.locator('#' + id).innerText(),
    setHidden: async (h) => { await page.evaluate((h) => { window.__dpHidden = h; document.dispatchEvent(new Event('visibilitychange')); }, h); await ctx.clock.runFor(300); },
    // Close the app: returns the save so a later session can pick it up.
    close: async () => {
      expect(errors, 'no JavaScript errors in the game').toEqual([]);
      const storage = await ctx.storageState();
      await ctx.close();
      return storage;
    },
  };
  return game;
}

module.exports = { MIN, HOUR, T0, baseState, pet, openGame };
