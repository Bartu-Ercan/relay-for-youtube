// Runs in the extension's isolated world on YouTube and hands Relay's settings to
// content/mirror-main.js, which runs in the page and can't read extension storage.
(() => {
  const DEFAULTS = { enabled: true, browseIndex: 0, watchIndex: 1, mirrorHistory: true }; // same as src/settings.js

  async function send() {
    const settings = { ...DEFAULTS, ...(await chrome.storage.sync.get(Object.keys(DEFAULTS))) };
    document.dispatchEvent(new CustomEvent('relay:settings', { detail: JSON.stringify(settings) }));
  }

  document.addEventListener('relay:hello', send);

  // The page script reports each copied watch or rating; the popup shows the latest one.
  const KINDS = ['watch', 'like', 'removelike', 'dislike'];
  document.addEventListener('relay:mirrored', (event) => {
    let detail;
    try { detail = JSON.parse(event.detail); } catch { return; }
    if (!KINDS.includes(detail?.kind) || typeof detail.videoId !== 'string') return;
    chrome.storage.local.set({
      lastMirror: { kind: detail.kind, videoId: detail.videoId, ok: Boolean(detail.ok), title: String(detail.title ?? '').slice(0, 200), at: Date.now() },
    });
  });
  chrome.storage.onChanged.addListener((_changes, area) => { if (area === 'sync') send(); });
  send();
})();
