// Loads the unpacked extension into Playwright's Chromium and checks the real redirects on youtube.com.
// Usage: node scripts/e2e.mjs [screenshot-dir]
import { chromium } from 'playwright';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const ext = process.env.RELAY_EXT ?? path.resolve(import.meta.dirname, '..');
const shots = process.argv[2];
const context = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), 'relay-')), {
  channel: 'chromium',
  headless: true,
  args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
});
const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
const id = new URL(worker.url()).host;
await new Promise((r) => setTimeout(r, 500));
const rules = await worker.evaluate(() => chrome.declarativeNetRequest.getDynamicRules());
console.log('dynamic rules:', rules.map((r) => `${r.id}:${r.action.type}`).join(' '));

let failures = 0;
async function check(start, expectParam) {
  const page = await context.newPage();
  const chain = [];
  page.on('request', (req) => { if (req.isNavigationRequest() && req.frame() === page.mainFrame()) chain.push(req.url()); });
  let error = null;
  try { await page.goto(start, { waitUntil: 'domcontentloaded', timeout: 30000 }); } catch (e) { error = e.message.split('\n')[0]; }
  const final = page.url();
  const ok = !error && final.includes(expectParam) && chain.length < 6;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${start}\n   final: ${final}\n   hops: ${chain.length}${error ? `\n   error: ${error}` : ''}`);
  await page.close();
}

await check('https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'authuser=1');
await check('https://www.youtube.com/shorts/aqz-KE-bpKQ', 'authuser=1');
await check('https://youtu.be/dQw4w9WgXcQ', 'authuser=1');
await check('https://www.youtube.com/', 'authuser=0');
await check('https://www.youtube.com/watch?v=dQw4w9WgXcQ&authuser=0', 'authuser=0');

{
  // The popup must be able to read the account list (Google rejects the extension's Origin header with 403).
  const page = await context.newPage();
  await page.goto(`chrome-extension://${id}/popup/popup.html`);
  const status = await page.evaluate(async () => (await fetch('https://accounts.google.com/ListAccounts?gpsia=1&source=ChromiumBrowser&json=standard', { method: 'POST', credentials: 'include' })).status);
  const ok = status === 200;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} account list request from the popup\n   status: ${status}`);
  await page.close();
}

{
  // Right-click menu, driven through the worker because automation can't open native menus.
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: 'domcontentloaded' });
  const seeked = await page.waitForFunction(() => {
    const v = document.querySelector('video');
    if (!v || v.readyState < 1) return false;
    v.muted = true; v.currentTime = 30; return true;
  }, null, { timeout: 30000 }).then(() => true, () => false);
  const opened = await worker.evaluate(async ({ pageUrl }) => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/watch*' });
    const a = await self.relay.handleMenuClick({ menuItemId: 'continue-other', pageUrl }, tab);
    const b = await self.relay.handleMenuClick({ menuItemId: 'open-browse', linkUrl: 'https://youtu.be/aqz-KE-bpKQ' }, tab);
    return [a.pendingUrl ?? a.url, b.pendingUrl ?? b.url];
  }, { pageUrl: page.url() });
  const want = [seeked ? /authuser=0&t=3\ds/ : /authuser=0/, /watch\?v=aqz-KE-bpKQ&authuser=0/];
  opened.forEach((url, i) => {
    const ok = want[i].test(url);
    if (!ok) failures++;
    console.log(`${ok ? 'PASS' : 'FAIL'} menu ${i ? 'open on browse account' : 'continue on other account'}\n   opened: ${url}`);
  });
  console.log(`   (video seek ${seeked ? 'worked' : 'unavailable in headless, time not checked'})`);
  await page.close();
}

if (shots) {
  // Fake two signed-in accounts so the popup can be seen in its normal state.
  await context.route('https://accounts.google.com/ListAccounts*', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify(['gaia.l.a.r', [
      ['gaia.l.a', 1, 'Deniz Kaya', 'deniz.kaya@gmail.com', '', 1, 1, 0],
      ['gaia.l.a', 1, 'Deniz (Premium)', 'deniz.premium@gmail.com', '', 1, 1, 1],
    ]]),
  }));
  const popup = await context.newPage();
  await popup.setViewportSize({ width: 340, height: 420 });
  const errors = [];
  popup.on('pageerror', (e) => errors.push(e.message));
  popup.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  for (const scheme of ['light', 'dark']) {
    await popup.emulateMedia({ colorScheme: scheme });
    await popup.goto(`chrome-extension://${id}/popup/popup.html`);
    await popup.waitForTimeout(1300);
    await popup.screenshot({ path: path.join(shots, `popup-${scheme}.png`), fullPage: true });
  }
  await popup.click('.seat[data-seat="watch"] .seat-btn');
  await popup.waitForTimeout(300);
  await popup.screenshot({ path: path.join(shots, 'popup-picker.png'), fullPage: true });
  await popup.keyboard.press('Escape');
  await popup.click('#toggle');
  await popup.waitForTimeout(400);
  await popup.screenshot({ path: path.join(shots, 'popup-off.png'), fullPage: true });
  console.log('popup errors:', errors.length ? errors : 'none');
}

await context.close();
process.exit(failures ? 1 : 0);
