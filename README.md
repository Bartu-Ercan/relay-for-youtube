<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/banner-dark.png">
  <img alt="Relay: browse YouTube on one account, watch on another" src="docs/images/banner-light.png">
</picture>

# Relay for YouTube

You have two Google accounts. One knows your taste: its home feed is the one you want to browse.
The other has YouTube Premium. Relay lets you browse on the first and watch on the second,
without opening the account menu every time.

Videos you open in a new tab load on your **watch account**. Your home feed, subscriptions and search
stay on your **browse account**.

## Install

Relay isn't on the Chrome Web Store, so you load it yourself. It takes a minute.

1. Download **`relay-for-youtube.zip`** from the [latest release](../../releases/latest) and unzip it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the unzipped folder.
4. Pin Relay to the toolbar, open it, and check which account you browse on and which one you watch on.

Both accounts need to be signed in to this browser (Google's account menu, then **Add another account**).
Works in Chrome, Arc, Brave, Edge and other Chromium browsers.

## How you use it

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/flow-dark.png">
  <img alt="Browse your feed, open videos in new tabs, watch them on your other account" src="docs/images/flow-light.png">
</picture>

- **⌘-click** (Ctrl-click on Windows), middle-click or **Open link in new tab** on any video.
  The new tab plays on your watch account. Queue up as many as you like.
- A plain click in your home tab plays the video right there, on your browse account.
- Links from other apps and chats open on your watch account too.
- Tabs playing on your watch account get a small amber dot on the Relay icon.
- Your browse account keeps learning: once you've really watched a video (30 seconds, or half of a short one;
  skipping ahead doesn't count), Relay adds it to that account's watch history too. Likes, dislikes and removed
  likes are copied over as well. The popup shows the last thing it copied; turn it off there if you like.
- **Right-click** a video link to open it on either account on purpose, or right-click a video page and choose
  **Continue this video on your other account**: it pauses here and picks up at the same second there.

## Settings

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/popups-dark.png">
  <img alt="The Relay popup in light and dark mode" src="docs/images/popups-light.png">
</picture>

Click an account to swap it for another one signed in to the browser. Pick the same account for
both and Relay steps aside; the switch turns it off completely. Changes apply to tabs you open afterwards.
The button next to the switch picks the popup's theme: like the system, light or dark.
When a newer Relay is out, the popup shows a link to download it.

## Good to know

- **How your browse account keeps learning.** YouTube learns your taste mostly from what you watch. When a
  video plays on your watch account, Relay asks YouTube for the same video as your browse account and sends
  the two playback reports YouTube's own player sends (the method behind yt-dlp's `--mark-watched`). The video
  then shows up in your browse account's history. When you like or dislike a video there, Relay repeats that
  rating for your browse account. These are internal YouTube endpoints: they could change,
  and each mirrored video may count as one extra view for its creator. Turn it off in the popup if you'd rather not.
- Relay doesn't block ads. Videos are ad-free only if the watch account has YouTube Premium.
- Brand accounts (several channels under one Google account) and YouTube Music aren't supported.
- If the account list can't be read, Relay shows *Account 1, Account 2…* in the order of Google's account menu.

## How it works

Google numbers the accounts signed in to a browser: 0, 1, 2… YouTube loads a page on the account named by
the `authuser` parameter in its address. Relay adds that parameter before the page request leaves the
browser, with Chrome's `declarativeNetRequest` rules:

| Page | Loads on |
| --- | --- |
| `/watch`, `/shorts/…` | watch account |
| Home, feeds, search, channels, playlists | browse account |
| An address that already has `authuser` | left as it is |
| Sign-in, embeds, redirects, everything else | left as it is |

Opening a video inside a tab doesn't reload the page, so a tab stays on the account it was opened with.
YouTube removes `authuser` from the address after a page loads; Relay puts it back, so reloading a tab,
duplicating it or restoring it after a restart keeps it on the same account.

## Privacy

Relay has no server and collects nothing. It reads the list of signed-in accounts from Google, inside your
browser, to show names and photos. When history mirroring is on, it talks to YouTube only, as described above.
Twice a day at most, the popup asks GitHub for Relay's latest release number to tell you about updates.
It stores five settings in Chrome's sync storage: on or off, the two account numbers, history mirroring and the theme. [Read the code](src/), it's short.

<details>
<summary><b>Türkçe</b></summary>

İki Google hesabın var: biri zevkini bilen ana hesap, diğeri YouTube Premium'lu hesap. Relay ile ana sayfada
ana hesabınla gezersin; ⌘-tık, orta tık veya "yeni sekmede aç" ile açtığın videolar Premium hesabında
reklamsız oynar. Ana sekmen ana hesapta kalır. Sağ tık menüsüyle bir videoyu istediğin hesapta açabilir ya da izlediğin videoya
diğer hesapta kaldığın saniyeden devam edebilirsin.

**Kurulum:** [Son sürümden](../../releases/latest) `relay-for-youtube.zip` dosyasını indirip aç.
`chrome://extensions` sayfasında **Geliştirici modu**'nu aç, **Paketlenmemiş öğe yükle** ile klasörü seç.
Relay ikonuna tıklayıp gezdiğin ve izlediğin hesabı kontrol et.

**Ana hesabın öğrenmeye devam eder:** Bir videoyu gerçekten izlediğinde (30 saniye ya da kısa videonun yarısı;
ileri sarmak sayılmaz) Relay onu ana hesabının geçmişine de yazar; beğenilerin de aktarılır, önerilerin canlı kalır. Popup son
aktarılanı gösterir, oradan kapatılabilir. Yeni sürüm çıkınca popup indirme linki gösterir.

**Bilmen gereken:** Relay reklam engellemez; reklamsızlık izleme hesabındaki Premium'dan gelir. Geçmişe yazma
YouTube'un resmi olmayan uç noktalarını kullanır; YouTube değiştirirse bozulabilir.
</details>

## Development

```bash
npm install
npm test                               # unit tests
npx playwright install chromium
node scripts/e2e.mjs                   # loads the extension in Chromium and checks real redirects
node scripts/readme-art/render.mjs     # re-renders the images in this README
npm run pack                           # builds relay-for-youtube.zip
```

## License

[MIT](LICENSE). The wordmark font, Bricolage Grotesque, is licensed under the SIL Open Font License 1.1.
YouTube is a trademark of Google LLC; Relay isn't affiliated with or endorsed by Google.
