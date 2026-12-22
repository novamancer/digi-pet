# Fake-clock playtest

Plays Digi-Pet in a real browser with a fake clock, so days of returning-player play take seconds.
It runs on every pull request (and on pushes to main) through `.github/workflows/playtest.yml`.
A red check on a pull request means a playtest failed: open the run and download `playtest-report`
for screenshots of what the game showed.

What it checks:

- **Returning player:** a day away, three days in a row, a paused pet, evolving while away, and the
  welcome-back floors (no sickness or care mistakes from time away).
- **Idle and hidden tabs count as away:** an open tab nobody touches, and a background tab, freeze and
  then catch up gently. Live neglect still earns a care mistake.
- **Evolution branches, every line:** clean care gives the usual Adult, middling care the alternate
  Adult, 4+ mistakes Numemon; the 1/3 mistake and 8-training thresholds; alternate Adults rejoin at
  Perfect; Numemon redemption to Monzaemon and the fresh start when it falls short.
- **Art style toggle:** Chibi or Original on the egg screen sticks, and every form has art in both.
- **Say Goodbye:** the two-tap confirm and its 30-second expiry, personal goodbyes for every form, and
  gold, unlocks, discoveries and art style carried over to the new egg.

- **Playtest bugs (`bugfixes.spec.js`):** one test for each bug fixed after the Dec 22 playtests, such as two open
  tabs, damaged saves, clock changes, care that can't be farmed, and growing up while watched.

Run it yourself:

```
npm ci
npx playwright install chromium
npm run playtest
```

Change a test only when the design changes on purpose (for example, new evolution thresholds).
