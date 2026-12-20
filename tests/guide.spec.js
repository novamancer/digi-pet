// The Guide's dex: each line collapses to its name, and stays open or closed while the game re-renders.
const { test, expect } = require('@playwright/test');
const { pet, openGame } = require('./helpers');

test('dex lines start collapsed, open on tap, and stay open through re-renders', async ({ browser }) => {
  const g = await openGame(browser, { state: pet({ ageMin: 30, seen: { Agumon: true, Koromon: true } }) });
  const { page } = g;
  await page.locator('#dpGuideBtn').click();
  const lines = page.locator('#dpGuide details.dp-dexline');
  await expect(lines).toHaveCount(6);
  const agumon = lines.filter({ hasText: 'Agumon line' });
  await expect(agumon.locator('summary')).toContainText('2/7 found');
  await expect(agumon.locator('.dp-item').first()).toBeHidden();
  await agumon.locator('summary').click();
  await expect(agumon.locator('.dp-item')).toHaveCount(7);
  await expect(agumon.locator('.dp-item').first()).toBeVisible();
  await g.run(5000); // game ticks re-render the panel
  await expect(page.locator('#dpGuide details.dp-dexline').filter({ hasText: 'Agumon line' })).toHaveAttribute('open', '');
  await expect(page.locator('#dpGuide details.dp-dexline').filter({ hasText: 'Gabumon line' })).not.toHaveAttribute('open', '');
  await page.screenshot({ path: '/tmp/dex.png', fullPage: true });
  await g.close();
});
