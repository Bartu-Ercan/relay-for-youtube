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
  // Content scripts: the page script is loaded and the bridge answers it with settings.
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: 'domcontentloaded' });
  const handshake = await page.evaluate(() => new Promise((resolve) => {
    document.addEventListener('relay:settings', (e) => resolve({ core: typeof RelayMirrorCore, settings: JSON.parse(e.detail) }), { once: true });
    document.dispatchEvent(new CustomEvent('relay:hello'));
    setTimeout(() => resolve(null), 3000);
  }));
  const ok = handshake?.core === 'object' && handshake.settings.mirrorHistory === true && handshake.settings.watchIndex === 1;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} history mirroring scripts load and receive settings\n   ${JSON.stringify(handshake)}`);
  await page.close();
}

{
  // Likes: a rating that succeeds on the watch account is repeated for the browse account.
  // Signed out here, so pretend this page is the watch account and answer YouTube's like API ourselves.
  await worker.evaluate(() => chrome.storage.sync.set({ browseIndex: 1, watchIndex: 0 }));
  await context.addCookies([{ name: 'SAPISID', value: 'relay-e2e', domain: '.youtube.com', path: '/', secure: true }]);
  const calls = [];
  await context.route('https://www.youtube.com/youtubei/v1/like/**', async (route) => {
    const req = route.request();
    let videoId = 'gzip';
    try { videoId = JSON.parse(req.postData() || '{}').target?.videoId; } catch { /* YouTube's own call is gzipped */ }
    calls.push({ authUser: req.headers()['x-goog-authuser'] ?? null, auth: (req.headers().authorization ?? '').split(' ')[0], videoId });
    await route.fulfill({ status: 200, contentType: 'application/json', body: '{}' });
  });
  const page = await context.newPage();
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => window.ytcfg?.get?.('INNERTUBE_CONTEXT'), null, { timeout: 30000 });
  await page.waitForTimeout(500);
  // Like YouTube does it: a Request object whose body is gzipped JSON.
  await page.evaluate(async () => {
    const json = JSON.stringify({ context: ytcfg.get('INNERTUBE_CONTEXT'), target: { videoId: 'fetchVid' } });
    const body = await new Response(new Blob([json]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer();
    await fetch(new Request('/youtubei/v1/like/like?prettyPrint=false', { method: 'POST', body, headers: { 'Content-Encoding': 'gzip' } }));
  });
  await page.evaluate(() => new Promise((resolve) => {
    const x = new XMLHttpRequest();
    x.open('POST', '/youtubei/v1/like/removelike');
    x.onloadend = resolve;
    x.send(JSON.stringify({ context: ytcfg.get('INNERTUBE_CONTEXT'), target: { videoId: 'xhrVid' } }));
  }));
  await page.waitForTimeout(1500);
  const last = await worker.evaluate(() => chrome.storage.local.get('lastMirror').then((r) => r.lastMirror));
  const mirrored = calls.filter((c) => c.authUser === '1');
  const ok = mirrored.length === 2 && mirrored.every((c) => c.auth === 'SAPISIDHASH')
    && mirrored.map((c) => c.videoId).sort().join() === 'fetchVid,xhrVid' && calls.length === 4
    && last?.kind === 'removelike' && last.ok === true;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} likes are repeated for the browse account (fetch and XHR)\n   ${JSON.stringify(calls)} last: ${JSON.stringify(last && { kind: last.kind, ok: last.ok })}`);
  await context.unroute('https://www.youtube.com/youtubei/v1/like/**');
  await context.clearCookies({ name: 'SAPISID' });
  await worker.evaluate(() => chrome.storage.sync.set({ browseIndex: 0, watchIndex: 1 }));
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
  const at = await page.evaluate(() => {
    const v = document.querySelector('video');
    v?.pause();
    return v ? v.currentTime : 0;
  });
  const opened = await worker.evaluate(async ({ pageUrl }) => {
    const [tab] = await chrome.tabs.query({ url: 'https://www.youtube.com/watch*' });
    const a = await self.relay.handleMenuClick({ menuItemId: 'continue-other', pageUrl }, tab);
    const b = await self.relay.handleMenuClick({ menuItemId: 'open-browse', linkUrl: 'https://youtu.be/aqz-KE-bpKQ' }, tab);
    return [a.pendingUrl ?? a.url, b.pendingUrl ?? b.url];
  }, { pageUrl: page.url() });
  // The player can move the playhead by itself in headless Chromium, so compare with where it was.
  const near = (url) => Math.abs(Number(url.match(/[?&]t=(\d+)s/)?.[1] ?? -99) - at) <= 2;
  const want = [
    { test: (url) => /authuser=0/.test(url) && (!seeked || at < 2 || near(url)) },
    /watch\?v=aqz-KE-bpKQ&authuser=0/,
  ];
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
      ['gaia.l.a', 1, 'Bartu Ercan', 'bartu@example.com', '', 1, 1, 0],
      ['gaia.l.a', 1, 'Bartu Ercan', 'bartu.premium@example.com', '', 0, 0, 1],
    ]]),
  }));
  // A newer release on GitHub shows a download link.
  await context.route('https://api.github.com/repos/Bartu-Ercan/relay-for-youtube/releases/latest', (route) => route.fulfill({
    contentType: 'application/json',
    body: JSON.stringify({ tag_name: 'v9.9.9', html_url: 'https://github.com/Bartu-Ercan/relay-for-youtube/releases/tag/v9.9.9' }),
  }));
  await worker.evaluate(() => chrome.storage.local.remove('updateCheck'));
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
  await popup.emulateMedia({ colorScheme: 'dark' });
  await popup.click('#theme'); // auto -> light, while the system is dark
  await popup.waitForTimeout(300);
  const forced = await popup.evaluate(() => [document.documentElement.dataset.theme, getComputedStyle(document.body).backgroundColor]);
  await popup.screenshot({ path: path.join(shots, 'popup-forced-light.png'), fullPage: true });
  await popup.reload();
  await popup.waitForTimeout(600);
  const kept = await popup.evaluate(() => document.documentElement.dataset.theme);
  const themeOk = forced[0] === 'light' && forced[1] === 'rgb(242, 243, 245)' && kept === 'light';
  if (!themeOk) failures++;
  console.log(`${themeOk ? 'PASS' : 'FAIL'} theme picker overrides the system and is remembered\n   ${forced.join(' ')} after reload: ${kept}`);
  await popup.click('#theme'); // light -> dark
  await popup.click('#theme'); // dark -> auto
  await popup.click('#toggle');
  await popup.waitForTimeout(400);
  await popup.screenshot({ path: path.join(shots, 'popup-off.png'), fullPage: true });
  const update = await popup.evaluate(() => { const a = document.querySelector('#update'); return { shown: !a.hidden, text: a.textContent, href: a.href }; });
  const updateOk = update.shown && update.text.includes('9.9.9') && update.href.endsWith('/v9.9.9');
  if (!updateOk) failures++;
  console.log(`${updateOk ? 'PASS' : 'FAIL'} newer release shows a download link\n   ${JSON.stringify(update)}`);
  const lastShown = await popup.evaluate(() => !document.querySelector('#lastMirror').hidden);
  if (!lastShown) failures++;
  console.log(`${lastShown ? 'PASS' : 'FAIL'} popup shows the last copied rating`);
  console.log('popup errors:', errors.length ? errors : 'none');
}

await context.close();
process.exit(failures ? 1 : 0);
