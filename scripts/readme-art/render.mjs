// Renders the README images (light and dark) from art.html and fresh popup screenshots.
// Usage: node scripts/readme-art/render.mjs
import { chromium } from 'playwright';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../..');
const out = path.join(root, 'docs/images');
const fakeAccounts = JSON.stringify(['gaia.l.a.r', [
  ['gaia.l.a', 1, 'Bartu Ercan', 'bartu@example.com', '', 1, 1, 0],
  ['gaia.l.a', 1, 'Bartu Ercan', 'bartu.premium@example.com', '', 0, 0, 1],
]]);

const context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'relay-art-')), {
  channel: 'chromium', headless: true, deviceScaleFactor: 2, locale: 'en-US',
  args: [`--disable-extensions-except=${root}`, `--load-extension=${root}`],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const id = new URL(worker.url()).host;
await context.route('https://accounts.google.com/ListAccounts*', (r) => r.fulfill({ contentType: 'application/json', body: fakeAccounts }));

const popup = await context.newPage();
await popup.setViewportSize({ width: 340, height: 300 });
for (const scheme of ['light', 'dark']) {
  await popup.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await popup.goto(`chrome-extension://${id}/popup/popup.html`);
  await popup.waitForTimeout(600);
  await popup.screenshot({ path: path.join(out, `_popup-${scheme}.png`), fullPage: true });
}

const art = await context.newPage();
await art.setViewportSize({ width: 1280, height: 800 });
for (const scheme of ['light', 'dark']) {
  await art.emulateMedia({ colorScheme: scheme });
  await art.goto(`file://${path.join(root, 'scripts/readme-art/art.html')}`);
  await art.evaluate(() => document.fonts.ready);
  for (const name of ['banner', 'flow', 'popups']) {
    await art.locator(`#${name}`).screenshot({ path: path.join(out, `${name}-${scheme}.png`), omitBackground: true });
  }
}
await context.close();
for (const s of ['light', 'dark']) rmSync(path.join(out, `_popup-${s}.png`));
console.log('rendered to', out);
