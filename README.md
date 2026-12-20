# Relay for YouTube

Browse YouTube on one Google account and watch on another, without switching accounts by hand.

Your home feed, subscriptions and search stay on your **browse account**. Any video you open in a new tab
(⌘-click, middle-click, "Open link in new tab", a link from another app) loads on your **watch account**,
for example the one with YouTube Premium.

## Install (Chrome, Arc, Brave, Edge)

1. Download this repository (Code → Download ZIP) and unzip it, or `git clone` it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and pick the folder.
4. Sign in to both Google accounts in this browser, then open the Relay popup and choose which one you browse
   on and which one you watch on.

## How it works

Google numbers the accounts signed in to a browser (0, 1, 2…), and YouTube loads a page on the account named
by the `authuser` parameter. Relay adds that parameter before the page request leaves the browser, using
Chrome's `declarativeNetRequest`:

| Page | Account |
| --- | --- |
| `/watch`, `/shorts/…` | watch account |
| Home, feeds, search, channels, playlists | browse account |
| A URL that already has `authuser` | left alone |
| Sign-in, embeds, redirects, anything else | left alone |

Clicking a video normally inside a tab doesn't reload the page, so that tab stays on its account.
A small amber dot on the toolbar icon marks tabs that play on the watch account.

## Good to know

- **Watch history goes to the watch account.** YouTube learns your taste mostly from what you watch, so the
  browse account's recommendations get fewer signals over time.
- Settings apply to pages loaded after you change them.
- The account list comes from Google's `ListAccounts` endpoint. If it can't be read, pick accounts by their
  position in Google's account menu.
- Brand accounts (YouTube channels under one Google account) and YouTube Music aren't handled.

## Privacy

Relay has no server and no analytics. It reads your account list from Google inside your browser and stores
only three settings (on/off and the two account numbers) in Chrome sync storage.

## Development

```bash
npm install
npm test                         # unit tests (node:test)
npx playwright install chromium
node scripts/e2e.mjs ./shots     # loads the extension, checks real redirects, saves popup screenshots
```

## License

MIT. The wordmark font, Bricolage Grotesque, is under the SIL Open Font License 1.1.
