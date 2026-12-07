const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const appURL = new URL('/', process.env.WIIT_APP_URL || 'http://127.0.0.1:3000').href;

(async () => {
  const browser = await chromium.launch({ channel: 'chrome', headless: true });
  try {
    for (const extensionAttribute of [false, true]) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        const errors = [];
        page.on('pageerror', error => errors.push(error.message));
        page.on('console', message => {
          if (message.type() === 'error' && /hydrat/i.test(message.text())) errors.push(message.text());
        });
        if (extensionAttribute) {
          // Simulate an extension mutating the DOM before React hydrates. Leave
          // the serialized React props untouched so the mismatch is realistic.
          await page.route(appURL, async route => {
            const response = await route.fetch();
            const html = await response.text();
            assert.ok(html.includes('<div id="wiit-home-page"'));
            await route.fulfill({ response, body: html.replace('<div id="wiit-home-page"', '<div data-nospoil="ok" id="wiit-home-page"') });
          });
        }

        await page.goto(appURL);
        await page.waitForSelector('#pocket-menu-content .guest-item');
        if (extensionAttribute) assert.equal(await page.locator('#wiit-home-page').getAttribute('data-nospoil'), 'ok');
        assert.equal(await page.locator('.order-dialog').count(), 1, 'Runtime initializes once under Strict Mode');

        await page.locator('#hero-theme-toggle').click();
        const theme = await page.locator('html').getAttribute('data-theme');
        await page.reload();
        await page.waitForSelector('#pocket-menu-content .guest-item');
        assert.equal(await page.locator('html').getAttribute('data-theme'), theme, 'Saved theme survives hydration');

        await page.locator('#dish-price').fill('310');
        await page.locator('#editor button[type=submit]').click();
        assert.match(await page.locator('[data-live-price]').first().innerText(), /310/);
        assert.deepEqual(errors, [], 'No hydration warnings or runtime errors');
        console.log('PASS homepage hydration, theme persistence and live editor ' + (extensionAttribute ? 'with an extension-added attribute.' : 'in a clean browser.'));
      } finally { await context.close(); }
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
